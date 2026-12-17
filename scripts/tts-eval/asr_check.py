"""生成した音声を音声認識（Whisper）で書き起こし、原稿・単語時刻と照らし合わせて客観評価する。

usage: venv/bin/python asr_check.py <output/compare-xxx> [<output/compare-yyy> ...]

見るもの:
  - 読み間違い・読み飛ばし: 書き起こしと原稿の単語の食い違い（WER）。英語学習者向けなので、
    Whisperに聞き取れない箇所は学習者にも聞き取りにくい可能性が高い。
  - 単語時刻のずれ: TTSが返した単語の開始時刻と、Whisperが聞き取った開始時刻の差。
    文タップで再生位置へ飛ぶ機能の精度に直結する。
  - 文の切れ目の間（ポーズ）: シャドーイングでは文末で少し間があるほうが真似しやすい。
結果は各フォルダの asr-report.json に保存し、表を標準出力に出す。
"""
import difflib
import json
import re
import statistics
import subprocess
import sys
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

SCRIPT_DIR = Path(__file__).resolve().parent
SAMPLES_DIR = SCRIPT_DIR / "samples"
NUMBERS = {str(i): w for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
    "sixteen seventeen eighteen nineteen twenty".split())}


def normalize(word):
    w = word.lower().replace("’", "'")
    w = re.sub(r"[^a-z0-9']", "", w).strip("'")
    return NUMBERS.get(w, w)


def split_words(text):
    out = []
    for raw in text.replace("—", " ").replace("–", " ").split():
        for part in raw.split("-"):
            if normalize(part):
                out.append(part)
    return out


def load_audio(path):
    # ffmpegで16kHzモノラルに変換して渡す（faster-whisper同梱のデコーダはavのバージョン差で失敗するため）
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def main():
    dirs = [Path(d) for d in sys.argv[1:]]
    if not dirs:
        raise SystemExit("usage: asr_check.py <output dir> ...")
    model = WhisperModel("small.en", device="cpu", compute_type="int8")
    rows = []
    for d in dirs:
        manifest = json.loads((d / "manifest.json").read_text())
        report = []
        for r in manifest["results"]:
            if r.get("status") != "ok":
                continue
            script = (SAMPLES_DIR / f"{r['sample']}.txt").read_text()
            ref_raw = split_words(script)
            ref = [normalize(w) for w in ref_raw]
            segments, _ = model.transcribe(load_audio(d / r["audioFile"]), language="en", word_timestamps=True,
                                           beam_size=5, condition_on_previous_text=False)
            hyp_words = [w for s in segments for w in (s.words or [])]
            hyp = [normalize(w.word) for w in hyp_words]
            hyp_idx = [i for i, h in enumerate(hyp) if h]
            hyp = [hyp[i] for i in hyp_idx]
            hyp_words = [hyp_words[i] for i in hyp_idx]

            sm = difflib.SequenceMatcher(a=ref, b=hyp, autojunk=False)
            errors = []
            matched = {}  # ref index -> hyp index
            sub = dele = ins = 0
            for op, a1, a2, b1, b2 in sm.get_opcodes():
                if op == "equal":
                    for k in range(a2 - a1):
                        matched[a1 + k] = b1 + k
                    continue
                n_ref, n_hyp = a2 - a1, b2 - b1
                sub += min(n_ref, n_hyp)
                dele += max(0, n_ref - n_hyp)
                ins += max(0, n_hyp - n_ref)
                errors.append({
                    "script": " ".join(ref_raw[a1:a2]),
                    "heard": " ".join(w.word.strip() for w in hyp_words[b1:b2]),
                    "context": " ".join(ref_raw[max(0, a1 - 4):a2 + 4]),
                    "atSec": round(hyp_words[b1].start if b1 < len(hyp_words) else hyp_words[-1].end, 1),
                })
            wer = (sub + dele + ins) / len(ref)

            # TTS単語時刻とWhisper時刻の差（文タップ再生の精度）
            offsets = None
            words_path = d / r["audioFile"].replace(".mp3", ".words.json")
            if words_path.exists():
                tts_words = json.loads(words_path.read_text())
                tts_norm = [normalize(w["text"]) for w in tts_words]
                sm2 = difflib.SequenceMatcher(a=ref, b=tts_norm, autojunk=False)
                ref_to_tts = {}
                for blk in sm2.get_matching_blocks():
                    for k in range(blk.size):
                        ref_to_tts[blk.a + k] = blk.b + k
                diffs = [abs(tts_words[ref_to_tts[i]]["start"] - hyp_words[j].start)
                         for i, j in matched.items() if i in ref_to_tts]
                # 文頭の単語だけ（文タップで飛ぶ位置）
                sentence_starts = [i for i in range(len(ref_raw)) if i == 0 or re.search(r"[.!?][\"”']?$", ref_raw[i - 1])]
                sdiffs = [abs(tts_words[ref_to_tts[i]]["start"] - hyp_words[matched[i]].start)
                          for i in sentence_starts if i in matched and i in ref_to_tts]
                if diffs:
                    offsets = {
                        "medianSec": round(statistics.median(diffs), 3),
                        "p90Sec": round(sorted(diffs)[int(len(diffs) * 0.9) - 1], 3),
                        "over300msCount": sum(1 for x in diffs if x > 0.3),
                        "sentenceStartMaxSec": round(max(sdiffs), 3) if sdiffs else None,
                    }

            # 文末の間と文中の語間（Whisperの時刻で計測）
            sentence_gaps, inner_gaps = [], []
            for i in range(len(ref_raw) - 1):
                if i in matched and i + 1 in matched:
                    gap = hyp_words[matched[i + 1]].start - hyp_words[matched[i]].end
                    (sentence_gaps if re.search(r"[.!?][\"”']?$", ref_raw[i]) else inner_gaps).append(gap)
            row = {
                "dir": d.name,
                "sample": r["sample"],
                "candidate": r["candidate"],
                "accent": r["accent"],
                "voice": r.get("voice"),
                "speed": manifest.get("speed"),
                "wpm": r.get("wpm"),
                "wer": round(wer, 4),
                "errors": errors,
                "timestampOffset": offsets,
                "sentencePauseSec": round(statistics.median(sentence_gaps), 2) if sentence_gaps else None,
                "wordGapSec": round(statistics.median(inner_gaps), 3) if inner_gaps else None,
            }
            report.append(row)
            rows.append(row)
            print(f"[asr] {d.name} {r['sample']} {r['candidate']} {r['accent']}: WER {wer:.1%}", flush=True)
        (d / "asr-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))

    print()
    print("| 原稿 | モデル | 声 | speed | WPM | 認識誤り率 | 時刻ずれ(中央/90%) | 文頭の最大ずれ | 文末の間 |")
    print("|---|---|---|---|---|---|---|---|---|")
    for x in rows:
        o = x["timestampOffset"]
        off = f"{o['medianSec']:.2f}s / {o['p90Sec']:.2f}s" if o else "-"
        smax = f"{o['sentenceStartMaxSec']:.2f}s" if o and o["sentenceStartMaxSec"] is not None else "-"
        print(f"| {x['sample'].split('-')[0]} | {x['candidate']} | {x['accent']} {x['voice']} | {x['speed']} | {x['wpm']} | "
              f"{x['wer']:.1%} | {off} | {smax} | {x['sentencePauseSec']}s |")
    print()
    for x in rows:
        for e in x["errors"]:
            print(f"- {x['candidate']} {x['accent']} ({x['sample'].split('-')[0]}, {e['atSec']}s): "
                  f"原稿「{e['script']}」→ 聞こえた「{e['heard']}」 … {e['context']}")


if __name__ == "__main__":
    main()
