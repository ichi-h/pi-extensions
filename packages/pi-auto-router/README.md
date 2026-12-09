# Pi Auto Router

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

Pi Auto Router adds `router/auto`, a virtual model that uses a decision model to classify prompts and route them to chat models from any provider in Pi's catalog. It works with built-in providers, providers configured in `models.json`, and providers registered by other extensions.

## User guide

### Install

Requires Pi Coding Agent 1.8.0 or later with the virtual model and effective settings APIs. Once the package is published to npm:

```bash
pi install npm:@ichi-h/pi-auto-router
```

### Configure

Add `autoRouter` to your Pi `settings.json`. Use `~/.pi/agent/settings.json` (or `$PI_CODING_AGENT_DIR/settings.json` if set) for user settings, or `.pi/settings.json` in a trusted project. Pi merges project settings with user settings, including individual category entries. Restart Pi or run `/reload` after editing the file.

```json
{
  "autoRouter": {
    "classifier": { "provider": "typesafe", "model": "jev-latest" },
    "default": {
      "provider": "anthropic",
      "model": "claude-haiku-4-5",
      "thinkingEffort": "low"
    },
    "categories": {
      "code-review": {
        "description": "Review a diff for bugs, regressions, and missing tests.",
        "provider": "openai",
        "model": "gpt-6-luna",
        "thinkingEffort": "auto"
      }
    }
  }
}
```

### Settings reference

Paths are relative to `autoRouter`. Replace `[category]` with a category name of your choice, such as `code-review`.

| Property                            | Type   | Required                        | Description                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------- | ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provider`                          | String | Yes, in each model reference    | The exact Pi provider ID. Set it together with `model` in `classifier`, `default`, and each category you configure.                                                                                                                                                                                                                     |
| `model`                             | String | Yes, in each model reference    | The exact model ID within `provider`. Keep any `/` in the ID and do not prepend the provider ID. `default` and category routes must reference actual chat models, not virtual models.                                                                                                                                                   |
| `thinkingEffort`                    | String | No                              | Set on `default` or `categories.[category]`, not on `classifier`. Fixed levels: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. The router passes fixed levels through unchanged; Pi may adjust unsupported levels at dispatch. Omit the setting, leave it blank, or set it to `auto` for automatic selection.               |
| `classifier`                        | Object | No                              | References a Pi decision model of type `classifier`, not a chat model. Each decision receives up to 16,000 characters from the latest user message plus its own criteria. If omitted, no text is sent for classification and the router uses the fallback route. See **Use decision models** in Pi's model documentation for model IDs. |
| `default`                           | Object | If no categories are configured | The fallback route when classification is skipped, fails, or does not select a configured category. Also used for direct calls, such as compaction summaries. If omitted, the first configured category supplies the fallback model.                                                                                                    |
| `categories`                        | Object | If `default` is omitted         | Maps category names to routes. If `default` is omitted, configure at least one category. An empty or omitted `categories` object skips category classification only.                                                                                                                                                                    |
| `categories.[category]`             | Object | No                              | A named route. Its `provider` and `model` select the destination; it can also specify `description` and `thinkingEffort`.                                                                                                                                                                                                               |
| `categories.[category].description` | String | No                              | Tells the classifier when to select the category. Defaults to the category name.                                                                                                                                                                                                                                                        |

### Use the router

Choose `router/auto` from `/model` or start Pi with `pi --model router/auto`. Use `pi --list-models` to find chat model IDs and set up provider authentication in Pi as usual. If the selected chat model is missing from the catalog or its credentials do not work, Pi reports an error instead of switching to another model.

With automatic effort, the router first resolves the chat model, then asks the same decision model a separate question with only the destination model's supported levels. This uses two decision calls when both the category and effort need to be decided. The effort decision considers complexity, ambiguity, uncertainty, depth and breadth of reasoning, verification, and consequences of failure. It aims for the lowest effort that meets the required quality, regardless of task type or volume of work.

The router reuses the destination on the same session branch while it still matches the settings, but reevaluates automatic effort for each new user prompt. A destination with only one supported level needs no effort decision. If the decision model is unavailable, returns no valid effort, or there is no user text, automatic mode defaults to `medium`, adjusted to the destination's supported levels. Direct calls such as compaction summaries use the fallback route without an effort decision. Tool continuations and retries keep the ongoing turn's model and effort.

## Developer guide

### Try a local checkout

From the repository root, run this command to try the extension without changing your package settings:

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```

### Package and publish

From the repository root:

```bash
npm pack ./packages/pi-auto-router
```

The tarball needs no build step or workspace dependencies at runtime. To publish from an account authorized for the package scope, run `npm publish` inside `packages/pi-auto-router`.
