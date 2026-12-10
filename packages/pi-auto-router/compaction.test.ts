import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type AssistantMessage,
  type ClassifierAnswer,
  createAssistantMessageEventStream,
} from '@earendil-works/pi-ai';
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  type ProviderConfig,
  SessionManager,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import register from './index.ts';

const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const usage = { ...cost, totalTokens: 0, cost: { ...cost, total: 0 } };

function choice(value: string): ClassifierAnswer {
  return {
    type: 'choice',
    choice: value,
    probabilities: { [value]: 1 },
    confidence: 1,
  };
}

test.each(['error', 'length'] as const)(
  'Pi compacts on the previous response pair and retries the failed pair without deciding twice (%s)',
  async (failure) => {
    const cwd = await mkdtemp(join(tmpdir(), 'pi-auto-router-'));
    try {
      const trace: (string | undefined)[][] = [];
      const initialSettings = {
        compaction: { enabled: true, reserveTokens: 512, keepRecentTokens: 1 },
        autoRouter: {
          classifier: { provider: 'test-classifier', model: 'classifier' },
          default: {
            provider: 'test-chat',
            model: 'sol',
            thinkingEffort: 'low',
          },
          models: [
            {
              provider: 'test-chat',
              model: 'astra',
              rule: 'Choose for the second prompt.',
            },
          ],
        },
      };
      const settings = SettingsManager.inMemory(initialSettings);
      const modelRuntime = await ModelRuntime.create({
        authPath: join(cwd, 'auth.json'),
        modelsPath: null,
        modelsStorePath: join(cwd, 'catalog.json'),
        allowModelNetwork: false,
        refreshOnCreate: false,
      });
      let astraAttempts = 0;
      const streamSimple: NonNullable<ProviderConfig['streamSimple']> = (
        model,
        _context,
        options,
      ) => {
        trace.push(['chat', model.id, options?.reasoning]);
        const stopReason =
          model.id === 'astra' && astraAttempts++ === 0 ? failure : 'stop';
        const response: AssistantMessage = {
          role: 'assistant',
          provider: model.provider,
          api: model.api,
          model: model.id,
          content: [{ type: 'text', text: 'Stub assistant response.' }],
          stopReason,
          ...(stopReason === 'error' && {
            errorMessage: 'maximum context length exceeded',
          }),
          usage,
          timestamp: Date.now(),
        };
        const stream = createAssistantMessageEventStream();
        if (stopReason === 'error')
          stream.push({ type: 'error', reason: 'error', error: response });
        else
          stream.push({ type: 'done', reason: stopReason, message: response });
        stream.end();
        return stream;
      };
      const resourceLoader = new DefaultResourceLoader({
        cwd,
        agentDir: cwd,
        settingsManager: settings,
        extensionFactories: [
          (pi) => {
            pi.registerProvider('test-chat', {
              api: 'openai-responses',
              baseUrl: 'http://127.0.0.1',
              apiKey: 'test',
              streamSimple,
              models: [
                {
                  id: 'sol',
                  name: 'Sol',
                  input: ['text'],
                  reasoning: true,
                  contextWindow: 32_000,
                  maxTokens: 4096,
                  cost,
                },
                {
                  id: 'astra',
                  name: 'Astra',
                  input: ['text'],
                  reasoning: true,
                  contextWindow: 8192,
                  maxTokens: 512,
                  cost,
                },
              ],
            });
            pi.registerProvider('test-classifier', {
              baseUrl: 'http://127.0.0.1',
              apiKey: 'test',
              models: [
                {
                  type: 'classifier',
                  api: 'typesafe-system-one',
                  id: 'classifier',
                  name: 'Classifier',
                  input: ['text'],
                  contextWindow: 32_000,
                  cost,
                },
              ],
              classifiers: {
                'typesafe-system-one': {
                  classify: async (model, context) => {
                    const second = context.state.prompt === 'Second prompt';
                    trace.push([
                      'decide',
                      second ? 'second' : 'first',
                      ...Object.keys(context.questions),
                    ]);
                    return {
                      api: model.api,
                      provider: model.provider,
                      model: model.id,
                      timestamp: Date.now(),
                      stopReason: 'stop',
                      answers: {
                        model: choice(second ? 'm1' : 'm0'),
                        thinkingEffort: choice(second ? 'high' : 'medium'),
                      },
                    };
                  },
                },
              },
            });
            register(pi);
          },
        ],
      });
      await resourceLoader.reload();
      const sessionManager = SessionManager.inMemory();
      const { session } = await createAgentSession({
        cwd,
        agentDir: cwd,
        modelRuntime,
        settingsManager: settings,
        resourceLoader,
        sessionManager,
        noTools: 'all',
      });
      try {
        // This SDK registers extension models after choosing the initial model.
        const router = modelRuntime.getModel('router', 'auto');
        if (!router) throw new Error('Virtual model was not registered');
        await session.setModel(router);
        await session.prompt('First prompt with long context. '.repeat(300));
        await session.prompt('Second prompt');
        expect(
          sessionManager
            .getBranch()
            .filter((entry) => entry.type === 'compaction'),
        ).toHaveLength(1);
        expect(trace.slice(0, 4)).toEqual([
          ['decide', 'first', 'model', 'thinkingEffort'],
          ['chat', 'sol', 'medium'],
          ['decide', 'second', 'model', 'thinkingEffort'],
          ['chat', 'astra', 'high'],
        ]);
        // Pi may issue separate summaries for history and the current turn prefix.
        const summaries = trace.slice(4, -1);
        expect(summaries.length).toBeGreaterThan(0);
        for (const call of summaries)
          expect(call).toEqual(['chat', 'sol', 'medium']);
        expect(trace.at(-1)).toEqual(['chat', 'astra', 'high']);
      } finally {
        session.dispose();
        await modelRuntime.settleCredentialWrites();
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
