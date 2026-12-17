// 単語辞書の本番生成（2段階）
//   1) gpt-6-luna   : 発音・意味・例文・類義語（OpenAI Batch API）
//   2) Sonnet 5.5   : 使い方・よく使う形・ニュアンス・よくある間違い ＋ 1) の誤り修正（Anthropic Message Batches）
//   3) 機械チェック : AIを使わないルール確認。不合格の語は1回だけ作り直す（即時API）
//
// 使い方:
//   node scripts/tanuki-word-gen/build_dictionary.mjs extract --from-db true            # 記事から未登録の単語を抽出 → 新しい run フォルダ
//   node scripts/tanuki-word-gen/build_dictionary.mjs extract --words branch,pivot      # 単語を直接指定
//   node scripts/tanuki-word-gen/build_dictionary.mjs generate --run <runフォルダ> [--mode batch|sync] [--limit 5]
//   npm run db:upsert-words -- --input <runフォルダ>/final.json --dry-run false         # DB登録
//
// generate は途中で止めても、同じ --run で再実行すれば終わった段階から続きを行う（batch-state.json に記録）。
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import lemmatize from "wink-lemmatizer";
import { createClient } from "@supabase/supabase-js";

const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "../..");
const OUTPUT_ROOT = path.join(SCRIPT_DIR, "output");

const STAGE1_MODEL = "gpt-6-luna";
const STAGE2_MODEL = "claude-sonnet-5-5";
const MAX_DEFINITIONS = 6;
const POLL_INTERVAL_MS = 30_000;

// USD / 1M tokens（通常料金。Batch はこの半額）
const PRICES = { [STAGE1_MODEL]: { in: 0.1, out: 0.5 }, [STAGE2_MODEL]: { in: 2, out: 10 } };

const STAGE1_PROMPT = `You are an English-Japanese dictionary specialized for Japanese learners.
For the given English word, respond with ONLY a valid JSON object (no markdown, no code block, no comments).

{
  "word": "<lowercase word>",
  "phonetic_jp": "<katakana reading>",
  "stress": "<one American English IPA transcription wrapped in slashes, e.g. /ɡræb/>",
  "definitions": [
    {
      "part_of_speech": "<noun|verb|adjective|adverb|preposition|conjunction|pronoun|determiner|interjection>",
      "definition_en": "<one clear sentence in simple English>",
      "definition_jp": "<short Japanese meaning, e.g. 中心点、軸>",
      "common_scenes": ["<この意味がよく使われる場面タグ。例: 回転軸>"],
      "examples": {
        "casual": {"sentence_en": "<short, natural everyday sentence for this exact meaning>", "sentence_jp": "<natural Japanese translation>"},
        "business": {"sentence_en": "<short, natural workplace sentence for this exact meaning>", "sentence_jp": "<natural Japanese translation>"}
      }
    }
  ],
  "synonyms": ["<word1>", "<word2>", "<word3>"]
}

Rules:
- phonetic_jp: use the most common katakana spelling found in Japanese dictionaries and media (e.g. ピボット, not ピヴォット). If the word is not normally written in katakana, give a simple approximation of the pronunciation in katakana.
- definitions: at most ${MAX_DEFINITIONS}, ordered from the most common meaning. Include only meanings a learner is likely to meet; merge very close meanings, but keep clearly different meanings separate.
- every definition must have at least one example. Include both casual and business when both are natural; omit one if it would be unnatural or misleading.
- examples must match that exact definition, especially for words with multiple meanings. Keep them short (under 20 words) and natural.
- common_scenes: 2-4 short Japanese noun-phrase tags per definition (e.g. "回転軸", "方針転換", "会議"), within about 10 characters, not ending with "とき" or "場合".
- casual: natural everyday conversation, relaxed but not slangy. business: natural workplace English for emails, meetings, reports.`;

const STAGE2_PROMPT = `You are a senior editor of an English-Japanese learner's dictionary for Japanese adults.
You receive a draft dictionary entry (JSON) written by another model. Do two jobs:

1. Write the "usage" section yourself:
   - core: この単語の基本的な使い方を日本語で1-2文。意味説明ではなく、どの形・語法で使うかを書く。
   - patterns: よく使う形を2-5個。{"phrase": "be tired of ...", "meaning": "日本語で短く"}。完全な例文は入れない。
   - nuance: 似た単語や表現との使い分けを日本語で短く、具体的に。
   - common_mistake: 日本人学習者が実際によくする間違いを1-2個、「×誤った英語 → ○正しい英語」の形で示し、理由を日本語で短く添える。一般論（「文脈で判断しましょう」等）は書かない。
   - Only mark English as wrong when it is really incorrect or clearly unnatural for native speakers. Never mark correct English as a mistake.
   - Keep each item short enough for a mobile dictionary card. Be consistent with the draft's definitions and examples.

2. Review the draft and fix only real errors:
   - phonetic_jp: the most common katakana spelling found in Japanese dictionaries and media (e.g. ピボット, not ピヴォット).
   - stress: one American English IPA transcription wrapped in slashes, nothing else.
   - definitions: fix a wrong or unnatural definition_jp, an example that does not match its definition or is unnatural English, or an unnatural Japanese translation. Do not rewrite things that are fine. Do not add or remove definitions.

Respond with ONLY a JSON object:
{
  "phonetic_jp": "<final katakana>",
  "stress": "<final IPA>",
  "fixes": [{"path": "<JSON path in the draft, e.g. definitions[2].examples.casual.sentence_jp>", "new": "<replacement text>", "reason": "<日本語で短く>"}],
  "usage": {"core": "...", "patterns": [{"phrase": "...", "meaning": "..."}], "nuance": "...", "common_mistake": "..."}
}
Use an empty fixes array when nothing needs fixing.`;

// 辞書に載せない機能語（冠詞・代名詞・be動詞・前置詞・接続詞など）
const STOPWORDS = new Set(`a an the and or but nor so yet if then than because while although though as
i me my mine myself we us our ours ourselves you your yours yourself yourselves he him his himself she her hers herself
it its itself they them their theirs themselves this that these those who whom whose which what where when why how
am is are was were be been being have has had having do does did doing done will would shall should can could may might must
to of in on at by for with about against between into through during before after above below from up down out off over under
again further once here there all any both each few more most other some such no not only own same too very just
cannot others s t d ll m o re ve y don't can't won't isn't aren't wasn't weren't doesn't didn't hasn't haven't hadn't i'm you're we're they're it's that's there's let's`.split(/\s+/));

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const options = parseArgs(rest);
  const env = await readEnvFile(path.join(PROJECT_ROOT, ".env.local"));
  if (command === "extract") return extract(env, options);
  if (command === "generate") return generate(env, options);
  console.log("使い方: build_dictionary.mjs extract --from-db true | --words a,b  /  generate --run <dir> [--mode batch|sync] [--limit N]");
  process.exitCode = 1;
}

// ------------------------------------------------------------
// 1. 抽出
// ------------------------------------------------------------
async function extract(env, options) {
  const supabase = createSupabase(env);
  const existing = new Set();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("words").select("headword").range(from, from + 999);
    if (error) throw new Error(`words 取得に失敗: ${error.message}`);
    for (const row of data) existing.add(row.headword);
    if (data.length < 1000) break;
  }

  let words = [];
  if (options.words) {
    words = options.words.split(",").map((w) => ({ word: w.trim().toLowerCase(), count: 0, articles: [] })).filter((w) => w.word);
  } else if (options["from-db"] === "true") {
    const { data: articles, error } = await supabase.from("listening_articles").select("id, title, body");
    if (error) throw new Error(`listening_articles 取得に失敗: ${error.message}`);
    words = lemmasFromArticles(articles);
  } else {
    throw new Error("--from-db true か --words を指定してください");
  }

  const skippedExisting = words.filter((w) => existing.has(w.word)).map((w) => w.word);
  const targets = words.filter((w) => !existing.has(w.word));
  const runDir = path.join(OUTPUT_ROOT, `dictionary-run-${timestamp()}`);
  await fs.mkdir(runDir, { recursive: true });
  await writeJson(path.join(runDir, "words.json"), targets);
  console.log(`抽出: ${words.length}語（登録済み ${skippedExisting.length}語を除外）→ 生成対象 ${targets.length}語`);
  console.log(`run: ${path.relative(PROJECT_ROOT, runDir)}`);
}

function lemmasFromArticles(articles) {
  const counts = new Map();
  const lowerSeen = new Set();
  const capitalizedMidSentence = new Set();
  for (const article of articles) {
    const texts = [article.title ?? "", ...(Array.isArray(article.body) ? article.body.map((p) => p.en ?? "") : [])];
    for (const text of texts) {
      for (const sentence of text.split(/(?<=[.!?])\s+/)) {
        const tokens = sentence.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
        tokens.forEach((raw, index) => {
          const token = raw.replace(/'s$/i, "").replace(/^-+|-+$/g, "");
          const lower = token.toLowerCase();
          if (token[0] === lower[0]) lowerSeen.add(lower);
          else if (index > 0) capitalizedMidSentence.add(lower);
          if (lower.length < 2 || STOPWORDS.has(lower) || /'/.test(lower)) return;
          const lemma = toLemma(lower);
          if (STOPWORDS.has(lemma)) return;
          const entry = counts.get(lemma) ?? { word: lemma, count: 0, articles: new Set(), forms: new Set() };
          entry.count += 1;
          entry.articles.add(article.id);
          entry.forms.add(lower);
          counts.set(lemma, entry);
        });
      }
    }
  }
  return [...counts.values()]
    // 文中で大文字のみ（固有名詞）は除外
    .filter((e) => [...e.forms].some((form) => lowerSeen.has(form) || !capitalizedMidSentence.has(form)))
    .map((e) => ({ word: e.word, count: e.count, articles: [...e.articles], forms: [...e.forms] }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

// 原形に戻すと意味が変わる・独立した見出し語にしたい語
const LEMMA_OVERRIDES = { complicated: "complicated", crowded: "crowded", frustrating: "frustrating", media: "media", sooner: "soon" };

function toLemma(token) {
  if (LEMMA_OVERRIDES[token]) return LEMMA_OVERRIDES[token];
  // 活用形なら原形へ（libraries → library, used → use）。どれも同じなら元の語のまま
  for (const fn of [lemmatize.verb, lemmatize.noun, lemmatize.adjective]) {
    const lemma = fn(token);
    if (lemma && lemma !== token) return lemma;
  }
  return token;
}

// ------------------------------------------------------------
// 2. 生成
// ------------------------------------------------------------
async function generate(env, options) {
  if (!options.run) throw new Error("--run <runフォルダ> を指定してください");
  for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]) if (!env[key]) throw new Error(`${key} が .env.local にありません`);
  const runDir = path.resolve(options.run);
  const mode = options.mode ?? "batch";
  let words = (await readJson(path.join(runDir, "words.json"))).map((w) => w.word);
  if (options.limit) words = words.slice(0, Number(options.limit));
  const state = (await readJson(path.join(runDir, "batch-state.json")).catch(() => null)) ?? {};
  const saveState = () => writeJson(path.join(runDir, "batch-state.json"), state);
  const usage = state.usage ?? { [STAGE1_MODEL]: { in: 0, out: 0 }, [STAGE2_MODEL]: { in: 0, out: 0 } };
  state.usage = usage;

  // 段階1
  const stage1Path = path.join(runDir, "stage1.json");
  let stage1 = await readJson(stage1Path).catch(() => null);
  if (!stage1) {
    console.log(`段階1: ${STAGE1_MODEL} で ${words.length}語を生成（${mode}）`);
    const outputs = mode === "batch"
      ? await openaiBatch(env, state, saveState, words.map((w) => ({ id: w, system: STAGE1_PROMPT, user: stage1User(w) })))
      : await runPool(words, 6, async (w) => ({ id: w, ...(await openaiCall(env, STAGE1_PROMPT, stage1User(w))) }));
    stage1 = {};
    for (const out of outputs) {
      addUsage(usage, STAGE1_MODEL, out);
      stage1[out.id] = parseJson(out.text) ?? { _error: out.error ?? "JSONとして読めない", _raw: out.text };
    }
    await writeJson(stage1Path, stage1);
    await saveState();
  }

  // 段階2
  const stage2Path = path.join(runDir, "stage2.json");
  let stage2 = await readJson(stage2Path).catch(() => null);
  if (!stage2) {
    const ready = words.filter((w) => stage1[w] && !stage1[w]._error);
    console.log(`段階2: ${STAGE2_MODEL} で ${ready.length}語の説明と修正（${mode}）`);
    const requests = ready.map((w) => ({ id: w, system: STAGE2_PROMPT, user: stage2User(stage1[w]) }));
    const outputs = mode === "batch"
      ? await anthropicBatch(env, state, saveState, requests)
      : await runPool(requests, 4, async (r) => ({ id: r.id, ...(await anthropicCall(env, r.system, r.user)) }));
    stage2 = {};
    for (const out of outputs) {
      addUsage(usage, STAGE2_MODEL, out);
      stage2[out.id] = parseJson(out.text) ?? { _error: out.error ?? "JSONとして読めない", _raw: out.text };
    }
    await writeJson(stage2Path, stage2);
    await saveState();
  }

  // 統合 → 機械チェック → 不合格は1回だけ即時APIで作り直す
  const final = [];
  const report = { failed: [], retried: [], warnings: [], fixes: 0 };
  for (const word of words) {
    let result = mergeEntry(word, stage1[word], stage2[word]);
    let issues = result.entry ? checkEntry(word, result.entry).errors : [result.error];
    if (issues.length) {
      console.log(`作り直し: ${word}（${issues.join(" / ")}）`);
      report.retried.push({ word, issues });
      const s1 = await openaiCall(env, STAGE1_PROMPT, stage1User(word));
      addUsage(usage, STAGE1_MODEL, s1);
      const draft = parseJson(s1.text);
      const s2 = draft ? await anthropicCall(env, STAGE2_PROMPT, stage2User(draft)) : { text: "" };
      addUsage(usage, STAGE2_MODEL, s2);
      result = mergeEntry(word, draft, parseJson(s2.text));
      issues = result.entry ? checkEntry(word, result.entry).errors : [result.error];
    }
    if (issues.length) {
      report.failed.push({ word, issues });
      continue;
    }
    const { warnings } = checkEntry(word, result.entry);
    if (warnings.length || result.failedFixes.length) {
      report.warnings.push({ word, warnings: [...warnings, ...result.failedFixes.map((p) => `修正を適用できず: ${p}`)] });
    }
    report.fixes += result.fixCount;
    final.push(result.entry);
  }
  await saveState();

  const cost = Object.entries(usage).reduce((sum, [model, u]) => {
    const price = PRICES[model];
    const factor = mode === "batch" ? 0.5 : 1;
    return sum + ((u.in * price.in + u.out * price.out) / 1e6) * factor;
  }, 0);
  report.summary = { words: words.length, ok: final.length, failed: report.failed.length, retried: report.retried.length, fixesApplied: report.fixes, mode, usage, approxCostUsd: Number(cost.toFixed(2)) };
  await writeJson(path.join(runDir, "final.json"), final);
  await writeJson(path.join(runDir, "report.json"), report);
  console.table(report.summary);
  if (report.failed.length) console.log("生成できなかった語:", report.failed.map((f) => f.word).join(", "));
  console.log(`警告 ${report.warnings.length}語（report.json 参照）。登録: npm run db:upsert-words -- --input ${path.relative(PROJECT_ROOT, path.join(runDir, "final.json"))} --dry-run false`);
}

function stage1User(word) {
  return `Word to process: ${word}\nRespond with the JSON object only.`;
}

function stage2User(draft) {
  return `Draft entry:\n${JSON.stringify(draft, null, 1)}`;
}

function mergeEntry(word, draft, review) {
  if (!draft || draft._error) return { error: `段階1失敗: ${draft?._error ?? "出力なし"}` };
  if (!review || review._error) return { error: `段階2失敗: ${review?._error ?? "出力なし"}` };
  const entry = structuredClone(draft);
  entry.word = word;
  const failedFixes = [];
  if (review.phonetic_jp) entry.phonetic_jp = review.phonetic_jp;
  if (review.stress) entry.stress = review.stress;
  for (const fix of review.fixes ?? []) {
    const keys = String(fix.path).replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
    let target = entry;
    for (const key of keys.slice(0, -1)) target = target?.[key];
    const last = keys.at(-1);
    if (target && typeof target === "object" && typeof target[last] === "string" && typeof fix.new === "string") target[last] = fix.new;
    else failedFixes.push(fix.path);
  }
  entry.usage = review.usage;
  entry.usage_notes = review.usage?.core ?? "";
  return { entry, failedFixes, fixCount: (review.fixes?.length ?? 0) - failedFixes.length };
}

// AIを使わないルール確認。errors は作り直し対象、warnings は記録のみ
function checkEntry(word, data) {
  const errors = [];
  const warnings = [];
  if (!/^[゠-ヿ・ー]+$/.test(data.phonetic_jp ?? "")) errors.push(`カタカナ読みが不正(${data.phonetic_jp})`);
  if (!/^\/[^/]+\/$/.test(data.stress ?? "")) errors.push(`発音記号の形式が不正(${data.stress})`);
  const defs = Array.isArray(data.definitions) ? data.definitions : [];
  if (!defs.length) errors.push("意味がない");
  if (defs.length > MAX_DEFINITIONS) warnings.push(`意味が${defs.length}個`);
  const seenJp = new Set();
  defs.forEach((def, i) => {
    const n = i + 1;
    if (!def.part_of_speech || !def.definition_en || !def.definition_jp) errors.push(`意味${n}の項目が欠けている`);
    if (seenJp.has(def.definition_jp)) warnings.push(`意味${n}の和訳が重複`);
    seenJp.add(def.definition_jp);
    const scenes = Array.isArray(def.common_scenes) ? def.common_scenes.filter((s) => String(s).trim()) : [];
    if (!scenes.length) errors.push(`意味${n}の場面タグがない`);
    else if (scenes.length > 4) warnings.push(`意味${n}の場面タグが${scenes.length}個`);
    const examples = ["casual", "business"].map((k) => def.examples?.[k]).filter((ex) => ex?.sentence_en && ex?.sentence_jp);
    if (!examples.length) errors.push(`意味${n}に例文がない`);
    for (const ex of examples) {
      const count = ex.sentence_en.split(/\s+/).length;
      if (count > 25) warnings.push(`意味${n}の例文が長い(${count}語)`);
      // 見出し語（の先頭部分）が例文に出てくるか。不規則変化は拾えないので警告のみ
      const stem = word.slice(0, Math.max(3, word.length - 2));
      if (!ex.sentence_en.toLowerCase().includes(stem)) warnings.push(`意味${n}の例文に見出し語が見当たらない`);
    }
  });
  const usage = data.usage ?? {};
  for (const key of ["core", "nuance", "common_mistake"]) if (!String(usage[key] ?? "").trim()) errors.push(`usage.${key}がない`);
  if (!Array.isArray(usage.patterns) || !usage.patterns.length) errors.push("usage.patternsがない");
  return { errors, warnings };
}

// ------------------------------------------------------------
// API（即時）
// ------------------------------------------------------------
async function openaiCall(env, system, user) {
  try {
    const json = await postJson("https://api.openai.com/v1/responses", { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, openaiBody(system, user));
    return { text: openaiText(json), inTokens: json.usage?.input_tokens ?? 0, outTokens: json.usage?.output_tokens ?? 0 };
  } catch (error) {
    return { text: "", error: error.message, inTokens: 0, outTokens: 0 };
  }
}

function openaiBody(system, user) {
  return { model: STAGE1_MODEL, instructions: system, input: user, text: { format: { type: "json_object" } } };
}

function openaiText(json) {
  return (json.output ?? [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text")
    .map((part) => part.text)
    .join("");
}

async function anthropicCall(env, system, user) {
  try {
    const json = await postJson("https://api.anthropic.com/v1/messages", anthropicHeaders(env), anthropicParams(system, user));
    return { text: anthropicText(json), inTokens: json.usage?.input_tokens ?? 0, outTokens: json.usage?.output_tokens ?? 0 };
  } catch (error) {
    return { text: "", error: error.message, inTokens: 0, outTokens: 0 };
  }
}

function anthropicHeaders(env) {
  // ANTHROPIC_BASE_URL（シェル環境の値）は使わず、公式APIへ直接送る
  return { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" };
}

function anthropicParams(system, user) {
  return { model: STAGE2_MODEL, max_tokens: 4000, system, messages: [{ role: "user", content: user }] };
}

function anthropicText(json) {
  return (json.content ?? []).filter((p) => p.type === "text").map((p) => p.text).join("");
}

// ------------------------------------------------------------
// API（一括処理）
// ------------------------------------------------------------
async function openaiBatch(env, state, saveState, requests) {
  const auth = { Authorization: `Bearer ${env.OPENAI_API_KEY}` };
  if (!state.openaiBatchId) {
    const jsonl = requests
      .map((r) => JSON.stringify({ custom_id: r.id, method: "POST", url: "/v1/responses", body: openaiBody(r.system, r.user) }))
      .join("\n");
    const form = new FormData();
    form.append("purpose", "batch");
    form.append("file", new Blob([jsonl], { type: "application/jsonl" }), "stage1.jsonl");
    const fileRes = await fetch("https://api.openai.com/v1/files", { method: "POST", headers: auth, body: form });
    if (!fileRes.ok) throw new Error(`OpenAI ファイル送信失敗: ${fileRes.status} ${(await fileRes.text()).slice(0, 300)}`);
    const file = await fileRes.json();
    const batch = await postJson("https://api.openai.com/v1/batches", auth, { input_file_id: file.id, endpoint: "/v1/responses", completion_window: "24h" });
    state.openaiBatchId = batch.id;
    await saveState();
    console.log(`  OpenAI batch ${batch.id} を作成`);
  }
  let batch;
  for (;;) {
    batch = await getJson(`https://api.openai.com/v1/batches/${state.openaiBatchId}`, auth);
    const c = batch.request_counts ?? {};
    console.log(`  OpenAI batch: ${batch.status} ${c.completed ?? 0}/${c.total ?? "?"}（失敗 ${c.failed ?? 0}）`);
    if (["completed", "failed", "expired", "cancelled"].includes(batch.status)) break;
    await sleep(POLL_INTERVAL_MS);
  }
  const outputs = [];
  for (const fileId of [batch.output_file_id, batch.error_file_id].filter(Boolean)) {
    const res = await fetch(`https://api.openai.com/v1/files/${fileId}/content`, { headers: auth });
    for (const line of (await res.text()).split("\n").filter(Boolean)) {
      const item = JSON.parse(line);
      const body = item.response?.body;
      if (item.response?.status_code === 200 && body) {
        outputs.push({ id: item.custom_id, text: openaiText(body), inTokens: body.usage?.input_tokens ?? 0, outTokens: body.usage?.output_tokens ?? 0 });
      } else {
        outputs.push({ id: item.custom_id, text: "", error: JSON.stringify(item.error ?? body?.error ?? item.response).slice(0, 300), inTokens: 0, outTokens: 0 });
      }
    }
  }
  return outputs;
}

async function anthropicBatch(env, state, saveState, requests) {
  const headers = anthropicHeaders(env);
  if (!state.anthropicBatchId) {
    const batch = await postJson("https://api.anthropic.com/v1/messages/batches", headers, {
      requests: requests.map((r) => ({ custom_id: batchId(r.id), params: anthropicParams(r.system, r.user) })),
    });
    state.anthropicBatchId = batch.id;
    await saveState();
    console.log(`  Anthropic batch ${batch.id} を作成`);
  }
  let batch;
  for (;;) {
    batch = await getJson(`https://api.anthropic.com/v1/messages/batches/${state.anthropicBatchId}`, headers);
    const c = batch.request_counts ?? {};
    console.log(`  Anthropic batch: ${batch.processing_status} 完了${c.succeeded ?? 0} 処理中${c.processing ?? 0} 失敗${(c.errored ?? 0) + (c.expired ?? 0)}`);
    if (batch.processing_status === "ended") break;
    await sleep(POLL_INTERVAL_MS);
  }
  const idMap = new Map(requests.map((r) => [batchId(r.id), r.id]));
  const res = await fetch(batch.results_url, { headers });
  const outputs = [];
  for (const line of (await res.text()).split("\n").filter(Boolean)) {
    const item = JSON.parse(line);
    const id = idMap.get(item.custom_id) ?? item.custom_id;
    if (item.result?.type === "succeeded") {
      const message = item.result.message;
      outputs.push({ id, text: anthropicText(message), inTokens: message.usage?.input_tokens ?? 0, outTokens: message.usage?.output_tokens ?? 0 });
    } else {
      outputs.push({ id, text: "", error: JSON.stringify(item.result).slice(0, 300), inTokens: 0, outTokens: 0 });
    }
  }
  return outputs;
}

// Anthropic の custom_id は英数字・_・- のみ
function batchId(word) {
  return `w_${word.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
}

// ------------------------------------------------------------
// 共通
// ------------------------------------------------------------
function addUsage(usage, model, out) {
  usage[model].in += out.inTokens ?? 0;
  usage[model].out += out.outTokens ?? 0;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  }));
  return results;
}

async function postJson(url, headers, body) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function getJson(url, headers) {
  const response = await fetch(url, { headers });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

function parseJson(text) {
  try {
    return JSON.parse(String(text ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, ""));
  } catch {
    return null;
  }
}

function createSupabase(env) {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase の環境変数が .env.local にありません");
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, "utf8"));
}

async function writeJson(file, value) {
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timestamp() {
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}
