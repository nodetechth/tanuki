# Word Requests Workflow

未登録単語検索で記録された `word_requests` を運用するための手順です。

## 目的

ユーザーが検索した未登録単語を定期的に確認し、追加すべき単語を単語DBへ入れた後、リクエスト状態を更新します。

状態は3つです。

| status | meaning |
| --- | --- |
| `pending` | 未対応。追加候補 |
| `added` | 単語DBへ追加済み |
| `dismissed` | 追加しない判断 |

## 使うコマンド

```bash
npm run db:word-requests
```

このコマンドは `.env.local` の以下を使います。

```bash
NEXT_PUBLIC_SUPABASE_URL=...
SUPABASE_SERVICE_ROLE_KEY=...
```

`SUPABASE_SERVICE_ROLE_KEY` は強い権限のキーです。
GitHubへpushしないでください。

## Step 1. pendingの未登録単語をCSV出力する

```bash
npm run db:word-requests -- --status pending --format csv --output exports/word-requests-pending.csv
```

出力されるCSV:

| column | meaning |
| --- | --- |
| `query` | 検索された単語 |
| `status` | 現在の状態 |
| `count` | リクエスト回数 |
| `userCount` | リクエストしたユーザー数 |
| `firstRequestedAt` | 最初に検索された日時 |
| `lastRequestedAt` | 最後に検索された日時 |
| `requestIds` | 対象リクエストID |

基本的には `count` が多い単語から追加します。

## Step 2. JSONで確認する

CSVではなくJSONで見たい場合:

```bash
npm run db:word-requests -- --status pending --format json
```

全ステータスを見たい場合:

```bash
npm run db:word-requests -- --status all --format json
```

## Step 3. AIで追加可否の下チェックをする

管理画面を作る前の暫定運用として、pendingの上位単語をAIにまとめて見てもらえます。
このコマンドは実行した時だけOpenAI APIを使うため、その時だけAI費用が発生します。
ユーザーが検索した瞬間にはAIを呼びません。

```bash
npm run db:word-requests -- --ai-check --status pending --limit 50 --output exports/word-requests-ai-check.json
```

CSVで見たい場合:

```bash
npm run db:word-requests -- --ai-check --status pending --limit 50 --format csv --output exports/word-requests-ai-check.csv
```

出力される主な項目:

| column | meaning |
| --- | --- |
| `query` | ユーザーが検索した未登録語 |
| `decision` | `approve` / `review` / `reject` |
| `suggestedHeadword` | 登録するなら見出し語にした方がよい単語 |
| `category` | common_word / inflected_form / typo_or_nonword など |
| `reasonJa` | 判断理由 |

判断の使い方:

- `approve`: 追加候補にしてよい
- `review`: 管理者が確認して決める
- `reject`: タイポ、不自然な語、固有名詞、不適切語などの可能性が高い

AIチェックは「事前仕分け」です。
最終的に単語DBへ入れるかどうかは、管理者が確認して決めます。

## Step 4. 追加する単語を決める

CSVを見て、追加する単語を決めます。

例:

```text
postpone
receipt
available
```

追加しない単語の例:

- タイポ
- 日本語
- 長すぎるフレーズ
- 固有名詞
- 不適切な語

## Step 5. 単語DBへ追加する

追加対象が決まったら、単語生成フローで `words` へ入れます。例文は `definitions[].examples` に意味ごとに保存します。

手順:

```text
docs/content/word-dictionary-workflow.md
```

単語DBへ入れた後、各意味に最低1つの例文が揃っているか確認します。

```bash
npm run db:check-word-examples
```

## Step 6. 追加済みにする

まずdry-runで確認します。

```bash
npm run db:word-requests -- --mark-added --words postpone,receipt,available
```

問題なければ、`--dry-run false` を付けて更新します。

```bash
npm run db:word-requests -- --mark-added --words postpone,receipt,available --dry-run false
```

単語リストをファイルで渡す場合:

```bash
npm run db:word-requests -- --mark-added --words-file exports/added-words.txt --dry-run false
```

`exports/added-words.txt` の例:

```text
postpone
receipt
available
```

デフォルトでは、同じ `query` の `pending` のみ `added` にします。
過去に `dismissed` にしたものも含めて更新したい場合だけ、`--includeAll true` を使います。

```bash
npm run db:word-requests -- --mark-added --words postpone --includeAll true --dry-run false
```

## Step 7. 追加しない単語をdismissedにする

まずdry-runで確認します。

```bash
npm run db:word-requests -- --mark-dismissed --words typo-word
```

問題なければ更新します。

```bash
npm run db:word-requests -- --mark-dismissed --words typo-word --dry-run false
```

個別IDで更新したい場合:

```bash
npm run db:word-requests -- --mark-dismissed --ids id1,id2 --dry-run false
```

## 運用頻度

MVP初期は週1回がおすすめです。

初期は単語DBが少ないため、未登録検索が多く出ます。
そのため、以下のように進めます。

1. 週1回CSV出力
2. 上位20-50語をAIチェック
3. AI結果を見て追加候補を決める
4. 単語生成
5. `db:upsert-words`
6. `db:check-word-examples`
7. `db:word-requests --mark-added`

## 将来的な管理画面

管理画面を作る場合は、以下の機能があれば十分です。

- pending一覧
- count順ソート
- query検索
- added / dismissed への変更
- 単語DBに存在するかの表示
- CSV export

ただしMVPではCLI運用で十分です。
