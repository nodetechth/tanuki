import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createClient } from "@supabase/supabase-js";

const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "../..");

const DEFAULT_INPUT = "templates/listening-articles.batch.template.json";
const DEFAULT_OUTPUT_ROOT = "scripts/content/upsert-output";
const CONTENT_TYPES = new Set(["shadowing", "listening"]);
const LEVELS = new Set(["beginner", "intermediate", "advanced"]);
const STATUSES = new Set(["draft", "reviewed", "published"]);
const ACCENTS = ["us", "uk"];
const SHADOWING_FOCUS_TYPES = new Set([
  "linking",
  "reduction",
  "weak_form",
  "flap_t",
  "final_consonant",
  "assimilation",
  "contraction",
  "rhythm",
  "intonation",
  "chunking",
  "r_l",
  "th",
  "v_b",
  "schwa",
]);

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  await loadEnvFile(path.join(PROJECT_ROOT, ".env.local"));
  await loadEnvFile(path.join(PROJECT_ROOT, ".env"));

  const options = parseArgs(process.argv.slice(2));
  const inputPath = path.resolve(PROJECT_ROOT, options.input ?? DEFAULT_INPUT);
  const outputRoot = path.resolve(PROJECT_ROOT, options.output ?? DEFAULT_OUTPUT_ROOT);
  const dryRun = options.dryRun !== "false";
  const only = new Set(splitCsv(options.only));
  const strict = options.strict === "true";
  const includeDrafts = options.includeDrafts === "true";
  const compareExisting = options.compareExisting !== "false";
  const batch = JSON.parse(await fs.readFile(inputPath, "utf8"));
  const articles = resolveArticles(batch);
  validateBatch(articles, { strict });
  const selectedArticles = only.size
    ? articles.filter((article) => only.has(article.id))
    : articles;
  const rows = selectedArticles.map((article) => articleToRow(article, { strict }));
  const qualityReport = await buildQualityReport(selectedArticles, {
    compareExisting,
  });
  if (qualityReport.errors.length) {
    throw new Error(
      [
        "教材品質チェックでNGが見つかりました。修正してから次へ進んでください。",
        ...qualityReport.errors.map((item) => `- ${item.message}`),
      ].join("\n"),
    );
  }
  const manifest = buildManifest({
    batch,
    inputPath,
    outputRoot,
    dryRun,
    totalArticles: articles.length,
    selectedArticles,
    rows,
    qualityReport,
  });

  if (dryRun) {
    console.log(JSON.stringify(manifest, null, 2));
    printSummary(manifest);
    return;
  }

  const nonPublished = selectedArticles.filter(
    (article) => normalizeStatus(article.status) !== "published",
  );
  if (nonPublished.length && !includeDrafts) {
    throw new Error(
      [
        "Refusing to upsert draft/reviewed articles.",
        `Non-published ids: ${nonPublished.map((article) => article.id).join(", ")}`,
        "Set article.status to published, or pass --includeDrafts true if this is intentional.",
      ].join(" "),
    );
  }

  const supabaseUrl = requiredEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { error } = await supabase
    .from("listening_articles")
    .upsert(rows, { onConflict: "id" });

  if (error) {
    throw new Error(`Supabase upsert failed: ${error.message}`);
  }

  manifest.status = "completed";
  manifest.upsertedArticles = rows.length;
  await fs.mkdir(manifest.outputDir, { recursive: true });
  await fs.writeFile(
    path.join(manifest.outputDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  printSummary(manifest);
}

function resolveArticles(batch) {
  if (Array.isArray(batch)) {
    return batch;
  }
  if (Array.isArray(batch.articles)) {
    return batch.articles;
  }
  throw new Error("Input JSON must be an array or contain an articles array.");
}

function articleToRow(article, options = {}) {
  validateArticle(article, options);

  return {
    id: article.id,
    content_type: article.contentType,
    category: article.category,
    level: article.level,
    level_label: article.levelLabel,
    title: article.title,
    description: article.description,
    image_url: article.imageUrl ?? article.image_url ?? null,
    image_alt: article.imageAlt ?? article.image_alt ?? null,
    body: article.paragraphs,
    read_time_minutes: readTimeMinutes(article),
    word_count: article.wordCount,
    wpm: article.contentType === "shadowing" ? article.wpm : null,
    audio_url: article.audioUrl ?? null,
    audio_sources: article.audioSources ?? {},
    shadowing_focus: normalizeShadowingFocus(article),
    published_at: publishedAt(article),
  };
}

function validateBatch(articles, options = {}) {
  if (!Array.isArray(articles) || !articles.length) {
    throw new Error("Input JSON must contain at least one article.");
  }

  const ids = new Map();
  for (const [index, article] of articles.entries()) {
    if (!article?.id) {
      throw new Error(`articles[${index}] is missing id.`);
    }
    if (ids.has(article.id)) {
      throw new Error(`${article.id}: duplicate article id. First index=${ids.get(article.id)}, duplicate index=${index}.`);
    }
    ids.set(article.id, index);
    validateArticle(article, options);
  }
}

function validateArticle(article, options = {}) {
  const requiredTextFields = [
    "id",
    "contentType",
    "category",
    "level",
    "levelLabel",
    "title",
    "description",
  ];

  for (const field of requiredTextFields) {
    if (!article[field] || typeof article[field] !== "string") {
      throw new Error(`Article is missing required string field: ${field}`);
    }
  }

  if (!CONTENT_TYPES.has(article.contentType)) {
    throw new Error(`${article.id}: contentType must be shadowing or listening.`);
  }
  if (!LEVELS.has(article.level)) {
    throw new Error(`${article.id}: level must be beginner, intermediate, or advanced.`);
  }
  if (!Array.isArray(article.paragraphs) || !article.paragraphs.length) {
    throw new Error(`${article.id}: paragraphs must contain at least one paragraph.`);
  }
  validateStatus(article);
  if (!Number.isFinite(Number(article.wordCount)) || Number(article.wordCount) <= 0) {
    throw new Error(`${article.id}: wordCount must be a positive number.`);
  }
  if (article.contentType === "shadowing" && (!Number.isFinite(Number(article.wpm)) || Number(article.wpm) <= 0)) {
    throw new Error(`${article.id}: shadowing articles must include a positive wpm.`);
  }
  if (article.contentType === "listening" && article.wpm != null) {
    throw new Error(`${article.id}: listening articles must not include wpm.`);
  }
  if (!publishedAt(article)) {
    throw new Error(`${article.id}: publishedAt or date is required.`);
  }
  validateWordCount(article);
  if (article.contentType === "shadowing") {
    validateWpm(article);
    validateShadowingFocus(article);
  }

  for (const [index, paragraph] of article.paragraphs.entries()) {
    if (!paragraph?.en || !paragraph?.ja) {
      throw new Error(`${article.id}: paragraphs[${index}] must contain en and ja.`);
    }
  }

  if (article.contentType === "listening" || article.tts?.provider === "elevenlabs") {
    validateTimestampedArticle(article, {
      requirePublishReady: options.strict || normalizeStatus(article.status) === "published",
    });
  }
}

function normalizeShadowingFocus(article) {
  const rawFocus = article.shadowingFocus ?? article.shadowing_focus ?? [];
  if (article.contentType !== "shadowing") {
    return [];
  }
  if (!Array.isArray(rawFocus)) {
    return [];
  }
  return rawFocus.map((item) => ({
    type: item.type,
    title: item.title,
    targetText: item.targetText ?? item.target_text,
    actualSound: item.actualSound ?? item.actual_sound,
    description: item.description,
  }));
}

function validateShadowingFocus(article) {
  const focusItems = normalizeShadowingFocus(article);
  if (focusItems.length < 2 || focusItems.length > 4) {
    throw new Error(`${article.id}: shadowingFocus must contain 2-4 focus items.`);
  }

  const articleText = normalizeComparableText(
    article.paragraphs.map((paragraph) => paragraph.en).join(" "),
  );
  for (const [index, item] of focusItems.entries()) {
    const label = `${article.id}: shadowingFocus[${index}]`;
    if (!SHADOWING_FOCUS_TYPES.has(item.type)) {
      throw new Error(`${label}.type must be one of: ${Array.from(SHADOWING_FOCUS_TYPES).join(", ")}.`);
    }
    for (const field of ["title", "targetText", "description"]) {
      if (!item[field] || typeof item[field] !== "string") {
        throw new Error(`${label}.${field} must be a non-empty string.`);
      }
    }
    const targetText = normalizeComparableText(item.targetText);
    if (!targetText || !articleText.includes(targetText)) {
      throw new Error(`${label}.targetText must appear in the article English text.`);
    }
  }
}

function normalizeComparableText(value) {
  return String(value)
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9'\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function validateStatus(article) {
  const status = normalizeStatus(article.status);
  if (!STATUSES.has(status)) {
    throw new Error(`${article.id}: status must be draft, reviewed, or published.`);
  }
}

function normalizeStatus(value) {
  return String(value ?? "draft").trim().toLowerCase();
}

function validateWordCount(article) {
  const actual = countEnglishWords(article.paragraphs.map((paragraph) => paragraph.en).join(" "));
  const declared = Number(article.wordCount);
  const tolerance = Math.max(5, Math.ceil(declared * 0.12));
  if (Math.abs(actual - declared) > tolerance) {
    throw new Error(
      `${article.id}: wordCount mismatch. declared=${declared}, actual=${actual}, tolerance=${tolerance}.`,
    );
  }
}

function validateWpm(article) {
  const wpm = Number(article.wpm);
  const min = article.contentType === "shadowing" ? 90 : 100;
  const max = article.contentType === "shadowing" ? 180 : 170;
  if (wpm < min || wpm > max) {
    throw new Error(`${article.id}: wpm ${wpm} is outside expected ${article.contentType} range ${min}-${max}.`);
  }

  const durationSeconds = Number(article.targetDurationSeconds);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return;
  }

  const calculatedWpm = Number(article.wordCount) / (durationSeconds / 60);
  const tolerance = Math.max(8, calculatedWpm * 0.15);
  if (Math.abs(wpm - calculatedWpm) > tolerance) {
    throw new Error(
      `${article.id}: wpm does not match wordCount/targetDurationSeconds. wpm=${wpm}, calculated=${Math.round(calculatedWpm)}.`,
    );
  }
}

function validateTimestampedArticle(article, { requirePublishReady }) {
  if (!article.audioSources || typeof article.audioSources !== "object") {
    throw new Error(`${article.id}: timestamped articles must include audioSources.`);
  }

  for (const accent of ACCENTS) {
    if (!(accent in article.audioSources)) {
      throw new Error(`${article.id}: audioSources.${accent} is required.`);
    }
    if (requirePublishReady && !isHttpUrl(article.audioSources[accent])) {
      throw new Error(`${article.id}: audioSources.${accent} must be a valid URL before publishing.`);
    }
  }

  for (const [paragraphIndex, paragraph] of article.paragraphs.entries()) {
    if (!Array.isArray(paragraph.sentences) || !paragraph.sentences.length) {
      throw new Error(`${article.id}: paragraphs[${paragraphIndex}] must include sentences.`);
    }
    validateListeningSentences(article, paragraph, paragraphIndex, requirePublishReady);
  }
}

function validateListeningSentences(article, paragraph, paragraphIndex, requirePublishReady) {
  for (const [sentenceIndex, sentence] of paragraph.sentences.entries()) {
    const label = `${article.id}: paragraphs[${paragraphIndex}].sentences[${sentenceIndex}]`;
    for (const field of ["id", "en", "ja"]) {
      if (!sentence[field] || typeof sentence[field] !== "string") {
        throw new Error(`${label}.${field} must be a non-empty string.`);
      }
    }
    if (!paragraph.en.includes(sentence.en)) {
      throw new Error(`${label}.en must appear in the parent paragraph en text.`);
    }
    if (!sentence.timings || typeof sentence.timings !== "object") {
      throw new Error(`${label}.timings is required.`);
    }
    for (const accent of ACCENTS) {
      if (!(accent in sentence.timings)) {
        throw new Error(`${label}.timings.${accent} is required.`);
      }
      if (requirePublishReady) {
        validateTiming(`${label}.timings.${accent}`, sentence.timings[accent]);
      }
    }
  }

  if (requirePublishReady) {
    for (const accent of ACCENTS) {
      validateTimingOrder(article.id, paragraph.sentences, accent);
    }
  }
}

function validateTiming(label, timing) {
  if (!isTimingComplete(timing)) {
    throw new Error(`${label} must contain numeric start and end before publishing.`);
  }
  if (timing.start < 0 || timing.end <= timing.start) {
    throw new Error(`${label} must satisfy 0 <= start < end.`);
  }
}

function validateTimingOrder(articleId, sentences, accent) {
  let previousEnd = -1;
  for (const sentence of sentences) {
    const timing = sentence.timings[accent];
    if (timing.start < previousEnd - 0.05) {
      throw new Error(`${articleId}: sentence timings.${accent} overlap or move backwards near ${sentence.id}.`);
    }
    previousEnd = timing.end;
  }
}

function countEnglishWords(value) {
  return (String(value).match(/[A-Za-z]+(?:['-][A-Za-z]+)?/g) ?? []).length;
}

function isHttpUrl(value) {
  if (!value || typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function readTimeMinutes(article) {
  if (Number.isFinite(Number(article.readTimeMinutes)) && Number(article.readTimeMinutes) > 0) {
    return Number(article.readTimeMinutes);
  }
  if (
    Number.isFinite(Number(article.targetDurationSeconds)) &&
    Number(article.targetDurationSeconds) > 0
  ) {
    return Math.max(1, Math.round(Number(article.targetDurationSeconds) / 60));
  }
  if (article.contentType === "listening") {
    return Math.max(1, Math.round(Number(article.wordCount) / 140));
  }
  return Math.max(1, Math.round(Number(article.wordCount) / Number(article.wpm)));
}

function publishedAt(article) {
  return article.publishedAt ?? normalizeDate(article.date);
}

function normalizeDate(value) {
  if (!value || typeof value !== "string") return null;
  return value.replaceAll(".", "-");
}

async function buildQualityReport(selectedArticles, { compareExisting }) {
  const report = {
    errors: [],
    warnings: [],
    comparedExistingArticles: 0,
  };
  const existing = compareExisting ? await fetchExistingArticlesForQualityCheck() : { articles: [], warnings: [] };
  report.comparedExistingArticles = existing.articles.length;
  report.warnings.push(...existing.warnings);

  const comparableArticles = [
    ...selectedArticles.map((article) => ({ source: "input", article })),
    ...existing.articles.map((article) => ({ source: "db", article })),
  ];

  report.errors.push(...findBlockingSimilarityIssues(comparableArticles));
  report.warnings.push(...findSimilarityWarnings(comparableArticles));
  report.warnings.push(...findDistributionWarnings(comparableArticles, selectedArticles));

  return report;
}

async function fetchExistingArticlesForQualityCheck() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      articles: [],
      warnings: [
        {
          code: "existing-comparison-skipped",
          severity: "warning",
          message: "既存DB記事との似通いチェックをスキップしました。Supabaseの管理用環境変数が見つかりません。",
        },
      ],
    };
  }

  try {
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
    const { data, error } = await supabase
      .from("listening_articles")
      .select("id, content_type, category, level, title, body, shadowing_focus")
      .order("published_at", { ascending: false })
      .limit(500);

    if (error) {
      throw error;
    }

    return {
      articles: (data ?? []).map((row) => ({
        id: row.id,
        contentType: row.content_type,
        category: row.category,
        level: row.level,
        title: row.title,
        paragraphs: Array.isArray(row.body) ? row.body : [],
        shadowingFocus: Array.isArray(row.shadowing_focus) ? row.shadowing_focus : [],
      })),
      warnings: [],
    };
  } catch (error) {
    return {
      articles: [],
      warnings: [
        {
          code: "existing-comparison-failed",
          severity: "warning",
          message: `既存DB記事との似通いチェックに失敗しました。入力JSON内のチェックだけ実行します。原因: ${unknownErrorMessage(error)}`,
        },
      ],
    };
  }
}

function unknownErrorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function findBlockingSimilarityIssues(items) {
  const errors = [];
  for (const [leftIndex, left] of items.entries()) {
    for (const right of items.slice(leftIndex + 1)) {
      if (sameArticle(left.article, right.article)) continue;
      if (left.source === "db" && right.source === "db") continue;

      const titleA = normalizeComparableText(left.article.title);
      const titleB = normalizeComparableText(right.article.title);
      if (titleA && titleA === titleB) {
        errors.push({
          code: "duplicate-title",
          message: `タイトルが重複しています: ${articleLabel(left)} / ${articleLabel(right)}。別教材として区別できるタイトルにしてください。`,
        });
      }

      const bodySimilarity = jaccardSimilarity(articleTokenSet(left.article), articleTokenSet(right.article));
      if (bodySimilarity >= 0.82) {
        errors.push({
          code: "near-duplicate-body",
          message: `本文がほぼ同じです: ${articleLabel(left)} / ${articleLabel(right)}。内容や場面を作り直してください。類似度=${formatPercent(bodySimilarity)}`,
        });
      }
    }
  }
  return errors;
}

function findSimilarityWarnings(items) {
  const warnings = [];
  const seen = new Set();
  for (const [leftIndex, left] of items.entries()) {
    for (const right of items.slice(leftIndex + 1)) {
      if (sameArticle(left.article, right.article)) continue;
      if (left.source === "db" && right.source === "db") continue;

      const bodySimilarity = jaccardSimilarity(articleTokenSet(left.article), articleTokenSet(right.article));
      const titleSimilarity = jaccardSimilarity(tokenSet(left.article.title), tokenSet(right.article.title));
      if (bodySimilarity < 0.46 && titleSimilarity < 0.62) continue;

      const key = [left.article.id, right.article.id].sort().join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      warnings.push({
        code: "similar-article",
        severity: "warning",
        message: `似通い注意: ${articleLabel(left)} / ${articleLabel(right)}。本文類似度=${formatPercent(bodySimilarity)}、タイトル類似度=${formatPercent(titleSimilarity)}。別の場面・語彙・目的にずらすか確認してください。`,
      });
    }
  }
  return warnings.slice(0, 12);
}

function findDistributionWarnings(allItems, selectedArticles) {
  const warnings = [];
  const allArticles = allItems.map((item) => item.article);
  const selectedIds = new Set(selectedArticles.map((article) => article.id));
  const selectedShadowing = selectedArticles.filter((article) => article.contentType === "shadowing");
  const allShadowing = allArticles.filter((article) => article.contentType === "shadowing");

  for (const field of ["contentType", "category", "level"]) {
    const counts = countBy(allArticles, (article) => String(article[field] ?? "unknown"));
    const dominant = dominantCount(counts);
    if (allArticles.length >= 8 && dominant && dominant.count / allArticles.length >= 0.55) {
      warnings.push({
        code: `${field}-imbalance`,
        severity: "warning",
        message: `偏り注意: ${field} が「${dominant.key}」に寄っています（${dominant.count}/${allArticles.length}件）。次回は少ない種類を優先してください。`,
      });
    }
  }

  if (selectedShadowing.length) {
    const focusCounts = countShadowingFocusTypes(allShadowing);
    const totalFocus = Object.values(focusCounts).reduce((sum, count) => sum + count, 0);
    const selectedFocusCounts = countShadowingFocusTypes(selectedShadowing);
    const dominantFocus = dominantCount(focusCounts);
    const missingTypes = Array.from(SHADOWING_FOCUS_TYPES)
      .filter((type) => focusCounts[type] === 0)
      .slice(0, 6);
    const selectedOnlyCommonTypes = Object.entries(selectedFocusCounts)
      .filter(([, count]) => count > 0)
      .map(([type]) => type);

    if (totalFocus >= 8 && dominantFocus && dominantFocus.count / totalFocus >= 0.35) {
      warnings.push({
        code: "shadowing-focus-imbalance",
        severity: "warning",
        message: `音声変化の偏り注意: ${dominantFocus.key} が多めです（${dominantFocus.count}/${totalFocus}個）。次回は少ないカテゴリを優先してください。`,
      });
    }
    if (missingTypes.length) {
      warnings.push({
        code: "shadowing-focus-missing",
        severity: "warning",
        message: `未カバーの音声変化があります: ${missingTypes.join(", ")}。全体カバーのため、今後の記事で優先候補にしてください。`,
      });
    }
    if (selectedOnlyCommonTypes.length && selectedOnlyCommonTypes.every((type) => focusCounts[type] >= 3)) {
      warnings.push({
        code: "selected-focus-already-common",
        severity: "warning",
        message: `今回のシャドーイング練習ポイントは既に多いカテゴリに寄っています: ${selectedOnlyCommonTypes.join(", ")}。教材として自然ならOKですが、少ないカテゴリも検討してください。`,
      });
    }
  }

  const inputDuplicates = selectedArticles.filter((article) => selectedIds.has(article.id));
  if (inputDuplicates.length !== selectedArticles.length) {
    warnings.push({
      code: "selection-warning",
      severity: "warning",
      message: "対象記事の選択に想定外の差分があります。対象記事IDの入力を確認してください。",
    });
  }

  return warnings;
}

function articleTokenSet(article) {
  return tokenSet(articleEnglishText(article));
}

function articleEnglishText(article) {
  const paragraphs = Array.isArray(article.paragraphs) ? article.paragraphs : [];
  return paragraphs
    .map((paragraph) => {
      if (typeof paragraph === "string") return paragraph;
      return paragraph?.en ?? "";
    })
    .join(" ");
}

function tokenSet(value) {
  const stopWords = new Set([
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "but",
    "by",
    "for",
    "from",
    "has",
    "have",
    "he",
    "her",
    "his",
    "i",
    "in",
    "is",
    "it",
    "its",
    "of",
    "on",
    "or",
    "our",
    "she",
    "that",
    "the",
    "their",
    "this",
    "to",
    "we",
    "with",
    "you",
    "your",
  ]);
  return new Set(
    normalizeComparableText(value)
      .split(" ")
      .filter((token) => token.length >= 3 && !stopWords.has(token)),
  );
}

function jaccardSimilarity(left, right) {
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) {
      intersection += 1;
    }
  }
  const union = left.size + right.size - intersection;
  return union ? intersection / union : 0;
}

function countBy(items, getKey) {
  const counts = {};
  for (const item of items) {
    const key = getKey(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function countShadowingFocusTypes(articles) {
  const counts = Object.fromEntries(Array.from(SHADOWING_FOCUS_TYPES).map((type) => [type, 0]));
  for (const article of articles) {
    for (const item of normalizeShadowingFocus(article)) {
      if (item.type in counts) {
        counts[item.type] += 1;
      }
    }
  }
  return counts;
}

function dominantCount(counts) {
  return Object.entries(counts)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count)[0] ?? null;
}

function articleLabel(item) {
  const prefix = item.source === "db" ? "既存DB" : "入力JSON";
  return `${prefix}:${item.article.id}「${item.article.title ?? ""}」`;
}

function sameArticle(left, right) {
  return left.id && right.id && left.id === right.id;
}

function formatPercent(value) {
  return `${Math.round(value * 100)}%`;
}

function buildManifest({ batch, inputPath, outputRoot, dryRun, totalArticles, selectedArticles, rows, qualityReport }) {
  const runId = `${batch.batchId ?? "listening-articles-upsert"}-${timestamp()}`;
  const outputDir = path.join(outputRoot, runId);
  return {
    runId,
    inputPath,
    outputDir,
    generatedAt: new Date().toISOString(),
    dryRun,
    status: dryRun ? "dry-run" : "pending",
    totalArticles,
    selectedArticles: rows.length,
    quality: {
      comparedExistingArticles: qualityReport.comparedExistingArticles,
      warnings: qualityReport.warnings,
      warningCount: qualityReport.warnings.length,
    },
    shadowingFocusCoverage: buildShadowingFocusCoverage(selectedArticles),
    rows: rows.map((row, index) => summarizeRow(row, selectedArticles[index])),
  };
}

function buildShadowingFocusCoverage(articles) {
  const counts = Object.fromEntries(Array.from(SHADOWING_FOCUS_TYPES).map((type) => [type, 0]));
  for (const article of articles) {
    if (article.contentType !== "shadowing") continue;
    for (const item of normalizeShadowingFocus(article)) {
      if (item.type in counts) {
        counts[item.type] += 1;
      }
    }
  }
  return Object.entries(counts)
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => a.count - b.count || a.type.localeCompare(b.type));
}

function summarizeRow(row, article) {
  const sentences = countSentences(row.body);
  const timedSentences = countTimedSentences(row.body);

  return {
    id: row.id,
    contentType: row.content_type,
    status: normalizeStatus(article?.status),
    title: row.title,
    publishedAt: row.published_at,
    wordCount: row.word_count,
    wpm: row.wpm,
    readTimeMinutes: row.read_time_minutes,
    audioUrl: Boolean(row.audio_url),
    audioSources: {
      us: Boolean(row.audio_sources?.us),
      uk: Boolean(row.audio_sources?.uk),
    },
    shadowingFocus: Array.isArray(row.shadowing_focus) ? row.shadowing_focus.length : 0,
    paragraphs: Array.isArray(row.body) ? row.body.length : 0,
    sentences,
    timedSentences,
  };
}

function countSentences(body) {
  if (!Array.isArray(body)) return 0;
  return body.reduce((count, paragraph) => {
    if (!Array.isArray(paragraph.sentences)) return count;
    return count + paragraph.sentences.length;
  }, 0);
}

function countTimedSentences(body) {
  if (!Array.isArray(body)) return 0;
  return body.reduce((count, paragraph) => {
    if (!Array.isArray(paragraph.sentences)) return count;
    return (
      count +
      paragraph.sentences.filter((sentence) => {
        const us = sentence.timings?.us;
        const uk = sentence.timings?.uk;
        return isTimingComplete(us) || isTimingComplete(uk);
      }).length
    );
  }, 0);
}

function isTimingComplete(timing) {
  return (
    typeof timing?.start === "number" &&
    typeof timing?.end === "number" &&
    Number.isFinite(timing.start) &&
    Number.isFinite(timing.end)
  );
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
  if (!value) return [];
  return String(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required.`);
  }
  return value;
}

async function loadEnvFile(filePath) {
  let content = "";
  try {
    content = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }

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
}

function timestamp() {
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

function printSummary(manifest) {
  console.log("");
  console.log(`Input: ${manifest.inputPath}`);
  console.log(`Mode: ${manifest.dryRun ? "dry-run" : "upsert"}`);
  console.log(`Selected: ${manifest.selectedArticles}/${manifest.totalArticles}`);
  if (manifest.shadowingFocusCoverage?.length) {
    const coverage = manifest.shadowingFocusCoverage
      .map((item) => `${item.type}:${item.count}`)
      .join(", ");
    console.log(`Shadowing focus coverage: ${coverage}`);
  }
  if (manifest.quality) {
    console.log(`Quality warnings: ${manifest.quality.warningCount}`);
    console.log(`Compared existing DB articles: ${manifest.quality.comparedExistingArticles}`);
    for (const warning of manifest.quality.warnings ?? []) {
      console.log(`- [${warning.code}] ${warning.message}`);
    }
  }
  if (!manifest.dryRun) {
    console.log(`Manifest: ${path.join(manifest.outputDir, "manifest.json")}`);
  }
}
