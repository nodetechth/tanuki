import { shadowingFocusLabels } from "@/lib/listening-articles";
import type {
  ListeningAccent,
  ListeningArticle,
  ListeningContentType,
  ListeningLevel,
  ListeningSentence,
  ShadowingFocus,
  ShadowingFocusType,
} from "@/lib/listening-articles";

export type ListeningArticleRow = {
  id: string;
  content_type: ListeningContentType;
  category: string;
  level: ListeningLevel;
  level_label: string;
  title: string;
  description: string;
  image_url?: string | null;
  image_alt?: string | null;
  body: unknown;
  read_time_minutes: number;
  word_count: number;
  wpm: number | null;
  audio_url: string | null;
  audio_sources?: Partial<Record<ListeningAccent, string | null>> | null;
  shadowing_focus?: unknown;
  published_at: string;
};

export function listeningArticleFromRow(row: ListeningArticleRow): ListeningArticle {
  return {
    id: row.id,
    contentType: row.content_type,
    category: row.category,
    level: row.level,
    levelLabel: row.level_label,
    date: formatArticleDate(row.published_at),
    title: row.title,
    description: row.description,
    imageUrl: row.image_url ?? null,
    imageAlt: row.image_alt ?? null,
    readTimeMinutes: Number(row.read_time_minutes) || 1,
    wordCount: Number(row.word_count) || 0,
    wpm: row.wpm === null ? null : Number(row.wpm) || null,
    liked: false,
    audioUrl: row.audio_url,
    audioSources: isRecord(row.audio_sources) ? row.audio_sources : undefined,
    shadowingFocus: parseShadowingFocus(row.shadowing_focus),
    paragraphs: parseParagraphs(row.body),
  };
}

function parseShadowingFocus(value: unknown): ShadowingFocus[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const focus: ShadowingFocus[] = [];
  for (const item of value) {
    const record = isRecord(item) ? item : {};
    const type = String(record.type ?? "");
    if (!isShadowingFocusType(type)) {
      continue;
    }
    const title = String(record.title ?? shadowingFocusLabels[type]);
    const targetText = String(record.targetText ?? record.target_text ?? "");
    const description = String(record.description ?? "");
    if (!targetText || !description) {
      continue;
    }
    const focusItem: ShadowingFocus = {
      type,
      title,
      targetText,
      description,
    };
    const actualSound =
      typeof record.actualSound === "string"
        ? record.actualSound
        : typeof record.actual_sound === "string"
          ? record.actual_sound
          : undefined;
    if (actualSound) {
      focusItem.actualSound = actualSound;
    }
    focus.push(focusItem);
  }

  return focus.length ? focus : undefined;
}

function isShadowingFocusType(value: string): value is ShadowingFocusType {
  return value in shadowingFocusLabels;
}

function parseParagraphs(value: unknown): ListeningArticle["paragraphs"] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((item, index) => {
    const paragraph = isRecord(item) ? item : {};
    return {
      en: String(paragraph.en ?? ""),
      ja: String(paragraph.ja ?? ""),
      sentences: Array.isArray(paragraph.sentences)
        ? paragraph.sentences.map((sentence, sentenceIndex) =>
            parseSentence(sentence, index, sentenceIndex),
          )
        : undefined,
    };
  });
}

function parseSentence(
  value: unknown,
  paragraphIndex: number,
  sentenceIndex: number,
): ListeningSentence {
  const sentence = isRecord(value) ? value : {};
  return {
    id: String(sentence.id ?? `p${paragraphIndex + 1}-s${sentenceIndex + 1}`),
    en: String(sentence.en ?? ""),
    ja: String(sentence.ja ?? ""),
    start: numberOrNull(sentence.start),
    end: numberOrNull(sentence.end),
    timings: isRecord(sentence.timings)
      ? {
          us: parseTiming(sentence.timings.us),
          uk: parseTiming(sentence.timings.uk),
        }
      : undefined,
  };
}

function parseTiming(value: unknown) {
  if (!isRecord(value)) {
    return undefined;
  }

  return {
    start: numberOrNull(value.start),
    end: numberOrNull(value.end),
  };
}

function numberOrNull(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatArticleDate(value: string) {
  return value ? value.replaceAll("-", ".") : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
