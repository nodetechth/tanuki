import { supabase } from "../lib/supabase";
import { normalizeApiPayloadError, userError } from "../lib/errorMessages";
import type { LearningLevel, LearningPurpose, WordFolder } from "../types";

export type SavedWordStatus = "known" | "uncertain" | "unknown";
export type SavedWordScheduleState = "new" | "learning" | "review" | "relearning";

export type RemoteSavedWord = {
  dueAt?: string;
  fsrsDifficulty?: number;
  fsrsStability?: number;
  fsrsState?: SavedWordScheduleState;
  folderId: string;
  lastReviewedAt?: string;
  level: LearningLevel;
  note: string;
  purpose: LearningPurpose;
  reviewCount: number;
  savedAt: string;
  status: SavedWordStatus;
  word: string;
};

export type RemoteWordFolder = WordFolder & {
  words: RemoteSavedWord[];
};

type FolderRow = {
  id: string;
  is_default: boolean;
  name: string;
  sort_order: number;
};

type SavedWordRow = {
  due_at: string | null;
  folder_id: string;
  fsrs_difficulty: number | null;
  fsrs_stability: number | null;
  fsrs_state: SavedWordScheduleState | null;
  last_reviewed_at: string | null;
  level: LearningLevel;
  note: string | null;
  purpose: LearningPurpose;
  review_count: number | null;
  saved_at: string;
  status: "good" | "fair" | "bad";
  word: string;
};

export async function fetchRemoteWordFolders(userId: string) {
  assertSupabase();

  const { data: folderRows, error: folderError } = await supabase!
    .from("user_word_folders")
    .select("id,name,sort_order,is_default")
    .eq("user_id", userId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (folderError) {
    throw savedWordsError(folderError.message);
  }

  const { data: wordRows, error: wordError } = await supabase!
    .from("user_saved_words")
    .select("folder_id,word,level,purpose,note,status,last_reviewed_at,review_count,saved_at,due_at,fsrs_state,fsrs_difficulty,fsrs_stability")
    .eq("user_id", userId)
    .eq("is_archived", false)
    .order("sort_order", { ascending: true })
    .order("saved_at", { ascending: false });

  if (wordError) {
    throw savedWordsError(wordError.message);
  }

  return mapRowsToFolders((folderRows ?? []) as FolderRow[], (wordRows ?? []) as SavedWordRow[]);
}

export async function createRemoteWordFolder(userId: string, name: string, sortOrder: number) {
  assertSupabase();

  const { data, error } = await supabase!
    .from("user_word_folders")
    .insert({
      is_default: false,
      name,
      sort_order: sortOrder,
      user_id: userId,
    })
    .select("id,name,sort_order,is_default")
    .single();

  if (error) {
    throw savedWordsError(error.message);
  }

  return mapRowsToFolders([data as FolderRow], [])[0];
}

export async function deleteRemoteWordFolder(folderId: string) {
  assertSupabase();

  const { error } = await supabase!
    .from("user_word_folders")
    .delete()
    .eq("id", folderId);

  if (error) {
    throw savedWordsError(error.message);
  }
}

export async function updateRemoteFolderOrder(userId: string, folders: Pick<RemoteWordFolder, "id" | "name">[]) {
  assertSupabase();

  const rows = folders.map((folder, index) => ({
    id: folder.id,
    name: folder.name,
    sort_order: index,
    updated_at: new Date().toISOString(),
    user_id: userId,
  }));

  const { error } = await supabase!
    .from("user_word_folders")
    .upsert(rows, { onConflict: "id" });

  if (error) {
    throw savedWordsError(error.message);
  }
}

export async function saveRemoteWord(input: {
  dueAt?: string;
  fsrsDifficulty?: number;
  fsrsStability?: number;
  fsrsState?: SavedWordScheduleState;
  folderId: string;
  level: LearningLevel;
  note: string;
  purpose: LearningPurpose;
  reviewCount: number;
  savedAt: string;
  status: SavedWordStatus;
  userId: string;
  word: string;
}) {
  assertSupabase();

  const normalizedWord = normalizeWord(input.word);
  const { error } = await supabase!
    .from("user_saved_words")
    .upsert(
      {
        folder_id: input.folderId,
        due_at: input.dueAt ?? input.savedAt,
        fsrs_difficulty: input.fsrsDifficulty ?? null,
        fsrs_stability: input.fsrsStability ?? null,
        fsrs_state: input.fsrsState ?? "learning",
        is_archived: false,
        last_reviewed_at: null,
        level: input.level,
        normalized_word: normalizedWord,
        note: input.note,
        purpose: input.purpose,
        review_count: input.reviewCount,
        saved_at: input.savedAt,
        sort_order: 0,
        status: toDbStatus(input.status),
        updated_at: new Date().toISOString(),
        user_id: input.userId,
        word: input.word,
      },
      { onConflict: "user_id,normalized_word" },
    );

  if (error) {
    throw savedWordsError(error.message);
  }
}

export async function updateRemoteSavedWord(input: {
  dueAt?: string;
  fsrsDifficulty?: number;
  fsrsStability?: number;
  fsrsState?: SavedWordScheduleState;
  lastReviewedAt?: string;
  level?: LearningLevel;
  note?: string;
  purpose?: LearningPurpose;
  reviewCount?: number;
  status?: SavedWordStatus;
  userId: string;
  word: string;
}) {
  assertSupabase();

  const updates: Record<string, string | number | null> = {
    updated_at: new Date().toISOString(),
  };
  if (input.dueAt !== undefined) updates.due_at = input.dueAt;
  if (input.fsrsDifficulty !== undefined) updates.fsrs_difficulty = input.fsrsDifficulty;
  if (input.fsrsStability !== undefined) updates.fsrs_stability = input.fsrsStability;
  if (input.fsrsState !== undefined) updates.fsrs_state = input.fsrsState;
  if (input.lastReviewedAt !== undefined) updates.last_reviewed_at = input.lastReviewedAt;
  if (input.level !== undefined) updates.level = input.level;
  if (input.note !== undefined) updates.note = input.note;
  if (input.purpose !== undefined) updates.purpose = input.purpose;
  if (input.reviewCount !== undefined) updates.review_count = input.reviewCount;
  if (input.status !== undefined) updates.status = toDbStatus(input.status);

  const { error } = await supabase!
    .from("user_saved_words")
    .update(updates)
    .eq("user_id", input.userId)
    .eq("normalized_word", normalizeWord(input.word));

  if (error) {
    throw savedWordsError(error.message);
  }
}

export async function updateRemoteSavedWords(input: {
  dueAt?: string;
  status: SavedWordStatus;
  userId: string;
  words: string[];
}) {
  assertSupabase();

  const now = new Date().toISOString();
  const { error } = await supabase!
    .from("user_saved_words")
    .update({
      due_at: input.dueAt ?? now,
      last_reviewed_at: now,
      status: toDbStatus(input.status),
      updated_at: now,
    })
    .eq("user_id", input.userId)
    .in("normalized_word", input.words.map(normalizeWord));

  if (error) {
    throw savedWordsError(error.message);
  }
}

export async function deleteRemoteSavedWord(userId: string, word: string) {
  assertSupabase();

  const { error } = await supabase!
    .from("user_saved_words")
    .delete()
    .eq("user_id", userId)
    .eq("normalized_word", normalizeWord(word));

  if (error) {
    throw savedWordsError(error.message);
  }
}

export async function deleteRemoteSavedWords(userId: string, words: string[]) {
  assertSupabase();

  const { error } = await supabase!
    .from("user_saved_words")
    .delete()
    .eq("user_id", userId)
    .in("normalized_word", words.map(normalizeWord));

  if (error) {
    throw savedWordsError(error.message);
  }
}

export async function ensureRemoteWordFolders(
  userId: string,
  defaults: Pick<WordFolder, "name">[],
) {
  const existingFolders = await fetchRemoteWordFolders(userId);
  if (existingFolders.length) {
    return existingFolders;
  }

  assertSupabase();
  const { error } = await supabase!
    .from("user_word_folders")
    .insert(
      defaults.map((folder, index) => ({
        is_default: index === 0,
        name: folder.name,
        sort_order: index,
        user_id: userId,
      })),
    );

  if (error) {
    throw savedWordsError(error.message);
  }

  return fetchRemoteWordFolders(userId);
}

function mapRowsToFolders(folderRows: FolderRow[], wordRows: SavedWordRow[]): RemoteWordFolder[] {
  return folderRows.map((folder) => {
    const words = wordRows
      .filter((word) => word.folder_id === folder.id)
      .map((word) => ({
        folderId: word.folder_id,
        dueAt: word.due_at ?? undefined,
        fsrsDifficulty: typeof word.fsrs_difficulty === "number" ? word.fsrs_difficulty : undefined,
        fsrsStability: typeof word.fsrs_stability === "number" ? word.fsrs_stability : undefined,
        fsrsState: word.fsrs_state ?? undefined,
        lastReviewedAt: word.last_reviewed_at ?? undefined,
        level: word.level,
        note: word.note ?? "",
        purpose: word.purpose,
        reviewCount: word.review_count ?? 0,
        savedAt: word.saved_at,
        status: fromDbStatus(word.status),
        word: word.word,
      }));
    return {
      count: words.length,
      id: folder.id,
      name: folder.name,
      words,
    };
  });
}

function assertSupabase() {
  if (!supabase) {
    throw new Error(userError("単語データの保存先が設定されていません。開発環境の設定を確認してください。", "E-WORD-002"));
  }
}

function savedWordsError(message: string) {
  return new Error(normalizeApiPayloadError(message, "単語フォルダの同期に失敗しました。", "E-WORD-002"));
}

function toDbStatus(status: SavedWordStatus) {
  switch (status) {
    case "known":
      return "good";
    case "unknown":
      return "bad";
    case "uncertain":
    default:
      return "fair";
  }
}

function fromDbStatus(status: SavedWordRow["status"]): SavedWordStatus {
  switch (status) {
    case "good":
      return "known";
    case "bad":
      return "unknown";
    case "fair":
    default:
      return "uncertain";
  }
}

function normalizeWord(value: string) {
  return value.trim().toLocaleLowerCase("en-US");
}
