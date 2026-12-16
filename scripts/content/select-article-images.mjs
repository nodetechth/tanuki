import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "../..");
const DEFAULT_INPUT = "templates/listening-articles.batch.template.json";
const DEFAULT_MODEL = "gpt-4.1-mini";
const UNSPLASH_SEARCH_URL = "https://api.unsplash.com/search/photos";

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  await loadEnvFile(path.join(PROJECT_ROOT, ".env.local"));
  await loadEnvFile(path.join(PROJECT_ROOT, ".env"));

  const options = parseArgs(process.argv.slice(2));
  const inputPath = path.resolve(PROJECT_ROOT, options.input ?? DEFAULT_INPUT);
  const dryRun = options.dryRun === "true";
  const updateInput = options.updateInput !== "false";
  const only = new Set(splitCsv(options.only));
  const accessKey = requiredEnv("UNSPLASH_ACCESS_KEY");
  const openaiApiKey = requiredEnv("OPENAI_API_KEY");
  const model = options.model ?? process.env.ARTICLE_IMAGE_SELECTION_MODEL ?? DEFAULT_MODEL;

  const batch = JSON.parse(await fs.readFile(inputPath, "utf8"));
  const articles = resolveArticles(batch);
  const selectedArticles = only.size
    ? articles.filter((article) => only.has(String(article.id)))
    : articles;
  const targets = selectedArticles.filter((article) => !article.imageUrl && !article.image_url);

  const manifest = {
    status: dryRun ? "dry-run" : "completed",
    input: path.relative(PROJECT_ROOT, inputPath),
    model,
    totalArticles: articles.length,
    selectedArticles: selectedArticles.length,
    targets: targets.length,
    updatedInput: false,
    results: [],
  };

  if (!targets.length) {
    console.log(JSON.stringify(manifest, null, 2));
    console.log("画像未設定の記事はありません。");
    return;
  }

  const OpenAI = (await import("openai")).default;
  const openai = new OpenAI({ apiKey: openaiApiKey });

  for (const article of targets) {
    const query = buildSearchQuery(article);
    const candidates = await fetchUnsplashCandidates({ accessKey, query });
    if (!candidates.length) {
      manifest.results.push({
        id: article.id,
        ok: false,
        query,
        error: "Unsplash候補が見つかりませんでした。",
      });
      continue;
    }

    const selection = await selectCandidateWithAi({ openai, model, article, query, candidates });
    const candidate = candidates.find((item) => item.id === selection.unsplashId) ?? candidates[0];
    const imageUrl = candidate.url;
    const imageAlt = selection.imageAlt || candidate.alt || `${article.title} article image`;

    manifest.results.push({
      id: article.id,
      ok: true,
      query,
      selectedUnsplashId: candidate.id,
      imageUrl,
      imageAlt,
      photographer: candidate.photographer,
      photographerUrl: candidate.photographerUrl,
      unsplashPage: candidate.pageUrl,
      reasonJa: selection.reasonJa,
    });

    if (!dryRun) {
      article.imageUrl = imageUrl;
      article.imageAlt = imageAlt;
    }
  }

  if (!dryRun && updateInput) {
    await fs.writeFile(inputPath, `${JSON.stringify(batch, null, 2)}\n`, "utf8");
    manifest.updatedInput = true;
  }

  console.log(JSON.stringify(manifest, null, 2));
  if (dryRun) {
    console.log("dry-runのためJSONは更新していません。問題なければ dry-run=false で実行してください。");
  } else if (manifest.updatedInput) {
    console.log(`${manifest.input} に画像URLと代替テキストを書き込みました。`);
  } else {
    console.log("updateInput=false のためJSONは更新していません。");
  }
}

function resolveArticles(batch) {
  if (Array.isArray(batch)) return batch;
  if (Array.isArray(batch.articles)) return batch.articles;
  throw new Error("Input JSON must be an array or contain an articles array.");
}

function buildSearchQuery(article) {
  const categoryHints = {
    生活: "daily life",
    ビジネス: "business workplace",
    ニュース: "news city",
    テクノロジー: "technology workspace",
  };
  const parts = [
    article.title,
    article.description,
    categoryHints[article.category] ?? article.category,
    article.contentType === "shadowing" ? "english practice" : "learning",
  ]
    .filter(Boolean)
    .join(" ");
  return parts
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

async function fetchUnsplashCandidates({ accessKey, query }) {
  const url = new URL(UNSPLASH_SEARCH_URL);
  url.searchParams.set("query", query);
  url.searchParams.set("per_page", "8");
  url.searchParams.set("orientation", "landscape");
  url.searchParams.set("content_filter", "high");

  const response = await fetch(url, {
    headers: {
      Authorization: `Client-ID ${accessKey}`,
      "Accept-Version": "v1",
    },
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Unsplash API error ${response.status}: ${text || response.statusText}`);
  }

  const payload = await response.json();
  return (payload.results ?? []).map((item) => ({
    id: String(item.id),
    alt: item.alt_description || item.description || "",
    description: item.description || "",
    pageUrl: item.links?.html ?? "",
    url: item.urls?.regular ?? item.urls?.small ?? "",
    smallUrl: item.urls?.small ?? "",
    photographer: item.user?.name ?? "",
    photographerUrl: item.user?.links?.html ?? "",
    width: item.width ?? null,
    height: item.height ?? null,
    color: item.color ?? "",
  })).filter((item) => item.url);
}

async function selectCandidateWithAi({ openai, model, article, query, candidates }) {
  const response = await openai.responses.create({
    model,
    input: [
      {
        role: "system",
        content:
          "You select a safe, neutral, non-stocky article thumbnail for an English learning app. Return JSON only.",
      },
      {
        role: "user",
        content: JSON.stringify({
          task: "Choose the best Unsplash candidate for this article.",
          rules: [
            "Prefer a clear real-world scene that matches the article topic.",
            "Avoid faces as the main subject when possible.",
            "Avoid dark, overly abstract, overly corporate, or text-heavy images.",
            "The image will appear as a small mobile thumbnail.",
            "Return { unsplashId, imageAlt, reasonJa }.",
          ],
          article: {
            id: article.id,
            contentType: article.contentType,
            category: article.category,
            title: article.title,
            description: article.description,
            paragraphs: (article.paragraphs ?? []).slice(0, 2).map((paragraph) => paragraph.en),
          },
          query,
          candidates: candidates.map((candidate) => ({
            id: candidate.id,
            alt: candidate.alt,
            description: candidate.description,
            photographer: candidate.photographer,
            width: candidate.width,
            height: candidate.height,
            color: candidate.color,
          })),
        }),
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "article_image_selection",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            unsplashId: { type: "string" },
            imageAlt: { type: "string" },
            reasonJa: { type: "string" },
          },
          required: ["unsplashId", "imageAlt", "reasonJa"],
        },
      },
    },
  });

  const text = response.output_text;
  if (!text) {
    return {
      unsplashId: candidates[0].id,
      imageAlt: candidates[0].alt,
      reasonJa: "AIの選定結果が空だったため、最初の候補を使いました。",
    };
  }

  const parsed = JSON.parse(text);
  if (!candidates.some((candidate) => candidate.id === parsed.unsplashId)) {
    return {
      unsplashId: candidates[0].id,
      imageAlt: String(parsed.imageAlt ?? candidates[0].alt),
      reasonJa: "AIが候補外のIDを返したため、最初の候補を使いました。",
    };
  }
  return parsed;
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = args[index + 1];
    if (!next || next.startsWith("--")) {
      options[key] = "true";
      continue;
    }
    options[key] = next;
    index += 1;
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
    throw new Error(`${name} is required. .env.local に値を設定してください。`);
  }
  return value;
}

async function loadEnvFile(filePath) {
  let text = "";
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch {
    return;
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const equalsIndex = line.indexOf("=");
    if (equalsIndex === -1) continue;
    const key = line.slice(0, equalsIndex).trim();
    const rawValue = line.slice(equalsIndex + 1).trim();
    if (!key || process.env[key] !== undefined) continue;
    process.env[key] = rawValue.replace(/^['"]|['"]$/g, "");
  }
}
