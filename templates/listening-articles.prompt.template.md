# Listening / Shadowing Articles Batch Prompt

以下の条件で、英語学習アプリ用の記事をまとめて作成してください。
出力はJSONのみ。Markdown、説明文、コードフェンスは不要です。

## 目的

- シャドーイング教材: 発音添削に出しやすい短い英文
- リスニング教材: 内容理解、語彙確認、録音して聞き返す練習用の英文

## 作成数

- shadowing: 10本
- listening: 10本

## 共通条件

- トップレベルJSONは `version`, `batchId`, `notes`, `ttsDefaults`, `articles` を持つ
- `version` は `1`
- `batchId` は `YYYY-MM-topic-001` の形式
- `ttsDefaults.provider` は `elevenlabs`
- `ttsDefaults.model` は `eleven_multilingual_v2`
- `ttsDefaults.responseFormat` は `mp3`
- `ttsDefaults.speed` は `1`
- `articles` は配列
- すべての記事に一意な `id` を付ける
- `id` は英小文字、数字、ハイフンのみ
- 既存教材と似たタイトル・場面・本文構成を避ける。似たテーマを扱う場合も、状況、登場人物、目的、語彙を明確に変える
- `publishedAt` は `YYYY-MM-DD`
- `audioUrl` は `null`
- `audioSources` は `{ "us": null, "uk": null }`
- `imageUrl` は `null`。記事作成後の画像選定ステップでUnsplash候補から自動追記する
- `imageAlt` は `null`。記事作成後の画像選定ステップで自動追記する
- `tts.status` は `pending`
- `tts.provider` は `elevenlabs`
- `tts.model` は `eleven_multilingual_v2`
- `tts.voices.us.voiceId` は `ELEVENLABS_US_VOICE_ID`
- `tts.voices.uk.voiceId` は `ELEVENLABS_UK_VOICE_ID`
- `tts.instructions` は記事タイプに合わせて英語で短く書く
- `paragraphs` は `{ "en": "...", "ja": "..." }` の配列
- 英文と日本語訳の段落数を一致させる
- 各段落に `sentences` を入れ、英日を文単位に分割する
- 各sentenceは `start`, `end`, `timings.us`, `timings.uk` を `null` で持つ
- ElevenLabs生成後、アメリカ英語とイギリス英語で別々の開始/終了秒を `timings` に埋める
- `status` は `draft`

## contentType

`contentType` は以下のどちらか。

- `shadowing`
- `listening`

## level

`level` と `levelLabel` は以下の対応にする。

- `beginner` / `初級`
- `intermediate` / `中級`
- `advanced` / `上級`

## category

カテゴリは以下からバランスよく使う。

- `生活`
- `ビジネス`
- `ニュース`
- `テクノロジー`

## Shadowing条件

- `contentType`: `shadowing`
- 20秒前後で読める量
- 35-55 words
- 1段落
- `targetDurationSeconds`: 18-25
- `wpm`: 110-145
- `shadowingFocus`: 2-4個
- `shadowingFocus` は、この教材で練習する音声変化を明示する
- `shadowingFocus[].type` は以下から選ぶ
  - `linking`: リンキング。例: turn off
  - `reduction`: 消失・脱落・短縮。例: old man の d が弱くなる
  - `weak_form`: 弱形。例: to, for, him, can
  - `flap_t`: フラップT。例: got it, water
  - `final_consonant`: 語末子音。例: good, take, want
  - `assimilation`: 同化。例: did you
  - `contraction`: 短縮。例: I'm, I'll, don't
  - `rhythm`: 強弱リズム
  - `intonation`: 抑揚
  - `chunking`: 意味のかたまり
  - `r_l`: r/l
  - `th`: th
  - `v_b`: v/b
  - `schwa`: 曖昧母音
- `shadowingFocus[].targetText` は本文中に実際に出てくる英語表現にする
- `shadowingFocus[].actualSound` には、日本語学習者が感覚をつかめる短い説明を書く
- 1教材に音声変化を詰め込みすぎず、複数教材全体で網羅する
- 不自然な英文になる場合は、無理に特定カテゴリを入れない
- `audioSources` は `{ "us": null, "uk": null }`
- `tts.provider` は `elevenlabs`
- `tts.voices.us.voiceId` は `ELEVENLABS_US_VOICE_ID`
- `tts.voices.uk.voiceId` は `ELEVENLABS_UK_VOICE_ID`
- 1段落でも `sentences` を入れ、英日を文単位に分割する
- 各sentenceは `start`, `end`, `timings.us`, `timings.uk` を `null` で持つ
- 文章は短く、音読しやすい
- 発音練習に向く自然な句切れを入れる
- 難しすぎる固有名詞や数字を避ける

## Listening条件

- `contentType`: `listening`
- 2-3分で読める量
- 280-500 words
- 3-6段落
- `targetDurationSeconds`: 120-180
- `wpm` は入れない
- 話題の導入、具体例、まとめがある構成
- 長すぎる一文を避ける
- 語彙学習に使いやすい自然な本文
- 各段落に `sentences` を入れ、英日を文単位に分割する
- 各sentenceは `start`, `end`, `timings.us`, `timings.uk` を `null` で持つ
- ElevenLabs生成後、アメリカ英語とイギリス英語で別々の開始/終了秒を `timings` に埋める

## WPMとTTS

- `wpm` はShadowing教材だけに入れる
- Shadowingの `wpm` は目標速度として使う。ElevenLabs生成後に必ず実際の長さを聞いて確認する
- Listening教材は `wpm` を入れない
- どうしても個別調整が必要な場合だけ `tts.speed` を入れる

## Shadowingカバー方針

- 1教材ごとの `shadowingFocus` は2-4個に絞る
- ただし、複数教材全体では `linking`, `reduction`, `weak_form`, `flap_t`, `final_consonant`, `assimilation`, `contraction`, `rhythm`, `intonation`, `chunking`, `r_l`, `th`, `v_b`, `schwa` が偏らないようにする
- 記事JSONを追加作成する時は、既存教材で少ないカテゴリを優先する
- 重要度は、文章中の音声変化である `linking`, `reduction`, `weak_form`, `flap_t`, `assimilation`, `rhythm`, `chunking` を高めにする
- 音声変化のためだけに不自然な英文を作らない
- 同じような「会議」「顧客返信」「朝の準備」だけに寄せず、仕事、日常、移動、学習、ニュース、買い物、トラブル対応など場面を分散させる
- 品質NGは登録フローで止める前提なので、本文が既存教材とほぼ同じ、タイトルが重複、`shadowingFocus.targetText` が本文に存在しない、単語数が大きくずれるJSONは出力しない

## JSONスキーマ例

```json
{
  "version": 1,
  "batchId": "2026-05-daily-life-001",
  "notes": "短いシャドーイング教材と2-3分のリスニング教材をまとめて作成。",
  "ttsDefaults": {
    "provider": "elevenlabs",
    "model": "eleven_multilingual_v2",
    "responseFormat": "mp3",
    "speed": 1,
    "instructions": "Speak clearly in natural American English for an English-learning exercise. Keep a calm, friendly, professional tone. Use natural sentence stress and short pauses between paragraphs."
  },
  "articles": [
    {
      "id": "shadowing-example-id",
      "contentType": "shadowing",
      "category": "生活",
      "level": "beginner",
      "levelLabel": "初級",
      "publishedAt": "2026-05-05",
      "title": "Example Title",
      "description": "日本語の短い説明。",
      "imageUrl": null,
      "imageAlt": null,
      "targetDurationSeconds": 20,
      "wordCount": 42,
      "wpm": 126,
      "audioUrl": null,
      "audioSources": { "us": null, "uk": null },
      "shadowingFocus": [
        {
          "type": "linking",
          "title": "turn off の連結",
          "targetText": "turn off",
          "actualSound": "ターンオフではなく、ターノフに近い",
          "description": "前の単語の子音と次の単語の母音がつながります。"
        },
        {
          "type": "weak_form",
          "title": "to の弱形",
          "targetText": "to check",
          "actualSound": "トゥー チェックではなく、タチェックに近い",
          "description": "to は文の中で短く弱く読まれます。"
        }
      ],
      "tts": {
        "status": "pending",
        "provider": "elevenlabs",
        "model": "eleven_multilingual_v2",
        "voices": {
          "us": { "voiceId": "ELEVENLABS_US_VOICE_ID", "label": "American English" },
          "uk": { "voiceId": "ELEVENLABS_UK_VOICE_ID", "label": "British English" }
        },
        "instructions": "Speak clearly for a shadowing exercise. Keep the rhythm steady and easy to repeat."
      },
      "paragraphs": [
        {
          "en": "Please turn off the light before you leave. I need to check one more thing.",
          "ja": "出る前に電気を消してください。もう一つ確認する必要があります。",
          "sentences": [
            {
              "id": "p1-s1",
              "en": "Please turn off the light before you leave.",
              "ja": "出る前に電気を消してください。",
              "start": null,
              "end": null,
              "timings": {
                "us": { "start": null, "end": null },
                "uk": { "start": null, "end": null }
              }
            },
            {
              "id": "p1-s2",
              "en": "I need to check one more thing.",
              "ja": "もう一つ確認する必要があります。",
              "start": null,
              "end": null,
              "timings": {
                "us": { "start": null, "end": null },
                "uk": { "start": null, "end": null }
              }
            }
          ]
        }
      ],
      "status": "draft"
    },
    {
      "id": "listening-example-id",
      "contentType": "listening",
      "category": "生活",
      "level": "intermediate",
      "levelLabel": "中級",
      "publishedAt": "2026-05-05",
      "title": "Example Listening Title",
      "description": "日本語の短い説明。",
      "imageUrl": null,
      "imageAlt": null,
      "targetDurationSeconds": 150,
      "wordCount": 330,
      "audioUrl": null,
      "audioSources": { "us": null, "uk": null },
      "tts": {
        "status": "pending",
        "provider": "elevenlabs",
        "model": "eleven_multilingual_v2",
        "voices": {
          "us": { "voiceId": "ELEVENLABS_US_VOICE_ID", "label": "American English" },
          "uk": { "voiceId": "ELEVENLABS_UK_VOICE_ID", "label": "British English" }
        },
        "instructions": "Speak clearly for a listening exercise. Keep a calm pace and use natural pauses between paragraphs."
      },
      "paragraphs": [
        {
          "en": "English sentence one. English sentence two.",
          "ja": "日本語訳の一文目。日本語訳の二文目。",
          "sentences": [
            {
              "id": "p1-s1",
              "en": "English sentence one.",
              "ja": "日本語訳の一文目。",
              "start": null,
              "end": null,
              "timings": {
                "us": { "start": null, "end": null },
                "uk": { "start": null, "end": null }
              }
            }
          ]
        }
      ],
      "status": "draft"
    }
  ]
}
```

このスキーマに合わせて、指定本数分の完全なJSONを出力してください。
