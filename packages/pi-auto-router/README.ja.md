# Pi Auto Router

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

Pi Auto Router は、新しいユーザー入力ごとにチャットモデルを選ぶ仮想モデル `router/auto` を追加します。Thinking Effort の自動判定は別の機能で、`router/auto` または直接選択した実モデルで有効にできます。Pi の組み込みプロバイダー、`models.json` で設定したプロバイダー、他の拡張機能が登録したプロバイダーに対応しています。

## 利用者向けガイド

### インストール

Pi Coding Agent 1.8.0 以降が必要です。パッケージが npm に公開された後は、次のコマンドでインストールできます。

```bash
pi install npm:@ichi-h/pi-auto-router
```

### 設定

モデルの振り分けや Thinking Effort の自動判定を使うには、ユーザー設定の `~/.pi/agent/settings.json`（`PI_CODING_AGENT_DIR` が設定されている場合は `$PI_CODING_AGENT_DIR/settings.json`）、または信頼済みプロジェクトの `.pi/settings.json` に `autoRouter` を追加します。Pi はオブジェクトをマージしますが、プロジェクトの `models` 配列はユーザー設定への追記ではなく置換です。編集後は Pi を再起動するか、`/reload` を実行してください。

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

| 項目             | 必須                         | 説明                                                                                                                                                                                                                                                                            |
| ---------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`     | はい                         | モデル選択と Thinking Effort の判定で共用します。既定値はありません。`provider` と `model` に、Pi で利用できる判定モデルの正確な ID を指定します。モデル ID に含まれる `/` もそのまま記述します。                                                                               |
| `default`        | `router/auto` を使う場合のみ | 明確に適した候補がない場合、またはモデル判定に失敗した場合に使用するチャットモデルです。`provider` と `model` を指定します。選択基準は固定で、`rule` は指定できません。任意の `thinkingEffort` は、Thinking Effort の自動判定が有効で、その判定に失敗した場合にのみ使用します。 |
| `models`         | いいえ                       | `default` 以外のチャットモデルです。各要素に `provider`、`model`、空でない `rule` を指定します。同じ `provider` と `model` の組み合わせは重複できません。空または省略時は、モデル判定を呼び出さずに `default` を使用します。                                                    |
| `thinkingEffort` | いいえ                       | レベルごとの判定基準です。省略したレベルは組み込み基準を使用します。指定できるキーは `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` です。`default.thinkingEffort` とは独立しています。                                                                              |

### 使い方と動作

`/model` で `router/auto` を選択するか、`pi --model router/auto` で起動します。チャットモデルの ID は `pi --list-models` で確認し、判定モデルとチャットモデルの認証は通常どおり Pi で設定してください。

`classifier` が未設定、不正、または Pi で利用できない場合、`router/auto` はエラーを返します。`models` が空の場合も、有効な `classifier` の設定が必要です。

分類器は、`models[].rule` に明確に合う候補のうち、最も適したモデルを選びます。該当する候補がなければ、警告なしで `default` を使用します。有効な `classifier` で判定リクエストが失敗した場合は、警告を出して `default` を使用します。

既定では、ルーターが選ぶのはチャットモデルだけです。Thinking Effort は Pi で選択したレベルを引き継ぎ、振り分け先の実モデルが対応するレベルに調整します。Thinking Effort の処理はモデル判定の成否とは独立しています。

### Thinking Effort の自動判定を有効にする

Pi が待機中に `/thinking-auto on` または `/thinking-auto off` で切り替えます。引数なしの `/thinking-auto` は現在の状態を反転させます。`router/auto` と直接選択した実モデルで利用でき、他の仮想モデルには対応していません。実モデルを直接選択する場合も、有効な `autoRouter.classifier` がなければ自動判定を有効にできません。実モデルは手動の Thinking Effort で引き続き使えます。セッションや拡張機能の起動時には無効に戻ります。

有効時にはフッターに `thinking: auto`、判定中は `thinking: auto (classifying…)`、レベル決定後はたとえば `thinking: auto → low` と表示されます。無効にするとこの追加表示だけが消え、Pi 標準のフッターは残ります。実モデルを直接選択している場合、自動で選ばれたレベルは実行中に適用され、実行が終了すると Pi の手動レベルに戻ります。

- `router/auto` で自動判定を有効にし、両方の判定が必要な場合は、モデル、Thinking Effort の順に別々に呼び出します。レベルの候補は振り分け先のモデルが対応するものだけです。`off` のみに対応するモデルでは、Thinking Effort の判定を呼び出しません。
- Thinking Effort の判定に失敗した場合は、設定済みの `default.thinkingEffort` を使い、省略されていれば Pi の手動レベルを使います。いずれも対象モデルが対応するレベルに調整します。モデル判定の失敗だけでは、この代替レベルは使いません。ユーザーがキャンセルした場合は、代替先に切り替えずに中断します。
- 各判定には、判定基準と、届けられたユーザーメッセージ 1 件のテキストを最大 16,000 文字まで渡します。実行中の指示（steering）やフォローアップも対象です。`router/auto` は最新の 1 件だけを判定します。実モデルを直接選択している場合は、複数のメッセージがまとめて届くと、それぞれを判定し、最後の結果を適用します。画像や会話履歴は送りません。ツール実行後の継続や再試行では再判定しません。
- コンテキスト圧縮の要約などで `router/auto` を直接呼び出す場合は、可能なら直近の正常応答のモデルと Thinking Effort を再利用します。再利用できない場合は、再判定せずに `default` のモデルと、そのモデルに合わせて調整した Pi の手動レベルを使います。

### 旧形式からの移行

1. 使用する判定モデルを `classifier` に明示します。既存の設定が有効な場合は、そのまま使えます。
2. `categories` を削除し、モデルごとに選ぶ条件を `models[].rule` にまとめます。同じモデルを複数カテゴリで使っていた場合は、ルールを 1 件に統合します。`default` は `models` に重複登録しません。
3. `router/auto` を使う場合は `default` を設定します。旧案の `fallback` は `default` に置き換え、`default.rule` があれば削除してください。Thinking Effort の自動判定に失敗したときに固定レベルを使う必要がなければ、`default.thinkingEffort` は削除できます。値が `auto` または空文字列の場合は、削除するか有効なレベルに置き換えてください。
4. Thinking Effort を自動判定するには、セッションごとに `/thinking-auto on` を実行します。判定基準をカスタマイズする場合は、変更したいレベルだけ `autoRouter.thinkingEffort` で上書きします。

## 開発者向けガイド

### ローカルで試す

リポジトリのルートで実行してください。

```bash
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
bun test packages/pi-auto-router
```

### パッケージ化と公開

```bash
npm pack ./packages/pi-auto-router
```

生成されたアーカイブの利用にビルド手順やワークスペースの依存関係は不要です。公開するには、公開権限のあるアカウントで `packages/pi-auto-router` 内から `npm publish` を実行してください。
