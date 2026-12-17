// 2段階生成の試作: 安いモデル（luna）が作った辞書データを Claude に渡し、
// 使い方・よく使う形・ニュアンス・よくある間違いを書かせ、あわせて誤りを直させる。
//
//   node scripts/tanuki-word-gen/refine_with_claude.mjs --base <compare_models の出力フォルダ> [--base-model gpt-6-luna] [--models claude-sonnet-5-5,claude-opus-5-5]
//
// 出力は --base フォルダ内の refine-<model>.json と refine-side-by-side.md。
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "../..");

// USD / 1M tokens（通常料金）
const PRICES = {
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-opus-5-5": { in: 4, out: 20 },
};

const REVIEW_PROMPT = `You are a senior editor of an English-Japanese learner's dictionary for Japanese adults.
You receive a draft dictionary entry (JSON) written by another model. Do two jobs:

1. Write the "usage" section yourself (the draft's usage is NOT shown to you):
   - core: この単語の基本的な使い方を日本語で1-2文。意味説明ではなく、どの形・語法で使うかを書く。
   - patterns: よく使う形を2-5個。{"phrase": "be tired of ...", "meaning": "日本語で短く"}。完全な例文は入れない。
   - nuance: 似た単語や表現との使い分けを日本語で短く、具体的に。
   - common_mistake: 日本人学習者が実際にやりがちな間違いを、誤った英語の例と正しい形を示して日本語で短く。一般論（「文脈で判断しましょう」等）は禁止。
   - Keep each item concise enough for a mobile dictionary card. The usage must be consistent with the draft's definitions and examples.

2. Review the draft and fix only real errors:
   - phonetic_jp: use the most common katakana spelling found in Japanese dictionaries and media (e.g. ピボット, not ピヴォット/ピヴァット). If the word is not normally written in katakana, use a simple approximation of the pronunciation.
   - stress: one IPA transcription in American English, wrapped in slashes, nothing else (e.g. /ˈpɪvət/).
   - definitions: fix a wrong or unnatural definition_jp, an example that does not match its definition, or an unnatural Japanese translation. Do not rewrite things that are fine. Do not add or remove definitions.

Respond with ONLY a JSON object:
{
  "phonetic_jp": "<final katakana>",
  "stress": "<final IPA>",
  "fixes": [
    {"path": "<JSON path in the draft, e.g. definitions[2].examples.casual.sentence_jp>", "new": "<replacement text>", "reason": "<日本語で短く>"}
  ],
  "usage": {"core": "...", "patterns": [{"phrase": "...", "meaning": "..."}], "nuance": "...", "common_mistake": "..."}
}
Use an empty fixes array when nothing needs fixing.`;

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.base) throw new Error("--base <compare_models の出力フォルダ> を指定してください");
  const baseDir = path.resolve(options.base);
  const baseModel = options["base-model"] ?? "gpt-6-luna";
  const models = (options.models ?? "claude-sonnet-5-5,claude-opus-5-5").split(",");
  const env = await readEnvFile(path.join(PROJECT_ROOT, ".env.local"));
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY が .env.local にありません");

  const base = JSON.parse(await fs.readFile(path.join(baseDir, `${baseModel}.json`), "utf8")).filter((e) => e.data);
  const summary = await Promise.all(models.map(async (model) => {
    const results = [];
    let inTokens = 0;
    let outTokens = 0;
    for (const entry of base) {
      // 下書きの usage は見せない（Claude が独立に書くため）
      const { usage: _usage, usage_notes: _notes, ...draft } = entry.data;
      try {
        const res = await callClaude(env.ANTHROPIC_API_KEY, model, REVIEW_PROMPT, `Draft entry:\n${JSON.stringify(draft, null, 1)}`);
        inTokens += res.inTokens;
        outTokens += res.outTokens;
        const review = JSON.parse(stripFence(res.text));
        const merged = applyReview(entry.data, review);
        results.push({ word: entry.word, review, data: merged.data, failedFixes: merged.failed });
        console.log(`OK  ${model} ${entry.word}: 修正${review.fixes?.length ?? 0}件${merged.failed.length ? ` (適用できず${merged.failed.length})` : ""}`);
      } catch (error) {
        results.push({ word: entry.word, error: error.message });
        console.log(`ERR ${model} ${entry.word}: ${error.message.slice(0, 200)}`);
      }
    }
    await fs.writeFile(path.join(baseDir, `refine-${model}.json`), `${JSON.stringify(results, null, 2)}\n`);
    const price = PRICES[model] ?? { in: 0, out: 0 };
    const cost = (inTokens * price.in + outTokens * price.out) / 1e6;
    return {
      model: `${baseModel} + ${model}`,
      ok: `${results.filter((r) => r.data).length}/${base.length}`,
      outTokensPerWord: Math.round(outTokens / base.length),
      refineCostPer1000WordsBatchUsd: Number(((cost / base.length) * 1000 * 0.5).toFixed(2)),
      results,
    };
  }));

  await fs.writeFile(path.join(baseDir, "refine-side-by-side.md"), await render(baseDir, base, summary));
  console.table(summary.map(({ results: _r, ...s }) => s));
  console.log(`出力: ${path.relative(PROJECT_ROOT, path.join(baseDir, "refine-side-by-side.md"))}`);
}

function applyReview(original, review) {
  const data = structuredClone(original);
  const failed = [];
  if (review.phonetic_jp) data.phonetic_jp = review.phonetic_jp;
  if (review.stress) data.stress = review.stress;
  for (const fix of review.fixes ?? []) {
    const keys = String(fix.path).replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
    let target = data;
    for (const key of keys.slice(0, -1)) target = target?.[key];
    const last = keys.at(-1);
    if (target && typeof target === "object" && last in target && typeof target[last] === "string") target[last] = fix.new;
    else failed.push(fix.path);
  }
  data.usage = review.usage;
  data.usage_notes = review.usage?.core ?? "";
  return { data, failed };
}

async function callClaude(apiKey, model, system, user) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 4000, system, messages: [{ role: "user", content: user }] }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 300)}`);
  const json = JSON.parse(text);
  return {
    text: (json.content ?? []).filter((p) => p.type === "text").map((p) => p.text).join(""),
    inTokens: json.usage?.input_tokens ?? 0,
    outTokens: json.usage?.output_tokens ?? 0,
  };
}

async function render(baseDir, base, summary) {
  // 比較相手: 単独生成の結果（同じフォルダにあれば）
  const singles = {};
  for (const model of ["gpt-6-luna", "gpt-6.2-sol", "claude-opus-5-5"]) {
    const file = path.join(baseDir, `${model}.json`);
    singles[model] = JSON.parse(await fs.readFile(file, "utf8").catch(() => "[]"));
  }
  const lines = ["# 2段階生成（luna＋Claude）の比較", "", "| 構成 | 成功 | 追加出力トークン/語 | 追加費用 1000語(Batch, USD) |", "|---|---|---|---|"];
  for (const s of summary) lines.push(`| ${s.model} | ${s.ok} | ${s.outTokensPerWord} | ${s.refineCostPer1000WordsBatchUsd} |`);
  for (const entry of base) {
    lines.push("", `## ${entry.word}`);
    const usageBlock = (label, data) => {
      if (!data) return;
      const u = data.usage ?? {};
      lines.push("", `### ${label}`, `${data.phonetic_jp ?? ""} ${data.stress ?? ""}`);
      lines.push(`- 使い方: ${u.core ?? ""}`);
      lines.push(`- 形: ${(u.patterns ?? []).map((p) => `${p.phrase}（${p.meaning}）`).join("、")}`);
      lines.push(`- ニュアンス: ${u.nuance ?? ""}`);
      lines.push(`- よくある間違い: ${u.common_mistake ?? ""}`);
    };
    for (const [model, list] of Object.entries(singles)) usageBlock(`${model}（単独）`, list.find((e) => e.word === entry.word)?.data);
    for (const s of summary) {
      const r = s.results.find((x) => x.word === entry.word);
      usageBlock(s.model, r?.data);
      for (const fix of r?.review?.fixes ?? []) lines.push(`  - 修正 ${fix.path}: → ${fix.new}（${fix.reason}）`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function stripFence(text) {
  return String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
}

async function readEnvFile(filePath) {
  const content = await fs.readFile(filePath, "utf8").catch(() => "");
  const env = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    env[trimmed.slice(0, separator).trim()] = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return env;
}

function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    if (!args[i].startsWith("--")) continue;
    const key = args[i].slice(2);
    const next = args[i + 1];
    if (!next || next.startsWith("--")) options[key] = "true";
    else {
      options[key] = next;
      i += 1;
    }
  }
  return options;
}
