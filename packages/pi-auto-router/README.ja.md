# Pi Auto Router

[![npm](https://img.shields.io/npm/v/@ichi-h/pi-auto-router)](https://www.npmjs.com/package/@ichi-h/pi-auto-router)

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

入力に応じてチャットモデルや思考レベル（Thinking Effort）を自動で選びます。どちらか一方だけでも使えます。

## インストール

```bash
pi install npm:@ichi-h/pi-auto-router
```

## 使い方

下の設定を `~/.pi/agent/pi-auto-router.json`（`PI_CODING_AGENT_DIR` を設定している場合はその中の `pi-auto-router.json`）、または信頼済みプロジェクトの `.pi/pi-auto-router.json` に追加します。Pi で各プロバイダーの認証を設定し、Pi を再起動します。

移行するには、`settings.json` の `autoRouter` オブジェクトの中身を同じディレクトリの新しいファイルに移し、旧キーを削除します。信頼済みプロジェクトの設定が優先され、オブジェクトは再帰的に統合され、配列は置き換わります。

- **モデル**：`/model` で `router/auto` を選ぶか、`pi --model router/auto` で起動します。
- **Thinking Effort**：Pi の待機中に `/thinking-auto on` を実行すると、`thinkingAutoMode` で指定した頻度で思考レベルを自動選択します。`router/auto` でも、直接選んだチャットモデルでも使えます。`/thinking-auto off` で手動選択に戻り、固定した思考レベルも解除されます。引数なしで有効・無効を切り替えられます。セッションを開いたときから有効にするには、`thinkingAuto` を `true` にします。

## 設定

以下の例では、判定頻度に既定値を指定しています。インストール済みの版にない設定を試すには、[開発者向け](#開発者向け)を参照してください。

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
```

| 項目                     | 必須                 | 説明                                                                                                                                                                                                                                                 |
| ------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classifier`             | はい                 | 両機能で共用する[判定モデル](https://pi.dev/docs/latest/models#use-decision-models)。Pi で使える Jev 互換モデルを指定します。チャットモデルを固定して Thinking Effort だけを自動で選ぶ場合は、この項目だけが必須です。                               |
| `modelAutoMode`          | いいえ               | `router/auto` の判定頻度。`once`（既定値）は最初に選んだモデルを再利用し、`always` はユーザーリクエストごとにモデルを選びます。                                                                                                                      |
| `thinkingAuto`           | いいえ               | セッションを開始または開いたとき、思考レベルの自動選択を有効にします。既定値は `false` です。`false` でも `/thinking-auto on` で有効にできます。                                                                                                     |
| `thinkingAutoMode`       | いいえ               | 自動選択が有効なときの判定頻度。`once`（既定値）は最初に選んだレベルを後続のリクエストでも再利用し、`always` はユーザーリクエストごとにレベルを選びます。                                                                                            |
| `default`                | `router/auto` の場合 | `router/auto` で必須の既定のチャットモデル。条件に合う候補がない、判定に失敗した、または選んだ候補を利用できない場合に使います。                                                                                                                     |
| `default.thinkingEffort` | いいえ               | 思考レベルの判定に失敗した場合の既定値。未指定なら Pi で現在選択している思考レベルを使います。                                                                                                                                                       |
| `models`                 | いいえ               | チャットモデルの候補（任意）。`rule` に使う条件を指定します。`provider` と `model` の組み合わせは `default` を含めて重複できません。プロジェクトの配列はユーザー設定の配列を置き換えます。チャットモデルの ID は `pi --list-models` で確認できます。 |
| `thinkingEffort`         | いいえ               | レベル別の判定基準を上書きします。省略したレベルには組み込みの基準が適用されます。                                                                                                                                                                   |

## 動作

- `once` では、既定値にフォールバックした場合も含め、最初に確定したモデルまたは思考レベルを再利用します。セッションを開始または開いたときや、拡張機能をリロードしたときに固定を解除します。固定したモデルが使えなくなった場合は、利用できるようになるまで `default` を使います。
- 思考レベルは回答するモデルが対応する範囲から選びます。対応レベルが一つだけなら判定を行いません。後続のモデルが固定したレベルに対応していない場合は、そのモデルに合わせてレベルを調整します。固定値自体は変更しません。
- 判定には、判定基準とユーザーメッセージ1件のテキスト（先頭16,000文字まで）を使います。画像や会話履歴は送りません。判定が必要なときにテキストがなければ、既定のモデルや思考レベルを使います。
- ツール実行後の継続や再試行では再判定しません。コンテキスト圧縮などの直接呼び出しでは、`router/auto` は直近の正常応答のモデルと思考レベルを再利用し、できなければ `default` と Pi で現在選択している思考レベルを使います。

## 開発者向け

リポジトリのルートで `pi -e ./packages/pi-auto-router` を実行すると、チェックアウトした版を試せます。テストと、モデル一覧に `router auto` が表示されることの確認も同じ場所で行います。

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
