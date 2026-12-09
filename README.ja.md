# pi-extensions

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

Pi Coding Agent 向けパッケージの Bun ワークスペースです。各パッケージは `packages/` 以下にあり、`package.json` の `pi` フィールドで Pi のリソースを宣言します。

## 開発

[Bun](https://bun.com/) をインストールしたうえで、次のコマンドを実行してください。

```bash
bun install --frozen-lockfile
bun test
```

開発ツールは `nix develop` でも利用できます。拡張機能を読み込むには、別途 [Pi](https://pi.dev/) をインストールしてください。

## パッケージ

- [`@ichi-h/pi-auto-router`](packages/pi-auto-router/README.ja.md)：`settings.json` のルールに従って、Pi のカタログにある任意のプロバイダーのモデルにプロンプトを振り分けます。

## ライセンス

このプロジェクトは [MIT ライセンス](LICENSE)のもとで公開されています。Copyright © 2026 ichi-h.
