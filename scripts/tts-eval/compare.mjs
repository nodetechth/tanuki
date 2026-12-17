// TTSモデル比較スクリプト（英語教材の US / UK 音声）
//
// 同じ原稿を複数のTTSで生成し、音声・単語タイムスタンプ・実測WPM・概算コストを
// scripts/tts-eval/output/compare-<timestamp>/ に保存する。index.html で聞き比べられる。
//
// 使い方は scripts/tts-eval/README.md を参照。
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "../..");
const DEFAULT_SAMPLES_DIR = path.join(SCRIPT_DIR, "samples");
const DEFAULT_OUTPUT_ROOT = path.join(SCRIPT_DIR, "output");
const ACCENTS = ["us", "uk"];
const KOKORO_PYTHON = path.join(SCRIPT_DIR, "venv", "bin", "python");

// 比較対象。voiceEnv は US / UK の声を指定する環境変数名。
const CANDIDATES = [
  {
    id: "eleven-v2",
    label: "ElevenLabs eleven_multilingual_v2（現行）",
    provider: "elevenlabs",
    model: "eleven_multilingual_v2",
    keyEnv: "ELEVENLABS_API_KEY",
    voiceEnv: { us: "ELEVENLABS_US_VOICE_ID", uk: "ELEVENLABS_UK_VOICE_ID" },
    fallbackVoiceEnv: { us: "ELEVENLABS_VOICE_ID" },
  },
  {
    id: "eleven-v4",
    label: "ElevenLabs Eleven v4",
    provider: "elevenlabs",
    model: "eleven_v4",
    keyEnv: "ELEVENLABS_API_KEY",
    voiceEnv: { us: "ELEVENLABS_US_VOICE_ID", uk: "ELEVENLABS_UK_VOICE_ID" },
    fallbackVoiceEnv: { us: "ELEVENLABS_VOICE_ID" },
  },
  {
    id: "fish-s3-pro",
    label: "Fish Audio S3 Pro",
    provider: "fish",
    model: "s3-pro",
    keyEnv: "FISH_API_KEY",
    voiceEnv: { us: "FISH_US_VOICE_ID", uk: "FISH_UK_VOICE_ID" },
  },
  {
    id: "higgs-3.1",
    label: "Boson Higgs TTS 3.1",
    provider: "boson",
    model: "higgs-tts-3.1",
    keyEnv: "BOSON_API_KEY",
    voiceEnv: { us: "BOSON_US_VOICE", uk: "BOSON_UK_VOICE" },
  },
  {
    id: "kokoro",
    label: "Kokoro-82M（ローカル実行）",
    provider: "kokoro",
    model: "hexgrad/Kokoro-82M",
    keyEnv: null, // 手元のMacで動かすのでAPIキー不要（scripts/tts-eval/venv が必要）
    voiceEnv: { us: "KOKORO_US_VOICE", uk: "KOKORO_UK_VOICE" },
    // VOICES.md の評価が最も高い声（US: af_heart = A、UK: bf_emma = B-）
    defaultVoice: { us: "af_heart", uk: "bf_emma" },
  },
  {
    id: "qwen3-tts",
    label: "Qwen3-TTS 1.7B（Together）",
    provider: "together",
    model: "Qwen/Qwen3-TTS-12Hz-1.7B",
    keyEnv: "TOGETHER_API_KEY",
    voiceEnv: { us: "QWEN_US_VOICE", uk: "QWEN_UK_VOICE" },
    // プリセットにイギリス英語の声が無いため、UKは英語の声＋文章指示で試す
    defaultVoice: { us: "ryan", uk: "ryan" },
  },
];

// 料金（2026-12時点の公式ページ）。ElevenLabsはプランのクレジット制のため null。
const PRICE_PER_MILLION = {
  elevenlabs: null,
  kokoro: null, // ローカル実行のため0円
  fish: { usd: 15, unit: "utf8Bytes" },
  boson: { usd: 14, unit: "chars" },
  together: { usd: 20, unit: "chars" },
};

const BASE_INSTRUCTIONS =
  "Read this English-learning passage clearly and naturally, at a calm and steady pace, with natural sentence stress and short pauses between paragraphs.";

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  await loadEnvFile(path.join(PROJECT_ROOT, ".env.local"));
  await loadEnvFile(path.join(PROJECT_ROOT, ".env"));
  const options = parseArgs(process.argv.slice(2));

  if (options.findVoices === "true") {
    await findVoices(options);
    return;
  }

  if (options.rebuildHtml) {
    // 既存の出力フォルダの index.html を作り直す（例: --rebuild-html scripts/tts-eval/output/compare-xxxx）
    const dir = path.resolve(PROJECT_ROOT, options.rebuildHtml);
    const existing = JSON.parse(await fs.readFile(path.join(dir, "manifest.json"), "utf8"));
    await fs.writeFile(path.join(dir, "index.html"), await renderHtml(existing));
    console.log(`再作成: ${path.relative(PROJECT_ROOT, path.join(dir, "index.html"))}`);
    return;
  }

  const samplesDir = path.resolve(PROJECT_ROOT, options.samples ?? DEFAULT_SAMPLES_DIR);
  const samples = await loadSamples(samplesDir, splitCsv(options.sample));
  if (!samples.length) {
    throw new Error(`原稿が見つかりません: ${samplesDir}`);
  }
  const only = new Set(splitCsv(options.only));
  const accents = splitCsv(options.accents).length ? splitCsv(options.accents) : ACCENTS;
  const speed = Number(options.speed ?? 1);
  const dryRun = options.dryRun === "true";
  const fishModel = options.fishModel ?? process.env.FISH_MODEL ?? "s3-pro";
  const candidates = CANDIDATES.filter((candidate) => !only.size || only.has(candidate.id)).map((candidate) =>
    candidate.provider === "fish" ? { ...candidate, model: fishModel } : candidate,
  );
  const runId = `compare-${timestamp()}`;
  const outputDir = path.resolve(PROJECT_ROOT, options.output ?? DEFAULT_OUTPUT_ROOT, runId);
  await fs.mkdir(outputDir, { recursive: true });

  const manifest = {
    runId,
    createdAt: new Date().toISOString(),
    speed,
    accents,
    samples: samples.map(({ id, wordCount, charCount }) => ({ id, wordCount, charCount })),
    results: [],
  };

  for (const sample of samples) {
    for (const candidate of candidates) {
      for (const accent of accents) {
        const result = await runOne({ accent, candidate, dryRun, outputDir, sample, speed });
        manifest.results.push(result);
        printResult(result);
      }
    }
  }

  await fs.writeFile(path.join(outputDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await fs.writeFile(path.join(outputDir, "index.html"), await renderHtml(manifest));
  console.log(`\n出力: ${path.relative(PROJECT_ROOT, outputDir)}`);
  console.log(`聞き比べ: ${path.relative(PROJECT_ROOT, path.join(outputDir, "index.html"))} をブラウザで開く`);
}

async function runOne({ accent, candidate, dryRun, outputDir, sample, speed }) {
  const base = {
    sample: sample.id,
    candidate: candidate.id,
    label: candidate.label,
    model: candidate.model,
    accent,
  };
  const apiKey = process.env[candidate.keyEnv];
  const voice =
    process.env[candidate.voiceEnv[accent]] ||
    process.env[candidate.fallbackVoiceEnv?.[accent] ?? ""] ||
    candidate.defaultVoice?.[accent] ||
    "";
  const estimatedCostUsd = estimateCost(candidate.provider, sample.text);

  if (candidate.keyEnv && !apiKey) {
    return { ...base, status: "skipped", reason: `${candidate.keyEnv} が未設定` };
  }
  if (candidate.provider === "kokoro" && !(await fileExists(KOKORO_PYTHON))) {
    return { ...base, status: "skipped", reason: "scripts/tts-eval/venv が未作成（README参照）" };
  }
  if (!voice) {
    return { ...base, status: "skipped", reason: `${candidate.voiceEnv[accent]} が未設定（--find-voices で候補を探せます）` };
  }
  if (dryRun) {
    return { ...base, status: "dry-run", voice, estimatedCostUsd };
  }

  const fileStem = `${sample.id}__${candidate.id}__${accent}`;
  const audioPath = path.join(outputDir, `${fileStem}.mp3`);
  const startedAt = Date.now();
  try {
    const generated = await generate({ accent, apiKey, candidate, speed, text: sample.text, textFile: sample.file, voice, audioPath });
    if (generated.audio) {
      await fs.writeFile(audioPath, generated.audio);
    }
    const durationSec = await audioDurationSeconds(audioPath);
    const words = generated.words ?? null;
    if (words) {
      await fs.writeFile(path.join(outputDir, `${fileStem}.words.json`), `${JSON.stringify(words, null, 2)}\n`);
    }
    return {
      ...base,
      status: "ok",
      voice,
      audioFile: path.basename(audioPath),
      elapsedMs: Date.now() - startedAt,
      durationSec,
      wpm: durationSec ? round((sample.wordCount / durationSec) * 60, 1) : null,
      speedApplied: generated.speedApplied,
      timestamps: checkTimestamps(words, sample.wordCount, durationSec),
      estimatedCostUsd,
      notes: generated.notes ?? [],
    };
  } catch (error) {
    return {
      ...base,
      status: "error",
      voice,
      elapsedMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function generate({ accent, apiKey, audioPath, candidate, speed, text, textFile, voice }) {
  switch (candidate.provider) {
    case "kokoro":
      return generateKokoro({ accent, audioPath, speed, textFile, voice });
    case "elevenlabs":
      return generateElevenLabs({ apiKey, model: candidate.model, speed, text, voice });
    case "fish":
      return generateFish({ apiKey, model: candidate.model, speed, text, voice });
    case "boson":
      return generateBoson({ apiKey, model: candidate.model, speed, text, voice });
    case "together":
      return generateTogether({ accent, apiKey, model: candidate.model, speed, text, voice });
    default:
      throw new Error(`unknown provider ${candidate.provider}`);
  }
}

// ElevenLabs: 文字単位の alignment を返す with-timestamps エンドポイント（現行の記事生成と同じ）
async function generateElevenLabs({ apiKey, model, speed, text, voice }) {
  const clampedSpeed = clamp(speed, 0.7, 1.2);
  const url = new URL(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps`);
  url.searchParams.set("output_format", "mp3_44100_128");
  const body = { text, model_id: model };
  if (clampedSpeed !== 1) {
    body.voice_settings = { speed: clampedSpeed };
  }
  const response = await fetch(url, {
    method: "POST",
    headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`ElevenLabs ${response.status}: ${(await response.text()).slice(0, 400)}`);
  }
  const data = await response.json();
  const alignment = data.alignment ?? data.normalized_alignment;
  return {
    audio: Buffer.from(data.audio_base64, "base64"),
    words: alignment ? wordsFromCharacterAlignment(alignment) : null,
    speedApplied: clampedSpeed,
    notes: clampedSpeed !== speed ? [`speedを${clampedSpeed}に丸めました（0.7〜1.2）`] : [],
  };
}

// Fish Audio: SSE で音声チャンクと単語単位の alignment が届く。時刻はチャンク内の相対秒。
async function generateFish({ apiKey, model, speed, text, voice }) {
  const clampedSpeed = clamp(speed, 0.5, 2);
  const response = await fetch("https://api.fish.audio/v1/tts/stream/with-timestamp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      model,
    },
    body: JSON.stringify({
      text,
      reference_id: voice,
      format: "mp3",
      mp3_bitrate: 128,
      language: "en",
      prosody: { speed: clampedSpeed },
    }),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Fish ${response.status}: ${(await response.text()).slice(0, 400)}`);
  }

  const audioChunks = [];
  const alignmentsBySeq = new Map();
  for await (const event of readSse(response.body)) {
    if (event === "[DONE]") break;
    const data = JSON.parse(event);
    if (data.audio_base64) {
      audioChunks.push(Buffer.from(data.audio_base64, "base64"));
    }
    if (data.alignment) {
      // 同じ chunk_seq の alignment は累積スナップショットなので置き換える
      alignmentsBySeq.set(data.chunk_seq, { offset: Number(data.chunk_audio_offset_sec ?? 0), alignment: data.alignment });
    }
  }

  const words = [...alignmentsBySeq.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([, { offset, alignment }]) =>
      (alignment.segments ?? []).map((segment) => ({
        text: segment.text,
        start: round(Number(segment.start) + offset, 3),
        end: round(Number(segment.end) + offset, 3),
      })),
    );
  return { audio: Buffer.concat(audioChunks), words: words.length ? words : null, speedApplied: clampedSpeed };
}

// Boson Higgs: timestamps:true で JSON（base64音声＋トークン単位の時刻 ms）。速度は数値指定がなくタグのみ。
async function generateBoson({ apiKey, model, speed, text, voice }) {
  const speedTag = bosonSpeedTag(speed);
  const input = `${speedTag.tag}${text}`;
  const body = { model, input, response_format: "mp3", timestamps: true, language: "eng" };
  if (/^https?:\/\//.test(voice)) {
    body.ref_audio = voice; // 参照音声URLでのクローン
  } else {
    body.voice = voice;
  }
  const response = await fetch("https://api.boson.ai/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Boson ${response.status}: ${(await response.text()).slice(0, 400)}`);
  }
  const data = await response.json();
  const words = wordsFromIndexedTokens(text, input.length - text.length, data.timestamps ?? []);
  return {
    audio: Buffer.from(data.audio, "base64"),
    words: words.length ? words : null,
    speedApplied: speedTag.approx,
    notes: speedTag.tag ? [`速度タグ ${speedTag.tag}（約${speedTag.approx}倍）を使用`] : [],
  };
}

// Kokoro: 手元のPythonで生成（WAV）→ ffmpegでMP3化。単語時刻は kokoro の token.start_ts/end_ts から。
async function generateKokoro({ accent, audioPath, speed, textFile, voice }) {
  const wavPath = audioPath.replace(/\.mp3$/, ".wav");
  const wordsPath = audioPath.replace(/\.mp3$/, ".kokoro-words.json");
  await execFileAsync(
    KOKORO_PYTHON,
    [path.join(SCRIPT_DIR, "kokoro_generate.py"), textFile, voice, accent === "uk" ? "b" : "a", String(speed), wavPath, wordsPath],
    { maxBuffer: 10 * 1024 * 1024 },
  );
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-i", wavPath, "-codec:a", "libmp3lame", "-b:a", "128k", audioPath]);
  const words = JSON.parse(await fs.readFile(wordsPath, "utf8"));
  await fs.rm(wavPath, { force: true });
  await fs.rm(wordsPath, { force: true });
  return { audio: null, words: words.length ? words : null, speedApplied: speed };
}

// Together (Qwen3-TTS): 生の音声バイトのみ。タイムスタンプ非対応、速度は文章指示のみ。
async function generateTogether({ accent, apiKey, model, speed, text, voice }) {
  const pace = speed < 0.95 ? " Speak a little slower than usual." : speed > 1.05 ? " Speak a little faster than usual." : "";
  const accentInstruction = accent === "uk" ? " Use a British English (Received Pronunciation) accent." : " Use a General American English accent.";
  const response = await fetch("https://api.together.ai/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      input: text,
      voice,
      response_format: "mp3",
      language: "en",
      extra_params: { instructions: `${BASE_INSTRUCTIONS}${accentInstruction}${pace}`.slice(0, 500) },
    }),
  });
  if (!response.ok) {
    throw new Error(`Together ${response.status}: ${(await response.text()).slice(0, 400)}`);
  }
  return {
    audio: Buffer.from(await response.arrayBuffer()),
    words: null,
    speedApplied: null,
    notes: ["タイムスタンプ非対応", accent === "uk" ? "UKは文章指示のみ（イギリス英語のプリセット声なし）" : ""].filter(Boolean),
  };
}

// 声の候補探し: ElevenLabs（自分の声＋ライブラリ）と Fish Audio のライブラリから英米の声を一覧表示
async function findVoices(options) {
  const accent = options.accent ?? "british";
  if (process.env.ELEVENLABS_API_KEY) {
    for (const voiceType of ["non-community", "community"]) {
      const url = new URL("https://api.elevenlabs.io/v2/voices");
      url.searchParams.set("accent", accent);
      url.searchParams.set("page_size", "20");
      url.searchParams.set("voice_type", voiceType);
      const response = await fetch(url, { headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY } });
      console.log(`\n== ElevenLabs (${voiceType}, accent=${accent}) ==`);
      if (!response.ok) {
        console.log(`  ${response.status}: ${(await response.text()).slice(0, 200)}`);
        continue;
      }
      const data = await response.json();
      for (const voice of data.voices ?? []) {
        const labels = Object.entries(voice.labels ?? {}).map(([key, value]) => `${key}=${value}`).join(", ");
        console.log(`  ${voice.voice_id}  ${voice.name}  [${voice.category ?? ""}] ${labels}`);
      }
    }
  } else {
    console.log("ELEVENLABS_API_KEY が未設定のため ElevenLabs はスキップ");
  }

  if (process.env.FISH_API_KEY) {
    const url = new URL("https://api.fish.audio/model");
    url.searchParams.set("title", accent);
    url.searchParams.set("language", "en");
    url.searchParams.set("page_size", "20");
    const response = await fetch(url, { headers: { Authorization: `Bearer ${process.env.FISH_API_KEY}` } });
    console.log(`\n== Fish Audio (title=${accent}, language=en) ==`);
    if (!response.ok) {
      console.log(`  ${response.status}: ${(await response.text()).slice(0, 200)}`);
    } else {
      const data = await response.json();
      for (const voice of data.items ?? []) {
        console.log(`  ${voice._id}  ${voice.title}  tags=${(voice.tags ?? []).join("/")}  licensed=${voice.licensed}`);
      }
    }
  } else {
    console.log("\nFISH_API_KEY が未設定のため Fish Audio はスキップ");
  }

  console.log("\nBoson のプリセット声（adam, alex, becky, celine, erik, jonah, lindsey, mary, murdock, ruskin, louise, zoe）は訛りが公開されていないため、聞いて選んでください。");
  console.log("Qwen3-TTS の英語プリセットは ryan / aiden（アメリカ英語）のみです。");
}

// ---- タイムスタンプ処理 ----

function wordsFromCharacterAlignment(alignment) {
  const characters = alignment.characters ?? [];
  const starts = alignment.character_start_times_seconds ?? [];
  const ends = alignment.character_end_times_seconds ?? [];
  const words = [];
  let current = null;
  characters.forEach((character, index) => {
    if (/\s/.test(character)) {
      if (current) words.push(current);
      current = null;
      return;
    }
    if (!current) {
      current = { text: "", start: round(starts[index], 3), end: round(ends[index], 3) };
    }
    current.text += character;
    current.end = round(ends[index], 3);
  });
  if (current) words.push(current);
  return words;
}

// Boson のトークン（start_idx/end_idx は input 内の位置）を、原稿の単語ごとにまとめる
function wordsFromIndexedTokens(text, prefixLength, tokens) {
  const words = [];
  const pattern = /\S+/g;
  let match;
  while ((match = pattern.exec(text))) {
    const wordStart = match.index + prefixLength;
    const wordEnd = wordStart + match[0].length;
    const overlapping = tokens.filter(
      (token) => Number.isFinite(token.start_idx) && token.start_idx < wordEnd && (token.end_idx ?? token.start_idx + 1) > wordStart,
    );
    if (!overlapping.length) continue;
    const startMs = Math.min(...overlapping.map((token) => token.start_ms));
    const endMs = Math.max(...overlapping.map((token) => token.end_ms ?? token.start_ms));
    words.push({ text: match[0], start: round(startMs / 1000, 3), end: round(endMs / 1000, 3) });
  }
  return words;
}

function checkTimestamps(words, expectedWordCount, durationSec) {
  if (!words?.length) {
    return { available: false };
  }
  let monotonic = true;
  for (let index = 1; index < words.length; index += 1) {
    if (words[index].start < words[index - 1].start) monotonic = false;
  }
  const lastEnd = words[words.length - 1].end;
  return {
    available: true,
    wordCount: words.length,
    coverage: round(words.length / expectedWordCount, 2),
    monotonic,
    lastEndSec: lastEnd,
    endGapSec: durationSec ? round(durationSec - lastEnd, 2) : null,
  };
}

// ---- 共通 ----

async function* readSse(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let separator;
    while ((separator = buffer.search(/\r?\n\r?\n/)) !== -1) {
      const rawEvent = buffer.slice(0, separator);
      buffer = buffer.slice(separator).replace(/^\r?\n\r?\n/, "");
      const data = rawEvent
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data) yield data;
    }
  }
  const rest = buffer
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (rest) yield rest;
}

function bosonSpeedTag(speed) {
  if (speed <= 0.75) return { tag: "<|prosody:speed_very_slow|>", approx: 0.65 };
  if (speed <= 0.92) return { tag: "<|prosody:speed_slow|>", approx: 0.85 };
  if (speed >= 1.3) return { tag: "<|prosody:speed_very_fast|>", approx: 1.4 };
  if (speed >= 1.1) return { tag: "<|prosody:speed_fast|>", approx: 1.2 };
  return { tag: "", approx: 1 };
}

function estimateCost(provider, text) {
  const price = PRICE_PER_MILLION[provider];
  if (!price) return null;
  const units = price.unit === "utf8Bytes" ? Buffer.byteLength(text, "utf8") : text.length;
  return round((units / 1_000_000) * price.usd, 5);
}

async function audioDurationSeconds(filePath) {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    const value = Number(stdout.trim());
    return Number.isFinite(value) ? round(value, 2) : null;
  } catch {
    return null;
  }
}

async function loadSamples(dir, onlyIds) {
  const entries = await fs.readdir(dir).catch(() => []);
  const samples = [];
  for (const entry of entries.filter((name) => name.endsWith(".txt")).sort()) {
    const id = entry.replace(/\.txt$/, "");
    if (onlyIds.length && !onlyIds.includes(id)) continue;
    const text = (await fs.readFile(path.join(dir, entry), "utf8")).trim();
    samples.push({ id, file: path.join(dir, entry), text, wordCount: text.split(/\s+/).filter(Boolean).length, charCount: text.length });
  }
  return samples;
}

function printResult(result) {
  const head = `[${result.status}] ${result.sample} / ${result.candidate} / ${result.accent}`;
  if (result.status === "ok") {
    const ts = result.timestamps.available ? `単語時刻 ${result.timestamps.wordCount}語` : "単語時刻なし";
    console.log(`${head}: ${result.durationSec}s, ${result.wpm} WPM, ${ts}, ${result.elapsedMs}ms`);
  } else if (result.status === "error") {
    console.log(`${head}: ${result.error}`);
  } else {
    console.log(`${head}${result.reason ? `: ${result.reason}` : ""}${result.estimatedCostUsd != null ? ` (概算 $${result.estimatedCostUsd})` : ""}`);
  }
}

// 音声は同じフォルダのMP3を相対パスで読む。再生は `npm run tts:compare:serve` で開く（README参照）。
async function renderHtml(manifest) {
  const escape = (value) =>
    String(value ?? "").replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]);
  const sections = manifest.samples
    .map((sample) => {
      const rows = manifest.results
        .filter((result) => result.sample === sample.id)
        .map((result) => {
          const player =
            result.status === "ok" ? `<audio controls preload="metadata" src="${escape(result.audioFile)}"></audio>` : escape(result.reason ?? result.error ?? result.status);
          const ts = result.timestamps
            ? result.timestamps.available
              ? `${result.timestamps.wordCount}語 / 末尾差 ${result.timestamps.endGapSec ?? "-"}s${result.timestamps.monotonic ? "" : " ⚠順序崩れ"}`
              : "なし"
            : "";
          return `<tr><td>${escape(result.label)}</td><td>${escape(result.accent.toUpperCase())}</td><td>${player}</td><td>${escape(result.durationSec ?? "")}</td><td>${escape(result.wpm ?? "")}</td><td>${escape(ts)}</td><td>${escape((result.notes ?? []).join(" / "))}</td><td class="score"></td></tr>`;
        })
        .join("\n");
      return `<h2>${escape(sample.id)}（${sample.wordCount}語）</h2>
<table><thead><tr><th>モデル</th><th>声</th><th>音声</th><th>秒</th><th>WPM</th><th>単語時刻</th><th>メモ</th><th>評価（自然さ/明瞭さ/真似しやすさ）</th></tr></thead><tbody>
${rows}
</tbody></table>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><title>TTS比較 ${escape(manifest.runId)}</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#1f2937}table{border-collapse:collapse;width:100%;margin-bottom:32px}th,td{border:1px solid #d1d5db;padding:6px 8px;font-size:13px;vertical-align:middle}th{background:#f3f4f6;text-align:left}audio{width:260px}.score{min-width:160px}</style>
</head><body>
<h1>TTS比較 ${escape(manifest.runId)}</h1>
<p>speed指定: ${escape(manifest.speed)} ／ 生成日時: ${escape(manifest.createdAt)}</p>
${sections}
</body></html>
`;
}

function loadEnvFile(filePath) {
  return fs
    .readFile(filePath, "utf8")
    .then((content) => {
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const separator = trimmed.indexOf("=");
        if (separator === -1) continue;
        const key = trimmed.slice(0, separator).trim();
        const rawValue = trimmed.slice(separator + 1).trim();
        if (!key || process.env[key] !== undefined) continue;
        process.env[key] = rawValue.replace(/^['"]|['"]$/g, "");
      }
    })
    .catch(() => {});
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const next = args[index + 1];
    if (!next || next.startsWith("--")) {
      options[key] = "true";
    } else {
      options[key] = next;
      index += 1;
    }
  }
  return options;
}

function splitCsv(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function fileExists(filePath) {
  return fs
    .access(filePath)
    .then(() => true)
    .catch(() => false);
}
