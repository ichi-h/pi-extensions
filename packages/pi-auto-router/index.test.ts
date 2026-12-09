import { expect, test } from 'bun:test';
import type {
  ClassifierContext,
  ClassifierOptions,
  ClassifierResult,
  ThinkingLevelMap,
} from '@earendil-works/pi-ai';
import type {
  ExtensionAPI,
  ExtensionContext,
  ModelRouteRequest,
} from '@earendil-works/pi-coding-agent';
import register from './index.ts';

const fallback = { provider: 'anthropic', model: 'same-id' };
const review = { provider: 'custom-chat', model: 'same-id' };
const classifier = { provider: 'typesafe', model: 'custom/decision' };
const rules = {
  default: { ...fallback, thinkingEffort: 'low' },
  classifier,
  categories: { review },
};

function choice(value: string) {
  return {
    type: 'choice' as const,
    choice: value,
    probabilities: { [value]: 1 },
    confidence: 1,
  };
}

interface SetupOptions {
  config?: unknown;
  classify?: (context: ClassifierContext) => Partial<ClassifierResult>;
  reviewCapabilities?: {
    reasoning: boolean;
    thinkingLevelMap?: ThinkingLevelMap;
  };
}

function setup({
  config = rules,
  classify,
  reviewCapabilities = {
    reasoning: true,
    thinkingLevelMap: { minimal: null, xhigh: 'xhigh' },
  },
}: SetupOptions = {}) {
  const trace: string[][] = [];
  const calls: { context: ClassifierContext; signal?: AbortSignal }[] = [];
  type Virtual = Parameters<ExtensionAPI['registerVirtualModel']>[0];
  let definition: Virtual | undefined;
  const pi = {
    getSettings: () => ({ autoRouter: config }),
    registerVirtualModel: (model: Virtual) => {
      definition = model;
    },
  };
  const model = { provider: 'router', id: 'auto', api: 'pi-virtual' };
  const ctx = {
    modelRegistry: {
      find: (provider: string, id: string) => {
        trace.push(['chat', provider, id]);
        if (provider === model.provider && id === model.id) return model;
        if (id !== 'same-id') return undefined;
        const capabilities =
          provider === review.provider
            ? reviewCapabilities
            : { reasoning: true };
        return { provider, id, ...capabilities };
      },
      findOfType: (type: string, provider: string, id: string) => {
        trace.push([type, provider, id]);
        return provider === classifier.provider && id === classifier.model
          ? { provider, id }
          : undefined;
      },
      classify: async (
        _model: unknown,
        context: ClassifierContext,
        options: ClassifierOptions,
      ) => {
        trace.push(['classify', ...Object.keys(context.questions)]);
        calls.push({ context, ...options });
        return {
          stopReason: 'stop',
          answers: {
            category: choice('review'),
            thinkingEffort: choice('high'),
          },
          ...classify?.(context),
        };
      },
    },
  };
  register(pi as unknown as ExtensionAPI);
  return {
    trace,
    calls,
    route: async (request: Partial<ModelRouteRequest> = {}) =>
      definition?.route(
        {
          reason: 'user',
          model: model as ModelRouteRequest['model'],
          thinkingLevel: 'medium',
          messages: [
            { role: 'user', content: 'Review this diff', timestamp: 0 },
          ],
          ...request,
        },
        ctx as unknown as ExtensionContext,
      ),
  };
}

const classifierLookup = ['classifier', 'typesafe', 'custom/decision'];

test('classifies the category first and only offers levels supported by the exact target model', async () => {
  const signal = new AbortController().signal;
  const { route, trace, calls } = setup({
    classify: ({ questions }) => ({
      answers: questions.category
        ? { category: choice('review') }
        : { thinkingEffort: choice('xhigh') },
    }),
  });
  const first = await route({ signal });
  expect(first?.model.provider).toBe(review.provider);
  expect(first?.thinkingLevel).toBe('xhigh');
  expect(first?.state).toEqual({ category: 'review', target: review });
  expect(trace).toEqual([
    classifierLookup,
    ['classify', 'category'],
    ['chat', 'custom-chat', 'same-id'],
    classifierLookup,
    ['classify', 'thinkingEffort'],
  ]);
  expect(calls.map((call) => call.signal)).toEqual([signal, signal]);
  expect(calls.map((call) => call.context.state)).toEqual([
    { prompt: 'Review this diff' },
    { prompt: 'Review this diff' },
  ]);
  expect(
    Object.keys(calls[1]?.context.questions.thinkingEffort?.criteria ?? {}),
  ).toEqual(['off', 'low', 'medium', 'high', 'xhigh']);
});

test('reuses the branch model but determines effort again for the new prompt', async () => {
  const { route, calls } = setup({
    classify: ({ state, questions }) => ({
      answers: questions.category
        ? { category: choice('review') }
        : {
            thinkingEffort: choice(
              state.prompt === 'Translate this word' ? 'off' : 'high',
            ),
          },
    }),
  });
  const first = await route();
  const followUp = await route({
    state: first?.state,
    messages: [{ role: 'user', content: 'Translate this word', timestamp: 1 }],
  });
  expect(first?.thinkingLevel).toBe('high');
  expect(followUp?.thinkingLevel).toBe('off');
  expect(followUp?.state).toBe(first?.state);
  expect(calls.map(({ context }) => Object.keys(context.questions))).toEqual([
    ['category'],
    ['thinkingEffort'],
    ['thinkingEffort'],
  ]);
});

test('explicit category effort passes through unchanged for new and reused routes', async () => {
  const { route, calls } = setup({
    config: {
      ...rules,
      categories: { review: { ...review, thinkingEffort: 'max' } },
    },
  });
  const first = await route();
  expect(first?.model.provider).toBe(review.provider);
  expect(first?.thinkingLevel).toBe('max');
  expect((await route({ state: first?.state }))?.thinkingLevel).toBe('max');
  expect(calls.map(({ context }) => Object.keys(context.questions))).toEqual([
    ['category'],
  ]);
});

test('omitted, auto, and blank settings classify effort even without categories', async () => {
  for (const setting of [
    {},
    { thinkingEffort: 'auto' },
    { thinkingEffort: '' },
    { thinkingEffort: ' \t' },
  ]) {
    const { route, calls } = setup({
      config: { default: { ...fallback, ...setting }, classifier },
    });
    const decision = await route();
    expect(decision?.model.provider).toBe(fallback.provider);
    expect(decision?.thinkingLevel).toBe('high');
    expect(calls.map(({ context }) => Object.keys(context.questions))).toEqual([
      ['thinkingEffort'],
    ]);
  }
});

test('passes minimal and max as choices only when the model supports them', async () => {
  const { route, calls } = setup({
    reviewCapabilities: {
      reasoning: true,
      thinkingLevelMap: { off: null, max: 'max' },
    },
    classify: ({ questions }) =>
      questions.thinkingEffort
        ? { answers: { thinkingEffort: choice('max') } }
        : {},
  });
  expect((await route())?.thinkingLevel).toBe('max');
  expect(
    Object.keys(calls[1]?.context.questions.thinkingEffort?.criteria ?? {}),
  ).toEqual(['minimal', 'low', 'medium', 'high', 'max']);
});

test('uses off without an effort classification when it is the only available level', async () => {
  const { route, calls } = setup({ reviewCapabilities: { reasoning: false } });
  expect((await route())?.thinkingLevel).toBe('off');
  expect(calls).toHaveLength(1);
});

test('uses the fallback route if category classification fails, then classifies its effort', async () => {
  const { route, calls } = setup({
    config: { ...rules, default: { ...fallback, thinkingEffort: 'auto' } },
    classify: ({ questions }) =>
      questions.category ? { stopReason: 'error' } : {},
  });
  const decision = await route();
  expect(decision?.model.provider).toBe(fallback.provider);
  expect(decision?.thinkingLevel).toBe('high');
  expect(decision?.state).toEqual({ category: null, target: fallback });
  expect(
    Object.keys(calls[1]?.context.questions.thinkingEffort?.criteria ?? {}),
  ).toEqual(['off', 'minimal', 'low', 'medium', 'high']);
});

test('uses a supported medium fallback for unavailable or invalid effort decisions', async () => {
  const disabled = setup({ config: { default: fallback } });
  const decision = await disabled.route({ thinkingLevel: 'high' });
  expect(decision?.model.provider).toBe(fallback.provider);
  expect(decision?.thinkingLevel).toBe('medium');
  expect(disabled.calls).toHaveLength(0);

  for (const invalid of [
    { stopReason: 'error' as const },
    { answers: { thinkingEffort: choice('max') } },
  ]) {
    const { route } = setup({
      reviewCapabilities: {
        reasoning: true,
        thinkingLevelMap: { medium: null },
      },
      classify: ({ questions }) => (questions.thinkingEffort ? invalid : {}),
    });
    expect((await route())?.thinkingLevel).toBe('high');
  }
});

test('does not classify a blank prompt and propagates cancellation from the effort decision', async () => {
  const controller = new AbortController();
  const { route, calls } = setup({
    classify: ({ questions }) => {
      if (questions.thinkingEffort)
        controller.abort(new Error('effort cancelled'));
      return {};
    },
  });
  await route({ messages: [] });
  expect(calls).toHaveLength(0);
  await expect(route({ signal: controller.signal })).rejects.toThrow(
    'effort cancelled',
  );
  expect(calls).toHaveLength(2);
});

test('direct calls use the fallback while continuations and retries keep their model and effort', async () => {
  const { route, trace } = setup();
  const direct = await route({ reason: 'direct' });
  expect(direct?.model.provider).toBe(fallback.provider);
  expect(direct?.thinkingLevel).toBe('low');
  const previous = {
    ...direct?.model,
    provider: review.provider,
  } as ModelRouteRequest['model'];
  for (const reason of ['continuation', 'retry'] as const) {
    const result = await route({
      reason,
      previous: { model: previous, thinkingLevel: 'xhigh' },
    });
    expect(result?.model).toBe(previous);
    expect(result?.thinkingLevel).toBe('xhigh');
  }
  expect(trace).toEqual([['chat', 'anthropic', 'same-id']]);
});

test('unconfigured direct calls use medium with the first category model as fallback', async () => {
  const { route, calls } = setup({
    config: {
      classifier,
      categories: { review: { ...review, thinkingEffort: 'off' } },
    },
  });
  const decision = await route({ reason: 'direct', thinkingLevel: 'high' });
  expect(decision?.model.provider).toBe(review.provider);
  expect(decision?.thinkingLevel).toBe('medium');
  expect(calls).toHaveLength(0);
});

test('rejects invalid thinking effort at the default and category paths', async () => {
  for (const [config, field] of [
    [
      { default: { ...fallback, thinkingEffort: 'invalid' } },
      'autoRouter.default.thinkingEffort',
    ],
    [
      {
        default: fallback,
        categories: { review: { ...review, thinkingEffort: null } },
      },
      'autoRouter.categories["review"].thinkingEffort',
    ],
  ] as const) {
    await expect(setup({ config }).route()).rejects.toThrow(
      `${field} must be one of off, minimal, low, medium, high, xhigh, max, auto, or blank`,
    );
  }
});

test('discards state from older sessions and does not reuse a target whose provider changed', async () => {
  const { route } = setup();
  const legacy = await route({
    state: { category: 'review', modelId: 'same-id', thinkingLevel: 'off' },
  });
  const changed = await route({
    state: { category: 'review', target: fallback, autoThinkingLevel: 'low' },
  });
  for (const decision of [legacy, changed]) {
    expect(decision?.model.provider).toBe(review.provider);
    expect(decision?.thinkingLevel).toBe('high');
  }
});

test('rejects incomplete model references and virtual dispatch targets', async () => {
  for (const [config, field] of [
    [{ default: 'same-id' }, 'autoRouter.default'],
    [
      { default: fallback, classifier: { model: 'custom/decision' } },
      'autoRouter.classifier',
    ],
    [
      {
        default: fallback,
        categories: { review: { provider: 'custom-chat' } },
      },
      'autoRouter.categories["review"]',
    ],
  ] as const) {
    await expect(setup({ config }).route()).rejects.toThrow(
      `${field} must be an object with non-empty`,
    );
  }
  await expect(
    setup({
      config: { default: { provider: 'router', model: 'auto' } },
    }).route(),
  ).rejects.toThrow('router/auto is not a physical chat model');
});
