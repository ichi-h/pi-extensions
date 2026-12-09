# Pi Auto Router

[English](README.md) · [日本語](README.ja.md) · **简体中文**

Pi Auto Router 添加了虚拟模型 `router/auto`。它使用判定模型对提示词进行分类，再将其路由到 Pi 模型目录中任意提供商的聊天模型。它支持内置提供商、在 `models.json` 中配置的提供商，以及其他扩展注册的提供商。

## 用户指南

### 安装

需要 Pi Coding Agent 1.8.0 或更高版本，并且需要虚拟模型 API 和用于读取生效设置的 API。软件包发布到 npm 后，可运行以下命令安装：

```bash
pi install npm:@ichi-h/pi-auto-router
```

### 配置

在 Pi 的 `settings.json` 中添加 `autoRouter`。用户设置使用 `~/.pi/agent/settings.json`（如果设置了 `PI_CODING_AGENT_DIR`，则使用 `$PI_CODING_AGENT_DIR/settings.json`）；受信任的项目使用 `.pi/settings.json`。Pi 会合并项目设置和用户设置，包括各个类别的条目。编辑文件后，请重启 Pi 或运行 `/reload`。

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

### 配置项参考

表中的路径都相对于 `autoRouter`。请将 `[category]` 替换为自定义的类别名称，例如 `code-review`。

| 属性                                | 类型   | 是否必填           | 说明                                                                                                                                                                                                                                                      |
| ----------------------------------- | ------ | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provider`                          | 字符串 | 每个模型引用都必填 | 在 Pi 中注册的准确提供商 ID。在 `classifier`、`default` 和各类别的配置中，与 `model` 一起设置。                                                                                                                                                           |
| `model`                             | 字符串 | 每个模型引用都必填 | `provider` 下的准确模型 ID。请保留 ID 中的 `/`，不要在前面添加提供商 ID。`default` 和各类别必须指向实际聊天模型，而非虚拟模型。                                                                                                                           |
| `thinkingEffort`                    | 字符串 | 否                 | 在 `default` 或 `categories.[category]` 中设置，不用于 `classifier`。固定级别：`off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。路由器原样传递固定值，Pi 会调整目标模型不支持的级别。设置为 `auto`、留空或省略时，自动判定思考级别。            |
| `classifier`                        | 对象   | 否                 | 指向 Pi 中类型为 `classifier` 的判定模型，而非聊天模型。每次判定会收到最近一条用户消息中最多 16,000 个字符的文本，以及该次判定的选择标准。如果省略，将直接使用备用路由，不会发送文本进行分类。模型 ID 请参阅 Pi 模型文档的 **Use decision models** 一节。 |
| `default`                           | 对象   | 未配置任何类别时   | 在跳过分类、分类失败或未选中已配置类别时使用的备用路由，也用于上下文压缩摘要等直接调用。如果省略，则使用第一个已配置类别的模型作为备用模型。                                                                                                              |
| `categories`                        | 对象   | 省略 `default` 时  | 将类别名称映射到路由。省略 `default` 时至少配置一个类别。如果此对象为空或未配置，则仅跳过类别判定。                                                                                                                                                       |
| `categories.[category]`             | 对象   | 否                 | 定义一条具名路由。通过 `provider` 和 `model` 指定目标，也可以设置 `description` 和 `thinkingEffort`。                                                                                                                                                     |
| `categories.[category].description` | 字符串 | 否                 | 告诉分类器何时选择该类别。省略时使用类别名称。                                                                                                                                                                                                            |

### 使用路由器

通过 `/model` 选择 `router/auto`，或者用 `pi --model router/auto` 启动 Pi。使用 `pi --list-models` 查找聊天模型 ID，并按 Pi 的常规方式配置提供商的身份验证。如果选中的聊天模型不在目录中，或者没有有效的身份验证凭据，Pi 会报错，而不会切换到其他模型。

自动判定思考级别时，路由器先确定目标聊天模型，再向同一个判定模型提出另一个问题。候选级别仅限目标模型支持的级别。如果类别和思考级别都需要判定，则调用判定模型两次。判定依据是任务的复杂性、明确程度、不确定性、推理深度、探索范围、验证需求和失败影响，不以任务类型或工作量为准。应选择能达到所需质量的最低级别。

在同一会话分支上，只要目标仍符合设置，路由器就会复用已选中的目标，但会针对每条新用户提示重新判定思考级别。如果目标只支持一个级别，则不再询问判定模型。没有用户文本或无法取得有效判定结果时，以 `medium` 为默认值，并按目标支持的级别调整。上下文压缩摘要等直接调用使用备用路由，不进行自动判定。工具调用后的后续处理和重试会沿用当前轮次的模型和思考级别。

## 开发者指南

### 试用本地代码

若要在不更改软件包设置的情况下试用此扩展，请在仓库根目录运行：

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```

### 打包和发布

在仓库根目录运行：

```bash
npm pack ./packages/pi-auto-router
```

生成的归档包无需构建，运行时也不需要工作区依赖项。发布时，请使用有权在该软件包作用域下发布的账号，在 `packages/pi-auto-router` 目录内运行 `npm publish`。
