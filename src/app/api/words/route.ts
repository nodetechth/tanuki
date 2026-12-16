import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { findSampleWord, resolveWordLookup } from "@/lib/word-dictionary/search";
import type { WordLookupCandidate } from "@/lib/word-dictionary/search";
import type {
  WordDefinition,
  WordEntry,
  WordExample,
  WordExampleContext,
  WordLevel,
  WordPurpose,
} from "@/lib/word-dictionary/types";

type WordRow = {
  id: string;
  headword: string;
  phonetic_jp: string;
  ipa: string;
  definitions: WordDefinition[];
  usage: WordEntry["usage"] | null;
  usage_notes: string;
  synonyms: string[];
};

type ExampleRow = {
  level: WordLevel;
  purpose: WordPurpose;
  sentence_en: string;
  sentence_jp: string;
};

type LegacyWordExamples = NonNullable<WordEntry["examples"]>;

const levels: WordLevel[] = ["beginner", "intermediate", "advanced"];
const purposes: WordPurpose[] = ["casual", "business", "toeic"];
const exampleContexts: WordExampleContext[] = ["casual", "business"];

function emptyExamples(): LegacyWordExamples {
  return levels.reduce((levelAcc, level) => {
    levelAcc[level] = purposes.reduce((purposeAcc, purpose) => {
      purposeAcc[purpose] = { sentence_en: "", sentence_jp: "" };
      return purposeAcc;
    }, {} as Record<WordPurpose, WordExample>);
    return levelAcc;
  }, {} as LegacyWordExamples);
}

function definitionPreview(entry: WordEntry) {
  return entry.definitions
    .map((definition) => definition.definition_jp.replace(/[。.]$/u, ""))
    .filter(Boolean)
    .slice(0, 2)
    .join("、");
}

async function getDbWord(word: string): Promise<WordEntry | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return null;
  }

  const { data: wordRow, error: wordError } = await supabase
    .from("words")
    .select("id, headword, phonetic_jp, ipa, definitions, usage, usage_notes, synonyms")
    .eq("headword", word)
    .maybeSingle<WordRow>();

  if (wordError) {
    const { data: legacyWordRow, error: legacyWordError } = await supabase
      .from("words")
      .select("id, headword, phonetic_jp, ipa, definitions, usage_notes, synonyms")
      .eq("headword", word)
      .maybeSingle<Omit<WordRow, "usage">>();

    if (legacyWordError || !legacyWordRow) {
      return null;
    }
    return getDbWordWithExamples({ ...legacyWordRow, usage: null });
  }

  if (!wordRow) {
    return null;
  }

  return getDbWordWithExamples(wordRow);
}

async function getDbWordWithExamples(wordRow: WordRow): Promise<WordEntry | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return null;
  }

  const { data: exampleRows, error: exampleError } = await supabase
    .from("word_examples")
    .select("level, purpose, sentence_en, sentence_jp")
    .eq("word_id", wordRow.id)
    .returns<ExampleRow[]>();

  if (exampleError || !exampleRows) {
    return null;
  }

  const examples = emptyExamples();
  for (const example of exampleRows) {
    examples[example.level][example.purpose] = {
      sentence_en: example.sentence_en,
      sentence_jp: example.sentence_jp,
    };
  }

  return {
    word: wordRow.headword,
    phonetic_jp: wordRow.phonetic_jp,
    stress: wordRow.ipa,
    definitions: normalizeDefinitions(wordRow.definitions, examples),
    usage: normalizeUsage(wordRow.usage, wordRow.usage_notes),
    usage_notes: wordRow.usage_notes,
    synonyms: Array.isArray(wordRow.synonyms) ? wordRow.synonyms : [],
    examples,
  };
}

function normalizeDefinitions(value: unknown, legacyExamples: LegacyWordExamples): WordDefinition[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const definitions: WordDefinition[] = [];
  value.forEach((definition, index) => {
    if (!definition || typeof definition !== "object") {
      return;
    }
    const item = definition as Partial<WordDefinition>;
    const examples = normalizeDefinitionExamples(item.examples);
    const fallbackExamples =
      index === 0 && !Object.keys(examples).length
        ? legacyDefinitionExamples(legacyExamples)
        : {};

    definitions.push({
      part_of_speech: typeof item.part_of_speech === "string" ? item.part_of_speech : "",
      definition_en: typeof item.definition_en === "string" ? item.definition_en : "",
      definition_jp: typeof item.definition_jp === "string" ? item.definition_jp : "",
      common_scenes: normalizeCommonScenes(item.common_scenes),
      examples: {
        ...fallbackExamples,
        ...examples,
      },
    });
  });

  return definitions;
}

function normalizeCommonScenes(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((scene) => (typeof scene === "string" ? scene.trim() : ""))
    .filter(Boolean);
}

function normalizeDefinitionExamples(value: unknown): Partial<Record<WordExampleContext, WordExample>> {
  if (!value || typeof value !== "object") {
    return {};
  }

  const raw = value as Partial<Record<WordExampleContext, Partial<WordExample>>>;
  return exampleContexts.reduce((acc, context) => {
    const example = raw[context];
    if (example?.sentence_en && example.sentence_jp) {
      acc[context] = {
        sentence_en: String(example.sentence_en),
        sentence_jp: String(example.sentence_jp),
      };
    }
    return acc;
  }, {} as Partial<Record<WordExampleContext, WordExample>>);
}

function legacyDefinitionExamples(
  examples: LegacyWordExamples,
): Partial<Record<WordExampleContext, WordExample>> {
  return exampleContexts.reduce((acc, context) => {
    const example = examples.intermediate?.[context] ?? examples.beginner?.[context] ?? examples.advanced?.[context];
    if (example?.sentence_en && example.sentence_jp) {
      acc[context] = example;
    }
    return acc;
  }, {} as Partial<Record<WordExampleContext, WordExample>>);
}

function normalizeUsage(value: unknown, fallback: string): WordEntry["usage"] {
  const usage = value && typeof value === "object" ? (value as Partial<WordEntry["usage"]>) : {};
  return {
    core: typeof usage.core === "string" ? usage.core : fallback,
    patterns: Array.isArray(usage.patterns)
      ? usage.patterns
          .map((pattern) => {
            if (!pattern || typeof pattern !== "object") return null;
            const item = pattern as Partial<WordEntry["usage"]["patterns"][number]>;
            return {
              phrase: typeof item.phrase === "string" ? item.phrase : "",
              meaning: typeof item.meaning === "string" ? item.meaning : "",
            };
          })
          .filter((pattern): pattern is WordEntry["usage"]["patterns"][number] =>
            Boolean(pattern?.phrase || pattern?.meaning),
          )
      : [],
    nuance: typeof usage.nuance === "string" ? usage.nuance : "",
    common_mistake: typeof usage.common_mistake === "string" ? usage.common_mistake : "",
  };
}

async function getWord(word: string) {
  return (await getDbWord(word)) ?? findSampleWord(word);
}

async function buildAvailableCandidate(candidate: WordLookupCandidate) {
  const word = await getWord(candidate.headword);
  if (!word) {
    return null;
  }

  return {
    ...candidate,
    definitionPreview: definitionPreview(word),
    word,
  };
}

export async function GET(request: NextRequest) {
  const lookup = resolveWordLookup(request.nextUrl.searchParams.get("word") ?? "");
  const selectedHeadword = request.nextUrl.searchParams.get("headword");
  const selectedRelation = request.nextUrl.searchParams.get("relation");

  if (!lookup.query) {
    return NextResponse.json({ error: "word is required" }, { status: 400 });
  }

  if (selectedHeadword) {
    const candidate =
      lookup.candidates.find(
        (item) =>
          item.headword === selectedHeadword &&
          (!selectedRelation || item.relation === selectedRelation),
      ) ??
      lookup.candidates.find((item) => item.headword === selectedHeadword);
    const word = await getWord(selectedHeadword);

    if (word && candidate) {
      return NextResponse.json({
        status: "single",
        word,
        source: "selected",
        lookup: candidate.relation === "exact" ? null : candidate,
      });
    }
  }

  const candidates = (
    await Promise.all(lookup.candidates.map((candidate) => buildAvailableCandidate(candidate)))
  ).filter((candidate): candidate is NonNullable<typeof candidate> => Boolean(candidate));

  if (!candidates.length) {
    return NextResponse.json(
      { status: "missing", query: lookup.query, error: "Word not found" },
      { status: 404 },
    );
  }

  if (candidates.length === 1) {
    const [candidate] = candidates;
    return NextResponse.json({
      status: "single",
      word: candidate.word,
      source: candidate.relation === "exact" ? "direct" : "lookup",
      lookup: candidate.relation === "exact" ? null : {
        input: candidate.input,
        headword: candidate.headword,
        relation: candidate.relation,
        label: candidate.label,
      },
    });
  }

  return NextResponse.json({
    status: "candidates",
    query: lookup.query,
    candidates: candidates.map((candidate) => ({
      input: candidate.input,
      headword: candidate.headword,
      relation: candidate.relation,
      label: candidate.label,
      definitionPreview: candidate.definitionPreview,
    })),
  });
}
