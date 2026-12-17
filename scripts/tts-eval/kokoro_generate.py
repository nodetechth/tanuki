"""Kokoro-82M で原稿を音声化し、単語ごとの時刻を JSON で出力する（compare.mjs から呼ばれる）。

usage: kokoro_generate.py <text_file> <voice> <lang_code a|b> <speed> <out_wav> <out_words_json>
"""
import json
import sys

import numpy as np
import soundfile as sf
from kokoro import KPipeline

SAMPLE_RATE = 24000


def main():
    text_file, voice, lang_code, speed, out_wav, out_words = sys.argv[1:7]
    with open(text_file, encoding="utf-8") as f:
        text = f.read().strip()

    pipeline = KPipeline(lang_code=lang_code, repo_id="hexgrad/Kokoro-82M")
    audio_parts = []
    words = []
    offset = 0.0
    # 段落ごと（空行区切り）に生成。時刻は各セグメント内の相対値なので、累積の長さを足す。
    for result in pipeline(text, voice=voice, speed=float(speed), split_pattern=r"\n+"):
        if result.audio is None:
            continue
        audio = result.audio.detach().cpu().numpy() if hasattr(result.audio, "detach") else np.asarray(result.audio)
        for token in result.tokens or []:
            start = getattr(token, "start_ts", None)
            end = getattr(token, "end_ts", None)
            if start is None or end is None:
                continue
            if not any(ch.isalnum() for ch in token.text):
                # 句読点は直前の単語にくっつける（原稿の単語数と合わせるため）
                if words:
                    words[-1]["text"] += token.text
                    words[-1]["_ws"] = bool(token.whitespace)
                continue
            if words and not words[-1].get("_ws", True):
                # 直前のトークンと空白なしで続く場合（例: "don" + "'t"）は1語にまとめる
                words[-1]["text"] += token.text
                words[-1]["end"] = round(offset + end, 3)
            else:
                words.append({"text": token.text, "start": round(offset + start, 3), "end": round(offset + end, 3)})
            words[-1]["_ws"] = bool(token.whitespace)
        if words:
            # 段落の最後の単語は後ろに空白が無いが、次の段落の先頭とはつなげない
            words[-1]["_ws"] = True
        audio_parts.append(audio)
        offset += len(audio) / SAMPLE_RATE

    if not audio_parts:
        raise SystemExit("no audio generated")
    sf.write(out_wav, np.concatenate(audio_parts), SAMPLE_RATE)
    for word in words:
        word.pop("_ws", None)
    with open(out_words, "w", encoding="utf-8") as f:
        json.dump(words, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
