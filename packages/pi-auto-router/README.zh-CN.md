# Pi Auto Router

[English](README.md) · [日本語](README.ja.md) · **简体中文**

Pi Auto Router 添加了虚拟模型 `router/auto`。它会针对每条新的用户提示，按规则选择最合适的聊天模型和所需的思考级别。它支持 Pi 内置的提供商、在 `models.json` 中配置的提供商，以及其他扩展注册的提供商。

## 用户指南

### 安装

需要 Pi Coding Agent 1.8.0 或更高版本。软件包发布到 npm 后，可运行：

```bash
pi install npm:@ichi-h/pi-auto-router
```

### 配置

在用户设置 `~/.pi/agent/settings.json`（如果设置了 `PI_CODING_AGENT_DIR`，则使用 `$PI_CODING_AGENT_DIR/settings.json`），或受信任项目的 `.pi/settings.json` 中添加 `autoRouter`。Pi 会合并对象，但项目级 `models` 数组会替换用户级数组，而不是向其追加条目。编辑后请重启 Pi 或运行 `/reload`。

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

| 配置项           | 是否必填 | 说明                                                                                                                                                                               |
| ---------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`     | 是       | 用于路由判定的 Pi 分类模型。指定准确的 `provider` 和 `model` ID；如果模型 ID 中包含 `/`，请保留。                                                                                      |
| `default`        | 是       | 既是常规候选，也是判定失败时的备用聊天模型。必须指定 `provider`、`model` 和模型支持的固定 `thinkingEffort`。省略 `rule` 时，内置规则会在没有其他模型明显更合适的情况下选择该模型。 |
| `models`         | 否       | `default` 以外的聊天模型。每个条目必须指定 `provider`、`model` 和非空的 `rule`。不可重复同一提供商和模型的组合。为空或省略时，只判定思考级别。                                     |
| `thinkingEffort` | 否       | 各思考级别的判定标准，可设置 `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。未指定的级别保留内置标准。此设置独立于 `default.thinkingEffort`。                          |

### 使用路由器

在 `/model` 中选择 `router/auto`，或用 `pi --model router/auto` 启动 Pi。使用 `pi --list-models` 查找聊天模型 ID，并在 Pi 中为判定模型和聊天模型配置身份验证。

- 每条新用户提示最多发送 16,000 个字符的用户文本，以及判定标准。路由器在一次调用中分别询问模型匹配度和所需的思考级别。如果选择的聊天模型不支持判定级别，则按 Pi 的标准规则调整。正常判定选中 `default` 时，仍使用判定出的级别。
- 超时、结果无效或提示只有图片等情况导致无法获得有效组合时，路由器会提示原因和备用目标，并使用配置中的 `default` 模型及其固定思考级别。用户取消时直接中止，不切换到备用配置。
- 工具调用后的后续处理和重试沿用当前轮次的组合。上下文压缩摘要等直接调用会复用最近一次成功响应的模型和思考级别。如果尚无成功响应，则直接使用 `default` 的组合，不警告，也不重新判定。

### 从旧配置迁移

1. 在 `classifier` 中同时指定 `provider` 和 `model`。如果已指定这两项，可以保留原有配置。
2. 删除 `categories`，将类别说明整理为 `models[].rule`。多个类别使用同一模型时，请合并规则。不要在 `models` 中重复填写 `default`。
3. 显式设置 `default`，并指定模型支持的固定 `thinkingEffort`；不可省略或使用 `auto`、空字符串。如果使用了草案中的 `fallback`，请改为 `default`。如需自定义思考级别判定，请仅覆盖 `autoRouter.thinkingEffort` 中需要修改的级别，不再按类别指定固定级别。

## 开发者指南

### 试用本地代码

在仓库根目录运行：

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
bun test packages/pi-auto-router
```

### 比较判定方式

使用相同的判定模型、规则和人工标注的提示词，对比一次调用包含两个问题与分两次依次判定的方式。逐次判定的第二个问题仅提供所选模型支持的级别。记录模型选择正确率和一致率、思考级别低估率（尤其是困难任务）、不支持级别的调整率、切换到备用配置的比例、输入令牌总数和延迟（p50/p95）。按轮次比较判定开销，并与旧版在分支内复用模型选择的整段会话成本分开统计。也可参阅 [TypeSafe 的多问题示例](https://docs.typesafe.ai/cookbooks/parallel_questions.md)。

### 打包和发布

```bash
npm pack ./packages/pi-auto-router
```

生成的归档包无需构建，运行时也不需要工作区依赖项。发布时，请使用有发布权限的账号，在 `packages/pi-auto-router` 目录内运行 `npm publish`。
