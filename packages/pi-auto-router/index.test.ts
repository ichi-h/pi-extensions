import { expect, mock, spyOn, test } from 'bun:test';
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
  ExtensionContext,
  ModelRouteRequest,
  SessionManager,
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
  respondToClassifier?: (
    context: ClassifierContext,
  ) => Partial<ClassifierResult>;
  astraCapabilities?: {
    reasoning: boolean;
    thinkingLevelMap?: ThinkingLevelMap;
  };
  missingProviders?: string[];
  unauthenticatedProviders?: string[];
  hasUI?: boolean;
}

function setup({
  config = rules,
  respondToClassifier,
  astraCapabilities = {
    reasoning: true,
    thinkingLevelMap: { minimal: null, xhigh: 'xhigh' },
  },
  missingProviders = [],
  unauthenticatedProviders = [],
  hasUI = true,
}: SetupOptions = {}) {
  type Virtual = Parameters<ExtensionAPI['registerVirtualModel']>[0];
  let definition: Virtual | undefined;
  const model = { provider: 'router', id: 'auto', api: 'pi-virtual' };
  const notify = mock((_message: string, _type: string) => {});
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
  const pi = {
    getSettings: () => ({ autoRouter: config }),
    registerVirtualModel: (registered: Virtual) => {
      definition = registered;
    },
  };
  const ctx = {
    hasUI,
    ui: { notify },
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
  if (!definition) throw new Error('virtual model not registered');
  const { route } = definition;
  return {
    calls,
    lookups,
    notify,
    session,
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

test('asks two independent questions in one call using the real user prompt and all effort levels', async () => {
  const signal = new AbortController().signal;
  const { calls, lookups, route, session } = setup();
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
  expect(result.thinkingLevel).toBe('high');
  expect(result.state).toBeUndefined();
  expect(lookups).toEqual([
    ['classifier', classifier.provider, classifier.model],
  ]);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.signal).toBe(signal);
  expect(calls[0]?.timeoutMs).toBe(10_000);
  expect(calls[0]?.context.state).toEqual({ prompt: 'Review this diff' });
  const questions = calls[0]?.context.questions;
  expect(Object.keys(questions ?? {})).toEqual(['model', 'thinkingEffort']);
  expect(questions?.model?.criteria).toEqual({
    m0: 'Choose this model unless another candidate is clearly better suited to the prompt.',
    m1: 'Use for difficult tasks.',
  });
  expect(Object.keys(questions?.thinkingEffort?.criteria ?? {})).toEqual([
    'off',
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
  ]);
});

test('asks again for a new user input and uses the decided effort when default wins', async () => {
  const { route, calls, session, notify } = setup({
    respondToClassifier: ({ state }) => ({
      answers:
        state.prompt === 'Translate this word'
          ? { model: choice('m0'), thinkingEffort: choice('off') }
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
  expect(result.thinkingLevel).toBe('off');
  expect(result.state).toBeUndefined();
  expect(calls.map(({ context }) => context.state.prompt)).toEqual([
    'Review this diff',
    'Translate this word',
  ]);
  expect(notify).not.toHaveBeenCalled();
});

test('only asks about effort with one model and merges custom criteria per level', async () => {
  const { route, calls, notify } = setup({
    config: {
      classifier,
      default: rules.default,
      thinkingEffort: { high: 'Inspect deep failures.' },
    },
    respondToClassifier: () => ({
      answers: { thinkingEffort: choice('high') },
    }),
  });
  const result = await route();
  expect(result.model.provider).toBe(sol.provider);
  expect(result.thinkingLevel).toBe('high');
  const questions = calls[0]?.context.questions;
  expect(Object.keys(questions ?? {})).toEqual(['thinkingEffort']);
  expect(questions?.thinkingEffort?.criteria).toMatchObject({
    high: 'Inspect deep failures.',
    minimal: 'Very light reasoning: a direct answer or one obvious inference.',
  });
  expect(notify).not.toHaveBeenCalled();
});

test('honors a configured default rule and clamps a valid decided level with Pi rules', async () => {
  const { route, calls, notify } = setup({
    config: {
      ...rules,
      default: { ...rules.default, rule: 'Use for ordinary work.' },
    },
    respondToClassifier: () => ({
      answers: { model: choice('m1'), thinkingEffort: choice('max') },
    }),
  });
  expect((await route()).thinkingLevel).toBe('xhigh');
  expect(calls[0]?.context.questions.model?.criteria).toMatchObject({
    m0: 'Use for ordinary work.',
  });
  expect(notify).not.toHaveBeenCalled();
});

test('clamps to off for non-reasoning models without asking again', async () => {
  const { route, calls, notify } = setup({
    astraCapabilities: { reasoning: false },
  });
  expect((await route()).thinkingLevel).toBe('off');
  expect(calls).toHaveLength(1);
  expect(notify).not.toHaveBeenCalled();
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
  [{ answers: { model: choice('m1') } }, 'thinkingEffort'],
  [{ answers: { thinkingEffort: choice('high') } }, 'model'],
  [
    { answers: { model: choice('unknown'), thinkingEffort: choice('high') } },
    'model',
  ],
  [
    { answers: { model: choice('m1'), thinkingEffort: choice('unknown') } },
    'thinkingEffort',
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
  'uses the whole default pair after a failed decision (%j)',
  async (result, reason) => {
    const { route, calls, notify } = setup({
      respondToClassifier: () => result,
    });
    const actual = await route();
    expect(actual.model.provider).toBe(sol.provider);
    expect(actual.thinkingLevel).toBe('low');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining(reason),
      'warning',
    );
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining('using default openai/same-id (low)'),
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
    expect((await route()).thinkingLevel).toBe('low');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('timeout'));
    expect(notify).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});

test('uses default when the classifier or chosen physical model cannot be used', async () => {
  for (const [options, reason, count] of [
    [{ missingProviders: [classifier.provider] }, 'was not found', 0],
    [{ missingProviders: [astra.provider] }, 'which is missing', 1],
    [
      { unauthenticatedProviders: [astra.provider] },
      'has no configured credentials',
      1,
    ],
  ] as const) {
    const { route, calls, notify } = setup({
      ...options,
      missingProviders:
        'missingProviders' in options ? [...options.missingProviders] : [],
      unauthenticatedProviders:
        'unauthenticatedProviders' in options
          ? [...options.unauthenticatedProviders]
          : [],
    });
    expect((await route()).model.provider).toBe(sol.provider);
    expect(calls).toHaveLength(count);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining(reason),
      'warning',
    );
  }
});

test('does not send image-only prompts to the classifier or reuse earlier user text', async () => {
  const { route, calls, session, notify } = setup();
  session.projection.push({
    role: 'user',
    content: [{ type: 'image', mimeType: 'image/png', data: '' }],
    timestamp: 1,
  });
  expect((await route()).thinkingLevel).toBe('low');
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
  'propagates user cancellation (%s) without default or warnings',
  async (path) => {
    const controller = new AbortController();
    const reason = new Error('User cancelled');
    if (path === 'before') controller.abort(reason);
    const { route, calls, notify } = setup({
      respondToClassifier: () => {
        controller.abort(reason);
        if (path === 'throws') throw new Error('Provider error');
        return { stopReason: 'aborted' };
      },
    });
    await expect(route({ signal: controller.signal })).rejects.toBe(reason);
    expect(calls).toHaveLength(path === 'before' ? 0 : 1);
    expect(notify).not.toHaveBeenCalled();
  },
);

test.each([
  [{ ...rules, classifier: undefined }, 'autoRouter.classifier'],
  [
    { ...rules, classifier: { model: classifier.model } },
    'autoRouter.classifier',
  ],
  [{ ...rules, default: undefined }, 'autoRouter.default'],
  [{ ...rules, default: { ...sol } }, 'autoRouter.default.thinkingEffort'],
  [
    { ...rules, default: { ...sol, thinkingEffort: 'auto' } },
    'autoRouter.default.thinkingEffort',
  ],
  [
    { ...rules, default: { ...sol, thinkingEffort: ' ' } },
    'autoRouter.default.thinkingEffort',
  ],
  [
    { ...rules, default: { ...sol, thinkingEffort: 'max' } },
    'does not support max',
  ],
  [
    { ...rules, default: { ...rules.default, rule: '' } },
    'autoRouter.default.rule',
  ],
  [{ ...rules, models: null }, 'autoRouter.models'],
  [
    { ...rules, models: [{ ...astra, rule: ' ' }] },
    'autoRouter.models[0].rule',
  ],
  [
    { ...rules, models: [{ ...sol, rule: 'same' }] },
    'autoRouter.models[0] must be a unique',
  ],
  [
    { ...rules, models: [rules.models[0], rules.models[0]] },
    'autoRouter.models[1] must be a unique',
  ],
  [{ ...rules, thinkingEffort: [] }, 'autoRouter.thinkingEffort'],
  [
    { ...rules, thinkingEffort: { extreme: 'unknown' } },
    'autoRouter.thinkingEffort.extreme',
  ],
  [{ ...rules, thinkingEffort: { off: '' } }, 'autoRouter.thinkingEffort.off'],
  [{ ...rules, categories: {} }, 'migrate to autoRouter.models'],
  [{ ...rules, fallback: rules.default }, 'migrate to autoRouter.default'],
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
  expect(decision.thinkingLevel).toBe('low');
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
  expect(next.thinkingLevel).toBe('high');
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
    expect(result.thinkingLevel).toBe('low');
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
    expect(result.thinkingLevel).toBe('low');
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
    'autoRouter.default: openai/same-id has no configured credentials',
  );
  expect(calls).toHaveLength(0);
});
