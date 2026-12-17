# Word Dictionary Workflow

Tanukiの単語検索で使う `words` を安全に投入するための手順です。旧仕様の `word_examples` は互換用に残していますが、新規作成では `definitions[].examples` を正本にします。

## まず結論

単語DB投入は、必ず以下の順番で行います。

1. 単語生成結果JSONを用意する
2. ローカルで「各意味に最低1つの例文」が揃っているかdry-run確認する
3. 問題がなければSupabaseへupsertする
4. 本番DB上でも意味別例文の欠損がないか確認する
5. アプリの検索画面で数語を実際に検索する

DBへ書き込むコマンドは `--dry-run false` を付けた時だけ実行されます。
何も付けない場合はdry-runなので、DBは変更されません。

## 単語データの生成（2026-12-17〜）

単語データは `npm run words:build` で作ります。2段階で生成し、最後にAIを使わない機械チェックを行います。

| 段階 | モデル | 作る内容 |
| --- | --- | --- |
| 1 | `gpt-6-luna`（OpenAI Batch） | カタカナ読み、IPA、意味（最大6個・よく使う順）、意味ごとの例文と場面タグ、類義語 |
| 2 | `claude-sonnet-5-5`（Anthropic Message Batches） | `usage`（使い方・よく使う形・ニュアンス・よくある間違い）を書き、段階1の誤り（不自然な訳、意味と合わない例文、カタカナ表記の揺れ）を修正 |
| 3 | 機械チェック（AI不使用） | 形式・欠け・カタカナ・IPA・例文の長さなどを確認。不合格の語だけ即時APIで1回作り直す |

モデル選定の経緯: `gpt-4.1-mini` は2027-01-14に提供終了。OpenAI・Anthropic・Googleの9モデルを同じ10語で比較し、品質と費用のバランスから「luna＋Sonnet」に決定（比較スクリプト: `scripts/tanuki-word-gen/compare_models.mjs`、`refine_with_claude.mjs`）。費用の目安は1,000語あたり約7〜8ドル（Batch料金）。

```bash
# 記事から未登録の単語を抽出（登録済みの見出し語は除外）。新しい run フォルダができる
npm run words:build -- extract --from-db true
# 単語を直接指定する場合（未登録単語リクエストの追加など）
npm run words:build -- extract --words postpone,receipt,available

# 生成。Batchは数分〜最大24時間。止めても同じ --run で再実行すれば続きから再開する
npm run words:build -- generate --run scripts/tanuki-word-gen/output/dictionary-run-<日時>
# 少数を急ぎで作る場合は即時API（料金は2倍）
npm run words:build -- generate --run <runフォルダ> --mode sync
```

run フォルダには `words.json`（対象語）、`stage1.json` / `stage2.json`（各段階の結果）、`final.json`（登録用）、`report.json`（作り直し・警告・Claudeの修正件数・概算費用）が出ます。`final.json` を下の Step 1 以降の手順でDBへ入れます。

抽出は `wink-lemmatizer` で原形にそろえます（libraries → library）。complicated のように原形に戻すと意味が変わる語は、スクリプト内の `LEMMA_OVERRIDES` で見出し語を指定します。

## 対象テーブル

事前に以下のmigrationがSupabaseへ適用されている必要があります。

```text
supabase/20260503_word_dictionary.sql
```

このmigrationが未適用の場合、`npm run db:check-word-examples` で以下のようなエラーになります。

```text
Could not find the table 'public.words' in the schema cache
```

この場合は、まずSupabase SQL Editorで `supabase/20260503_word_dictionary.sql` を適用してから、再度チェックしてください。

### words

単語そのものの情報を保存します。

| JSON | DB |
| --- | --- |
| `word` | `headword` |
| `phonetic_jp` | `phonetic_jp` |
| `stress` / `ipa` | `ipa` |
| `definitions` | `definitions` |
| `usage` | `usage` |
| `usage_notes` | `usage_notes`。後方互換用。新規生成では `usage.core` と同じ内容を入れる |
| `synonyms` | `synonyms` |

### definitions[].examples

例文は `definitions` の各意味に紐づけます。レベル別・試験別に無理やり例文を増やすのではなく、その意味で自然に使える `casual` / `business` だけを保存します。

各 `definitions[]` には `common_scenes` も入れます。これは単語全体ではなく、その意味がどんな場面でよく使われるかを表す短いタグです。単語検索結果ページでは、意味の下に「よく使う場面:」のチップとして表示します。

| context | 用途 |
| --- | --- |
| `casual` | 日常会話で自然に使う例文 |
| `business` | 仕事の場面で自然に使う例文 |

各意味には最低1つの例文が必要です。両方が自然なら両方入れます。どちらかが不自然な場合は片方だけで構いません。

各意味には `common_scenes` を2〜4個入れます。文章ではなく「回転軸」「方針転換」「請求書」のような短い名詞句にします。できれば10文字以内にし、「〜するとき」「〜の場合」のような説明文にはしません。

旧 `word_examples` テーブルは過去データ互換用です。新規の一括作成・投入では必須ではありません。

## 入力ファイル

標準の入力ファイルは以下です。

```text
src/lib/word-dictionary/sample-words.json
```

この形式のJSONを投入できます。

```json
[
  {
    "word": "available",
    "phonetic_jp": "アベイラブル",
    "stress": "/əˈveɪ.lə.bəl/",
    "definitions": [
      {
        "part_of_speech": "adjective",
        "definition_en": "Able to be used or obtained.",
        "definition_jp": "利用できること",
        "common_scenes": [
          "空き状況",
          "利用可否",
          "予定確認"
        ],
        "examples": {
          "casual": {
            "sentence_en": "The book is available at the library.",
            "sentence_jp": "その本は図書館で利用できます。"
          },
          "business": {
            "sentence_en": "The meeting room is available after 3 p.m.",
            "sentence_jp": "会議室は午後3時以降に利用できます。"
          }
        }
      }
    ],
    "usage": {
      "core": "available は人や物が利用できる状態を表す形容詞です。基本は be available の形で使います。",
      "patterns": [
        {
          "phrase": "be available",
          "meaning": "利用できる、空いている"
        },
        {
          "phrase": "available for ...",
          "meaning": "〜に対応できる、〜に参加できる"
        }
      ],
      "nuance": "free は予定が空いている人にも使えますが、available は物・時間・人の利用可能性を少し丁寧に表せます。",
      "common_mistake": "日本語の「アベイラブル」はそのまま名詞のように使わず、Englishでは be available の形にします。"
    },
    "usage_notes": "人や物の利用可能状態を表す形容詞です。",
    "synonyms": ["obtainable", "free", "accessible"]
  }
]
```

実際には各 `definitions[]` に `examples.casual` または `examples.business` のどちらかが必要です。加えて `common_scenes` を短いタグで入れると、UI上の「よく使う場面」に反映されます。

### usage の作り方

`usage` はページ上部の例文とは役割を分けます。

- 例文: その意味で自然に使える短い文章を、カジュアル/ビジネス別に確認する場所
- 用法: 文法パターン、よく使う形、ニュアンス、間違いやすい点を確認する場所

`usage.patterns` には長い例文を入れず、以下のような再利用できる形だけを入れます。

```json
{
  "phrase": "be tired of ...",
  "meaning": "〜にうんざりしている"
}
```

新規生成では `usage` を必須扱いにします。`usage_notes` は既存コードとの互換用に残し、`usage.core` と同じ内容を入れます。

OpenAI BatchのJSONL出力も読み込めます。

```text
scripts/tanuki-word-gen/output/batch_output.jsonl
```

## Step 1. dry-runで確認する

まず、標準の単語JSONを確認します。

```bash
npm run db:upsert-words
```

別ファイルを使う場合:

```bash
npm run db:upsert-words -- --input scripts/tanuki-word-gen/output/batch_output.jsonl
```

確認すること:

- `totalWords` が想定件数になっている
- `duplicateHeadwords` が空になっている
- `missingWords` が空になっている
- `missingUsage` が空、または既存単語の暫定データだけになっている
- `expectedDefinitionExamples` が「各意味に最低1つの例文」になっている
- `legacyExampleRows` は旧 `word_examples` 互換データの件数なので、新規作成では0でも問題ありません

例:

```text
Words: 50
Definition examples: OK
```

新仕様では「50語だから450例文」のような固定数では見ません。意味の数に応じて、各意味に自然な例文があるかを確認します。

## Step 2. 欠損が出た場合

`missingWords` に以下のような表示が出た場合、その単語のどれかの意味に例文がありません。

```json
{
  "headword": "available",
  "missing": ["definitions[0].examples"]
}
```

この場合は、該当JSONの `definitions[0].examples.casual` または `definitions[0].examples.business` に `sentence_en` と `sentence_jp` を追加してから、再度dry-runします。

原則として、欠損があるままDB投入しません。
どうしても一時的に投入する場合だけ `--allow-incomplete true` を使えますが、MVP運用では使わない方針です。

`missingUsage` が出た場合は、その単語の `usage.core` / `usage.patterns` / `usage.nuance` / `usage.common_mistake` を追加します。
既存の暫定データでは `usage.core` だけ入っている場合がありますが、新規一括作成では4項目すべてを揃える方針です。

## Step 3. Supabaseへupsertする

dry-runで問題がなければ、`--dry-run false` を付けてDBへ書き込みます。

```bash
npm run db:upsert-words -- --input src/lib/word-dictionary/sample-words.json --dry-run false
```

OpenAI BatchのJSONLを直接投入する場合:

```bash
npm run db:upsert-words -- --input scripts/tanuki-word-gen/output/batch_output.jsonl --dry-run false
```

このスクリプトはupsertです。

- 同じ `headword` が既にある場合は更新
- ない場合は新規作成
- `definitions` 内の意味別例文もまとめて更新
- 旧形式の `examples` がJSONに残っている場合だけ、互換用に `word_examples` も更新
- JSONに存在しない単語をDBから削除しない

書き込みには `.env.local` の以下が必要です。

```bash
NEXT_PUBLIC_SUPABASE_URL=...
SUPABASE_SERVICE_ROLE_KEY=...
```

`SUPABASE_SERVICE_ROLE_KEY` は強い権限のキーなので、GitHubへpushしないでください。

## Step 4. 本番DBの意味別例文欠損を確認する

DB投入後、DB上でも各意味に例文があるか確認します。

```bash
npm run db:check-word-examples
```

`ok: true` なら問題ありません。

欠損がある場合は、以下のように表示されます。

```json
{
  "headword": "available",
  "missing": ["definitions[0].examples"]
}
```

この場合は、元JSONを修正して再upsertします。

## Step 5. アプリで検索確認する

最後にアプリ上で数語を検索します。

確認ポイント:

- 意味が表示される
- IPA/カタカナ読みが表示される
- カジュアル/ビジネスを切り替えると、意味ごとの例文が変わる
- 片方の文脈だけ自然な意味では、もう片方に無理な例文が出ない
- 未登録単語は未登録画面に流れる

## Step 6. word_requestsを追加済みにする

未登録単語リクエストから追加した単語は、`word_requests` 側も `added` に更新します。

手順:

```text
docs/content/word-requests-workflow.md
```

例:

```bash
npm run db:word-requests -- --mark-added --words postpone,receipt --dry-run false
```

## よくあるミス

- `word` が大文字混じりで重複している
- `definitions[].examples` が欠けている
- `sentence_jp` が空欄
- 例文キーが `daily` や `work` など別名になっている
- JSONにMarkdownの ``` が混ざっている

例文の文脈キーは必ず以下の2つです。

```text
casual
business
```

## 既存のSQL seedについて

既存の `supabase/20260503_seed_sample_words.sql` は残します。
ただし、今後の運用ではJSON/JSONLを元に `npm run db:upsert-words` で投入する方針です。

SQL seedは初期サンプルやバックアップとして使います。
