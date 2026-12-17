import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestUser, isAdminUser } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
// Vercel Hobby プランの上限は300秒（600にするとデプロイ全体が失敗する）
export const maxDuration = 300;

const execFileAsync = promisify(execFile);
const PROJECT_ROOT = process.cwd();
const TEMPLATE_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "templates");
const DEFAULT_INPUT = "templates/listening-articles.batch.template.json";

const actionSchema = z.object({
  action: z.enum(["saveJson", "selectImages", "validate", "ttsDryRun", "ttsGenerate", "upsertDryRun", "upsert"]),
  inputPath: z.string().trim().min(1).default(DEFAULT_INPUT),
  jsonContent: z.string().optional(),
  only: z.string().trim().optional(),
  accents: z.string().trim().optional(),
  urlPrefix: z.string().trim().optional(),
  updateInput: z.boolean().optional(),
  includeDrafts: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const localOnlyError = requireLocalWorkflow(request);
  if (localOnlyError) return localOnlyError;

  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase admin env is not configured." }, { status: 500 });
  }

  const { data, error } = await supabase
    .from("listening_articles")
    .select("id, content_type, title, word_count, wpm, audio_sources, shadowing_focus, published_at")
    .order("published_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const defaultInputPath = resolveProjectJsonPath(DEFAULT_INPUT);
  let inputJson = "";
  try {
    inputJson = await fs.readFile(defaultInputPath.absolutePath, "utf8");
  } catch {
    inputJson = "";
  }
  const recentArticles = rows.slice(0, 12).map((row) => {
    const audioSources = row.audio_sources as Record<string, unknown> | null;
    return {
      id: String(row.id ?? ""),
      contentType: String(row.content_type ?? ""),
      title: String(row.title ?? ""),
      publishedAt: typeof row.published_at === "string" ? row.published_at : null,
      wordCount: typeof row.word_count === "number" ? row.word_count : null,
      wpm: typeof row.wpm === "number" ? row.wpm : null,
      audioSources: {
        us: Boolean(audioSources?.us),
        uk: Boolean(audioSources?.uk),
      },
      shadowingFocusCount: Array.isArray(row.shadowing_focus) ? row.shadowing_focus.length : 0,
    };
  });
  const shadowingFocusCoverage = buildShadowingFocusCoverage(rows);

  return NextResponse.json({
    total: rows.length,
    shadowing: rows.filter((row) => row.content_type === "shadowing").length,
    listening: rows.filter((row) => row.content_type === "listening").length,
    withUsAudio: rows.filter((row) => Boolean((row.audio_sources as Record<string, unknown> | null)?.us))
      .length,
    withUkAudio: rows.filter((row) => Boolean((row.audio_sources as Record<string, unknown> | null)?.uk))
      .length,
    shadowingFocusCoverage,
    recentArticles,
    inputPath: defaultInputPath.relativePath,
    inputJson,
  });
}

const shadowingFocusTypes = [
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
] as const;

const shadowingFocusLabel: Record<(typeof shadowingFocusTypes)[number], string> = {
  linking: "リンキング",
  reduction: "消失・脱落",
  weak_form: "弱形",
  flap_t: "フラップT",
  final_consonant: "語末子音",
  assimilation: "同化",
  contraction: "短縮",
  rhythm: "強弱リズム",
  intonation: "抑揚",
  chunking: "意味のかたまり",
  r_l: "r/l",
  th: "th",
  v_b: "v/b",
  schwa: "曖昧母音",
};

function buildShadowingFocusCoverage(rows: Array<Record<string, unknown>>) {
  const counts = Object.fromEntries(shadowingFocusTypes.map((type) => [type, 0])) as Record<
    (typeof shadowingFocusTypes)[number],
    number
  >;
  for (const row of rows) {
    if (row.content_type !== "shadowing" || !Array.isArray(row.shadowing_focus)) continue;
    for (const item of row.shadowing_focus) {
      if (!item || typeof item !== "object") continue;
      const type = String((item as Record<string, unknown>).type ?? "");
      if (type in counts) {
        counts[type as keyof typeof counts] += 1;
      }
    }
  }
  return shadowingFocusTypes
    .map((type) => ({ type, label: shadowingFocusLabel[type], count: counts[type] }))
    .sort((a, b) => a.count - b.count || a.label.localeCompare(b.label, "ja"));
}

export async function POST(request: NextRequest) {
  const localOnlyError = requireLocalWorkflow(request);
  if (localOnlyError) return localOnlyError;

  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;

  let payload: z.infer<typeof actionSchema>;
  try {
    payload = actionSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }

  let inputPath: ProjectJsonPath;
  try {
    inputPath = resolveProjectJsonPath(payload.inputPath);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }

  if (payload.action === "saveJson") {
    if (!payload.jsonContent?.trim()) {
      return NextResponse.json(
        { ok: false, action: payload.action, error: "記事JSONを入力してください。" },
        { status: 400 },
      );
    }

    try {
      JSON.parse(payload.jsonContent);
      await fs.writeFile(
        inputPath.absolutePath,
        `${payload.jsonContent.trim()}\n`,
        "utf8",
      );
      return NextResponse.json({
        ok: true,
        action: payload.action,
        stdout: `${inputPath.relativePath} を保存しました。次に「JSONを確認」へ進んでください。`,
      });
    } catch (error) {
      return NextResponse.json(
        {
          ok: false,
          action: payload.action,
          error:
            error instanceof SyntaxError
              ? "JSONの形が正しくありません。カンマ、引用符、かっこの閉じ忘れを確認してください。"
              : error instanceof Error
                ? error.message
                : String(error),
        },
        { status: 400 },
      );
    }
  }

  const { script, args } = commandForAction(payload, inputPath.relativePath);
  const displayCommand = ["node", script, ...args].join(" ");

  try {
    const result = await execFileAsync("node", [script, ...args], {
      cwd: PROJECT_ROOT,
      timeout: 1000 * 60 * 10,
      maxBuffer: 1024 * 1024 * 8,
      env: process.env,
    });

    return NextResponse.json({
      ok: true,
      action: payload.action,
      command: displayCommand,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  } catch (error) {
    const execError = error as Error & {
      stdout?: string;
      stderr?: string;
      signal?: string;
      code?: number;
    };
    return NextResponse.json(
      {
        ok: false,
        action: payload.action,
        command: displayCommand,
        error: execError.message,
        stdout: execError.stdout,
        stderr: execError.stderr,
        code: execError.code,
        signal: execError.signal,
      },
      { status: 500 },
    );
  }
}

function requireLocalWorkflow(request: NextRequest) {
  if (process.env.ADMIN_CONTENT_WORKFLOW_ENABLED === "true") {
    return null;
  }

  const hostname = request.nextUrl.hostname;
  if (["localhost", "127.0.0.1", "::1"].includes(hostname)) {
    return null;
  }

  return NextResponse.json(
    {
      error:
        "教材生成ワークフローはローカル専用です。Vercelで使う場合は ADMIN_CONTENT_WORKFLOW_ENABLED=true を明示してください。",
    },
    { status: 403 },
  );
}

async function requireAdmin(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "ログインが必要です。" }, { status: 401 });
  }
  if (!(await isAdminUser(user))) {
    return NextResponse.json({ error: "管理者権限が必要です。" }, { status: 403 });
  }
  return user;
}

type ProjectJsonPath = {
  absolutePath: string;
  relativePath: string;
};

function resolveProjectJsonPath(value: string): ProjectJsonPath {
  if (path.isAbsolute(value)) {
    throw new Error("JSONファイルはプロジェクトからの相対パスで指定してください。");
  }
  const normalized = value.replaceAll("\\", "/");
  if (!normalized.startsWith("templates/")) {
    throw new Error("記事JSONは templates フォルダ内のファイルを指定してください。");
  }
  const fileName = normalized.slice("templates/".length);
  if (!fileName || fileName.includes("/") || fileName.includes("..")) {
    throw new Error("templates直下のJSONファイル名を指定してください。");
  }
  if (path.extname(fileName) !== ".json") {
    throw new Error("指定できる入力ファイルは .json のみです。");
  }
  return {
    absolutePath: path.join(TEMPLATE_DIR, fileName),
    relativePath: path.join("templates", fileName),
  };
}

function commandForAction(payload: z.infer<typeof actionSchema>, inputPath: string) {
  const onlyArgs = payload.only ? ["--only", payload.only] : [];
  const accentArgs = payload.accents ? ["--accents", payload.accents] : [];

  switch (payload.action) {
    case "saveJson":
      throw new Error("記事JSON保存はコマンド実行前に処理されます。");
    case "selectImages":
      return {
        script: "scripts/content/select-article-images.mjs",
        args: [
          "--input",
          inputPath,
          "--dry-run",
          "false",
          "--update-input",
          "true",
          ...onlyArgs,
        ],
      };
    case "validate":
      return {
        script: "scripts/content/upsert-listening-articles.mjs",
        args: ["--input", inputPath, "--dry-run", "true", "--strict", "false", ...onlyArgs],
      };
    case "ttsDryRun":
      return {
        script: "scripts/content/generate-elevenlabs-listening-audio.mjs",
        args: ["--input", inputPath, "--dry-run", "true", ...onlyArgs, ...accentArgs],
      };
    case "ttsGenerate":
      return {
        script: "scripts/content/generate-elevenlabs-listening-audio.mjs",
        args: [
          "--input",
          inputPath,
          "--dry-run",
          "false",
          "--update-input",
          payload.updateInput ? "true" : "false",
          ...onlyArgs,
          ...accentArgs,
          ...(payload.urlPrefix ? ["--url-prefix", payload.urlPrefix] : []),
        ],
      };
    case "upsertDryRun":
      return {
        script: "scripts/content/upsert-listening-articles.mjs",
        args: ["--input", inputPath, "--dry-run", "true", "--strict", "true", ...onlyArgs],
      };
    case "upsert":
      return {
        script: "scripts/content/upsert-listening-articles.mjs",
        args: [
          "--input",
          inputPath,
          "--dry-run",
          "false",
          "--strict",
          "true",
          "--include-drafts",
          payload.includeDrafts ? "true" : "false",
          ...onlyArgs,
        ],
      };
  }
}
