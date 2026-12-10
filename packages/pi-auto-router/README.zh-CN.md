# Pi Auto Router

[English](README.md) · [日本語](README.ja.md) · **简体中文**

Pi Auto Router 添加了虚拟模型 `router/auto`，为每条新的用户输入选择聊天模型。自动选择思考级别是独立的可选功能，既可用于 `router/auto`，也可用于直接选中的实际模型。扩展支持 Pi 内置的提供商、在 `models.json` 中配置的提供商，以及其他扩展注册的提供商。

## 用户指南

### 安装

需要 Pi Coding Agent 1.8.0 或更高版本。软件包发布到 npm 后，可运行：

```bash
pi install npm:@ichi-h/pi-auto-router
```

### 配置

如需使用模型路由或自动思考级别，请在用户设置 `~/.pi/agent/settings.json`（如果设置了 `PI_CODING_AGENT_DIR`，则使用 `$PI_CODING_AGENT_DIR/settings.json`），或受信任项目的 `.pi/settings.json` 中添加 `autoRouter`。Pi 会合并对象，但项目级 `models` 数组会替换用户级数组，而不是向其追加条目。编辑后请重启 Pi 或运行 `/reload`。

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

| 配置项           | 是否必填                    | 说明                                                                                                                                                                                      |
| ---------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`     | 是                          | 模型选择和思考级别判定共用的分类模型。没有默认值。请指定 Pi 中可用的判定模型的准确 `provider` 和 `model` ID，并保留模型 ID 中的 `/`。                                                     |
| `default`        | 仅使用 `router/auto` 时必填 | 没有明确适用的候选模型或模型判定失败时使用的备用聊天模型。请指定 `provider` 和 `model`。选择条件固定，不支持 `rule`。可选的 `thinkingEffort` 仅在已启用自动思考级别且级别判定失败时使用。 |
| `models`         | 否                          | `default` 以外的聊天模型。每个条目须指定 `provider`、`model` 和非空的 `rule`。不可重复同一提供商和模型的组合。为空或省略时，直接使用 `default`，不调用分类模型来选择聊天模型。            |
| `thinkingEffort` | 否                          | 各思考级别的判定标准，可设置 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。未指定的级别保留内置标准。此设置独立于 `default.thinkingEffort`。                                 |

### 使用路由器

在 `/model` 中选择 `router/auto`，或用 `pi --model router/auto` 启动 Pi。使用 `pi --list-models` 查找聊天模型 ID，并在 Pi 中为判定模型和聊天模型配置身份验证。

如果 `classifier` 未配置、配置无效或在 Pi 中不可用，`router/auto` 会返回错误。即使 `models` 为空，也必须配置有效的分类模型。

分类模型会在 `models[].rule` 明确适用于当前任务的候选模型中，选择最合适的一个。如果没有符合条件的候选模型，路由器会直接使用 `default`，不发出警告。如果已配置且可用的分类模型的判定请求失败，路由器会发出警告并使用 `default`。

默认情况下，路由器只选择聊天模型。思考级别沿用在 Pi 中选定的级别，并调整到目标实际模型支持的级别。思考级别独立于模型判定处理。

### 启用自动思考级别

Pi 空闲时，运行 `/thinking-auto on` 或 `/thinking-auto off`，也可不带参数运行 `/thinking-auto` 来切换状态。此功能适用于 `router/auto` 和直接选中的实际模型，不适用于其他虚拟模型。即使直接选择实际模型，也必须配置有效的 `autoRouter.classifier` 才能启用自动判定。手动设置思考级别不受影响。每次会话或扩展启动时，此功能都会重置为关闭。

启用后，页脚显示 `thinking: auto`；判定期间显示 `thinking: auto (classifying…)`；选定级别后会显示结果，例如 `thinking: auto → low`。关闭后只移除这条额外状态，Pi 的标准页脚保持不变。直接选择实际模型时，自动选定的级别仅在本次运行中生效；运行结束后，Pi 会恢复手动级别。

- 使用 `router/auto` 并启用自动思考级别时，如果需要两项判定，会分两次依次调用分类模型：先选模型，再判定级别。候选级别仅限最终模型支持的级别；如果只支持 `off`，则跳过级别判定调用。
- 思考级别判定失败时，优先使用已配置的 `default.thinkingEffort`；未配置则使用 Pi 的手动级别。两者都会调整为目标模型支持的级别。模型判定失败本身不会触发思考级别的回退。用户取消时直接中止，不使用备用配置。
- 每次判定仅发送判定标准和一条已送达的用户消息中的文本，最多 16,000 个字符。运行中插入的指令（steering）和后续消息也适用。`router/auto` 只判定最新一条消息；直接选择实际模型时，如果多条消息成批送达，则逐条判定并应用最后一次的结果。不会发送图片或对话历史。工具调用后的继续执行和重试不会重新判定。
- 上下文压缩摘要等对 `router/auto` 的直接调用会尽可能复用最近一次成功响应的模型及思考级别。无法复用时，使用 `default` 模型和按该模型调整后的 Pi 手动级别，不重新判定。

### 从旧配置迁移

1. 在 `classifier` 中明确指定要使用的判定模型。现有设置有效时可直接保留。
2. 删除 `categories`，将类别说明整理为 `models[].rule`。多个类别使用同一模型时，请合并规则。不要在 `models` 中重复填写 `default`。
3. 使用 `router/auto` 时请设置 `default`。如果使用了草案中的 `fallback`，请改为 `default`；如果设置了 `default.rule`，请删除该项。如果不需要在思考级别判定失败时使用固定级别，可以删除 `default.thinkingEffort`。如果值为 `auto` 或空字符串，请删除该项或替换为有效级别。
4. 如需继续自动选择思考级别，请在每次会话中运行 `/thinking-auto on`。如需自定义判定标准，只需覆盖 `autoRouter.thinkingEffort` 中需要调整的级别。

## 开发者指南

### 试用本地代码

在仓库根目录运行：

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
bun test packages/pi-auto-router
```

### 打包和发布

```bash
npm pack ./packages/pi-auto-router
```

生成的归档包无需构建，运行时也不需要工作区依赖项。发布时，请使用有发布权限的账号，在 `packages/pi-auto-router` 目录内运行 `npm publish`。
