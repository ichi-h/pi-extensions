# Pi Auto Router

[![npm](https://img.shields.io/npm/v/@ichi-h/pi-auto-router)](https://www.npmjs.com/package/@ichi-h/pi-auto-router)

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

Automatically choose a chat model or its thinking level based on your input. Use either feature on its own or combine them.

## Install

```bash
pi install npm:@ichi-h/pi-auto-router
```

## Use

Add the settings below to `~/.pi/agent/pi-auto-router.json` (or `pi-auto-router.json` in `$PI_CODING_AGENT_DIR`) or a trusted project's `.pi/pi-auto-router.json`. Configure provider authentication in Pi, then restart Pi.

To migrate, move the contents of the `autoRouter` object from `settings.json` into the new file in the same directory, then remove the old key. Trusted project settings override user settings recursively; arrays are replaced.

- **Model:** Select `router/auto` in `/model`, or start Pi with `pi --model router/auto`.
- **Thinking effort:** While Pi is idle, run `/thinking-auto on` to enable automatic effort at the frequency set by `thinkingAutoMode`. This works with `router/auto` or a directly selected chat model. Use `/thinking-auto off` to return to manual effort and clear any fixed level, or omit the argument to toggle. Set `thinkingAuto` to `true` to enable it when opening a session.

## Settings

The example shows the default frequencies. To try settings not yet in your installed version, see [Development](#development).

```json
{
  "classifier": { "provider": "typesafe", "model": "jev-latest" },
  "modelAutoMode": "once",
  "thinkingAuto": false,
  "thinkingAutoMode": "once",
  "default": {
    "provider": "openai",
    "model": "gpt-5.4",
    "thinkingEffort": "medium"
  },
  "models": [
    {
      "provider": "openai",
      "model": "gpt-5.4-mini",
      "rule": "Use for short summaries or wording changes."
    }
  ],
  "thinkingEffort": {
    "off": "Simple lookup.",
    "minimal": "One obvious inference.",
    "low": "Routine work with a clear solution.",
    "medium": "Several steps of reasoning.",
    "high": "Complex reasoning or verification.",
    "xhigh": "Several hypotheses to test.",
    "max": "Exceptionally difficult problems."
  }
}
```

| Property                 | Required          | Description                                                                                                                                                                                                                   |
| ------------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`             | Yes               | Any Jev-compatible [decision model](https://pi.dev/docs/latest/models#use-decision-models) available in Pi, shared by both features. The only required setting for automatic effort with a fixed chat model.                  |
| `modelAutoMode`          | No                | Frequency for `router/auto`: `once` (default) reuses the model chosen for the first request; `always` chooses a model for each user request.                                                                                  |
| `thinkingAuto`           | No                | Enable automatic effort when starting or opening a session. Defaults to `false`; `/thinking-auto on` can still enable it on demand.                                                                                           |
| `thinkingAutoMode`       | No                | Frequency while automatic effort is enabled: `once` (default) reuses the first level for later requests; `always` chooses a level for each user request.                                                                      |
| `default`                | For `router/auto` | Default chat model, required for `router/auto`. Used if no candidate matches, the routing decision fails, or the selected candidate is unavailable.                                                                           |
| `default.thinkingEffort` | No                | Default level if the effort decision fails. If unset, uses the thinking level currently selected in Pi.                                                                                                                       |
| `models`                 | No                | Optional chat model candidates. Each `rule` says when to use its model. `provider`/`model` pairs must be unique, including `default`. The project array replaces the user array. Find chat model IDs with `pi --list-models`. |
| `thinkingEffort`         | No                | Overrides the decision criteria for each level. Omitted levels keep their built-in criteria.                                                                                                                                  |

## Behavior

- With `once`, the first resolved model or effort is reused even if it was the fallback. Fixed choices are cleared when you start or open a session or reload extensions. If the fixed model becomes unavailable, the router uses `default` while it is unavailable.
- Effort is selected from the responding model's supported levels. If it supports only one level, no effort decision is sent. If a fixed level is unsupported by a later model, Pi adjusts it for that model without changing the fixed level.
- Decisions use the criteria and up to 16,000 characters from one user message, not images or conversation history. If a decision is needed but there's no text, the extension uses the fallback instead.
- Tool continuations and retries do not trigger new decisions. For compaction and other direct calls, `router/auto` reuses the last successful model and level when possible; otherwise it uses `default` and the thinking level currently selected in Pi.

## Development

From the repository root, run `pi -e ./packages/pi-auto-router` to try the checkout. To test it and check for `router auto` in the model list:

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
