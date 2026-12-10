# Pi Auto Router

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

Pi Auto Router adds `router/auto`, a virtual model that chooses a chat model and Thinking Effort for each new user prompt. It supports built-in providers, providers configured in `models.json`, and providers registered by other extensions.

## User guide

### Install

Requires Pi Coding Agent 1.8.0 or later. Once the package is published to npm:

```bash
pi install npm:@ichi-h/pi-auto-router
```

### Configure

Add `autoRouter` to `~/.pi/agent/settings.json` (or `$PI_CODING_AGENT_DIR/settings.json` if set), or to `.pi/settings.json` in a trusted project. Pi merges objects, but a project-level `models` array **replaces** the user-level array rather than appending to it. Restart Pi or run `/reload` after editing settings.

```json
{
  "autoRouter": {
    "classifier": { "provider": "typesafe", "model": "jev-latest" },
    "default": {
      "provider": "openai",
      "model": "gpt-6.2-sol",
      "thinkingEffort": "medium",
      "rule": "Choose for general-purpose work unless another model is clearly better suited."
    },
    "models": [
      {
        "provider": "openai",
        "model": "gpt-6-luna",
        "rule": "Choose for narrow, well-defined tasks with predictable outcomes."
      },
      {
        "provider": "openai",
        "model": "gpt-6.2-astra",
        "rule": "Choose for difficult tasks that require deep reasoning or nuanced judgment."
      }
    ],
    "thinkingEffort": {
      "high": "Use for difficult reasoning, conflicting evidence, or costly mistakes."
    }
  }
}
```

| Setting          | Required | Description                                                                                                                                                                                                                                     |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`     | Yes      | The Pi classifier model used for routing decisions. Use the exact `provider` and `model` IDs. Keep any `/` in the model ID.                                                                                                                              |
| `default`        | Yes      | Both a normal chat-model candidate and the fallback. Requires `provider`, `model`, and a fixed `thinkingEffort` the model supports. If `rule` is omitted, the built-in rule favors this model when no other candidate is clearly better suited. |
| `models`         | No       | Chat models other than `default`. Each entry requires `provider`, `model`, and a non-empty `rule`. A provider/model pair must not appear twice. If this array is empty or omitted, only effort is decided.                                      |
| `thinkingEffort` | No       | Criteria for individual effort levels: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, and `max`. Omitted levels keep the built-in criteria. This is independent of `default.thinkingEffort`.                                               |

### Use the router

Choose `router/auto` from `/model` or start Pi with `pi --model router/auto`. Use `pi --list-models` to find chat model IDs, and configure authentication for the decision and chat providers in Pi.

- Each new user prompt sends up to 16,000 characters of user text and the selection criteria to `classifier`. The router asks independent questions about model fit and required effort in one call. Pi's standard rules adjust an effort level that the selected model does not support. A normal decision that selects `default` still uses the decided effort.
- If the router cannot obtain a valid pair, for example because of a timeout, a malformed result, or an image-only prompt, it warns with the reason and destination and uses both the configured default model and its fixed effort. User cancellation stops the turn without falling back.
- Tool continuations and retries keep the same turn's pair. Direct calls such as compaction summaries reuse the model and effort from the most recent successful response. If there is no such response yet, they use the configured default pair without warning or making another decision.

### Migrate older configurations

1. Set both `provider` and `model` in `classifier`. If you already specify both, keep the existing configuration.
2. Remove `categories`. Turn category descriptions into `models[].rule`, combining rules for categories that used the same model. Do not repeat `default` in `models`.
3. Set `default` explicitly and choose a supported fixed `thinkingEffort`; an omitted value, `auto`, or a blank string is no longer accepted. Rename `fallback` to `default` if migrating from the draft configuration. To customize effort decisions instead of fixing them per category, override only the desired levels in `autoRouter.thinkingEffort`.

## Developer guide

### Try a local checkout

Run from the repository root:

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
bun test packages/pi-auto-router
```

### Compare decision strategies

With the same decision model, rules, and human-labeled prompts, compare one call with two questions against sequential calls that restrict the second question to the selected model's supported levels. Record model accuracy and agreement, underestimation of effort (especially on hard prompts), unsupported-level adjustments, fallback rate, total input tokens, and decision latency (p50/p95). Measure per-turn decisions separately from conversation-wide cost against the older branch-sticky router, which did not reevaluate model choice every turn. See [TypeSafe's multiple-question example](https://docs.typesafe.ai/cookbooks/parallel_questions.md).

### Package and publish

```bash
npm pack ./packages/pi-auto-router
```

The tarball needs no build step or workspace dependencies at runtime. To publish from an authorized account, run `npm publish` inside `packages/pi-auto-router`.
