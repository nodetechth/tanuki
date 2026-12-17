# TTS Evaluation

同じ原稿から複数TTSモデルの音声を生成し、アプリ実装前に品質・速度・発音を聞き比べるためのローカル検証スクリプトです。

## 対象モデル

- OpenAI: `gpt-4o-mini-tts`, `tts-1`, `tts-1-hd`
- ElevenLabs: `eleven_multilingual_v2`, `eleven_flash_v2_5`

## 準備

`.env.local` に以下を設定してください。

```bash
OPENAI_API_KEY=...
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=...
```

`ELEVENLABS_VOICE_ID` は ElevenLabs の Voice Library または Voices API で選んだ声のIDです。OpenAI側は未指定なら `coral` を使います。

## 実行

```bash
npm run tts:eval
```

生成結果は `scripts/tts-eval/output/<timestamp>/` に保存されます。各音声ファイルと `manifest.json` が出力されます。

原稿を変える場合は `scripts/tts-eval/manuscript.txt` を編集するか、別ファイルを指定します。

```bash
npm run tts:eval -- --text scripts/tts-eval/manuscript.txt
```

一部モデルだけ試す場合:

```bash
npm run tts:eval -- --only gpt-4o-mini-tts,eleven_flash_v2_5
```

声や速度を変える場合:

```bash
npm run tts:eval -- --openai-voice alloy --eleven-labs-voice-id <voice_id> --speed 0.95
```

`--speed` はOpenAI/ElevenLabsの両方に渡します。ElevenLabs側の対応範囲は `0.7` から `1.2` のため、範囲外の値はスクリプト側で丸めます。

## 聞き比べ観点

- 発音: 英語学習用途として明瞭か、単語の脱落や読み間違いがないか
- 自然さ: 抑揚、間、文末処理が不自然でないか
- 学習適性: シャドーイングしやすい速度とリズムか
- 長文安定性: 段落をまたいでも声質やテンポが崩れないか
- 運用性: レイテンシ、料金、文字数上限、API制限が用途に合うか

## 注意

OpenAI の `instructions` は `gpt-4o-mini-tts` のみに渡しています。`tts-1` と `tts-1-hd` には対応していないため、同じ原稿・声・速度だけで比較します。

ElevenLabs の `eleven_flash_v2_5` は低レイテンシ用途向けです。数字・日付・金額などの読み上げを評価するときは、原稿側で読み方を明示したケースも別途試してください。

---

# 英語教材TTSの比較（`npm run tts:compare`）

tanukiの教材音声（アメリカ英語 / イギリス英語）を作るモデルを決めるための比較スクリプトです。
同じ原稿を各モデルで生成し、音声と一緒に「単語ごとの時刻データが取れたか」「実際の速さ（WPM）」「概算コスト」を記録します。

## 比較対象

| ID | モデル | 必要な環境変数 |
|---|---|---|
| `eleven-v2` | ElevenLabs `eleven_multilingual_v2`（現行） | `ELEVENLABS_API_KEY`, `ELEVENLABS_US_VOICE_ID`, `ELEVENLABS_UK_VOICE_ID` |
| `eleven-v4` | ElevenLabs `eleven_v4` | 同上 |
| `fish-s3-pro` | Fish Audio S3 Pro | `FISH_API_KEY`, `FISH_US_VOICE_ID`, `FISH_UK_VOICE_ID`（Voice Libraryの声のID）。無料で試す場合は `FISH_MODEL=s3-pro-free` |
| `higgs-3.1` | Boson Higgs TTS 3.1 | `BOSON_API_KEY`, `BOSON_US_VOICE`, `BOSON_UK_VOICE`（プリセット名、または参照音声のURL） |
| `kokoro` | Kokoro-82M（手元のMacで実行、無料） | APIキー不要。声は未指定なら US `af_heart` / UK `bf_emma`（`KOKORO_US_VOICE` / `KOKORO_UK_VOICE` で変更可） |
| `qwen3-tts` | Qwen3-TTS 1.7B（Together AI） | `TOGETHER_API_KEY`（声は未指定なら `ryan`。UKは文章指示のみ） |

`ELEVENLABS_US_VOICE_ID` が無い場合は `ELEVENLABS_VOICE_ID` を使います。

## Kokoro の準備（初回のみ）

Kokoro は Python 3.12 以下が必要です（Mac標準の3.14では入りません）。

```bash
brew install python@3.12 espeak-ng
```

```bash
/opt/homebrew/bin/python3.12 -m venv scripts/tts-eval/venv
```

```bash
scripts/tts-eval/venv/bin/pip install "kokoro>=0.9.4" soundfile
```

`scripts/tts-eval/venv` はGit管理外です。初回実行時にモデル（約330MB）をHugging Faceから自動ダウンロードします。MP3変換に `ffmpeg` を使います。

## 原稿

`scripts/tts-eval/samples/*.txt` が1ファイル1原稿です（DBのシャドーイング記事とリスニング記事を1本ずつ入れてあります）。

## 実行

```bash
npm run tts:compare -- --dry-run true
```

```bash
npm run tts:compare
```

一部だけ試す場合:

```bash
npm run tts:compare -- --only eleven-v4,fish-s3-pro --accents uk --sample shadowing-morning-routine-reset
```

速さを変える場合（ElevenLabsは0.7〜1.2、Fishは0.5〜2.0、Higgsは速度タグに近似、Qwenは文章指示）:

```bash
npm run tts:compare -- --speed 0.8
```

声の候補探し（ElevenLabsのキーに `voices_read` 権限が必要）:

```bash
npm run tts:compare -- --find-voices
```

## 出力

`scripts/tts-eval/output/compare-<日時>/` に保存されます（Git管理外）。

- `index.html`: 原稿ごと・モデルごと・US/UKごとに並べて再生できます。次のコマンドでローカルサーバーを起動し、`http://localhost:8787/` から開いてください（Claudeアプリのファイルプレビューで直接開くと、音声ファイルを読み込めず再生できません）

```bash
npm run tts:compare:serve
```

  過去の出力の `index.html` を作り直す場合: `npm run tts:compare -- --rebuild-html scripts/tts-eval/output/compare-<日時>`
- `*.mp3`: 生成音声
- `*.words.json`: 単語ごとの開始/終了秒（文タップ再生に使えるかの確認用）
- `manifest.json`: 長さ、WPM、時刻データの単語数・順序・末尾のずれ、概算コスト、エラー内容

## 判断基準

1. 必須: US/UK両方の声がある / 単語の時刻データが取れる / 生成音声を有料アプリで使える
2. できれば: 速さを数値で指定できる（シャドーイング教材のWPM調整）
3. 聞き比べ: 自然さ、明瞭さ、シャドーイングで真似しやすいか

## これまでの確認結果（2026-12-17）

- ElevenLabsの今のアカウントは無料プランで、`ELEVENLABS_VOICE_ID` の声と Rachel（`21m00Tcm4TlvDq8ikWAM`）は「ライブラリの声」扱いでAPIから使えなかった（402）。George（`JBFqnCBsd6RMkjVDRZzb`、イギリス英語）は使えた
- 無料プランは商用利用不可のため、本番生成には有料プランが必要
- Eleven v4 は通常の `/with-timestamps` で文字単位の時刻データが取れた（121語すべて、順序も正常）
- Eleven v4 は `voice_settings.speed` を無視した（speed 0.7でも長さがほぼ同じ）。v2は反映された（39.8秒 → 53.7秒）
- Kokoro は US/UK とも全単語の時刻データが取れた（シャドーイング121語、リスニング234語）。speed 0.65 でシャドーイング記事が約114〜120 WPM になり、目標の115 WPMに合わせられた

## 音声認識での客観チェック（`asr_check.py`）

耳で判断しにくい点を数値で確認します。Whisper（small.en）で書き起こし、原稿・単語時刻と照らし合わせます。

```bash
scripts/tts-eval/venv/bin/pip install faster-whisper
```

```bash
scripts/tts-eval/venv/bin/python scripts/tts-eval/asr_check.py scripts/tts-eval/output/compare-<日時>
```

- 認識誤り率: 原稿どおりに聞き取れなかった単語の割合。食い違った箇所は秒数つきで一覧表示されます
- 時刻ずれ（中央値 / 90%）: TTSの単語時刻とWhisperの時刻の差。文タップ再生の精度の目安
- 文頭の最大ずれ: 長い間の直後はWhisper側が無音まで単語に含めてしまうため大きく出ることがあります（2026-12-17に無音区間を確認し、Kokoroの時刻が正しかったことを確認済み）
- 文末の間: 文と文の間の無音の長さ（中央値）。シャドーイングでは長めのほうが真似しやすい
- 結果は各フォルダの `asr-report.json` に保存されます
