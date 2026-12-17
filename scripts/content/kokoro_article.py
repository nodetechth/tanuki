"""Kokoro-82M で記事を1文ずつ音声化し、文ごとの開始・終了時刻を出力する。

generate-kokoro-article-audio.mjs から呼ばれる。
usage: kokoro_article.py <request.json> <out.wav> <out-timings.json>

request.json:
  {
    "voice": "af_heart", "langCode": "a", "speed": 0.7,
    "sentencePauseSec": 0.35, "paragraphPauseSec": 0.8,
    "sentences": [{"id": "p1-s1", "text": "...", "paragraphStart": true}, ...]
  }
"""
import json
import sys

import numpy as np
import soundfile as sf
from kokoro import KPipeline

SAMPLE_RATE = 24000


def to_numpy(audio):
    return audio.detach().cpu().numpy() if hasattr(audio, "detach") else np.asarray(audio)


def main():
    request_path, out_wav, out_timings = sys.argv[1:4]
    with open(request_path, encoding="utf-8") as f:
        req = json.load(f)

    pipeline = KPipeline(lang_code=req["langCode"], repo_id="hexgrad/Kokoro-82M")
    speed = float(req["speed"])
    parts = []
    timings = {}
    offset = 0.0

    def add_silence(seconds):
        nonlocal offset
        if seconds <= 0:
            return
        parts.append(np.zeros(int(SAMPLE_RATE * seconds), dtype=np.float32))
        offset += seconds

    for index, sentence in enumerate(req["sentences"]):
        if index > 0:
            add_silence(req["paragraphPauseSec"] if sentence.get("paragraphStart") else req["sentencePauseSec"])
        first_start = None
        last_end = None
        # 1文を1回で読む（長い文はKokoroが内部で分割するので、分割ごとに時刻を足し合わせる）
        for result in pipeline(sentence["text"], voice=req["voice"], speed=speed, split_pattern=None):
            if result.audio is None:
                continue
            audio = to_numpy(result.audio).astype(np.float32)
            for token in result.tokens or []:
                start = getattr(token, "start_ts", None)
                end = getattr(token, "end_ts", None)
                if start is None or end is None:
                    continue
                if first_start is None:
                    first_start = offset + start
                last_end = offset + end
            parts.append(audio)
            offset += len(audio) / SAMPLE_RATE
        if first_start is None or last_end is None:
            raise SystemExit(f"no timing for sentence {sentence['id']}")
        timings[sentence["id"]] = {"start": round(first_start, 3), "end": round(last_end, 3)}

    sf.write(out_wav, np.concatenate(parts), SAMPLE_RATE)
    with open(out_timings, "w", encoding="utf-8") as f:
        json.dump({"durationSec": round(offset, 3), "timings": timings}, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
