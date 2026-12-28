# pi-extensions

[English](README.md) · [日本語](README.ja.md) · **简体中文**

这是一个用于管理 Pi Coding Agent 软件包的 Bun 工作区。每个软件包都位于 `packages/` 下，并在其 `package.json` 的 `pi` 字段中声明 Pi 资源。

## 开发

安装 [Bun](https://bun.com/) 后，运行以下命令：

```bash
bun install --frozen-lockfile
bun test
```

如果已安装 Nix 并启用了 flakes，可以直接使用开发环境中的 Bun，无需全局安装：

```bash
nix develop --command bun install --frozen-lockfile
nix develop --command bun test
```

无论使用哪种方式，要加载扩展，都需要另行安装 [Pi](https://pi.dev/)。

## 软件包

- [`@ichi-h/pi-auto-router`](packages/pi-auto-router/README.zh-CN.md)：根据 `settings.json` 中的规则选择聊天模型。自动选择思考级别可单独开启。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。Copyright © 2026 ichi-h.
