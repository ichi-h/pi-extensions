import type { ClassifierResult } from '@earendil-works/pi-ai';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

type QuestionName = 'model' | 'thinkingEffort';

interface RoutingQuestion {
  instructions: string;
  criteria: Record<string, string>;
}

export type RoutingQuestions = Partial<Record<QuestionName, RoutingQuestion>>;

type RoutingClassification =
  | { ok: true; answers: Partial<Record<QuestionName, string>> }
  | { ok: false; reason: string };

const DECISION_TIMEOUT_MS = 10_000;

function readChoice(
  result: ClassifierResult,
  key: QuestionName,
): string | undefined {
  const answer = result.answers?.[key];
  return answer?.type === 'choice' ? answer.choice : undefined;
}

function decisionError(message: string | undefined): string {
  // Provider error bodies can contain user input or credentials. Report the failure class only.
  const text = message ?? '';
  const status =
    /^([45]\d\d):/.exec(text)?.[1] ??
    /^[^\n:]*\(([45]\d\d)\):/.exec(text)?.[1] ??
    /\b(?:HTTP(?:\s+error)?|status(?:\s+code)?)[\s:=]+([45]\d\d)\b/i.exec(
      text,
    )?.[1];
  if (status) return `HTTP ${status}`;
  if (/timed?\s*out|timeout/i.test(text)) return 'timeout';
  if (/credentials|api key|authentication/i.test(text))
    return 'authentication error';
  if (
    /invalid|malformed|missing|parse|json|unexpected response|did not return/i.test(
      text,
    )
  )
    return 'invalid response';
  return 'request error';
}

/** Translates router decisions into Pi's model-registry request format. */
export async function classifyPrompt(
  registry: ExtensionContext['modelRegistry'],
  { provider, model }: { provider: string; model: string },
  prompt: string,
  questions: RoutingQuestions,
  signal: AbortSignal | undefined,
): Promise<RoutingClassification> {
  signal?.throwIfAborted();
  const name = `Classifier ${provider}/${model}`;
  const classifier = registry.findOfType('classifier', provider, model);
  if (!classifier) return { ok: false, reason: `${name} was not found` };

  const fail = (reason: string): RoutingClassification => ({
    ok: false,
    reason: `${name} failed (${reason})`,
  });
  let result: ClassifierResult;
  try {
    result = await registry.classify(
      classifier,
      {
        state: { prompt },
        questions: Object.fromEntries(
          Object.entries(questions).map(([key, question]) => [
            key,
            { type: 'choice' as const, ...question },
          ]),
        ),
      },
      { timeoutMs: DECISION_TIMEOUT_MS, ...(signal && { signal }) },
    );
  } catch (error) {
    signal?.throwIfAborted();
    return fail(
      decisionError(error instanceof Error ? error.message : undefined),
    );
  }
  signal?.throwIfAborted();
  if (result?.stopReason !== 'stop') {
    const reason =
      result?.stopReason === 'aborted'
        ? 'aborted'
        : result?.stopReason === 'error'
          ? decisionError(result.errorMessage)
          : 'invalid response';
    return fail(reason);
  }

  const modelChoice = readChoice(result, 'model');
  const effortChoice = readChoice(result, 'thinkingEffort');
  return {
    ok: true,
    answers: {
      ...(modelChoice !== undefined && { model: modelChoice }),
      ...(effortChoice !== undefined && { thinkingEffort: effortChoice }),
    },
  };
}
