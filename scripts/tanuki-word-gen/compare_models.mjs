// 単語辞書の生成モデルを比べる。同じ単語・同じプロンプトで各社モデルに作らせ、横並びで確認する。
//
//   node scripts/tanuki-word-gen/compare_models.mjs                       # 既定の10語・全モデル
//   node scripts/tanuki-word-gen/compare_models.mjs --words branch,pivot --models gpt-6.2-sol
//
// プロンプトは generate_sample_words.py の SYSTEM_PROMPT をそのまま使う（本番と同じ条件で比べるため）。
// キーは .env.local の OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY。キーが無い会社のモデルは飛ばす。
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "../..");

// 意味が複数ある語・記事に出てくる語・日本人が間違えやすい語を混ぜる
const DEFAULT_WORDS = ["branch", "pivot", "drift", "library", "reset", "matter", "provide", "support", "feel", "heat"];

// price: USD / 1M tokens（Batch APIの半額ではなく通常料金。2026-12-17時点の公式ページ）
const MODELS = [
  { id: "gpt-6.2-sol", provider: "openai", price: { in: 2, out: 10 } },
  { id: "gpt-6.3-astra", provider: "openai", price: { in: 8, out: 40 } },
  { id: "claude-sonnet-5-5", provider: "anthropic", price: { in: 2, out: 10 } },
  { id: "claude-opus-5-5", provider: "anthropic", price: { in: 4, out: 20 } },
  { id: "gpt-6-luna", provider: "openai", price: { in: 0.1, out: 0.5 } },
  { id: "claude-haiku-5-5", provider: "anthropic", price: { in: 0.1, out: 0.5 } },
  { id: "gemini-3.8-flash", provider: "gemini", price: { in: 0.75, out: 3.75 } },
  { id: "gemini-4-carbon", provider: "gemini", price: { in: 4, out: 20 } },
  // 現行（2027-01-14 提供終了予定）。比較の基準として残す
  { id: "gpt-4.1-mini", provider: "openai", price: { in: 0.4, out: 1.6 } },
];

const KEY_ENV = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY" };

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  const env = await readEnvFile(path.join(PROJECT_ROOT, ".env.local"));
  const options = parseArgs(process.argv.slice(2));
  const words = options.words ? options.words.split(",").map((w) => w.trim()).filter(Boolean) : DEFAULT_WORDS;
  const only = options.models ? new Set(options.models.split(",")) : null;
  const systemPrompt = await readSystemPrompt();
  const outDir = path.join(SCRIPT_DIR, "output", `model-compare-${new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-")}`);
  await fs.mkdir(outDir, { recursive: true });

  const targets = MODELS.filter((model) => {
    if (only && !only.has(model.id)) return false;
    if (env[KEY_ENV[model.provider]]) return true;
    console.log(`SKIP ${model.id}: ${KEY_ENV[model.provider]} が .env.local にありません`);
    return false;
  });
  // モデルごとに並行して実行する（同じモデル内は1語ずつ）
  const summary = (await Promise.all(targets.map((model) => runModel(model, env[KEY_ENV[model.provider]])))).filter(Boolean);
  async function runModel(model, apiKey) {
    const entries = [];
    let inTokens = 0;
    let outTokens = 0;
    let totalMs = 0;
    for (const word of words) {
      const started = Date.now();
      try {
        // OpenAIのJSONモードは入力に「JSON」の語が必要なので、全社共通で一言添える
        const res = await generate(model, apiKey, systemPrompt, `Word to process: ${word}\nRespond with the JSON object only.`);
        const ms = Date.now() - started;
        inTokens += res.inTokens;
        outTokens += res.outTokens;
        totalMs += ms;
        let data = null;
        let parseError = null;
        try {
          data = JSON.parse(stripFence(res.text));
        } catch (error) {
          parseError = error.message;
        }
        const issues = data ? checkEntry(word, data) : [`JSONとして読めない: ${parseError}`];
        entries.push({ word, ms, data, raw: data ? undefined : res.text, issues });
        console.log(`${issues.length ? "NG" : "OK"}  ${model.id} ${word} (${(ms / 1000).toFixed(1)}s)${issues.length ? `: ${issues.join(" / ")}` : ""}`);
      } catch (error) {
        entries.push({ word, error: error.message, issues: [`APIエラー: ${error.message}`] });
        console.log(`ERR ${model.id} ${word}: ${error.message.slice(0, 200)}`);
      }
    }
    const cost = (inTokens * model.price.in + outTokens * model.price.out) / 1e6;
    const okCount = entries.filter((e) => e.data && !e.issues.length).length;
    await fs.writeFile(path.join(outDir, `${model.id}.json`), `${JSON.stringify(entries, null, 2)}\n`);
    return {
      model: model.id,
      ok: `${okCount}/${words.length}`,
      avgSec: Number((totalMs / Math.max(1, words.length) / 1000).toFixed(1)),
      outTokensPerWord: Math.round(outTokens / words.length),
      costPer1000WordsBatchUsd: Number(((cost / words.length) * 1000 * 0.5).toFixed(2)),
    };
  }

  await fs.writeFile(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  await fs.writeFile(path.join(outDir, "side-by-side.md"), await renderSideBySide(outDir, words, summary));
  console.table(summary);
  console.log(`出力: ${path.relative(PROJECT_ROOT, outDir)}`);
}

async function generate(model, apiKey, system, user) {
  if (model.provider === "openai") {
    const json = await postJson("https://api.openai.com/v1/responses", { Authorization: `Bearer ${apiKey}` }, {
      model: model.id,
      instructions: system,
      input: user,
      text: { format: { type: "json_object" } },
    });
    const text = (json.output ?? [])
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content ?? [])
      .filter((part) => part.type === "output_text")
      .map((part) => part.text)
      .join("");
    return { text, inTokens: json.usage?.input_tokens ?? 0, outTokens: json.usage?.output_tokens ?? 0 };
  }
  if (model.provider === "anthropic") {
    // ANTHROPIC_BASE_URL（シェル環境の値）は使わず、公式APIへ直接送る
    const json = await postJson(
      "https://api.anthropic.com/v1/messages",
      { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      { model: model.id, max_tokens: 8000, system, messages: [{ role: "user", content: user }] },
    );
    const text = (json.content ?? []).filter((part) => part.type === "text").map((part) => part.text).join("");
    return { text, inTokens: json.usage?.input_tokens ?? 0, outTokens: json.usage?.output_tokens ?? 0 };
  }
  if (model.provider === "gemini") {
    const json = await postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${model.id}:generateContent`,
      { "x-goog-api-key": apiKey },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { responseMimeType: "application/json" },
      },
    );
    const text = (json.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("");
    const usage = json.usageMetadata ?? {};
    return {
      text,
      inTokens: usage.promptTokenCount ?? 0,
      outTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
    };
  }
  throw new Error(`unknown provider ${model.provider}`);
}

async function postJson(url, headers, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// 機械で分かる範囲のチェック（中身の正しさは side-by-side.md を見て判断する）
function checkEntry(word, data) {
  const issues = [];
  if (String(data.word ?? "").toLowerCase() !== word) issues.push(`word不一致(${data.word})`);
  if (!/^[゠-ヿ・ー\s]+$/.test(data.phonetic_jp ?? "")) issues.push(`カタカナ読みが不正(${data.phonetic_jp})`);
  const ipa = data.stress ?? data.ipa ?? "";
  if (!/^\/.+\/$/.test(ipa)) issues.push(`IPAにスラッシュが無い(${ipa})`);
  const defs = Array.isArray(data.definitions) ? data.definitions : [];
  if (!defs.length) issues.push("definitionsが空");
  defs.forEach((def, i) => {
    const ex = def.examples ?? {};
    const kinds = ["casual", "business"].filter((k) => ex[k]?.sentence_en && ex[k]?.sentence_jp);
    if (!kinds.length) issues.push(`意味${i + 1}に例文なし`);
    const scenes = def.common_scenes ?? [];
    if (scenes.length < 2 || scenes.length > 4) issues.push(`意味${i + 1}の場面タグが${scenes.length}個`);
    if (!def.definition_jp) issues.push(`意味${i + 1}の和訳なし`);
  });
  const usage = data.usage ?? {};
  for (const key of ["core", "nuance", "common_mistake"]) if (!usage[key]) issues.push(`usage.${key}なし`);
  if (!Array.isArray(usage.patterns) || !usage.patterns.length) issues.push("usage.patternsなし");
  return issues;
}

async function renderSideBySide(outDir, words, summary) {
  const lines = ["# 単語生成モデル比較", "", "| モデル | 形式OK | 平均秒 | 出力トークン/語 | 1000語の費用(Batch, USD) |", "|---|---|---|---|---|"];
  for (const s of summary) lines.push(`| ${s.model} | ${s.ok} | ${s.avgSec} | ${s.outTokensPerWord} | ${s.costPer1000WordsBatchUsd} |`);
  const results = {};
  for (const s of summary) results[s.model] = JSON.parse(await fs.readFile(path.join(outDir, `${s.model}.json`), "utf8"));
  for (const word of words) {
    lines.push("", `## ${word}`);
    for (const s of summary) {
      const entry = results[s.model].find((e) => e.word === word);
      lines.push("", `### ${s.model}${entry?.issues?.length ? `（⚠ ${entry.issues.join(" / ")}）` : ""}`);
      const d = entry?.data;
      if (!d) {
        lines.push(entry?.error ?? "（出力なし）");
        continue;
      }
      lines.push(`${d.phonetic_jp ?? ""} ${d.stress ?? d.ipa ?? ""}`);
      (d.definitions ?? []).forEach((def, i) => {
        lines.push(`${i + 1}. [${def.part_of_speech}] **${def.definition_jp}** — ${def.definition_en}（場面: ${(def.common_scenes ?? []).join("、")}）`);
        for (const kind of ["casual", "business"]) {
          const ex = def.examples?.[kind];
          if (ex) lines.push(`   - ${kind}: ${ex.sentence_en} / ${ex.sentence_jp}`);
        }
      });
      const u = d.usage ?? {};
      lines.push(`- 使い方: ${u.core ?? ""}`);
      lines.push(`- 形: ${(u.patterns ?? []).map((p) => `${p.phrase}（${p.meaning}）`).join("、")}`);
      lines.push(`- ニュアンス: ${u.nuance ?? ""}`);
      lines.push(`- よくある間違い: ${u.common_mistake ?? ""}`);
      lines.push(`- 類義語: ${(d.synonyms ?? []).join(", ")}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

async function readSystemPrompt() {
  const source = await fs.readFile(path.join(SCRIPT_DIR, "generate_sample_words.py"), "utf8");
  const match = source.match(/SYSTEM_PROMPT = """([\s\S]*?)"""/);
  if (!match) throw new Error("generate_sample_words.py から SYSTEM_PROMPT を読めませんでした");
  return match[1];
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
