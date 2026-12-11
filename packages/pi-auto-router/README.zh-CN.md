# Pi Auto Router

[![npm](https://img.shields.io/npm/v/@ichi-h/pi-auto-router)](https://www.npmjs.com/package/@ichi-h/pi-auto-router)

[English](README.md) · [日本語](README.ja.md) · **简体中文**

根据输入自动选择聊天模型或思考级别（Thinking Effort）。两项功能可单独使用，也可一起使用。

## 安装

```bash
pi install npm:@ichi-h/pi-auto-router
```

## 使用

将下面的配置添加到 `~/.pi/agent/pi-auto-router.json`（若设置了 `PI_CODING_AGENT_DIR`，则使用该目录下的 `pi-auto-router.json`）或受信任项目的 `.pi/pi-auto-router.json`。在 Pi 中配置各提供商的身份验证，然后重启 Pi。

迁移时，将 `settings.json` 中 `autoRouter` 对象的内容移到同一目录的新文件，然后删除旧键。受信任项目的配置优先，对象递归合并，数组整体替换。

- **模型**：在 `/model` 中选择 `router/auto`，或用 `pi --model router/auto` 启动 Pi。
- **思考级别**：在 Pi 空闲时运行 `/thinking-auto on`，即可以 `thinkingAutoMode` 指定的频率自动选择思考级别。适用于 `router/auto` 或直接选中的聊天模型。运行 `/thinking-auto off` 可恢复手动选择，并清除已固定的级别；不带参数则切换状态。若要在打开会话时启用，请将 `thinkingAuto` 设为 `true`。

## 配置

以下示例使用默认判定频率。若要试用已安装版本尚未支持的配置，请参阅[开发](#开发)。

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
      "rule": "用于总结短文或修改措辞。"
    }
  ],
  "thinkingEffort": {
    "off": "简单查询。",
    "minimal": "只需一步明显的推断。",
    "low": "解决方法明确的常规工作。",
    "medium": "需要多步推理。",
    "high": "需要复杂的推理或验证。",
    "xhigh": "需要验证多个假设。",
    "max": "难度特别高的问题。"
  }
}
```

| 属性                     | 必填                      | 说明                                                                                                                                                                                                 |
| ------------------------ | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`             | 是                        | 两项功能共用的[判定模型](https://pi.dev/docs/latest/models#use-decision-models)。可使用 Pi 支持的任何 Jev 兼容模型。固定使用聊天模型、只自动选择思考级别时，仅此项必填。                             |
| `modelAutoMode`          | 否                        | `router/auto` 的判定频率：`once`（默认）复用第一次选择的模型；`always` 为每次用户请求选择模型。                                                                                                      |
| `thinkingAuto`           | 否                        | 启动或打开会话时启用思考级别的自动选择。默认为 `false`；仍可随时用 `/thinking-auto on` 启用。                                                                                                        |
| `thinkingAutoMode`       | 否                        | 启用自动选择后的判定频率：`once`（默认）在后续请求中复用第一次选择的级别；`always` 为每次用户请求选择级别。                                                                                          |
| `default`                | 使用 `router/auto` 时必填 | `router/auto` 必需的默认聊天模型。在没有匹配项、模型判定失败或所选候选模型不可用时使用。                                                                                                             |
| `default.thinkingEffort` | 否                        | 思考级别判定失败时使用的默认级别。未设置时使用 Pi 中当前选定的思考级别。                                                                                                                             |
| `models`                 | 否                        | 可选的聊天模型候选列表。用 `rule` 说明何时使用各模型。`provider` 和 `model` 的组合不得重复，也不能与 `default` 相同。项目配置中的数组会替换用户配置中的数组。用 `pi --list-models` 查看聊天模型 ID。 |
| `thinkingEffort`         | 否                        | 覆盖各级别的判定标准。未指定的级别沿用内置标准。                                                                                                                                                     |

## 行为

- `once` 会复用第一次确定的模型或级别，即使第一次使用的是默认值。启动或打开会话以及重新加载扩展时，会清除固定的选择。若固定的模型变得不可用，则在不可用期间使用 `default`。
- 只在作答模型支持的思考级别中选择。如果只支持一个级别，则不发送判定请求。若后续模型不支持固定的级别，Pi 会为该模型调整级别，但不会更改固定值。
- 判定使用判定标准和一条用户消息的文本（最多前 16,000 个字符），不发送图片或对话历史。需要判定但没有文本时，使用默认模型或备用思考级别。
- 工具调用后继续执行和重试时不会重新判定。对于上下文压缩等直接调用，`router/auto` 会尽可能复用最近一次成功响应的模型和级别，否则使用 `default` 和 Pi 中当前选定的思考级别。

## 开发

在仓库根目录运行 `pi -e ./packages/pi-auto-router` 可试用当前检出的版本。也在该目录运行测试，并检查模型列表中是否有 `router auto`：

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
