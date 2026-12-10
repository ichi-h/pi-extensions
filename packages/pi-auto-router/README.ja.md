# Pi Auto Router

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

Pi Auto Router は仮想モデル `router/auto` を追加します。新しいユーザープロンプトごとに判定モデルを使い、設定したルールに最も合うチャットモデルと、必要な Thinking Effort を選びます。Pi の組み込みプロバイダー、`models.json` で設定したプロバイダー、他の拡張機能が登録したプロバイダーに対応しています。

## 利用者向けガイド

### インストール

Pi Coding Agent 1.8.0 以降が必要です。パッケージが npm に公開された後は、次のコマンドでインストールできます。

```bash
pi install npm:@ichi-h/pi-auto-router
```

### 設定

ユーザー設定の `~/.pi/agent/settings.json`（`PI_CODING_AGENT_DIR` が設定されている場合は `$PI_CODING_AGENT_DIR/settings.json`）、または信頼済みプロジェクトの `.pi/settings.json` に `autoRouter` を追加します。Pi はオブジェクトをマージしますが、プロジェクトの `models` 配列はユーザー設定への追記ではなく置換です。編集後は Pi を再起動するか、`/reload` を実行してください。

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

| 項目             | 必須   | 説明                                                                                                                                                                                                                                   |
| ---------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`     | はい   | 判定に使用する Pi の分類モデル。`provider` と `model` に正確な ID を指定します。モデル ID に `/` が含まれていても、そのまま指定します。                                                                                                    |
| `default`        | はい   | 通常の判定候補と、判定失敗時の退避先を兼ねるチャットモデル。`provider`、`model`、モデルが対応する固定の `thinkingEffort` が必須です。`rule` を省略すると、他の候補が明確に適していない場合にこのモデルを選ぶ組み込み基準が使われます。 |
| `models`         | いいえ | `default` 以外のチャットモデル。各要素に `provider`、`model`、空でない `rule` を指定します。同じ `provider` ＋ `model` の組み合わせは重複できません。空または省略時は Thinking Effort のみ判定します。                                 |
| `thinkingEffort` | いいえ | レベルごとの判定基準。省略したレベルは組み込み基準を使用します。指定できるキーは `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` です。`default.thinkingEffort` とは独立しています。                                         |

### 使い方と動作

`/model` で `router/auto` を選択するか、`pi --model router/auto` で起動します。チャットモデルの ID は `pi --list-models` で確認し、判定モデルとチャットモデルの認証は通常どおり Pi で設定してください。

- 新しいユーザー入力ごとに、直近のユーザーメッセージのテキストを最大 16,000 文字と判定基準を `classifier` に渡し、モデルと Thinking Effort を 1 回の判定呼び出しで別々に質問します。判定されたレベルが選択モデルで非対応の場合は、Pi 標準のルールで調整します。通常の判定で `default` が選ばれた場合も、判定されたレベルを使います。
- タイムアウト、無効な判定結果、画像のみの入力などで判定できない場合は、理由と退避先を警告し、設定済みの `default` のモデルと Thinking Effort をセットで使います。ユーザーによるキャンセルは退避せずに中断します。
- ツール実行後の継続や再試行では、同じターンのペアを引き継ぎます。圧縮の要約などの直接呼び出しでは、直近に正常応答したモデルと Thinking Effort を再利用します。まだ正常応答がなければ、再判定や警告なしで `default` の設定を使います。

### 旧形式からの移行

1. `classifier` に `provider` と `model` の両方を指定します。すでに両方を設定している場合は、そのまま使用できます。
2. `categories` を削除し、モデルごとに選ぶ条件を `models[].rule` にまとめます。同じモデルを複数カテゴリで使っていた場合は、ルールを 1 件に統合します。`default` は `models` に重複登録しません。
3. `default` を明示し、`thinkingEffort` をそのモデルが対応する固定値に変更します。`auto`、空文字列、省略は使えません。旧案の `fallback` も `default` に置き換えてください。カテゴリごとの固定レベルに代わり、判定基準を変えたいレベルだけ `autoRouter.thinkingEffort` で上書きします。

## 開発者向けガイド

### ローカルで試す

リポジトリのルートで実行してください。

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
bun test packages/pi-auto-router
```

### 判定方式の比較

同じ判定モデル・同じルールで、人手ラベルを付けたプロンプト群に対し、2 問を 1 回で送る方式と、モデルを選んでから対応レベルだけを質問する逐次方式を比較します。モデルの正解率と方式間の一致率、Effort の過小判定率（特に難しい依頼）、非対応レベルの調整率、退避率、判定呼び出し合計の入力トークン数と待ち時間（p50/p95）を記録します。新規ターンごとの比較と、モデル判定を分岐内で再利用していた旧版との会話全体の比較は分けて集計してください。[TypeSafe の複数質問の例](https://docs.typesafe.ai/cookbooks/parallel_questions.md)も参照できます。

### パッケージ化と公開

```bash
npm pack ./packages/pi-auto-router
```

生成されたアーカイブの利用にビルド手順やワークスペースの依存関係は不要です。公開するには、公開権限のあるアカウントで `packages/pi-auto-router` 内から `npm publish` を実行してください。
