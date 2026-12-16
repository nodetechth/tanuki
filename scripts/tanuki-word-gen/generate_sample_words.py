"""
Tanuki シャドーイングアプリ
50単語サンプル生成スクリプト（GPT-4.1 mini / Batch API対応）

使い方:
  1. pip install openai
  2. export OPENAI_API_KEY=""
  3. python generate_sample_words.py

出力:
  - output/words_batch_input.jsonl   → Batch API用入力ファイル
  - output/words_results.json        → 結果（通常API or Batch結果をパース後）
  - output/words_failed.json         → パース失敗したレコード
"""

import os
import json
import time

# ------------------------------------------------
# 設定
# ------------------------------------------------
MODEL = "gpt-4.1-mini"
MAX_TOKENS = 1800
OUTPUT_DIR = "output"
USE_BATCH = True  # True にするとBatch API使用（50%割引・最大24時間）

# ------------------------------------------------
# 50単語リスト（初期サンプル用。例文は意味ごとの casual/business で生成）
# ------------------------------------------------
WORDS = [
    # 初級 × カジュアル
    "grab", "tired", "weekend", "forget", "quiet", "neighborhood",
    # 初級 × ビジネス
    "meeting", "deadline", "report", "confirm", "schedule", "colleague",
    # 初級 × TOEIC
    "available", "receipt", "invoice", "branch", "inquiry", "notify",
    # 中級 × カジュアル
    "awkward", "overwhelm", "perspective", "eventually", "genuine",
    # 中級 × ビジネス
    "collaborate", "prioritize", "feedback", "initiative", "streamline", "negotiate",
    # 中級 × TOEIC
    "reimburse", "premises", "renovation", "itinerary", "accommodate",
    # 上級 × カジュアル
    "resonate", "ambivalent", "nuance", "drift", "unwind",
    # 上級 × ビジネス
    "leverage", "scalable", "bottleneck", "stakeholder", "pivot", "benchmark",
    # 上級 × TOEIC
    "compliance", "fiscal", "aggregate", "provision", "fluctuate",
]

# ------------------------------------------------
# プロンプト
# ------------------------------------------------
SYSTEM_PROMPT = """You are an English-Japanese dictionary specialized for Japanese learners.
For the given English word, respond with ONLY a valid JSON object (no markdown, no code block, no comments).

Output exactly this structure. Examples belong to each definition, not to level x purpose:

{
  "word": "<lowercase word>",
  "phonetic_jp": "<katakana reading>",
　"stress": "<IPA, must include slashes, e.g. /ɡræb/>",
  "definitions": [
    {
      "part_of_speech": "<noun|verb|adjective|adverb|etc.>",
      "definition_en": "<one clear sentence in simple English>",
      "definition_jp": "<short Japanese meaning, e.g. 中心点、軸>",
      "common_scenes": ["<この意味がよく使われる場面タグ。例: 回転軸>"],
      "examples": {
        "casual": {
          "sentence_en": "<short, natural everyday sentence for this exact meaning>",
          "sentence_jp": "<natural Japanese translation>"
        },
        "business": {
          "sentence_en": "<short, natural workplace sentence for this exact meaning>",
          "sentence_jp": "<natural Japanese translation>"
        }
      }
    }
  ],
  "usage": {
    "core": "<この単語の基本的な使い方を日本語で1-2文。意味説明ではなく、どの形で使うかを書く>",
    "patterns": [
      {"phrase": "<よく使う形。例: be tired of ...>", "meaning": "<その形の意味を日本語で短く>"}
    ],
    "nuance": "<似た単語や場面によるニュアンスの違いを日本語で短く>",
    "common_mistake": "<日本人学習者が間違えやすい点を日本語で短く>"
  },
  "usage_notes": "<legacy fallback. Use the same text as usage.core>",
  "synonyms": ["<word1>", "<word2>", "<word3>"]
}

Definition example guidelines:
- definitions are shared across casual/business. Do not hide definitions by context.
- every definition must have at least one example in definitions[].examples.
- every definition must have common_scenes with 2-4 short Japanese tag labels.
- common_scenes are meaning-specific UI tags, not sentences. Use noun-phrase labels such as "回転軸", "方針転換", "会議", "請求書".
- keep each common_scenes item within 10 Japanese characters when possible. Do not end tags with "とき", "場合", or "説明するとき".
- include both casual and business when both are natural.
- omit casual or business if that context would be unnatural or misleading. Do not force examples.
- examples must match that exact definition, especially for words with multiple meanings.
- casual: natural everyday conversation, relaxed but not slangy.
- business: natural workplace English suitable for emails, meetings, reports, and team communication.
- keep examples short and useful for Japanese learners.

Usage guidelines:
- usage is separate from examples. Do not include full example sentences in usage.patterns.
- usage.patterns should explain reusable forms only, such as "be tired of ...", "depend on ...", "provide A with B".
- usage.core should explain the basic grammatical behavior or common construction.
- usage.nuance should explain a useful distinction from a similar word or expression.
- usage.common_mistake should be concrete and practical for Japanese learners.
- Keep usage concise enough for a mobile dictionary card."""


def make_user_message(word: str) -> str:
    return f"Word to process: {word}"


# ------------------------------------------------
# 通常API（即時結果確認用）
# ------------------------------------------------
def generate_normal(words: list[str]) -> tuple[list[dict], list[dict]]:
    from openai import OpenAI

    client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY"))
    results = []
    failed = []

    for i, word in enumerate(words, 1):
        print(f"[{i:02d}/{len(words)}] {word} ...", end=" ", flush=True)
        try:
            response = client.chat.completions.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                messages=[
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": make_user_message(word)},
                ],
            )
            raw = response.choices[0].message.content.strip()
            data = json.loads(raw)
            results.append(data)
            print("✅")
        except json.JSONDecodeError as e:
            print(f"❌ JSONパースエラー: {e}")
            failed.append({"word": word, "error": str(e), "raw": raw})
        except Exception as e:
            print(f"❌ APIエラー: {e}")
            failed.append({"word": word, "error": str(e)})

        # レート制限対策（1秒待機）
        if i < len(words):
            time.sleep(1)

    return results, failed


# ------------------------------------------------
# Batch API（50%割引・最大24時間）
# ------------------------------------------------
def generate_batch_input(words: list[str], filepath: str):
    """Batch API用の .jsonl ファイルを生成"""
    lines = []
    for word in words:
        request = {
            "custom_id": f"word-{word}",
            "method": "POST",
            "url": "/v1/chat/completions",
            "body": {
                "model": MODEL,
                "max_tokens": MAX_TOKENS,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": make_user_message(word)},
                ],
            },
        }
        lines.append(json.dumps(request, ensure_ascii=False))

    with open(filepath, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(f"✅ Batch入力ファイル生成: {filepath}")
    print(f"   → OpenAI Dashboardで Batch Job を作成してください")
    print(f"   → https://platform.openai.com/batches")


def parse_batch_output(output_filepath: str) -> tuple[list[dict], list[dict]]:
    """Batch API結果ファイル（.jsonl）をパース"""
    results = []
    failed = []

    with open(output_filepath, "r", encoding="utf-8") as f:
        for line in f:
            item = json.loads(line)
            word = item["custom_id"].replace("word-", "")
            try:
                raw = item["response"]["body"]["choices"][0]["message"]["content"].strip()
                data = json.loads(raw)
                results.append(data)
            except Exception as e:
                failed.append({"word": word, "error": str(e)})

    return results, failed


# ------------------------------------------------
# 品質チェック表示
# ------------------------------------------------
def print_quality_check(results: list[dict]):
    print("\n" + "=" * 60)
    print("📋 品質チェックサマリー")
    print("=" * 60)

    issues = []
    for item in results:
        word = item.get("word", "?")
        checks = []

        definitions = item.get("definitions", [])
        if not definitions:
            checks.append("definitions が空")
        for index, definition in enumerate(definitions):
            common_scenes = definition.get("common_scenes", [])
            if not isinstance(common_scenes, list) or not any(str(scene).strip() for scene in common_scenes):
                checks.append(f"definitions[{index}].common_scenes が空")
            examples = definition.get("examples", {})
            has_example = False
            for context in ["casual", "business"]:
                ex = examples.get(context, {})
                if ex.get("sentence_en") and ex.get("sentence_jp"):
                    has_example = True
                    word_count = len(ex["sentence_en"].split())
                    if word_count > 25:
                        checks.append(f"definitions[{index}].examples.{context} が長すぎ ({word_count}語)")
            if not has_example:
                checks.append(f"definitions[{index}].examples が空")

        if checks:
            issues.append({"word": word, "issues": checks})
            print(f"⚠️  {word}: {', '.join(checks)}")
        else:
            print(f"✅ {word}")

    print(f"\n合計: {len(results)}件 / 問題あり: {len(issues)}件")
    return issues


# ------------------------------------------------
# メイン
# ------------------------------------------------
def main():
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    if USE_BATCH:
        # Batch API: .jsonl ファイルを生成して終了
        batch_input_path = f"{OUTPUT_DIR}/words_batch_input.jsonl"
        generate_batch_input(WORDS, batch_input_path)
        print("\nBatch完了後、結果ファイルを以下で処理してください:")
        print("  USE_BATCH = False に変更し、parse_batch_output() を呼び出す")

    else:
        # 通常API: 即時生成
        print(f"🚀 {len(WORDS)}単語の生成を開始します（モデル: {MODEL}）\n")
        results, failed = generate_normal(WORDS)

        # 結果保存
        results_path = f"{OUTPUT_DIR}/words_results.json"
        with open(results_path, "w", encoding="utf-8") as f:
            json.dump(results, f, ensure_ascii=False, indent=2)

        if failed:
            failed_path = f"{OUTPUT_DIR}/words_failed.json"
            with open(failed_path, "w", encoding="utf-8") as f:
                json.dump(failed, f, ensure_ascii=False, indent=2)
            print(f"\n⚠️  失敗: {len(failed)}件 → {failed_path}")

        print(f"\n✅ 結果保存: {results_path}")

        # 品質チェック
        print_quality_check(results)


if __name__ == "__main__":
    main()
