# pi-extensions

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

Pi Coding Agent 向けパッケージの Bun ワークスペースです。各パッケージは `packages/` 以下にあり、`package.json` の `pi` フィールドで Pi のリソースを宣言します。

## 開発

[Bun](https://bun.com/) をインストールしたうえで、次のコマンドを実行してください。

```bash
bun install --frozen-lockfile
bun test
```

flakes を有効にした Nix があれば、Bun をグローバルにインストールせずに、開発シェルの Bun を利用できます。

```bash
nix develop --command bun install --frozen-lockfile
nix develop --command bun test
```

どちらの方法でも、拡張機能を読み込むには別途 [Pi](https://pi.dev/) をインストールしてください。

## パッケージ

- [`@ichi-h/pi-auto-router`](packages/pi-auto-router/README.ja.md)：`settings.json` のルールに従ってチャットモデルを選びます。思考レベルの自動選択は別に有効化できます。

## ライセンス

このプロジェクトは [MIT ライセンス](LICENSE)のもとで公開されています。Copyright © 2026 ichi-h.
