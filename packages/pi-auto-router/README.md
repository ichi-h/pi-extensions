# Pi Auto Router

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

Pi Auto Router adds `router/auto`, a virtual model that chooses a chat model for each new user prompt. Automatic Thinking Effort is a separate, opt-in feature that works with `router/auto` or a directly selected physical model. The extension supports built-in providers, providers configured in `models.json`, and providers registered by other extensions.

## User guide

### Install

Requires Pi Coding Agent 1.8.0 or later. Once the package is published to npm:

```bash
pi install npm:@ichi-h/pi-auto-router
```

### Configure

To use model routing or automatic Thinking Effort, add `autoRouter` to `~/.pi/agent/settings.json` (or `$PI_CODING_AGENT_DIR/settings.json` if set), or to `.pi/settings.json` in a trusted project. Pi merges objects, but a project-level `models` array **replaces** the user-level array rather than appending to it. Restart Pi or run `/reload` after editing settings.

```json
{
  "autoRouter": {
    "classifier": { "provider": "typesafe", "model": "jev-latest" },
    "default": {
      "provider": "openai",
      "model": "gpt-6.2-sol",
      "thinkingEffort": "medium"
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

| Setting          | Required               | Description                                                                                                                                                                                                                                                                                 |
| ---------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`     | Yes                    | Shared by model and effort classification. There is no default. Specify the exact `provider` and `model` IDs of a decision model available in Pi, keeping any `/` in the model ID.                                                                                                          |
| `default`        | Only for `router/auto` | The fallback chat model when no candidate clearly fits or model classification fails. Specify its `provider` and `model`. The selection criteria are fixed; `rule` is not supported. Optional `thinkingEffort` is used only if automatic effort is enabled and effort classification fails. |
| `models`         | No                     | Chat models other than `default`. Each entry requires `provider`, `model`, and a non-empty `rule`. A provider/model pair must not appear twice. If empty or omitted, the router uses `default` without calling the model classifier.                                                        |
| `thinkingEffort` | No                     | Criteria for individual effort levels: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, and `max`. Omitted levels keep the built-in criteria. This is independent of `default.thinkingEffort`.                                                                                           |

### Use the router

Choose `router/auto` from `/model` or start Pi with `pi --model router/auto`. Use `pi --list-models` to find chat model IDs, and configure authentication for the decision and chat providers in Pi.

`router/auto` returns an error if `classifier` is missing, invalid, or unavailable in Pi. A valid classifier is required even when `models` is empty.

The classifier picks the best candidate whose `models[].rule` clearly fits the task. If no candidate clearly fits, the router uses `default` without a warning. If a classification request to a configured, available classifier fails, the router warns and uses `default`.

By default, the router selects only the chat model. It passes through the Thinking Effort selected in Pi, clamped to a level supported by the physical target. Effort is handled independently of model classification.

### Enable automatic Thinking Effort

While Pi is idle, run `/thinking-auto on` or `/thinking-auto off`, or run `/thinking-auto` with no argument to toggle. This works with `router/auto` and with a directly selected physical model, but not with other virtual models. A valid `autoRouter.classifier` is required to enable automatic effort, even for a directly selected physical model. You can still use that model with manual effort. Automatic effort starts off each time the session or extension starts.

The extension adds a footer status: `thinking: auto` when enabled, `thinking: auto (classifying…)` while determining effort, and, for example, `thinking: auto → low` once a level is chosen. Turning it off removes only this extra status; Pi's standard footer remains. For a directly selected physical model, the automatic level applies during the run; Pi returns to the manual level when the run settles.

- With `router/auto` and automatic effort enabled, model and effort classification run as separate sequential calls when both are needed: model first, then effort. Only levels supported by the resulting model are offered as effort candidates. If it supports only `off`, no effort classifier call is needed.
- If effort classification fails, use `default.thinkingEffort` if set, or Pi's manual effort otherwise. Either fallback is clamped to the target model. A model classification failure does not trigger the effort fallback. User cancellation stops the turn without falling back.
- Each classification call receives its criteria and at most 16,000 characters from one delivered user message, including steering and follow-ups. `router/auto` classifies only the latest message; with a directly selected physical model, Pi's message hook classifies each message in a delivered batch and the last result applies. Images and conversation history are not sent. Tool continuations and retries do not reclassify.
- Direct `router/auto` calls, such as compaction summaries, reuse the model and effort from the most recent successful response when possible. Otherwise they use the default model with Pi's manual effort clamped to it, without classifying again.

### Migrate older configurations

1. Explicitly set `classifier` to the decision model you want to use. If you already have a valid setting, keep it.
2. Remove `categories`. Turn category descriptions into `models[].rule`, combining rules for categories that used the same model. Do not repeat `default` in `models`.
3. Set `default` for `router/auto`. Rename `fallback` to `default` if migrating from the draft configuration, and remove `default.rule` if present. Remove `default.thinkingEffort` unless you want a fixed fallback specifically for failed effort classification. If it is `auto` or blank, remove it or replace it with a valid level.
4. Run `/thinking-auto on` to opt back into automatic effort each session. To customize effort decisions, override only the desired levels in `autoRouter.thinkingEffort`.

## Developer guide

### Try a local checkout

Run from the repository root:

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
bun test packages/pi-auto-router
```

### Package and publish

```bash
npm pack ./packages/pi-auto-router
```

The tarball needs no build step or workspace dependencies at runtime. To publish from an authorized account, run `npm publish` inside `packages/pi-auto-router`.
