# pi-extensions

[English](README.md) · [日本語](README.ja.md) · **简体中文**

这是一个用于管理 Pi Coding Agent 软件包的 Bun 工作区。每个软件包都位于 `packages/` 下，并在其 `package.json` 的 `pi` 字段中声明 Pi 资源。

## 开发

安装 [Bun](https://bun.com/) 后，运行以下命令：

```bash
bun install --frozen-lockfile
bun test
```

也可以通过 `nix develop` 进入提供开发工具的环境。要加载扩展，请另外安装 [Pi](https://pi.dev/)。

## 软件包

- [`@ichi-h/pi-auto-router`](packages/pi-auto-router/README.zh-CN.md)：根据 `settings.json` 中的规则，将提示词路由到 Pi 模型目录中任意提供商的模型。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。Copyright © 2026 ichi-h.
