# Pi Auto Router

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

## What it does

Pi Auto Router is a Pi extension that makes two automatic choices based on your input:

- **Automatic model selection:** Picks which chat model answers.
- **Automatic thinking effort:** Picks the thinking level for the model that answers.

You can use either feature on its own or turn on both.

## How to use it

1. **Install the extension.** You need Pi Coding Agent 1.8.0 or later. This guide covers version 0.2.0 of the package. Once 0.2.0 or later is available on npm, install it with the command below. See “For developers” to try it from a checkout.

   ```bash
   pi install npm:@ichi-h/pi-auto-router
   ```

2. **Add the settings.** Add the example below to `~/.pi/agent/settings.json` (or `settings.json` in `$PI_CODING_AGENT_DIR`, if set), or to `.pi/settings.json` in a trusted project. Configure authentication for each provider in Pi, then restart Pi or run `/reload`.
3. **Turn on the feature you want.**
   - To select the model automatically, choose `router/auto` from `/model` or start Pi with `pi --model router/auto`.
   - To select thinking effort automatically, run `/thinking-auto on` while Pi is idle. This works with `router/auto` or a directly selected chat model. Use `/thinking-auto off` to turn it off, or `/thinking-auto` to toggle it.

## Settings example

```json
{
  "autoRouter": {
    "classifier": { "provider": "typesafe", "model": "jev-latest" },
    "default": {
      "provider": "openai",
      "model": "gpt-5.4",
      "thinkingEffort": "medium"
    },
    "models": [
      {
        "provider": "openai",
        "model": "gpt-5.4-mini",
        "rule": "Use for narrow tasks that need little judgment, such as summarizing a short text or revising wording."
      }
    ],
    "thinkingEffort": {
      "high": "Use when investigating a bug with an unclear cause or testing several hypotheses."
    }
  }
}
```

- **`classifier`**: The [decision model](https://pi.dev/docs/latest/models#use-decision-models) used by both features. An ordinary chat model cannot take its place. The example uses `typesafe/jev-latest`, which needs `TYPESAFE_API_KEY`.
- **`default`**: The default chat model, required for `router/auto`. If you only want automatic thinking effort on a fixed chat model, `classifier` is the only required setting.
- **`models`**: The optional routing candidates. Write a `rule` for when to use each one. Each `provider` and `model` pair must be unique, including `default`. The project's `autoRouter.models` array replaces the array in user settings.
- **`thinkingEffort`**: Overrides the criteria for individual thinking levels. The keys are `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, and `max`. Levels you omit keep their built-in criteria.
- **`default.thinkingEffort`**: The level to use if the effort decision fails. If omitted, the extension uses Pi's manual level.

Enter the exact `provider` and `model` IDs registered in Pi. Use `pi --list-models` to find chat model IDs.

## How it works

### Automatic model selection

For each new input, the decision model picks the best candidate whose `rule` clearly fits. If there are no candidates or none fits, the router uses `default`. If the model decision fails or the chosen candidate cannot be used, the router warns and uses `default`. If `classifier` or `default` itself cannot be used because of configuration or authentication, routing fails.

### Automatic thinking effort

Automatic effort is off by default and resets to off in a new session or after `/reload`. When off, the extension uses Pi's manual level, adjusted to a level the responding model supports.

With `router/auto`, the extension picks the chat model first, then makes a separate decision among the levels that model supports. If there is only one supported level, it skips the effort decision. The fallback level is also adjusted to the responding model's supported levels.

The footer shows the selected level. With a directly selected chat model, the automatic level applies only during the run. If the decision model itself becomes unavailable, automatic effort turns off and the chat model continues at the manual level.

### What the classifier receives

Each decision sends the criteria and the text of one user message (up to the first 16,000 characters). `router/auto` uses the latest user message. Neither feature sends images or conversation history to the classifier.

Steering and follow-up messages can trigger decisions, but tool continuations and retries do not. For direct calls such as compaction summaries, `router/auto` reuses the model and effort of the latest successful response when possible. Otherwise it uses `default` with the manual level.

## For developers

Run `pi -e ./packages/pi-auto-router` from the repository root to try the extension from a checkout, even before publication. Run the tests and check that `router/auto` is registered from the same directory:

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
