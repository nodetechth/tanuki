// Kokoro-82M（手元のMacで実行・無料）で教材のUS/UK音声と文タイムスタンプを作る。
//
// 使い方（docs/content/listening-article-workflow.md も参照）:
//   記事JSONから:  npm run tts:articles:kokoro -- --input templates/listening-articles.2026-12-batch-001.json
//   DBの記事から:  npm run tts:articles:kokoro -- --from-db true
//   R2へアップロードしてDBへ反映: 上に --upload true --write-db true を付ける
//
// シャドーイング教材は記事の wpm に合うよう読み上げ速度を自動調整する（2〜3回生成して合わせる）。
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";

import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "../..");
const DEFAULT_OUTPUT_ROOT = "scripts/content/audio-output";
const DEFAULT_PYTHON = "scripts/tts-eval/venv/bin/python";
const MODEL_SLUG = "kokoro-82m";
const ACCENT_CONFIG = {
  us: { langCode: "a", voiceEnv: "KOKORO_US_VOICE", defaultVoice: "af_heart" },
  uk: { langCode: "b", voiceEnv: "KOKORO_UK_VOICE", defaultVoice: "bf_emma" },
};
// 文と文、段落と段落の間に入れる無音（speed 1.0 の時の秒数。遅くするほど比例して長くなる）
const SENTENCE_PAUSE_SEC = 0.3;
const PARAGRAPH_PAUSE_SEC = 0.7;
const LISTENING_SPEED = 1.0;
const WPM_TOLERANCE = 0.04;

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  await loadEnvFile(path.join(PROJECT_ROOT, ".env.local"));
  await loadEnvFile(path.join(PROJECT_ROOT, ".env"));
  const options = parseArgs(process.argv.slice(2));
  const accents = splitCsv(options.accents ?? "us,uk");
  const only = new Set(splitCsv(options.only));
  const upload = options.upload === "true";
  const writeDb = options.writeDb === "true";
  const python = path.resolve(PROJECT_ROOT, process.env.KOKORO_PYTHON ?? DEFAULT_PYTHON);
  await fs.access(python).catch(() => {
    throw new Error(`Kokoro用のPythonが見つかりません: ${python}（scripts/tts-eval/README.md の「Kokoro の準備」を参照）`);
  });

  const baseUrl = (options.urlPrefix ?? publicContentBase())?.replace(/\/$/, "");
  if ((upload || writeDb) && !baseUrl) {
    throw new Error("公開URLが決まっていません。R2_PUBLIC_BASE_URL を設定するか --url-prefix を指定してください。");
  }
  if (writeDb && !upload) {
    throw new Error("--write-db true は --upload true と一緒に使ってください（アップロード前のURLをDBに入れないため）。");
  }

  const supabase = options.fromDb === "true" || writeDb ? supabaseAdmin() : null;
  const source = options.fromDb === "true" ? await articlesFromDb(supabase) : await articlesFromJson(options.input);
  const articles = source.articles.filter((article) => !only.size || only.has(article.id));
  if (!articles.length) throw new Error("対象の記事がありません。");

  const runId = options.runId ?? `kokoro-${timestamp()}`;
  const outputDir = path.resolve(PROJECT_ROOT, options.output ?? DEFAULT_OUTPUT_ROOT, runId);
  await fs.mkdir(outputDir, { recursive: true });
  // 教材用キー（R2_CONTENT_ACCESS_KEY_ID）があればS3 APIで、無ければ `npx wrangler login` 済みのWranglerでアップロードする
  const uploader = upload ? (process.env.R2_CONTENT_ACCESS_KEY_ID ? s3Uploader() : wranglerUploader()) : null;
  const manifest = { runId, outputDir, generatedAt: new Date().toISOString(), baseUrl, upload, writeDb, results: [] };

  for (const article of articles) {
    const result = { id: article.id, contentType: article.contentType, targetWpm: article.wpm ?? null, accents: [] };
    try {
      ensureSentences(article);
      for (const accent of accents) {
        const generated = await generateAccent({ article, accent, outputDir, python });
        applyTimings(article, accent, generated.timings);
        const url = baseUrl ? `${baseUrl}/${generated.relativePath}` : null;
        if (url) {
          article.audioSources = { ...(article.audioSources ?? {}), [accent]: url };
          if (accent === "us") article.audioUrl = url;
        }
        if (uploader) {
          await uploader(`content/${generated.relativePath}`, generated.filePath);
        }
        result.accents.push({ accent, ...generated.summary, url, uploaded: Boolean(uploader) });
        console.log(
          `OK  ${article.id}/${accent}: ${generated.summary.durationSec}s, ${generated.summary.wpm} WPM` +
            `${article.wpm ? `（目標 ${article.wpm}）` : ""}, speed ${generated.summary.speed}${uploader ? ", R2アップロード済み" : ""}`,
        );
      }
      if (writeDb) {
        const { error } = await supabase
          .from("listening_articles")
          .update({ body: article.paragraphs, audio_sources: article.audioSources, audio_url: article.audioUrl ?? null })
          .eq("id", article.id);
        if (error) throw new Error(`DB更新に失敗: ${error.message}`);
        result.dbUpdated = true;
        console.log(`DB  ${article.id}: 音声URLと文タイムスタンプを保存`);
      }
      result.status = "completed";
    } catch (error) {
      result.status = "failed";
      result.error = error instanceof Error ? error.message : String(error);
      console.log(`FAILED  ${article.id}: ${result.error}`);
    }
    manifest.results.push(result);
  }

  if (source.batch) {
    const updatedPath = path.join(outputDir, "updated-listening-articles.json");
    await fs.writeFile(updatedPath, `${JSON.stringify(source.batch, null, 2)}\n`);
    manifest.updatedJsonPath = updatedPath;
    console.log(`更新後JSON: ${path.relative(PROJECT_ROOT, updatedPath)}`);
  }
  await fs.writeFile(path.join(outputDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`出力: ${path.relative(PROJECT_ROOT, outputDir)}`);
  if (manifest.results.some((r) => r.status === "failed")) process.exitCode = 1;
}

async function generateAccent({ article, accent, outputDir, python }) {
  const config = ACCENT_CONFIG[accent];
  if (!config) throw new Error(`未対応のアクセント: ${accent}`);
  const voice = article.tts?.kokoroVoices?.[accent] ?? process.env[config.voiceEnv] ?? config.defaultVoice;
  const sentences = article.paragraphs.flatMap((paragraph, paragraphIndex) =>
    paragraph.sentences.map((sentence, sentenceIndex) => ({
      id: sentence.id,
      text: sentence.en.trim(),
      paragraphStart: paragraphIndex > 0 && sentenceIndex === 0,
    })),
  );
  const words = countWords(sentences.map((s) => s.text).join(" "));
  const slug = safeFileName(article.id);
  const relativePath = `${article.contentType}/${slug}/${slug}-${accent}-${MODEL_SLUG}.mp3`;
  const filePath = path.join(outputDir, relativePath);
  const workDir = path.join(outputDir, "work", slug);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.mkdir(workDir, { recursive: true });

  const targetWpm = article.contentType === "shadowing" && Number(article.wpm) > 0 ? Number(article.wpm) : null;
  // Kokoro の speed 1.0 はおよそ 175 WPM（この原稿での実測）。目標WPMから初期値を決め、実測で補正する。
  let speed = targetWpm ? clamp(targetWpm / 175, 0.5, 1.3) : LISTENING_SPEED;
  let attempt;
  for (let i = 0; i < 5; i += 1) {
    const current = await runKokoro({ python, workDir: path.join(workDir, `try${i}`), accent, voice, speed, sentences, langCode: config.langCode });
    current.wpm = words / (current.durationSec / 60);
    // 目標に一番近い結果を採用する
    if (!attempt || !targetWpm || Math.abs(current.wpm - targetWpm) < Math.abs(attempt.wpm - targetWpm)) attempt = current;
    if (!targetWpm || Math.abs(current.wpm - targetWpm) / targetWpm <= WPM_TOLERANCE) break;
    speed = clamp(round(speed * (targetWpm / current.wpm), 3), 0.5, 1.3);
  }

  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-i", attempt.wavPath, "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "96k", filePath]);
  return {
    filePath,
    relativePath,
    timings: attempt.timings,
    summary: { voice, speed: attempt.speed, durationSec: attempt.durationSec, wpm: round(attempt.wpm, 1), words, relativePath },
  };
}

async function runKokoro({ python, workDir, accent, voice, speed, sentences, langCode }) {
  const requestPath = path.join(workDir, `${accent}-request.json`);
  const wavPath = path.join(workDir, `${accent}.wav`);
  const timingsPath = path.join(workDir, `${accent}-timings.json`);
  await fs.mkdir(workDir, { recursive: true });
  await fs.writeFile(
    requestPath,
    JSON.stringify({
      voice,
      langCode,
      speed,
      sentencePauseSec: round(SENTENCE_PAUSE_SEC / speed, 3),
      paragraphPauseSec: round(PARAGRAPH_PAUSE_SEC / speed, 3),
      sentences,
    }),
  );
  await execFileAsync(python, [path.join(SCRIPT_DIR, "kokoro_article.py"), requestPath, wavPath, timingsPath], {
    maxBuffer: 20 * 1024 * 1024,
  });
  const result = JSON.parse(await fs.readFile(timingsPath, "utf8"));
  return { wavPath, speed, durationSec: result.durationSec, timings: result.timings };
}

function applyTimings(article, accent, timings) {
  for (const paragraph of article.paragraphs) {
    for (const sentence of paragraph.sentences) {
      const timing = timings[sentence.id];
      if (!timing) throw new Error(`${article.id}: ${sentence.id} の時刻がありません`);
      sentence.timings = { ...(sentence.timings ?? {}), [accent]: timing };
      if (accent === "us") {
        sentence.start = timing.start;
        sentence.end = timing.end;
      }
    }
  }
}

// 文分割がまだ無い記事（初期のDB記事など）は、英語・日本語を文末記号で分けて対応づける。
function ensureSentences(article) {
  for (const [index, paragraph] of article.paragraphs.entries()) {
    if (Array.isArray(paragraph.sentences) && paragraph.sentences.length) continue;
    const enAll = splitEnglish(paragraph.en);
    const ja = splitJapanese(paragraph.ja);
    let en = enAll;
    if (enAll.length > ja.length && ja.length > 0) {
      // 和訳の方が文が少ない場合は、英語の末尾の文をまとめて最後の和訳に対応させる
      en = [...enAll.slice(0, ja.length - 1), enAll.slice(ja.length - 1).join(" ")];
      console.log(`注意 ${article.id} 段落${index + 1}: 英${enAll.length}文/和${ja.length}文のため、英語の末尾の文をまとめました`);
    }
    paragraph.sentences = en.map((text, sentenceIndex) => ({
      id: `p${index + 1}-s${sentenceIndex + 1}`,
      en: text,
      ja: ja[sentenceIndex] ?? (sentenceIndex === en.length - 1 ? ja.slice(sentenceIndex).join("") : ""),
      start: null,
      end: null,
    }));
  }
}

function splitEnglish(text) {
  return (String(text).match(/[^.!?]+[.!?]+["”’']?(?=\s|$)|[^.!?]+$/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

function splitJapanese(text) {
  return (String(text).match(/[^。！？]+[。！？][」』）]?|[^。！？]+$/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

async function articlesFromDb(supabase) {
  const { data, error } = await supabase
    .from("listening_articles")
    .select("id, content_type, wpm, body, audio_sources, audio_url")
    .order("id");
  if (error) throw new Error(`DB読み込みに失敗: ${error.message}`);
  return {
    batch: null,
    articles: data.map((row) => ({
      id: row.id,
      contentType: row.content_type,
      wpm: row.wpm,
      paragraphs: structuredClone(row.body ?? []),
      audioSources: row.audio_sources ?? {},
      audioUrl: row.audio_url ?? null,
    })),
  };
}

async function articlesFromJson(input) {
  if (!input) throw new Error("--input <記事JSON> か --from-db true を指定してください。");
  const batch = JSON.parse(await fs.readFile(path.resolve(PROJECT_ROOT, input), "utf8"));
  const articles = Array.isArray(batch) ? batch : batch.articles;
  if (!Array.isArray(articles)) throw new Error("記事JSONに articles 配列がありません。");
  return { batch, articles };
}

function publicContentBase() {
  const base = process.env.R2_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_AUDIO_BASE_URL;
  return base ? `${base.replace(/\/$/, "")}/content` : null;
}

// 教材音声は公開配信するため、録音提出（非公開）とは別バケットに置く。未設定なら録音と同じバケット。
function r2Bucket() {
  return process.env.R2_CONTENT_BUCKET || requiredEnv("CLOUDFLARE_R2_BUCKET_NAME");
}

function s3Uploader() {
  const client = r2Client();
  return async (key, filePath) => {
    await client.send(
      new PutObjectCommand({
        Bucket: r2Bucket(),
        Key: key,
        Body: await fs.readFile(filePath),
        ContentType: "audio/mpeg",
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
  };
}

function wranglerUploader() {
  return async (key, filePath) => {
    await execFileAsync(
      "npx",
      [
        "wrangler", "r2", "object", "put", `${r2Bucket()}/${key}`,
        "--file", filePath,
        "--content-type", "audio/mpeg",
        "--cache-control", "public, max-age=31536000, immutable",
        "--remote",
      ],
      { cwd: PROJECT_ROOT, maxBuffer: 10 * 1024 * 1024 },
    );
  };
}

function r2Client() {
  return new S3Client({
    region: "auto",
    endpoint: requiredEnv("CLOUDFLARE_R2_ENDPOINT"),
    // 教材用バケット専用のトークンがあればそれを使う（本番の録音保存用トークンには触れない）
    credentials: {
      accessKeyId: process.env.R2_CONTENT_ACCESS_KEY_ID || requiredEnv("CLOUDFLARE_R2_ACCESS_KEY_ID"),
      secretAccessKey: process.env.R2_CONTENT_SECRET_ACCESS_KEY || requiredEnv("CLOUDFLARE_R2_SECRET_ACCESS_KEY"),
    },
  });
}

function supabaseAdmin() {
  return createClient(requiredEnv("NEXT_PUBLIC_SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });
}

function countWords(text) {
  return text.split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word)).length;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits) {
  return Number(Number(value).toFixed(digits));
}

function safeFileName(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function timestamp() {
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

function splitCsv(value) {
  return value ? value.split(",").map((item) => item.trim()).filter(Boolean) : [];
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

function requiredEnv(key) {
  const value = process.env[key];
  if (!value) throw new Error(`${key} が設定されていません。`);
  return value;
}

async function loadEnvFile(filePath) {
  const content = await fs.readFile(filePath, "utf8").catch(() => "");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    if (!key || process.env[key] !== undefined) continue;
    process.env[key] = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");
  }
}
