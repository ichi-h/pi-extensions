# Pi Auto Router

[English](README.md) · [日本語](README.ja.md) · **简体中文**

## 功能

Pi Auto Router 是一个根据输入自动做出两项选择的 Pi 扩展：

- **自动选择模型**：选择由哪个聊天模型作答。
- **自动选择思考级别（Thinking Effort）**：为作答模型选择思考级别。

两项功能可以单独使用，也可以一起使用。

## 使用方法

1. **安装扩展。** 需要 Pi Coding Agent 1.8.0 或更高版本。本指南以软件包 0.2.0 为准。npm 上有 0.2.0 或更高版本后，可用以下命令安装。若要从仓库试用，请参阅“开发者指南”。

   ```bash
   pi install npm:@ichi-h/pi-auto-router
   ```

2. **添加配置。** 将下面的示例添加到 `~/.pi/agent/settings.json`（若设置了 `PI_CODING_AGENT_DIR`，则使用该目录下的 `settings.json`）或受信任项目的 `.pi/settings.json`。在 Pi 中配置各提供商的身份验证，然后重启 Pi 或运行 `/reload`。
3. **开启所需功能。**
   - 要自动选择模型，请在 `/model` 中选择 `router/auto`，或用 `pi --model router/auto` 启动 Pi。
   - 要自动选择思考级别，请在 Pi 空闲时运行 `/thinking-auto on`。此功能适用于 `router/auto` 和直接选中的聊天模型。用 `/thinking-auto off` 关闭，不带参数则切换状态。

## 配置示例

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
        "rule": "用于范围明确、不需要太多判断的任务，例如总结短文或修改措辞。"
      }
    ],
    "thinkingEffort": {
      "high": "用于调查原因不明的故障，或需要验证多个假设的任务。"
    }
  }
}
```

- **`classifier`**：两项功能共用的[判定模型](https://pi.dev/docs/latest/models#use-decision-models)。不能用普通聊天模型代替。示例中的 `typesafe/jev-latest` 需要 `TYPESAFE_API_KEY`。
- **`default`**：使用 `router/auto` 时必填的默认聊天模型。如果固定使用聊天模型，只开启自动选择思考级别，则只需配置 `classifier`。
- **`models`**：可选的路由候选模型列表。用每个候选项的 `rule` 说明何时应选用它。`provider` 和 `model` 的组合不得重复，也不能与 `default` 相同。项目配置中的 `autoRouter.models` 数组会替换用户配置中的数组。
- **`thinkingEffort`**：覆盖各思考级别的判定标准。可用键为 `off`、`minimal`、`low`、`medium`、`high`、`xhigh` 和 `max`。未指定的级别沿用内置标准。
- **`default.thinkingEffort`**：思考级别判定失败时使用的级别。省略时沿用 Pi 的手动级别。

请填写 Pi 中注册的 `provider` 和 `model` 原始 ID。通过 `pi --list-models` 查看聊天模型的 ID。

## 功能细节

### 自动选择模型

对于每条新输入，判定模型会在 `rule` 明确匹配的候选项中选择最合适的一个。如果没有配置候选项，或没有匹配项，则使用 `default`。判定请求失败或选中的候选模型无法使用时，路由器会发出警告并使用 `default`。如果 `classifier` 或 `default` 本身因配置或身份验证问题而无法使用，路由会失败。

### 自动选择思考级别

自动选择默认关闭，开启新会话或执行 `/reload` 后也会恢复为关闭状态。关闭时，扩展会沿用 Pi 的手动级别，并调整到作答模型支持的级别。

与 `router/auto` 一起使用时，扩展先选择聊天模型，再在该模型支持的级别中单独进行判定。如果只支持一个级别，则跳过级别判定。判定失败时使用的级别也会调整到作答模型支持的范围。

页脚会显示选中的级别。直接选择聊天模型时，自动选定的级别仅在当前运行期间生效。如果判定模型本身变得不可用，扩展会关闭自动选择，并以手动级别继续运行。

### 发送给判定模型的数据

每次判定会发送判定标准和一条用户消息的文本（最多前 16,000 个字符）。`router/auto` 使用最新一条用户消息。两项功能都不会向判定模型发送图片或对话历史。

运行中插入的指令和后续消息可以触发判定，工具调用后的继续执行和重试则不会重新判定。生成上下文压缩摘要等场景下，`router/auto` 会尽可能复用最近一次成功响应的模型和思考级别，否则使用 `default` 和手动级别。

## 开发者指南

在仓库根目录运行 `pi -e ./packages/pi-auto-router`，即可试用尚未发布到 npm 的版本。也在仓库根目录运行测试并检查 `router/auto` 是否已注册：

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
