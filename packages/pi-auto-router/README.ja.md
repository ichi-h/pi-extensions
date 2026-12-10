# Pi Auto Router

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

## できること

Pi Auto Router は、入力に応じて次の2つを自動で選ぶ Pi の拡張機能です。

- **モデルの自動選択**：どのチャットモデルで回答するかを選びます。
- **Thinking Effort の自動選択**：回答するモデルの思考レベルを選びます。

2つの機能は単独でも、組み合わせても使えます。

## 使い方

1. **インストールする。** Pi Coding Agent 1.8.0 以降が必要です。このガイドはパッケージの 0.2.0 向けです。npm で 0.2.0 以降が利用できる場合は、次のコマンドでインストールします。リポジトリから試す方法は「開発者向け」を参照してください。

   ```bash
   pi install npm:@ichi-h/pi-auto-router
   ```

2. **設定を追加する。** 下の設定例を `~/.pi/agent/settings.json`（`PI_CODING_AGENT_DIR` を設定している場合はそのディレクトリ内の `settings.json`）、または信頼済みプロジェクトの `.pi/settings.json` に追加します。各プロバイダーの認証を Pi で設定し、Pi を再起動するか `/reload` を実行します。
3. **使う機能を有効にする。**
   - モデルを自動で選ぶには、`/model` で `router/auto` を選択します。`pi --model router/auto` で起動することもできます。
   - Thinking Effort を自動で選ぶには、Pi の待機中に `/thinking-auto on` を実行します。`router/auto` でも、直接選んだチャットモデルでも使えます。`/thinking-auto off` で無効にでき、引数なしでは状態を切り替えます。

## 設定例

```json
{
  "autoRouter": {
    "classifier": { "provider": "typesafe", "model": "jev-latest" },
    "default": {
      "provider": "openai",
      "model": "gpt-5.4",
      "thinkingEffort": "medium"
    },
    "models": [
      {
        "provider": "openai",
        "model": "gpt-5.4-mini",
        "rule": "短い文章の要約や文面の修正など、範囲が明確で判断の少ない依頼に使う。"
      }
    ],
    "thinkingEffort": {
      "high": "原因が不明な不具合の調査や、複数の仮説を検証する必要がある依頼に使う。"
    }
  }
}
```

- **`classifier`**：両機能で使う[判定モデル](https://pi.dev/docs/latest/models#use-decision-models)です。通常のチャットモデルでは代用できません。例の `typesafe/jev-latest` には `TYPESAFE_API_KEY` が必要です。
- **`default`**：`router/auto` を使う場合に必須の、既定のチャットモデルです。チャットモデルを固定して Thinking Effort だけを自動で選ぶ場合、必須なのは `classifier` だけです。
- **`models`**：振り分け先の候補です。省略できます。各候補の `rule` に使う条件を書きます。`default` を含めて、同じ `provider` と `model` の組み合わせは重複できません。プロジェクトの `autoRouter.models` 配列はユーザー設定の配列を置き換えます。
- **`thinkingEffort`**：思考レベルごとの判定基準を上書きします。指定できるキーは `off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` です。省略したレベルには組み込みの基準が適用されます。
- **`default.thinkingEffort`**：思考レベルの判定に失敗した場合に使うレベルです。省略した場合は Pi の手動レベルを使います。

`provider` と `model` には Pi に登録された ID をそのまま指定します。チャットモデルの ID は `pi --list-models` で確認できます。

## 詳細仕様

### モデルの自動選択

新しい入力に `rule` が明確に合う候補のうち、判定モデルが最適な候補を選びます。候補が設定されていないか、条件に合う候補がなければ `default` を使います。モデルの判定に失敗した場合や、選ばれた候補が使えない場合も、警告して `default` を使います。ただし、`classifier` や `default` 自体が設定や認証の問題で使えない場合はエラーになります。

### Thinking Effort の自動選択

自動選択は既定で無効です。新しいセッションを開始したり、`/reload` を実行したりすると無効に戻ります。無効のときは、Pi の手動レベルを回答するモデルが対応する範囲に調整して使います。

`router/auto` と併用すると、先にチャットモデルを選び、そのモデルが対応するレベルから別の判定で選びます。対応レベルが一つだけなら判定は行いません。判定に失敗した場合に使うレベルも、回答するモデルの対応範囲に調整します。

フッターには選ばれたレベルが表示されます。チャットモデルを直接選んでいる場合、自動で選ばれたレベルは実行中だけ適用されます。判定モデル自体が利用できなくなった場合は、自動選択を無効にして手動レベルで続行します。

### 判定に使うデータ

判定モデルに送るのは、判定基準とユーザーメッセージ1件のテキスト（先頭16,000文字まで）です。`router/auto` は最新のユーザーメッセージを使います。画像や会話履歴は送りません。

実行中に追加した指示やフォローアップも対象ですが、ツール実行後の継続や再試行では再判定しません。コンテキスト圧縮などで `router/auto` が使われる場合は、直近の正常応答のモデルと思考レベルを再利用し、再利用できなければ `default` と手動レベルを使います。

## 開発者向け

リポジトリのルートで `pi -e ./packages/pi-auto-router` を実行すると、npm に公開されていない版も試せます。テストと `router/auto` の登録確認もルートで実行します。

```bash
bun test packages/pi-auto-router
pi --offline --no-extensions -e ./packages/pi-auto-router --list-models router/auto
```
