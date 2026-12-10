# Pi Auto Router

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

Automatically choose a chat model or its thinking level based on your input. Use either feature on its own or combine them.

## Install

```bash
pi install npm:@ichi-h/pi-auto-router
```

## Use

Add the `autoRouter` settings below to `~/.pi/agent/settings.json` (or `settings.json` in `$PI_CODING_AGENT_DIR`) or a trusted project's `.pi/settings.json`. Configure provider authentication in Pi, then restart Pi.

- **Model:** Select `router/auto` in `/model`, or start Pi with `pi --model router/auto`.
- **Thinking effort:** While Pi is idle, run `/thinking-auto on` to select the level for the next user request only. This works with `router/auto` or a directly selected chat model. Use `off` to cancel or omit the argument to toggle. The chat transcript shows when it's on and what level was used.

## Settings

```json
{
  "autoRouter": {
    "classifier": { "provider": "typesafe", "model": "jev-latest" },
    "thinkingAuto": false,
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
}
```

| Property | Required | Description |
| --- | --- | --- |
| `classifier` | Yes | Any Jev-compatible [decision model](https://pi.dev/docs/latest/models#use-decision-models) available in Pi, shared by both features. The only required setting for automatic effort with a fixed chat model. |
| `thinkingAuto` | No | Automatically choose effort for the first request when starting or opening a session. Defaults to `false`. |
| `default` | For `router/auto` | Default chat model, required for `router/auto`. Used if no candidate matches, the routing decision fails, or the selected candidate is unavailable. |
| `default.thinkingEffort` | No | Default level if the effort decision fails. If unset, uses the thinking level currently selected in Pi. |
| `models` | No | Optional chat model candidates. Each `rule` says when to use its model. `provider`/`model` pairs must be unique, including `default`. The project array replaces the user array. Find chat model IDs with `pi --list-models`. |
| `thinkingEffort` | No | Overrides the decision criteria for each level. Omitted levels keep their built-in criteria. |

## Behavior

- Effort is selected from the responding model's supported levels. If it supports only one level, no effort decision is sent.
- Decisions use the criteria and up to 16,000 characters from one user message, not images or conversation history. If there's no text, the extension skips the decision and uses the fallback.
- Tool continuations and retries do not trigger new decisions. For compaction and other direct calls, `router/auto` reuses the last successful model and level when possible; otherwise it uses `default` and the thinking level currently selected in Pi.

## Development

From the repository root, run `pi -e ./packages/pi-auto-router` to try the checkout. To test it and check for `router auto` in the model list:

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
