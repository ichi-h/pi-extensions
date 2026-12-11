import { expect, mock, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
  type ExtensionUIContext,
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
    const originalDir = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = cwd;
    try {
      const trace: (string | undefined)[][] = [];
      const initialSettings = {
        compaction: { enabled: true, reserveTokens: 512, keepRecentTokens: 1 },
      };
      const config = {
        modelAutoMode: 'always',
        thinkingAuto: true,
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
      };
      await writeFile(join(cwd, 'pi-auto-router.json'), JSON.stringify(config));
      const settings = SettingsManager.inMemory(initialSettings);
      const modelRuntime = await ModelRuntime.create({
        authPath: join(cwd, 'auth.json'),
        modelsPath: null,
        modelsStorePath: join(cwd, 'catalog.json'),
        allowModelNetwork: false,
        refreshOnCreate: false,
      });
      let astraAttempts = 0;
      let queueFollowUp: (() => Promise<void>) | undefined;
      let followUpError: unknown;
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
        const finish = () => {
          if (stopReason === 'error')
            stream.push({ type: 'error', reason: 'error', error: response });
          else
            stream.push({
              type: 'done',
              reason: stopReason,
              message: response,
            });
          stream.end();
        };
        if (queueFollowUp) {
          const queue = queueFollowUp;
          queueFollowUp = undefined;
          void queue()
            .catch((error: unknown) => {
              followUpError = error;
            })
            .finally(finish);
        } else finish();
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
                    const second = [
                      'Second prompt',
                      'Queued follow-up',
                    ].includes(String(context.state.prompt));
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
                        ...(context.questions.model && {
                          model: choice(second ? 'm1' : 'no_match'),
                        }),
                        ...(context.questions.thinkingEffort && {
                          thinkingEffort: choice(second ? 'high' : 'medium'),
                        }),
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
      const notify = mock((_message: string, _type: string) => {});
      const transcriptNotices = (type: string) =>
        sessionManager
          .buildContextEntries()
          .flatMap((entry) =>
            entry.type === 'custom' && entry.customType === type
              ? [entry.data]
              : [],
          );
      const decisions = () => transcriptNotices('pi-auto-router:decision');
      try {
        await session.bindExtensions({
          mode: 'tui',
          uiContext: { notify } as unknown as ExtensionUIContext,
        });
        expect(transcriptNotices('pi-auto-router:thinking-auto')).toEqual([
          expect.stringContaining(
            'thinking-auto is on (pi-auto-router.json). Thinking effort will be selected once',
          ),
        ]);
        // This SDK registers extension models after choosing the initial model.
        const router = modelRuntime.getModel('router', 'auto');
        if (!router) throw new Error('Virtual model was not registered');
        await session.setModel(router);
        session.setThinkingLevel('low');
        await session.prompt('First prompt with long context. '.repeat(300));
        expect(decisions()).toEqual([
          '[pi-auto-router] Model: test-chat/sol · Thinking effort: medium',
        ]);
        await session.prompt('/thinking-auto off');
        await session.prompt('/thinking-auto on');
        await session.prompt('Second prompt');
        expect(
          sessionManager
            .getBranch()
            .filter((entry) => entry.type === 'compaction'),
        ).toHaveLength(1);
        expect(trace.slice(0, 6)).toEqual([
          ['decide', 'first', 'model'],
          ['decide', 'first', 'thinkingEffort'],
          ['chat', 'sol', 'medium'],
          ['decide', 'second', 'model'],
          ['decide', 'second', 'thinkingEffort'],
          ['chat', 'astra', 'high'],
        ]);
        expect(session.thinkingLevel).toBe('low');
        // Pi may issue separate summaries for history and the current turn prefix.
        const summaries = trace.slice(6, -1);
        expect(summaries.length).toBeGreaterThan(0);
        for (const call of summaries)
          expect(call).toEqual(['chat', 'sol', 'medium']);
        expect(trace.at(-1)).toEqual(['chat', 'astra', 'high']);
        expect(
          decisions().filter((text) =>
            String(text).includes('test-chat/astra'),
          ),
        ).toEqual([
          '[pi-auto-router] Model: test-chat/astra · Thinking effort: high',
        ]);
        expect(notify).not.toHaveBeenCalled();
        expect(
          sessionManager
            .buildSessionProjection()
            .messages.some(({ role }) => role === 'custom'),
        ).toBe(false);

        // On a directly selected model, the queued user turn reuses the fixed level.
        const sol = modelRuntime.getModel('test-chat', 'sol');
        if (!sol) throw new Error('Physical model was not registered');
        await session.setModel(sol);
        session.setThinkingLevel('low');
        await session.prompt('/thinking-auto off');
        await session.prompt('/thinking-auto on');
        trace.length = 0;
        queueFollowUp = () =>
          session.prompt('Queued follow-up', { streamingBehavior: 'followUp' });
        await session.prompt('Fixed model prompt');
        expect(followUpError).toBeUndefined();
        expect(trace).toEqual([
          ['decide', 'first', 'thinkingEffort'],
          ['chat', 'sol', 'medium'],
          ['chat', 'sol', 'medium'],
        ]);
        expect(session.thinkingLevel).toBe('low');
        expect(decisions().slice(-1)).toEqual([
          '[pi-auto-router] Thinking effort: medium',
        ]);
        await session.prompt('/thinking-auto off');
        trace.length = 0;
        await session.prompt('Manual effort prompt');
        expect(trace).toEqual([['chat', 'sol', 'low']]);

        // Losing the configured classifier must block virtual compaction, but
        // a directly selected chat model can still answer with manual effort.
        await session.prompt('/thinking-auto on');
        await session.setModel(router);
        modelRuntime.unregisterProvider('test-classifier');
        trace.length = 0;
        await expect(session.compact()).rejects.toThrow('classifier');
        expect(trace).toEqual([]);
        expect(
          sessionManager
            .getBranch()
            .filter((entry) => entry.type === 'compaction'),
        ).toHaveLength(1);
        await session.setModel(sol);
        notify.mockClear();
        await session.prompt('Classifier unavailable');
        await session.prompt('Classifier still unavailable');
        expect(trace).toEqual([
          ['chat', 'sol', 'low'],
          ['chat', 'sol', 'low'],
        ]);
        expect(notify.mock.calls).toEqual([
          [expect.stringContaining('classifier'), 'warning'],
          [expect.stringContaining('classifier'), 'warning'],
        ]);
      } finally {
        session.dispose();
        await modelRuntime.settleCredentialWrites();
      }
    } finally {
      if (originalDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = originalDir;
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
