import AsyncStorage from "@react-native-async-storage/async-storage";

import { appConfig } from "../config";
import { apiConnectionError, normalizeApiPayloadError } from "../lib/errorMessages";
import type { LearningLevel, LearningPurpose } from "../types";

export type WordExampleContext = "casual" | "business";

export type WordExample = {
  sentence_en: string;
  sentence_jp: string;
};

export type WordDefinition = {
  common_scenes?: string[];
  definition_en: string;
  definition_jp: string;
  examples?: Partial<Record<WordExampleContext, WordExample>>;
  part_of_speech: string;
};

export type WordUsagePattern = {
  phrase: string;
  meaning: string;
};

export type WordUsage = {
  core: string;
  patterns: WordUsagePattern[];
  nuance: string;
  common_mistake: string;
};

export type WordEntry = {
  definitions: WordDefinition[];
  examples?: Record<LearningLevel, Record<LearningPurpose, WordExample>>;
  phonetic_jp: string;
  stress: string;
  synonyms: string[];
  usage: WordUsage;
  usage_notes: string;
  word: string;
};

export type WordLookupCandidate = {
  definitionPreview: string;
  headword: string;
  input: string;
  label: string;
  relation: string;
};

export type WordLookupInfo = Pick<WordLookupCandidate, "headword" | "input" | "label" | "relation">;

type WordResponse = {
  candidates?: WordLookupCandidate[];
  error?: string;
  lookup?: WordLookupInfo | null;
  query?: string;
  status?: "single" | "candidates" | "missing";
  word?: WordEntry;
};

const WORD_LOOKUP_CACHE_PREFIX = "@tanuki:wordLookup:v3:";
const memoryCache = new Map<string, WordResponse>();

export async function fetchWordEntry(
  word: string,
  candidate?: Pick<WordLookupCandidate, "headword" | "relation">,
) {
  const cacheKey = wordLookupCacheKey(word, candidate);
  const cachedResponse = await readCachedWordResponse(cacheKey);
  if (cachedResponse) {
    return cachedResponse;
  }

  const params = new URLSearchParams({ word });
  if (candidate) {
    params.set("headword", candidate.headword);
    params.set("relation", candidate.relation);
  }

  let response: Response;
  try {
    response = await fetch(`${appConfig.appUrl}/api/words?${params.toString()}`);
  } catch {
    throw new Error(apiConnectionError("単語DBサーバー", "E-WORD-001"));
  }

  const payload = (await response.json().catch(() => ({}))) as WordResponse;

  if (response.ok) {
    await writeCachedWordResponse(cacheKey, payload);
    if (payload.status === "single" && payload.word) {
      await writeCachedWordResponse(wordLookupCacheKey(payload.word.word), {
        ...payload,
        lookup: null,
      });
    }
    return payload;
  }

  if (payload.status === "missing") {
    return payload;
  }

  throw new Error(normalizeApiPayloadError(payload.error, "単語検索に失敗しました。", "E-WORD-002"));
}

export async function requestMissingWord(word: string) {
  const normalizedWord = word.trim();
  if (!normalizedWord) {
    return;
  }

  try {
    await fetch(`${appConfig.appUrl}/api/word-requests`, {
      body: JSON.stringify({ word: normalizedWord }),
      headers: {
        "Content-Type": "application/json",
      },
      method: "POST",
    });
  } catch {
    // 未登録単語の記録に失敗しても、検索画面の表示は止めません。
  }
}

function wordLookupCacheKey(
  word: string,
  candidate?: Pick<WordLookupCandidate, "headword" | "relation">,
) {
  const normalizedWord = word.trim().toLocaleLowerCase("en-US");
  const normalizedHeadword = candidate?.headword.trim().toLocaleLowerCase("en-US") ?? "";
  const normalizedRelation = candidate?.relation.trim().toLocaleLowerCase("en-US") ?? "";
  return `${normalizedWord}|${normalizedHeadword}|${normalizedRelation}`;
}

async function readCachedWordResponse(key: string) {
  const memoryValue = memoryCache.get(key);
  if (memoryValue) {
    return memoryValue;
  }
  try {
    const storedValue = await AsyncStorage.getItem(`${WORD_LOOKUP_CACHE_PREFIX}${key}`);
    if (!storedValue) {
      return null;
    }
    const parsedValue = JSON.parse(storedValue) as WordResponse;
    if (parsedValue.status === "single" || parsedValue.status === "candidates") {
      memoryCache.set(key, parsedValue);
      return parsedValue;
    }
  } catch {
    return null;
  }
  return null;
}

async function writeCachedWordResponse(key: string, payload: WordResponse) {
  if (payload.status !== "single" && payload.status !== "candidates") {
    return;
  }
  memoryCache.set(key, payload);
  try {
    await AsyncStorage.setItem(`${WORD_LOOKUP_CACHE_PREFIX}${key}`, JSON.stringify(payload));
  } catch {
    // 検索自体を優先し、キャッシュ保存失敗は無視します。
  }
}
