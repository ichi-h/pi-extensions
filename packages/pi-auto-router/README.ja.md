# Pi Auto Router

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

入力に応じてチャットモデルや思考レベル（Thinking Effort）を自動で選びます。どちらか一方だけでも使えます。

## インストール

```bash
pi install npm:@ichi-h/pi-auto-router
```

## 使い方

下の `autoRouter` 設定を `~/.pi/agent/settings.json`（`PI_CODING_AGENT_DIR` を設定している場合はその中の `settings.json`）、または信頼済みプロジェクトの `.pi/settings.json` に追加します。Pi で各プロバイダーの認証を設定し、Pi を再起動します。

- **モデル**：`/model` で `router/auto` を選ぶか、`pi --model router/auto` で起動します。
- **Thinking Effort**：Pi の待機中に `/thinking-auto on` を実行すると、次のリクエストに限り思考レベルを自動で選びます。`router/auto` でも、直接選んだチャットモデルでも使えます。`off` で取り消し、引数なしで切り替えます。有効になったことと選ばれたレベルはチャット欄に表示されます。

## 設定

```json
{
  "autoRouter": {
    "classifier": { "provider": "typesafe", "model": "jev-latest" },
    "thinkingAuto": false,
    "default": {
      "provider": "openai",
      "model": "gpt-5.4",
      "thinkingEffort": "medium"
    },
    "models": [
      {
        "provider": "openai",
        "model": "gpt-5.4-mini",
        "rule": "短い文章の要約や文面の修正に使う。"
      }
    ],
    "thinkingEffort": {
      "off": "簡単な調べ物。",
      "minimal": "明らかな推論が1回で済む依頼。",
      "low": "解決方法が明確な定型作業。",
      "medium": "複数の推論を要する依頼。",
      "high": "複雑な推論や検証を要する依頼。",
      "xhigh": "複数の仮説を検証する必要がある依頼。",
      "max": "特に難度の高い問題。"
    }
  }
}
```

| 項目 | 必須 | 説明 |
| --- | --- | --- |
| `classifier` | はい | 両機能で共用する[判定モデル](https://pi.dev/docs/latest/models#use-decision-models)。Pi で使える Jev 互換モデルを指定します。チャットモデルを固定して Thinking Effort だけを自動で選ぶ場合は、この項目だけが必須です。 |
| `thinkingAuto` | いいえ | セッションを開始または開いたとき、最初のリクエストの思考レベルを自動で選びます。既定値は `false` です。 |
| `default` | `router/auto` の場合 | `router/auto` で必須の既定のチャットモデル。条件に合う候補がない、判定に失敗した、または選んだ候補を利用できない場合に使います。 |
| `default.thinkingEffort` | いいえ | 思考レベルの判定に失敗した場合の既定値。未指定なら Pi で現在選択している思考レベルを使います。 |
| `models` | いいえ | チャットモデルの候補（任意）。`rule` に使う条件を指定します。`provider` と `model` の組み合わせは `default` を含めて重複できません。プロジェクトの配列はユーザー設定の配列を置き換えます。チャットモデルの ID は `pi --list-models` で確認できます。 |
| `thinkingEffort` | いいえ | レベル別の判定基準を上書きします。省略したレベルには組み込みの基準が適用されます。 |

## 動作

- 思考レベルは回答するモデルが対応する範囲から選びます。対応レベルが一つだけなら判定を行いません。
- 判定には、判定基準とユーザーメッセージ1件のテキスト（先頭16,000文字まで）を使います。画像や会話履歴は送りません。テキストがなければ判定せず、既定のモデルや思考レベルを使います。
- ツール実行後の継続や再試行では再判定しません。コンテキスト圧縮などの直接呼び出しでは、`router/auto` は直近の正常応答のモデルと思考レベルを再利用し、できなければ `default` と Pi で現在選択している思考レベルを使います。

## 開発者向け

リポジトリのルートで `pi -e ./packages/pi-auto-router` を実行すると、チェックアウトした版を試せます。テストと、モデル一覧に `router auto` が表示されることの確認も同じ場所で行います。

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
