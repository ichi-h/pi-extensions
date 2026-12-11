import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AssistantMessage,
  ClassifierContext,
  ClassifierOptions,
  ClassifierResult,
  ModelThinkingLevel,
  ThinkingLevelMap,
  Usage,
} from '@earendil-works/pi-ai';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ModelRouteRequest,
  RegisteredCommand,
  SessionManager,
  SessionShutdownEvent,
  SessionStartEvent,
} from '@earendil-works/pi-coding-agent';
import register from './index.ts';

const sol = { provider: 'openai', model: 'same-id' };
const astra = { provider: 'other-chat', model: 'same-id' };
const classifier = { provider: 'typesafe', model: 'custom/decision' };
const rules = {
  classifier,
  default: { ...sol, thinkingEffort: 'low' },
  models: [{ ...astra, rule: 'Use for difficult tasks.' }],
};

function choice(value: string) {
  return {
    type: 'choice' as const,
    choice: value,
    probabilities: { [value]: 1 },
    confidence: 1,
  };
}

type ProjectionMessages = ReturnType<
  SessionManager['buildSessionProjection']
>['messages'];

interface SetupOptions {
  config?: unknown;
  trusted?: boolean;
  respondToClassifier?: (
    context: ClassifierContext,
  ) => Partial<ClassifierResult>;
  astraCapabilities?: {
    reasoning: boolean;
    thinkingLevelMap?: ThinkingLevelMap;
  };
  missingProviders?: string[];
  unauthenticatedProviders?: string[];
  supportsClassification?: boolean;
  hasUI?: boolean;
  mode?: ExtensionContext['mode'];
}

let root: string;
let agentDir: string;
let originalDir: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'router-test-'));
  agentDir = join(root, 'agent');
  mkdirSync(agentDir);
  originalDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
});
afterEach(() => {
  if (originalDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalDir;
  rmSync(root, { recursive: true, force: true });
});

function setup({
  config = rules,
  trusted = true,
  respondToClassifier,
  astraCapabilities = {
    reasoning: true,
    thinkingLevelMap: { minimal: null, xhigh: 'xhigh' },
  },
  missingProviders = [],
  unauthenticatedProviders = [],
  supportsClassification = true,
  hasUI = true,
  mode = 'rpc',
}: SetupOptions = {}) {
  type Virtual = Parameters<ExtensionAPI['registerVirtualModel']>[0];
  let definition: Virtual | undefined;
  const model = { provider: 'router', id: 'auto', api: 'pi-virtual' };
  let command: RegisteredCommand['handler'] | undefined;
  let thinkingLevel: ModelThinkingLevel = 'medium';
  let messageEnd:
    | ((
        event: { message: { role: 'user'; content: string } },
        ctx: ExtensionContext,
      ) => Promise<void>)
    | undefined;
  let turnEnd: (() => void) | undefined;
  let settled: (() => void) | undefined;
  let start:
    | ((event: SessionStartEvent, ctx: ExtensionContext) => void)
    | undefined;
  let shutdown:
    | ((event: SessionShutdownEvent, ctx: ExtensionContext) => void)
    | undefined;
  const notify = mock((_message: string, _type: string) => {});
  const appendEntry = mock((_type: string, _data: string) => {});
  const setStatus = mock((_key: string, _text: string | undefined) => {});
  const calls: ({ context: ClassifierContext } & ClassifierOptions)[] = [];
  const lookups: string[][] = [];
  const session = {
    projection: [
      { role: 'user', content: 'Review this diff', timestamp: 0 },
    ] as ProjectionMessages,
    branch: [] as ReturnType<SessionManager['getBranch']>,
  };
  const find = (provider: string, id: string) => {
    if (missingProviders.includes(provider)) return undefined;
    if (provider === model.provider && id === model.id) return model;
    if (id !== sol.model || ![sol.provider, astra.provider].includes(provider))
      return undefined;
    const capabilities =
      provider === astra.provider ? astraCapabilities : { reasoning: true };
    return { provider, id, api: 'openai-responses', ...capabilities };
  };
  const cwd = mkdtempSync(join(root, 'project-'));
  mkdirSync(join(cwd, '.pi'));
  writeFileSync(
    join(cwd, '.pi', 'pi-auto-router.json'),
    JSON.stringify(config),
  );
  const pi = {
    on: (
      ...args:
        | ['session_start', NonNullable<typeof start>]
        | ['session_shutdown', NonNullable<typeof shutdown>]
        | ['message_end', NonNullable<typeof messageEnd>]
        | ['turn_end', NonNullable<typeof turnEnd>]
        | ['agent_settled', NonNullable<typeof settled>]
    ) => {
      if (args[0] === 'session_start') start = args[1];
      if (args[0] === 'session_shutdown') shutdown = args[1];
      if (args[0] === 'message_end') messageEnd = args[1];
      if (args[0] === 'turn_end') turnEnd = args[1];
      if (args[0] === 'agent_settled') settled = args[1];
    },
    getThinkingLevel: () => thinkingLevel,
    setThinkingLevel: (level: ModelThinkingLevel) => {
      thinkingLevel = level;
    },
    appendEntry,
    registerEntryRenderer: () => {},
    registerCommand: (
      name: string,
      options: Pick<RegisteredCommand, 'handler'>,
    ) => {
      if (name === 'thinking-auto') command = options.handler;
    },
    registerVirtualModel: (registered: Virtual) => {
      definition = registered;
    },
  };
  const ctx = {
    cwd,
    isProjectTrusted: () => trusted,
    hasUI,
    mode,
    ui: { notify, setStatus },
    model,
    isIdle: () => true,
    modelRegistry: {
      find,
      hasConfiguredAuth: ({ provider }: { provider: string }) =>
        !unauthenticatedProviders.includes(provider),
      findOfType: (type: string, provider: string, id: string) => {
        lookups.push([type, provider, id]);
        return provider === classifier.provider &&
          id === classifier.model &&
          !missingProviders.includes(provider)
          ? { provider, id }
          : undefined;
      },
      getProvider: () => (supportsClassification ? { classify: () => {} } : {}),
      getAvailableOfType: async (_type: string, provider: string) =>
        unauthenticatedProviders.includes(provider)
          ? []
          : [{ provider, id: classifier.model }],
      classify: async (
        _model: unknown,
        context: ClassifierContext,
        options: ClassifierOptions,
      ) => {
        calls.push({ context, ...options });
        return {
          stopReason: 'stop',
          answers: { model: choice('m1'), thinkingEffort: choice('high') },
          ...respondToClassifier?.(context),
        };
      },
    },
    sessionManager: {
      buildSessionProjection: () => ({ messages: session.projection }),
      getBranch: () => session.branch,
    },
  };
  register(pi as unknown as ExtensionAPI);
  if (
    !definition ||
    !command ||
    !start ||
    !shutdown ||
    !messageEnd ||
    !turnEnd ||
    !settled
  )
    throw new Error('extension not registered');
  const toggle = command;
  const startSession = start;
  const shutDownSession = shutdown;
  const deliver = messageEnd;
  const { route } = definition;
  return {
    cwd,
    calls,
    lookups,
    notify,
    decisions: () =>
      appendEntry.mock.calls
        .filter(([type]) => type === 'pi-auto-router:decision')
        .map(([, text]) => text),
    setStatus,
    start: (reason: SessionStartEvent['reason'] = 'startup') =>
      startSession(
        { type: 'session_start', reason },
        ctx as unknown as ExtensionContext,
      ),
    toggle: (args = '') =>
      toggle(args, ctx as unknown as ExtensionCommandContext),
    stopForReload: () =>
      shutDownSession(
        { type: 'session_shutdown', reason: 'reload' },
        ctx as unknown as ExtensionContext,
      ),
    session,
    deliverPhysical: async (content: string) => {
      const physicalContext = { ...ctx, model: find(sol.provider, sol.model) };
      await deliver(
        { message: { role: 'user', content } },
        physicalContext as unknown as ExtensionContext,
      );
      return thinkingLevel;
    },
    turnEnd,
    settled,
    manualLevel: () => thinkingLevel,
    find: (target: { provider: string; model: string }) =>
      find(target.provider, target.model) as ModelRouteRequest['model'],
    route: async (request: Partial<ModelRouteRequest> = {}) =>
      route(
        {
          reason: 'user',
          model: model as ModelRouteRequest['model'],
          thinkingLevel: 'medium',
          messages: [],
          ...request,
        },
        ctx as unknown as ExtensionContext,
      ),
  };
}

test('asks only about the model, uses the real user prompt, and passes through the manual effort', async () => {
  const signal = new AbortController().signal;
  const { calls, decisions, lookups, route, session } = setup({ mode: 'tui' });
  session.projection.push({
    role: 'custom',
    customType: 'extension',
    content: 'Not the real prompt',
    display: false,
    timestamp: 1,
  });
  const result = await route({
    signal,
    messages: [{ role: 'user', content: 'Not the real prompt', timestamp: 1 }],
  });
  expect(result.model.provider).toBe(astra.provider);
  expect(result.thinkingLevel).toBe('medium');
  expect(result.state).toBeUndefined();
  expect(decisions()).toEqual(['[pi-auto-router] Model: other-chat/same-id']);
  expect(lookups).toEqual([
    ['classifier', classifier.provider, classifier.model],
  ]);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.signal).toBe(signal);
  expect(calls[0]?.timeoutMs).toBe(10_000);
  expect(calls[0]?.context.state).toEqual({ prompt: 'Review this diff' });
  const questions = calls[0]?.context.questions;
  expect(Object.keys(questions ?? {})).toEqual(['model']);
  expect(questions?.model?.criteria).toEqual({
    m1: 'Use for difficult tasks.',
    no_match:
      'None of the candidate model rules clearly fits the task in the prompt.',
  });
  expect(questions?.model?.instructions).toContain(
    'Choose no_match if no candidate rule clearly fits.',
  );
});

test('uses the default without a warning when no candidate clearly fits a new input', async () => {
  const { route, calls, session, notify } = setup({
    config: { ...rules, modelAutoMode: 'always' },
    respondToClassifier: ({ state }) => ({
      answers:
        state.prompt === 'Translate this word'
          ? { model: choice('no_match'), thinkingEffort: choice('off') }
          : { model: choice('m1'), thinkingEffort: choice('high') },
    }),
  });
  expect((await route()).model.provider).toBe(astra.provider);
  session.projection.push({
    role: 'user',
    content: 'Translate this word',
    timestamp: 1,
  });
  const result = await route({
    state: { category: 'old-route', target: astra },
  });
  expect(result.model.provider).toBe(sol.provider);
  expect(result.thinkingLevel).toBe('medium');
  expect(result.state).toBeUndefined();
  expect(calls.map(({ context }) => context.state.prompt)).toEqual([
    'Review this diff',
    'Translate this word',
  ]);
  expect(notify).not.toHaveBeenCalled();
});

test('only asks about effort with one model and merges custom criteria per level', async () => {
  const { route, calls, notify, toggle, setStatus } = setup({
    config: {
      classifier,
      default: sol,
      thinkingEffort: { high: 'Inspect deep failures.' },
    },
    respondToClassifier: () => ({
      answers: { thinkingEffort: choice('high') },
    }),
  });
  expect((await route()).thinkingLevel).toBe('medium');
  expect(calls).toHaveLength(0);
  await toggle('on');
  const result = await route();
  expect(result.model.provider).toBe(sol.provider);
  expect(result.thinkingLevel).toBe('high');
  expect(notify.mock.calls).toEqual([
    [
      expect.stringContaining(
        'thinking-auto is on. Thinking effort will be selected once',
      ),
      'info',
    ],
    [expect.stringContaining('Thinking effort fixed at high.'), 'info'],
  ]);
  expect(setStatus).not.toHaveBeenCalled();
  expect((await route()).thinkingLevel).toBe('high');
  expect(calls).toHaveLength(1);
  const questions = calls[0]?.context.questions;
  expect(Object.keys(questions ?? {})).toEqual(['thinkingEffort']);
  expect(questions?.thinkingEffort?.criteria).toMatchObject({
    high: 'Inspect deep failures.',
    minimal: 'Very light reasoning: a direct answer or one obvious inference.',
  });
  await toggle();
  expect((await route()).thinkingLevel).toBe('medium');
  expect(calls).toHaveLength(1);
});

test.each([
  ['once', 'once', sol.provider, 'high', ['model', 'thinkingEffort']],
  [
    'once',
    'always',
    sol.provider,
    'low',
    ['model', 'thinkingEffort', 'thinkingEffort'],
  ],
  [
    'always',
    'once',
    astra.provider,
    'high',
    ['model', 'thinkingEffort', 'model'],
  ],
  [
    'always',
    'always',
    astra.provider,
    'low',
    ['model', 'thinkingEffort', 'model', 'thinkingEffort'],
  ],
] as const)(
  'routes independently with modelAutoMode=%s and thinkingAutoMode=%s',
  async (modelAutoMode, thinkingAutoMode, provider, thinkingLevel, questions) => {
    const { calls, decisions, route, session, start } = setup({
      mode: 'tui',
      config: { ...rules, modelAutoMode, thinkingAuto: true, thinkingAutoMode },
      respondToClassifier: (context) => {
        const second = context.state.prompt === 'Second prompt';
        return {
          answers: {
            model: choice(second ? 'm1' : 'no_match'),
            thinkingEffort: choice(second ? 'low' : 'high'),
          },
        };
      },
    });
    start();
    expect(await route()).toMatchObject({
      model: { provider: sol.provider },
      thinkingLevel: 'high',
    });
    session.projection = [
      { role: 'user', content: 'Second prompt', timestamp: 1 },
    ];
    expect(await route()).toMatchObject({ model: { provider }, thinkingLevel });
    const firstDecision =
      '[pi-auto-router] Model: openai/same-id · Thinking effort: high';
    const secondDecision = [
      ...(modelAutoMode === 'always' ? ['Model: other-chat/same-id'] : []),
      ...(thinkingAutoMode === 'always' ? ['Thinking effort: low'] : []),
    ].join(' · ');
    expect(decisions()).toEqual([
      firstDecision,
      ...(secondDecision ? [`[pi-auto-router] ${secondDecision}`] : []),
    ]);
    expect(
      calls.flatMap(({ context }) => Object.keys(context.questions)),
    ).toEqual([...questions]);

    start('reload');
    expect(await route()).toMatchObject({
      model: { provider: astra.provider },
      thinkingLevel: 'low',
    });
  },
);

test('reuses fixed choices without a classifier and clears fixed effort when disabled', async () => {
  const missingProviders: string[] = [];
  let level = 'high';
  const { calls, route, start, toggle } = setup({
    config: { ...rules, modelAutoMode: 'once', thinkingAutoMode: 'once' },
    missingProviders,
    respondToClassifier: () => ({
      answers: { model: choice('m1'), thinkingEffort: choice(level) },
    }),
  });
  start();
  await toggle('on');
  expect((await route()).thinkingLevel).toBe('high');
  missingProviders.push(classifier.provider);
  expect(await route()).toMatchObject({
    model: { provider: astra.provider },
    thinkingLevel: 'high',
  });
  await toggle('off');
  expect((await route()).thinkingLevel).toBe('medium');
  expect(calls).toHaveLength(2);

  missingProviders.length = 0;
  level = 'low';
  await toggle('on');
  expect((await route()).thinkingLevel).toBe('low');
  expect(calls).toHaveLength(3);
});

test.each([
  ['once', 'high', 1],
  ['always', 'low', 2],
] as const)(
  'applies thinkingAutoMode=%s on a directly selected model',
  async (thinkingAutoMode, secondLevel, decisions) => {
    const {
      calls,
      decisions: shownDecisions,
      deliverPhysical,
      manualLevel,
      settled,
      start,
      toggle,
      turnEnd,
    } = setup({
      mode: 'tui',
      config: { classifier, thinkingAuto: true, thinkingAutoMode },
      respondToClassifier: (context) => ({
        answers: {
          thinkingEffort: choice(
            context.state.prompt === 'First prompt' ? 'high' : 'low',
          ),
        },
      }),
    });
    start();
    expect(await deliverPhysical('First prompt')).toBe('high');
    expect(await deliverPhysical('Another message in the same batch')).toBe(
      'high',
    );
    turnEnd();
    expect(await deliverPhysical('Queued follow-up')).toBe(secondLevel);
    settled();
    expect(manualLevel()).toBe('medium');
    expect(calls).toHaveLength(decisions);
    await toggle('off');
    expect(await deliverPhysical('Manual prompt')).toBe('medium');
    expect(calls).toHaveLength(decisions);
    expect(shownDecisions()).toEqual([
      '[pi-auto-router] Thinking effort: high',
      ...(thinkingAutoMode === 'always'
        ? ['[pi-auto-router] Thinking effort: low']
        : []),
    ]);
  },
);

test('warns for invalid modes and uses the defaults', async () => {
  const { calls, notify, route, start } = setup({
    config: {
      ...rules,
      modelAutoMode: 'invalid',
      thinkingAuto: true,
      thinkingAutoMode: 'next',
    },
  });
  start();
  expect((await route()).thinkingLevel).toBe('high');
  expect((await route()).thinkingLevel).toBe('high');
  expect(
    calls.flatMap(({ context }) => Object.keys(context.questions)),
  ).toEqual(['model', 'thinkingEffort']);
  expect(notify.mock.calls).toContainEqual([
    expect.stringContaining('thinkingAutoMode'),
    'warning',
  ]);
  expect(notify.mock.calls).toContainEqual([
    expect.stringContaining('modelAutoMode'),
    'warning',
  ]);
});

test('uses once for both decisions by default and selects again after reload or a new session', async () => {
  const { route, calls, notify, start, toggle, setStatus } = setup({
    config: { ...rules, thinkingAuto: true },
  });
  start();
  expect(calls).toHaveLength(0);
  expect(notify).toHaveBeenCalledWith(
    expect.stringContaining(
      'thinking-auto is on (pi-auto-router.json). Thinking effort will be selected once and reused for later user requests.',
    ),
    'info',
  );
  await route({ reason: 'direct' });
  expect((await route()).thinkingLevel).toBe('high');
  expect((await route()).thinkingLevel).toBe('high');
  start('reload');
  expect((await route()).thinkingLevel).toBe('high');
  start('new');
  expect((await route()).thinkingLevel).toBe('high');
  await toggle('on');
  expect((await route()).thinkingLevel).toBe('high');
  expect(
    calls.flatMap(({ context }) => Object.keys(context.questions)),
  ).toEqual([
    'model',
    'thinkingEffort',
    'model',
    'thinkingEffort',
    'model',
    'thinkingEffort',
  ]);
  expect(setStatus).not.toHaveBeenCalled();
});

test.each([undefined, false, 'on'])(
  'starts off with thinkingAuto set to %j',
  async (thinkingAuto) => {
    const { route, notify, start } = setup({
      config: { ...rules, thinkingAuto },
    });
    start();
    expect((await route()).thinkingLevel).toBe('medium');
    if (thinkingAuto === 'on') {
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining('thinkingAuto must be a boolean'),
        'warning',
      );
    } else expect(notify).not.toHaveBeenCalled();
  },
);

test('reports disarming for reload only when still armed', async () => {
  const { route, start, stopForReload, toggle, notify } = setup();
  await toggle('on');
  stopForReload();
  start('reload');
  expect((await route()).thinkingLevel).toBe('medium');
  stopForReload();
  expect(notify).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenLastCalledWith(
    '[pi-auto-router] thinking-auto is off after reload.',
    'info',
  );
});

test('notifies only on manual state transitions', async () => {
  const { route, notify, toggle } = setup();
  await toggle('off');
  await toggle('on');
  await toggle('on');
  await toggle('off');
  await toggle('off');
  expect((await route()).thinkingLevel).toBe('medium');
  expect(notify.mock.calls).toEqual([
    [expect.stringContaining('thinking-auto is on.'), 'info'],
    ['[pi-auto-router] thinking-auto is off.', 'info'],
  ]);
});

test('keeps automatic effort armed if its classifier request is cancelled', async () => {
  const controller = new AbortController();
  const reason = new Error('User cancelled');
  const { route, toggle, notify } = setup({
    respondToClassifier: ({ questions }) => {
      if (questions.thinkingEffort) controller.abort(reason);
      return {};
    },
  });
  await toggle('on');
  await expect(route({ signal: controller.signal })).rejects.toBe(reason);
  expect(notify).toHaveBeenCalledTimes(1);
  expect((await route()).thinkingLevel).toBe('high');
  expect((await route()).thinkingLevel).toBe('high');
});

test.each(['model', 'thinkingEffort'] as const)(
  'keeps the successful decision when %s fails',
  async (failure) => {
    const { route, calls, notify, toggle } = setup({
      respondToClassifier: ({ questions }) => {
        const question = questions.model ? 'model' : 'thinkingEffort';
        return {
          answers: {
            [question]: choice(
              question === failure
                ? 'unknown'
                : question === 'model'
                  ? 'm1'
                  : 'high',
            ),
          },
        };
      },
    });
    await toggle('on');
    const result = await route();
    expect(result.model.provider).toBe(
      failure === 'model' ? sol.provider : astra.provider,
    );
    expect(result.thinkingLevel).toBe(
      failure === 'thinkingEffort' ? 'low' : 'high',
    );
    expect(calls.map(({ context }) => Object.keys(context.questions))).toEqual([
      ['model'],
      ['thinkingEffort'],
    ]);
    if (failure === 'thinkingEffort') {
      const supported = calls[1]?.context.questions.thinkingEffort?.criteria;
      expect(supported).toHaveProperty('xhigh');
      expect(supported).not.toHaveProperty('max');
      expect(supported).not.toHaveProperty('minimal');
    }
    expect(
      notify.mock.calls.filter(([, type]) => type === 'warning'),
    ).toHaveLength(1);
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining(
        `Thinking effort fixed at ${result.thinkingLevel}.`,
      ),
      'info',
    );
    expect((await route()).thinkingLevel).toBe(result.thinkingLevel);
  },
);

test('invalid effort settings do not block model routing', async () => {
  const { calls, notify, route, toggle } = setup({
    config: {
      ...rules,
      modelAutoMode: 'always',
      thinkingEffort: { extreme: 'unknown' },
    },
  });
  const manual = await route();
  expect(notify).not.toHaveBeenCalled();
  await toggle('on');
  expect(await route()).toEqual({ ...manual, thinkingLevel: 'low' });
  expect(manual.model.provider).toBe(astra.provider);
  expect(calls).toHaveLength(2);
  expect(notify).toHaveBeenCalledWith(
    expect.stringContaining('thinkingEffort.extreme'),
    'warning',
  );
});

test.each([
  undefined,
  null,
  {},
  { model: classifier.model },
  { ...classifier, model: '' },
  { ...classifier, provider: ' ' },
])('rejects missing or malformed classifier settings (%j)', async (config) => {
  const { route, calls, lookups, notify, toggle, setStatus } = setup({
    config: { default: sol, classifier: config },
  });
  await expect(route()).rejects.toThrow('classifier');
  await toggle('on');
  expect(notify).toHaveBeenCalledWith(
    expect.stringContaining('classifier'),
    'warning',
  );
  expect(setStatus).not.toHaveBeenCalled();
  expect(lookups).toHaveLength(0);
  expect(calls).toHaveLength(0);
});

test('does not bypass classifier validation for image-only prompts or when reusing a recorded route', async () => {
  const { route, calls, session, find } = setup({
    config: { ...rules, classifier: undefined },
  });
  session.projection = [
    {
      role: 'user',
      content: [{ type: 'image', mimeType: 'image/png', data: '' }],
      timestamp: 0,
    },
  ];
  session.branch = [
    {
      id: 'older',
      parentId: null,
      timestamp: '2026-01-01T00:00:00.000Z',
      type: 'message',
      message: response(sol, 'medium'),
    },
  ];
  const previous = { model: find(sol), thinkingLevel: 'medium' as const };
  const failed = { ...previous, message: response(sol, 'medium', 'error') };
  for (const reason of ['user', 'direct', 'continuation', 'retry'] as const) {
    await expect(route({ reason, previous, failed })).rejects.toThrow(
      'classifier',
    );
  }
  expect(calls).toHaveLength(0);
});

test.each([
  [
    { config: { ...rules, classifier: { ...classifier, model: 'unknown' } } },
    'is not a classifier',
  ],
  [{ config: { ...rules, classifier: sol } }, 'is not a classifier'],
  [{ missingProviders: [classifier.provider] }, 'is not a classifier'],
  [{ supportsClassification: false }, 'does not support classification'],
  [
    { unauthenticatedProviders: [classifier.provider] },
    'not available with the configured credentials',
  ],
] satisfies [SetupOptions, string][])(
  'rejects a configured but unavailable classifier (%s)',
  async (options, reason) => {
    const { route, calls, toggle, notify, setStatus } = setup(options);
    await expect(route()).rejects.toThrow(reason);
    await toggle('on');
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining(reason),
      'warning',
    );
    expect(setStatus).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  },
);

test('clamps manual effort with Pi rules when a candidate clearly fits', async () => {
  const { route, notify } = setup();
  const result = await route({ thinkingLevel: 'max' });
  expect(result.model.provider).toBe(astra.provider);
  expect(result.thinkingLevel).toBe('xhigh');
  expect(notify).not.toHaveBeenCalled();
});

test('uses off for non-reasoning models without requesting auto effort', async () => {
  const { route, calls, notify, toggle } = setup({
    astraCapabilities: { reasoning: false },
  });
  await toggle('on');
  expect((await route()).thinkingLevel).toBe('off');
  expect(calls).toHaveLength(1);
  expect(notify).toHaveBeenLastCalledWith(
    expect.stringContaining('Thinking effort fixed at off.'),
    'info',
  );
});

test.each([
  [
    { stopReason: 'error', errorMessage: 'Provider HTTP 401: secret body' },
    'HTTP 401',
  ],
  [
    {
      stopReason: 'error',
      errorMessage: 'System One API error (500): secret body',
    },
    'HTTP 500',
  ],
  [{ stopReason: 'error', errorMessage: 'Request timed out' }, 'timeout'],
  [{ stopReason: 'aborted' }, 'aborted'],
  [{ answers: { thinkingEffort: choice('high') } }, 'model'],
  [
    { answers: { model: choice('unknown'), thinkingEffort: choice('high') } },
    'model',
  ],
  [
    {
      answers: {
        model: { type: 'bool', probability: 0.5 },
        thinkingEffort: choice('high'),
      },
    },
    'model',
  ],
] satisfies [Partial<ClassifierResult>, string][])(
  'uses the default model and keeps manual effort after a failed model decision (%j)',
  async (result, reason) => {
    const { route, calls, notify } = setup({
      respondToClassifier: () => result,
    });
    const actual = await route();
    expect(actual.model.provider).toBe(sol.provider);
    expect(actual.thinkingLevel).toBe('medium');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining(reason),
      'warning',
    );
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining('using default openai/same-id'),
      'warning',
    );
    expect(notify).not.toHaveBeenCalledWith(
      expect.stringContaining('secret body'),
      'warning',
    );
    expect(calls).toHaveLength(1);
  },
);

test('falls back on thrown transport failures and reports warnings on stderr in headless mode', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const { route, notify } = setup({
      hasUI: false,
      respondToClassifier: () => {
        throw new Error('timeout');
      },
    });
    expect((await route()).thinkingLevel).toBe('medium');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('timeout'));
    expect(notify).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});

test.each([
  [{ missingProviders: [astra.provider] }, 'which is missing'],
  [
    { unauthenticatedProviders: [astra.provider] },
    'has no configured credentials',
  ],
] satisfies [SetupOptions, string][])(
  'uses default when the chosen physical model cannot be used (%s)',
  async (options, reason) => {
    const { route, calls, notify } = setup(options);
    expect((await route()).model.provider).toBe(sol.provider);
    expect(calls).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining(reason),
      'warning',
    );
  },
);

test('does not send image-only prompts to the classifier or reuse earlier user text', async () => {
  const { route, calls, session, notify } = setup();
  session.projection.push({
    role: 'user',
    content: [{ type: 'image', mimeType: 'image/png', data: '' }],
    timestamp: 1,
  });
  expect((await route()).thinkingLevel).toBe('medium');
  expect(calls).toHaveLength(0);
  expect(notify).toHaveBeenCalledWith(
    expect.stringContaining('No user prompt text'),
    'warning',
  );
});

test('bounds the amount of user text sent in the decision request', async () => {
  const { route, calls, session } = setup();
  session.projection = [
    {
      role: 'user',
      content: [{ type: 'text', text: 'a'.repeat(17_000) }],
      timestamp: 0,
    },
  ];
  await route();
  expect(calls[0]?.context.state.prompt).toBe('a'.repeat(16_000));
});

test.each(['before', 'returns', 'throws'] as const)(
  'propagates user cancellation (%s) without default, warnings, or decision notices',
  async (path) => {
    const controller = new AbortController();
    const reason = new Error('User cancelled');
    if (path === 'before') controller.abort(reason);
    const { route, calls, decisions, notify } = setup({
      mode: 'tui',
      respondToClassifier: () => {
        controller.abort(reason);
        if (path === 'throws') throw new Error('Provider error');
        return { stopReason: 'aborted' };
      },
    });
    await expect(route({ signal: controller.signal })).rejects.toBe(reason);
    expect(calls).toHaveLength(path === 'before' ? 0 : 1);
    expect(notify).not.toHaveBeenCalled();
    expect(decisions()).toEqual([]);
  },
);

test.each([
  [{ ...rules, default: undefined }, 'default'],
  [
    { ...rules, default: { ...rules.default, rule: 'Use for ordinary work.' } },
    'default.rule is no longer supported; remove it',
  ],
  [{ ...rules, models: null }, 'models'],
  [{ ...rules, models: [{ ...astra, rule: ' ' }] }, 'models[0].rule'],
  [
    { ...rules, models: [{ ...sol, rule: 'same' }] },
    'models[0] must be a unique',
  ],
  [
    { ...rules, models: [rules.models[0], rules.models[0]] },
    'models[1] must be a unique',
  ],
  [{ ...rules, categories: {} }, 'migrate to models'],
  [{ ...rules, fallback: rules.default }, 'migrate to default'],
  [
    {
      ...rules,
      default: { provider: 'router', model: 'auto', thinkingEffort: 'off' },
    },
    'is not a physical chat model',
  ],
] as const)(
  'rejects invalid settings before calling the classifier (%s)',
  async (config, reason) => {
    const { route, calls } = setup({ config });
    await expect(route()).rejects.toThrow(reason);
    expect(calls).toHaveLength(0);
  },
);

test('passes the previous physical pair through a tool continuation and the failed pair through a retry', async () => {
  const { route, calls, notify, find } = setup();
  const previous = { model: find(sol), thinkingLevel: 'minimal' as const };
  const failed = {
    model: find(astra),
    thinkingLevel: 'xhigh' as const,
    message: response(astra, 'xhigh', 'error'),
  };
  expect(await route({ reason: 'continuation', previous })).toEqual(previous);
  expect(await route({ reason: 'retry', previous, failed })).toEqual({
    model: failed.model,
    thinkingLevel: 'xhigh',
  });
  expect(calls).toHaveLength(0);
  expect(notify).not.toHaveBeenCalled();
});

test('falls back on a retry without a failed pair rather than reusing the previous turn', async () => {
  const { route, calls, notify, find } = setup();
  const decision = await route({
    reason: 'retry',
    previous: { model: find(astra), thinkingLevel: 'xhigh' },
  });
  expect(decision.model.provider).toBe(sol.provider);
  expect(decision.thinkingLevel).toBe('medium');
  expect(notify).toHaveBeenCalledWith(
    expect.stringContaining('No physical route was recorded'),
    'warning',
  );
  expect(calls).toHaveLength(0);
});

function response(
  ref: typeof sol,
  thinkingLevel?: ModelThinkingLevel,
  stopReason: AssistantMessage['stopReason'] = 'stop',
): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    timestamp: 1,
    api: ref.provider === 'router' ? 'pi-virtual' : 'openai-responses',
    provider: ref.provider,
    model: ref.model,
    stopReason,
    ...(thinkingLevel !== undefined && { thinkingLevel }),
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    } satisfies Usage,
  };
}

test('direct calls use the last successful physical response even when it is hidden by compaction', async () => {
  const { route, calls, notify, session } = setup();
  const entries = [
    response(sol, 'medium'),
    response(astra, 'xhigh', 'aborted'),
    response(astra, 'high', 'error'),
    response({ provider: 'router', model: 'auto' }, 'off'),
  ];
  session.branch = entries.map((message, i) => ({
    id: `entry${i}`,
    parentId: i > 0 ? `entry${i - 1}` : null,
    timestamp: '2026-01-01T00:00:00.000Z',
    type: 'message',
    message,
  }));
  const next = await route();
  const summary = await route({ reason: 'direct', messages: [] });
  expect(next.model.provider).toBe(astra.provider);
  expect(next.thinkingLevel).toBe('medium');
  expect(summary.model.provider).toBe(sol.provider);
  expect(summary.thinkingLevel).toBe('medium');
  expect(notify).not.toHaveBeenCalled();
  expect(calls).toHaveLength(1);
});

test('direct calls and continuations with no previous response use default without warnings', async () => {
  const { route, calls, notify } = setup();
  for (const reason of ['direct', 'continuation'] as const) {
    const result = await route({ reason });
    expect(result.model.provider).toBe(sol.provider);
    expect(result.thinkingLevel).toBe('medium');
  }
  expect(notify).not.toHaveBeenCalled();
  expect(calls).toHaveLength(0);
});

test('direct calls warn and fall back when recorded effort or model is unavailable', async () => {
  for (const [message, missingProviders] of [
    [response(astra), []],
    [response(astra, 'xhigh'), [astra.provider]],
  ] as const) {
    const { route, session, calls, notify } = setup({
      missingProviders: [...missingProviders],
    });
    session.branch = [
      {
        id: 'older',
        parentId: null,
        timestamp: '2026-01-01T00:00:00.000Z',
        type: 'message',
        message,
      },
    ];
    const result = await route({ reason: 'direct' });
    expect(result.model.provider).toBe(sol.provider);
    expect(result.thinkingLevel).toBe('medium');
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining('Could not reuse the recorded model and effort'),
      'warning',
    );
    expect(calls).toHaveLength(0);
  }
});

test('rejects default without configured credentials before calling the classifier', async () => {
  const { route, calls } = setup({ unauthenticatedProviders: [sol.provider] });
  await expect(route()).rejects.toThrow(
    'default: openai/same-id has no configured credentials',
  );
  expect(calls).toHaveLength(0);
});

test('merges trusted project objects and replaces arrays', async () => {
  writeFileSync(join(agentDir, 'pi-auto-router.json'), JSON.stringify(rules));
  const { route } = setup({
    config: { default: { provider: astra.provider }, models: [] },
  });
  const result = await route();
  expect(result.model.provider).toBe(astra.provider);
});

test('ignores untrusted project files and legacy Pi settings', async () => {
  writeFileSync(
    join(agentDir, 'settings.json'),
    JSON.stringify({ autoRouter: rules }),
  );
  const { route, start } = setup({ trusted: false });
  await expect(route()).rejects.toThrow('default');
  writeFileSync(
    join(agentDir, 'pi-auto-router.json'),
    JSON.stringify({ ...rules, models: [] }),
  );
  start('reload');
  expect((await route()).model.provider).toBe(sol.provider);
});

test('warns about malformed project JSON and uses user settings', async () => {
  writeFileSync(
    join(agentDir, 'pi-auto-router.json'),
    JSON.stringify({ ...rules, models: [] }),
  );
  const { cwd, notify, route } = setup();
  const file = join(cwd, '.pi', 'pi-auto-router.json');
  writeFileSync(file, '{');
  expect((await route()).model.provider).toBe(sol.provider);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining(file), 'warning');
});
