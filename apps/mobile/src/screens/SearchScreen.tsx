import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Image, Modal, PanResponder, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import backIcon from "../../assets/icons/back.png";
import deleteFolderIcon from "../../assets/icons/delete-folder.png";
import editFolderIcon from "../../assets/icons/edit-folder.png";
import reorderFolderIcon from "../../assets/icons/reorder-folder.png";

import {
  createRemoteWordFolder,
  deleteRemoteSavedWord,
  deleteRemoteSavedWords,
  deleteRemoteWordFolder,
  ensureRemoteWordFolders,
  fetchRemoteWordFolders,
  saveRemoteWord,
  updateRemoteFolderOrder,
  updateRemoteSavedWord,
  updateRemoteSavedWords,
} from "../api/savedWords";
import { fetchWordEntry, requestMissingWord, type WordEntry, type WordExampleContext, type WordLookupCandidate, type WordLookupInfo } from "../api/words";
import { AppScrollView } from "../components/AppScrollView";
import { LongPressableEnglishText, normalizeLookupWord } from "../components/LongPressableEnglishText";
import { SectionCard } from "../components/SectionCard";
import { SettingsIcon } from "../components/SettingsIcon";
import { WordMeaningModal } from "../components/WordMeaningModal";
import { wordFolders } from "../data/mock";
import { errorMessageFromUnknown, userError } from "../lib/errorMessages";
import { colors, fonts } from "../theme";
import type { UserProfile } from "../types";

type SearchScreenProps = {
  dueReviewRequest?: {
    id: number;
  } | null;
  initialLookup?: {
    id: number;
    word: string;
  } | null;
  onExternalBack?: () => void;
  onOpenSettings: () => void;
  profile: UserProfile | null;
  userId: string | null;
};

type SavedWord = {
  dueAt?: string;
  entry?: WordEntry;
  fsrsDifficulty?: number;
  fsrsStability?: number;
  fsrsState?: "new" | "learning" | "review" | "relearning";
  lastReviewedAt?: string;
  level: UserProfile["englishLevel"];
  note?: string;
  purpose: UserProfile["learningPurpose"];
  reviewCount?: number;
  savedAt: string;
  simpleJapanese?: string;
  status: WordStatus;
  word: string;
};

type WordStatus = "known" | "uncertain" | "unknown";
type WordFilter = "all" | "due" | WordStatus;
type ReviewResultCounts = Record<WordStatus, number>;
type ReviewTarget = {
  folderId: string;
  wordKey: string;
};
type ReviewSession = {
  completed: boolean;
  filter: WordFilter;
  folderId?: string;
  index: number;
  isAnswerVisible: boolean;
  results: ReviewResultCounts;
  title: string;
  targets: ReviewTarget[];
};

type LocalWordFolder = {
  count: number;
  id: string;
  name: string;
  words: SavedWord[];
};

const WORD_FOLDERS_STORAGE_KEY = "@tanuki:wordFolders";
const WORD_FOLDERS_MIGRATION_KEY_PREFIX = "@tanuki:wordFolders:migrated:";
const initialWordFolders: LocalWordFolder[] = wordFolders.map((folder) => ({ ...folder, words: [] }));
const statusColors = {
  known: "#e8f8ef",
  uncertain: "#fff2d0",
  unknown: "#ffe3ec",
};

export function SearchScreen({ dueReviewRequest, initialLookup, onExternalBack, onOpenSettings, profile, userId }: SearchScreenProps) {
  const [query, setQuery] = useState("");
  const [word, setWord] = useState<WordEntry | null>(null);
  const [wordLookup, setWordLookup] = useState<WordLookupInfo | null>(null);
  const [missingWordQuery, setMissingWordQuery] = useState("");
  const [candidates, setCandidates] = useState<WordLookupCandidate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [folders, setFolders] = useState<LocalWordFolder[]>(initialWordFolders);
  const [foldersLoaded, setFoldersLoaded] = useState(false);
  const [remoteSyncEnabled, setRemoteSyncEnabled] = useState(false);
  const [folderEditing, setFolderEditing] = useState(false);
  const [folderWordEditing, setFolderWordEditing] = useState(false);
  const [selectedWordKeys, setSelectedWordKeys] = useState<string[]>([]);
  const [folderFilter, setFolderFilter] = useState<WordFilter>("all");
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [wordBackFolderId, setWordBackFolderId] = useState<string | null>(null);
  const [openingSavedWord, setOpeningSavedWord] = useState(false);
  const [saveSheetVisible, setSaveSheetVisible] = useState(false);
  const [pendingSaveFolderId, setPendingSaveFolderId] = useState<string | null>(null);
  const [saveWordMessage, setSaveWordMessage] = useState<string | null>(null);
  const [wordMemo, setWordMemo] = useState("");
  const [wordStatusDraft, setWordStatusDraft] = useState<WordStatus>("uncertain");
  const [createFolderVisible, setCreateFolderVisible] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderActionMessage, setFolderActionMessage] = useState<string | null>(null);
  const [wordAudioPlaying, setWordAudioPlaying] = useState(false);
  const [exampleAudioPlaying, setExampleAudioPlaying] = useState(false);
  const [wordExampleContextOverride, setWordExampleContextOverride] = useState<WordExampleContext | null>(null);
  const [inlineLookupWord, setInlineLookupWord] = useState<string | null>(null);
  const externalLookupIdRef = useRef<number | null>(null);
  const dueReviewRequestIdRef = useRef<number | null>(null);
  const [reviewSession, setReviewSession] = useState<ReviewSession | null>(null);
  const selectedLevel = profile?.englishLevel ?? "intermediate";
  const selectedPurpose = profile?.learningPurpose ?? "business";
  const wordExampleContext = wordExampleContextOverride ?? wordExampleContextFromPurpose(profile?.learningPurpose);
  const openFolder = folders.find((folder) => folder.id === openFolderId) ?? null;
  const openFolderActiveWords = openFolder ? visibleWords(openFolder.words) : [];
  const openFolderFilterCounts = countWordsByStatus(openFolderActiveWords);
  const filteredFolderWords = filterWords(openFolderActiveWords, folderFilter);
  const currentReviewTarget = reviewSession?.targets[reviewSession.index] ?? null;
  const currentReviewWord =
    folders
      .find((folder) => folder.id === currentReviewTarget?.folderId)
      ?.words.find((item) => normalizeSavedWord(item.word) === currentReviewTarget?.wordKey) ?? null;
  const currentWordKey = normalizeSavedWord(word?.word ?? "");
  const savedWordEntry = currentWordKey
    ? folders.flatMap((folder) => folder.words).find((item) => normalizeSavedWord(item.word) === currentWordKey) ?? null
    : null;
  const isWordSaved = Boolean(savedWordEntry);
  const wordUsage = word ? normalizeWordUsage(word.usage, word.usage_notes) : null;
  const isSearchTop = !openingSavedWord && !reviewSession && !openFolder && !word && !candidates.length && !missingWordQuery;
  const canShowBack = !isSearchTop;

  useEffect(() => {
    let mounted = true;

    async function loadFolders() {
      try {
        if (userId) {
          const storedValue = await AsyncStorage.getItem(WORD_FOLDERS_STORAGE_KEY);
          const localFolders = storedValue ? normalizeStoredFolders(JSON.parse(storedValue)) : initialWordFolders;
          if (mounted) {
            setFolders(localFolders);
          }
          const migrationKey = `${WORD_FOLDERS_MIGRATION_KEY_PREFIX}${userId}`;
          const alreadyMigrated = await AsyncStorage.getItem(migrationKey);
          const remoteFolders = await fetchRemoteWordFolders(userId);
          if (
            !alreadyMigrated &&
            hasLocalSavedWords(localFolders) &&
            (!remoteFolders.length || remoteFolders.every((folder) => !folder.words.length))
          ) {
            await migrateLocalFoldersToRemote(userId, localFolders, remoteFolders);
            await AsyncStorage.setItem(migrationKey, "true");
          } else if (!remoteFolders.length) {
            await ensureRemoteWordFolders(userId, initialWordFolders);
          }

          const nextFolders = await fetchRemoteWordFolders(userId);
          if (mounted) {
            setFolders(normalizeStoredFolders(nextFolders));
            setRemoteSyncEnabled(true);
          }
          await AsyncStorage.setItem(WORD_FOLDERS_STORAGE_KEY, JSON.stringify(nextFolders));
          return;
        }

        setRemoteSyncEnabled(false);
        const storedValue = await AsyncStorage.getItem(WORD_FOLDERS_STORAGE_KEY);
        if (!storedValue) {
          return;
        }
        const parsedValue = JSON.parse(storedValue);
        if (Array.isArray(parsedValue) && mounted) {
          setFolders(normalizeStoredFolders(parsedValue));
        }
      } finally {
        if (mounted) {
          setFoldersLoaded(true);
        }
      }
    }

    void loadFolders();

    return () => {
      mounted = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!foldersLoaded) {
      return;
    }
    void AsyncStorage.setItem(WORD_FOLDERS_STORAGE_KEY, JSON.stringify(folders));
  }, [folders, foldersLoaded, remoteSyncEnabled]);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (value.trim()) {
      return;
    }

    setError(null);
    setCandidates([]);
    setWord(null);
    setWordLookup(null);
    setMissingWordQuery("");
    setOpenFolderId(null);
    setWordBackFolderId(null);
    setOpeningSavedWord(false);
    setSaveWordMessage(null);
    setWordMemo("");
    setWordAudioPlaying(false);
    setExampleAudioPlaying(false);
  };

  const searchWordText = useCallback(async (searchQuery: string, candidate?: WordLookupCandidate) => {
    setLoading(true);
    setError(null);
    setCandidates([]);
    setWord(null);
    setWordLookup(null);
    setMissingWordQuery("");
    setSaveWordMessage(null);
    setWordMemo("");
    setWordAudioPlaying(false);
    setExampleAudioPlaying(false);

    try {
      const result = await fetchWordEntry(searchQuery, candidate);
      if (result.status === "candidates" && result.candidates?.length) {
        setCandidates(result.candidates);
        setWordLookup(null);
        setMissingWordQuery("");
        return;
      }
      if (result.status === "single" && result.word) {
        setWord(result.word);
        setWordLookup(result.lookup ?? null);
        setMissingWordQuery("");
        setQuery(result.word.word);
        const resultKey = normalizeSavedWord(result.word.word);
        const savedEntry = folders
          .flatMap((folder) => folder.words)
          .find((item) => normalizeSavedWord(item.word) === resultKey);
        setWordStatusDraft(savedEntry?.status ?? "uncertain");
        if (savedEntry) {
          setFolders((current) =>
            current.map((folder) => ({
              ...folder,
              words: folder.words.map((item) =>
                normalizeSavedWord(item.word) === resultKey
                  ? {
                      ...item,
                      entry: result.word,
                      simpleJapanese: result.word?.definitions[0]?.definition_jp ?? item.simpleJapanese,
                    }
                  : item,
              ),
            })),
          );
        }
        setWordMemo(savedEntry?.note ?? "");
        return;
      }
      const missingWord = normalizeSavedWord(searchQuery);
      setMissingWordQuery(missingWord);
      setWordLookup(null);
      setError(null);
      if (missingWord) {
        void requestMissingWord(missingWord);
      }
      setWordLookup(null);
    } catch (searchError) {
      setError(errorMessageFromUnknown(searchError, "単語検索に失敗しました。", "E-WORD-001"));
    } finally {
      setLoading(false);
      setOpeningSavedWord(false);
    }
  }, [folders]);

  const searchWord = async (candidate?: WordLookupCandidate) => {
    const trimmedQuery = query.trim();
    const searchQuery = candidate?.input ?? trimmedQuery;
    if (!searchQuery) {
      setError(userError("検索する単語を入力してください。", "E-WORD-001"));
      return;
    }

    await searchWordText(searchQuery, candidate);
  };

  useEffect(() => {
    if (!initialLookup || initialLookup.id === externalLookupIdRef.current) {
      return;
    }
    externalLookupIdRef.current = initialLookup.id;
    void searchWordText(initialLookup.word);
  }, [initialLookup, searchWordText]);

  const openFolderDetail = (folderId: string) => {
    setOpenFolderId(folderId);
    setFolderFilter("all");
    setFolderWordEditing(false);
    setSelectedWordKeys([]);
    setWordBackFolderId(null);
  };

  const moveFolder = (folderId: string, direction: number) => {
    let nextFoldersForRemote: LocalWordFolder[] | null = null;
    setFolders((current) => {
      const index = current.findIndex((folder) => folder.id === folderId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) {
        return current;
      }
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      nextFoldersForRemote = next;
      return next;
    });
    if (userId && nextFoldersForRemote) {
      void updateRemoteFolderOrder(userId, nextFoldersForRemote).catch((syncError) => {
        setFolderActionMessage(errorMessageFromUnknown(syncError, "フォルダ順を同期できませんでした。", "E-WORD-002"));
      });
    }
  };

  const confirmDeleteFolder = (folder: LocalWordFolder) => {
    Alert.alert(
      "フォルダを削除しますか？",
      `${folder.name}を削除します。保存されている単語もこのフォルダから削除されます。`,
      [
        { style: "cancel", text: "キャンセル" },
        { onPress: () => deleteFolder(folder.id), style: "destructive", text: "削除" },
      ],
    );
  };

  const deleteFolder = async (folderId: string) => {
    if (folders.length <= 1) {
      setFolderActionMessage("最後の1フォルダは削除できません。");
      return;
    }
    if (userId) {
      try {
        await deleteRemoteWordFolder(folderId);
      } catch (deleteError) {
        setFolderActionMessage(errorMessageFromUnknown(deleteError, "フォルダを削除できませんでした。", "E-WORD-002"));
        return;
      }
    }
    setFolders((current) => current.filter((folder) => folder.id !== folderId));
    if (openFolderId === folderId) {
      setOpenFolderId(null);
    }
    setFolderActionMessage("フォルダを削除しました。");
  };

  const saveWordToFolder = async (folderId: string, status: WordStatus) => {
    if (!word) {
      return;
    }

    const normalizedWord = normalizeSavedWord(word.word);
    const existingEntry = folders
      .flatMap((folder) => folder.words)
      .find((item) => normalizeSavedWord(item.word) === normalizedWord);
    const entry: SavedWord = {
      dueAt: initialDueAtForStatus(status, new Date()),
      entry: word,
      fsrsDifficulty: initialDifficultyForStatus(status),
      fsrsStability: initialStabilityForStatus(status),
      fsrsState: status === "known" ? "review" : "learning",
      lastReviewedAt: existingEntry?.lastReviewedAt,
      level: selectedLevel,
      note: wordMemo.trim(),
      purpose: selectedPurpose,
      reviewCount: existingEntry?.reviewCount ?? 0,
      savedAt: new Date().toISOString(),
      simpleJapanese: word.definitions[0]?.definition_jp ?? existingEntry?.simpleJapanese ?? "",
      status,
      word: normalizedWord || word.word,
    };

    if (userId) {
      try {
        await saveRemoteWord({
          dueAt: entry.dueAt,
          folderId,
          fsrsDifficulty: entry.fsrsDifficulty,
          fsrsStability: entry.fsrsStability,
          fsrsState: entry.fsrsState,
          level: entry.level,
          note: entry.note ?? "",
          purpose: entry.purpose,
          reviewCount: entry.reviewCount ?? 0,
          savedAt: entry.savedAt,
          status,
          userId,
          word: entry.word,
        });
      } catch (saveError) {
        setSaveWordMessage(errorMessageFromUnknown(saveError, "単語を保存できませんでした。", "E-WORD-002"));
        return;
      }
    }

    setFolders((current) =>
      current.map((folder) => ({
        ...folder,
        count:
          folder.id === folderId && !existingEntry
            ? visibleWords(folder.words).length + 1
            : visibleWords(folder.words).length,
        words:
          folder.id === folderId
            ? [entry, ...folder.words.filter((item) => normalizeSavedWord(item.word) !== normalizedWord)]
            : folder.words.filter((item) => normalizeSavedWord(item.word) !== normalizedWord),
      })),
    );
    const folderName = folders.find((folder) => folder.id === folderId)?.name ?? "選択したフォルダ";
    setSaveWordMessage(`${folderName}に保存しました。`);
    setPendingSaveFolderId(null);
    setSaveSheetVisible(false);
  };

  const updateCurrentSavedWordMemo = async () => {
    if (!word) {
      return;
    }

    const targetWord = normalizeSavedWord(word.word);
    if (userId) {
      try {
        await updateRemoteSavedWord({
          level: selectedLevel,
          note: wordMemo.trim(),
          purpose: selectedPurpose,
          status: wordStatusDraft,
          userId,
          word: targetWord,
        });
      } catch (updateError) {
        setSaveWordMessage(errorMessageFromUnknown(updateError, "単語を更新できませんでした。", "E-WORD-002"));
        return;
      }
    }
    setFolders((current) =>
      current.map((folder) => ({
        ...folder,
        words: folder.words.map((item) => {
          if (normalizeSavedWord(item.word) !== targetWord) {
            return item;
          }
          return {
            ...item,
            level: selectedLevel,
            note: wordMemo.trim(),
            purpose: selectedPurpose,
            savedAt: new Date().toISOString(),
            status: wordStatusDraft,
          };
        }),
      })),
    );
    setSaveWordMessage("更新しました。");
  };

  const removeCurrentSavedWord = async () => {
    if (!word) {
      return;
    }

    const targetWord = normalizeSavedWord(word.word);
    if (userId) {
      try {
        await deleteRemoteSavedWord(userId, targetWord);
      } catch (removeError) {
        setSaveWordMessage(errorMessageFromUnknown(removeError, "保存を解除できませんでした。", "E-WORD-002"));
        return;
      }
    }
    setFolders((current) =>
      current.map((folder) => ({
        ...folder,
        count: visibleWords(folder.words).filter((item) => normalizeSavedWord(item.word) !== targetWord).length,
        words: folder.words.filter((item) => normalizeSavedWord(item.word) !== targetWord),
      })),
    );
    setWordMemo("");
    setSaveWordMessage("保存を解除しました。");
  };

  const createFolder = async () => {
    const name = newFolderName.trim();
    const normalizedName = name.toLocaleLowerCase("ja-JP");
    if (!name) {
      setFolderActionMessage("フォルダ名を入力してください。");
      return;
    }
    if (folders.some((folder) => folder.name.trim().toLocaleLowerCase("ja-JP") === normalizedName)) {
      setFolderActionMessage("同じ名前のフォルダがあります。");
      return;
    }

    let nextFolder: LocalWordFolder = { count: 0, id: `folder-${Date.now()}`, name, words: [] };
    if (userId) {
      try {
        nextFolder = await createRemoteWordFolder(userId, name, folders.length);
      } catch (createError) {
        setFolderActionMessage(errorMessageFromUnknown(createError, "フォルダを作成できませんでした。", "E-WORD-002"));
        return;
      }
    }
    setFolders((current) => [...current, nextFolder]);
    setNewFolderName("");
    setCreateFolderVisible(false);
    if (word) {
      setSaveSheetVisible(true);
    }
    setFolderActionMessage("フォルダを作成しました。");
  };

  const openSavedWord = (item: SavedWord) => {
    setOpeningSavedWord(true);
    setWordBackFolderId(openFolderId);
    setOpenFolderId(null);
    setFolderWordEditing(false);
    setQuery(item.word);
    setWordMemo(item.note ?? "");
    setWordStatusDraft(item.status);
    setSaveWordMessage(null);
    if (item.entry && !hasSentenceStyleCommonScenes(item.entry)) {
      setError(null);
      setCandidates([]);
      setWord(item.entry);
      setWordLookup(null);
      setMissingWordQuery("");
      setQuery(item.entry.word);
      setWordAudioPlaying(false);
      setExampleAudioPlaying(false);
    }
    void searchWord({ definitionPreview: "", headword: item.word, input: item.word, label: item.word, relation: "exact" });
  };

  const updateSavedWordStatus = (folderId: string, wordKey: string, status: WordStatus) => {
    const nextReviewedAt = new Date().toISOString();
    const targetWord = folders
      .find((folder) => folder.id === folderId)
      ?.words.find((item) => normalizeSavedWord(item.word) === wordKey);
    const nextReviewCount = (targetWord?.reviewCount ?? 0) + 1;
    const nextSchedule = scheduleNextReview(status, nextReviewCount, new Date());
    if (userId) {
      void updateRemoteSavedWord({
        dueAt: nextSchedule.dueAt,
        fsrsDifficulty: nextSchedule.fsrsDifficulty,
        fsrsStability: nextSchedule.fsrsStability,
        fsrsState: nextSchedule.fsrsState,
        lastReviewedAt: nextReviewedAt,
        reviewCount: nextReviewCount,
        status,
        userId,
        word: wordKey,
      }).catch((syncError) => {
        setFolderActionMessage(errorMessageFromUnknown(syncError, "単語ステータスを同期できませんでした。", "E-WORD-002"));
      });
    }
    setFolders((current) =>
      current.map((folder) =>
        folder.id === folderId
          ? {
              ...folder,
              words: folder.words.map((item) =>
                normalizeSavedWord(item.word) === wordKey
                  ? {
                      ...item,
                      dueAt: nextSchedule.dueAt,
                      fsrsDifficulty: nextSchedule.fsrsDifficulty,
                      fsrsStability: nextSchedule.fsrsStability,
                      fsrsState: nextSchedule.fsrsState,
                      lastReviewedAt: nextReviewedAt,
                      reviewCount: nextReviewCount,
                      status,
                    }
                  : item,
              ),
            }
          : folder,
      ),
    );
  };

  const updateSelectedWords = async (updates: Partial<Pick<SavedWord, "status">>) => {
    if (!openFolder || !selectedWordKeys.length) {
      return;
    }
    const selectedSet = new Set(selectedWordKeys);
    const bulkSchedule = updates.status ? scheduleNextReview(updates.status, 1, new Date()) : null;
    if (userId && updates.status) {
      try {
        await updateRemoteSavedWords({
          dueAt: bulkSchedule?.dueAt,
          status: updates.status,
          userId,
          words: selectedWordKeys,
        });
      } catch (updateError) {
        setFolderActionMessage(errorMessageFromUnknown(updateError, "単語を更新できませんでした。", "E-WORD-002"));
        return;
      }
    }
    setFolders((current) =>
      current.map((folder) =>
        folder.id === openFolder.id
          ? {
              ...folder,
              count: visibleWords(folder.words).length,
              words: folder.words.map((item) =>
                selectedSet.has(normalizeSavedWord(item.word))
                  ? {
                      ...item,
                      ...updates,
                      dueAt: bulkSchedule?.dueAt ?? item.dueAt,
                      fsrsDifficulty: bulkSchedule?.fsrsDifficulty ?? item.fsrsDifficulty,
                      fsrsStability: bulkSchedule?.fsrsStability ?? item.fsrsStability,
                      fsrsState: bulkSchedule?.fsrsState ?? item.fsrsState,
                      lastReviewedAt: updates.status ? new Date().toISOString() : item.lastReviewedAt,
                    }
                  : item,
              ),
            }
          : folder,
      ),
    );
    setSelectedWordKeys([]);
    setFolderWordEditing(false);
  };

  const deleteSelectedWords = () => {
    if (!openFolder || !selectedWordKeys.length) {
      return;
    }
    Alert.alert("選択した単語を削除しますか？", "この操作は元に戻せません。", [
      { style: "cancel", text: "キャンセル" },
      {
        onPress: async () => {
          const selectedSet = new Set(selectedWordKeys);
          if (userId) {
            try {
              await deleteRemoteSavedWords(userId, selectedWordKeys);
            } catch (deleteError) {
              setFolderActionMessage(errorMessageFromUnknown(deleteError, "単語を削除できませんでした。", "E-WORD-002"));
              return;
            }
          }
          setFolders((current) =>
            current.map((folder) =>
              folder.id === openFolder.id
                ? {
                    ...folder,
                    count: visibleWords(folder.words).filter((item) => !selectedSet.has(normalizeSavedWord(item.word))).length,
                    words: folder.words.filter((item) => !selectedSet.has(normalizeSavedWord(item.word))),
                  }
                : folder,
            ),
          );
          setSelectedWordKeys([]);
          setFolderWordEditing(false);
          setFolderActionMessage("単語を削除しました。");
        },
        style: "destructive",
        text: "削除",
      },
    ]);
  };

  const startReview = (folderId: string, filter: WordFilter, targetKeys?: string[]) => {
    const folder = folders.find((item) => item.id === folderId);
    if (!folder) {
      return;
    }
    const targetSet = targetKeys?.length ? new Set(targetKeys) : null;
    const targetWords = targetSet
      ? visibleWords(folder.words).filter((item) => targetSet.has(normalizeSavedWord(item.word)))
      : filterWords(visibleWords(folder.words), filter);
    const targets = targetWords.map((item) => ({ folderId, wordKey: normalizeSavedWord(item.word) }));
    if (!targets.length) {
      setFolderActionMessage("復習する単語がありません。");
      return;
    }
    setReviewSession({
      completed: false,
      filter,
      folderId,
      index: 0,
      isAnswerVisible: false,
      results: { known: 0, uncertain: 0, unknown: 0 },
      title: filter === "due" ? "今日の復習" : "Flashcard",
      targets,
    });
    setOpenFolderId(null);
    setWordBackFolderId(null);
    setOpeningSavedWord(false);
    setFolderWordEditing(false);
    setSelectedWordKeys([]);
    setWord(null);
    setWordLookup(null);
    setMissingWordQuery("");
    setCandidates([]);
    setError(null);
  };

  const startDueReview = useCallback(() => {
    const targets = folders.flatMap((folder) =>
      visibleWords(folder.words)
        .filter(isWordDueToday)
        .map((item) => ({ folderId: folder.id, wordKey: normalizeSavedWord(item.word) })),
    );
    if (!targets.length) {
      setOpenFolderId(null);
      setWord(null);
      setWordLookup(null);
      setMissingWordQuery("");
      setCandidates([]);
      setFolderActionMessage("今日の復習はありません。");
      return;
    }
    setReviewSession({
      completed: false,
      filter: "due",
      index: 0,
      isAnswerVisible: false,
      results: { known: 0, uncertain: 0, unknown: 0 },
      title: "今日の復習",
      targets,
    });
    setOpenFolderId(null);
    setWordBackFolderId(null);
    setOpeningSavedWord(false);
    setFolderWordEditing(false);
    setSelectedWordKeys([]);
    setWord(null);
    setWordLookup(null);
    setMissingWordQuery("");
    setCandidates([]);
    setError(null);
  }, [folders]);

  useEffect(() => {
    if (!dueReviewRequest || dueReviewRequest.id === dueReviewRequestIdRef.current || !foldersLoaded) {
      return;
    }
    dueReviewRequestIdRef.current = dueReviewRequest.id;
    startDueReview();
  }, [dueReviewRequest, foldersLoaded, startDueReview]);

  const rateReviewWord = (status: WordStatus) => {
    if (!reviewSession || !currentReviewWord) {
      return;
    }
    if (!currentReviewTarget) {
      return;
    }
    updateSavedWordStatus(currentReviewTarget.folderId, normalizeSavedWord(currentReviewWord.word), status);
    setReviewSession((current) => {
      if (!current) {
        return current;
      }
      const nextResults = { ...current.results, [status]: current.results[status] + 1 };
      const nextIndex = current.index + 1;
      return {
        ...current,
        completed: nextIndex >= current.targets.length,
        index: nextIndex >= current.targets.length ? current.index : nextIndex,
        isAnswerVisible: false,
        results: nextResults,
      };
    });
  };

  const restartReview = () => {
    if (!reviewSession) {
      return;
    }
    setReviewSession({
      ...reviewSession,
      completed: false,
      index: 0,
      isAnswerVisible: false,
      results: { known: 0, uncertain: 0, unknown: 0 },
    });
  };

  const returnToReviewFolder = () => {
    if (!reviewSession) {
      return;
    }
    setOpenFolderId(reviewSession.folderId ?? null);
    setReviewSession(null);
  };

  const startSelectedReview = () => {
    if (!openFolder) {
      return;
    }
    if (!folderWordEditing) {
      setFolderWordEditing(true);
      return;
    }
    if (!selectedWordKeys.length) {
      return;
    }
    startReview(openFolder.id, folderFilter, selectedWordKeys);
  };

  const goBack = () => {
    setError(null);
    setOpeningSavedWord(false);
    if (word) {
      setWord(null);
      setWordLookup(null);
      setMissingWordQuery("");
      setCandidates([]);
      setSaveWordMessage(null);
      setWordMemo("");
      if (reviewSession) {
        return;
      }
      if (externalLookupIdRef.current && onExternalBack) {
        externalLookupIdRef.current = null;
        onExternalBack();
        return;
      }
      if (wordBackFolderId) {
        setOpenFolderId(wordBackFolderId);
        setWordBackFolderId(null);
      }
      return;
    }
    if (candidates.length) {
      setCandidates([]);
      if (externalLookupIdRef.current && onExternalBack) {
        externalLookupIdRef.current = null;
        onExternalBack();
      }
      return;
    }
    if (missingWordQuery) {
      setMissingWordQuery("");
      return;
    }
    if (openFolder) {
      setOpenFolderId(null);
      setFolderWordEditing(false);
      setSelectedWordKeys([]);
      return;
    }
    if (reviewSession) {
      setReviewSession(null);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.titleRow}>
        {isSearchTop ? (
          <>
            <Text style={styles.title}>Search</Text>
            <Pressable accessibilityLabel="設定を開く" accessibilityRole="button" onPress={onOpenSettings} style={styles.settingsButton}>
              <SettingsIcon />
            </Pressable>
          </>
        ) : canShowBack ? (
          <>
            <Pressable accessibilityLabel="前の画面へ戻る" accessibilityRole="button" onPress={goBack} style={styles.headerBackButton}>
              <Image resizeMode="contain" source={backIcon} style={styles.headerBackIcon} />
            </Pressable>
            {openFolder ? <Text numberOfLines={1} style={styles.headerTitle}>{openFolder.name}</Text> : null}
            {openFolder ? <View style={styles.headerBackSpacer} /> : null}
          </>
        ) : null}
      </View>
      <AppScrollView>
      {isSearchTop ? (
        <View style={styles.searchBox}>
          <Text style={styles.searchIcon}>⌕</Text>
          <TextInput
            placeholder="単語を検索"
            placeholderTextColor={colors.mutedSoft}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={handleQueryChange}
            onSubmitEditing={() => {
              void searchWord();
            }}
            style={styles.searchInput}
            value={query}
          />
          {query.trim() ? (
            <Pressable
              accessibilityLabel="検索語をクリア"
              accessibilityRole="button"
              onPress={() => handleQueryChange("")}
              style={styles.clearSearchButton}
            >
              <Text style={styles.clearSearchText}>×</Text>
            </Pressable>
          ) : null}
          <Pressable
            disabled={loading}
            onPress={() => {
              void searchWord();
            }}
            style={[styles.searchButton, loading ? styles.disabledButton : null]}
          >
            <Text style={styles.searchButtonText}>{loading ? "検索中" : "検索"}</Text>
          </Pressable>
        </View>
      ) : null}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {missingWordQuery ? (
        <View style={styles.missingWordCard}>
          <Text style={styles.missingWordEyebrow}>未登録単語</Text>
          <Text style={styles.missingWordTitle}>すみません、まだ登録されていない単語です。</Text>
          <Text style={styles.missingWordText}>
            「{missingWordQuery}」は追加候補として記録しました。追加できるように後日アップデートします。
          </Text>
        </View>
      ) : null}

      {reviewSession && !word ? (
        <View style={styles.reviewPanel}>
          {reviewSession.completed ? (
            <View>
              <Text style={styles.reviewEyebrow}>復習完了</Text>
              <Text style={styles.reviewCompleteTitle}>{reviewSession.targets.length}語を復習しました</Text>
              <View style={styles.reviewSummaryGrid}>
                <ReviewSummary label="○" value={reviewSession.results.known} />
                <ReviewSummary label="△" value={reviewSession.results.uncertain} />
                <ReviewSummary label="×" value={reviewSession.results.unknown} />
              </View>
              <View style={styles.reviewCompleteActions}>
                <Pressable accessibilityRole="button" onPress={restartReview} style={styles.secondaryActionButton}>
                  <Text style={styles.secondaryActionText}>もう一度復習</Text>
                </Pressable>
                {reviewSession.folderId ? (
                  <Pressable accessibilityRole="button" onPress={returnToReviewFolder} style={styles.primaryActionButton}>
                    <Text style={styles.primaryActionText}>フォルダーに戻る</Text>
                  </Pressable>
                ) : (
                  <Pressable accessibilityRole="button" onPress={() => setReviewSession(null)} style={styles.primaryActionButton}>
                    <Text style={styles.primaryActionText}>検索トップへ戻る</Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : currentReviewWord ? (
            <View>
              <View style={styles.reviewProgressRow}>
                <Text style={styles.reviewEyebrow}>{reviewSession.title}</Text>
                <Text style={styles.reviewProgressText}>
                  {reviewSession.index + 1} / {reviewSession.targets.length}
                </Text>
              </View>
              <View style={styles.flashcard}>
                <Text style={styles.flashcardWord}>{currentReviewWord.word}</Text>
                {reviewSession.isAnswerVisible ? (
                  <Text style={styles.flashcardAnswer}>{simpleJapaneseForWord(currentReviewWord)}</Text>
                ) : (
                  <Text style={styles.flashcardHint}>英単語を見て意味を思い出してください。</Text>
                )}
              </View>
              {reviewSession.isAnswerVisible ? (
                <View>
                  <View style={styles.reviewRatingRow}>
                    <Pressable accessibilityRole="button" onPress={() => rateReviewWord("known")} style={styles.knownButton}>
                      <Text style={styles.ratingButtonText}>○ 覚えた</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => rateReviewWord("uncertain")} style={styles.uncertainButton}>
                      <Text style={styles.ratingButtonText}>△ あいまい</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => rateReviewWord("unknown")} style={styles.unknownButton}>
                      <Text style={styles.ratingButtonText}>× 覚えていない</Text>
                    </Pressable>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => openSavedWord(currentReviewWord)} style={styles.detailLinkButton}>
                    <Text style={styles.detailLinkText}>詳しく見る</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setReviewSession((current) => (current ? { ...current, isAnswerVisible: true } : current))}
                  style={styles.primaryActionButton}
                >
                  <Text style={styles.primaryActionText}>答えを見る</Text>
                </Pressable>
              )}
            </View>
          ) : null}
        </View>
      ) : openFolder ? (
        <View style={styles.folderDetail}>
          <View style={styles.folderFilterRow}>
            <View style={styles.filterTabs}>
              {wordFilterTabs(openFolderFilterCounts).map((tab) => {
                const isActive = folderFilter === tab.id;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    key={tab.id}
                    onPress={() => {
                      setFolderFilter(tab.id);
                      setSelectedWordKeys([]);
                    }}
                    style={[styles.filterTab, isActive ? filterTabActiveStyle(tab.id) : null]}
                  >
                    <Text style={[styles.filterTabText, isActive ? filterTabTextActiveStyle(tab.id) : null]}>
                      {tab.label} {tab.count}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: folderWordEditing }}
              onPress={() => {
                setFolderWordEditing((value) => !value);
                setSelectedWordKeys([]);
              }}
              style={[styles.folderEditButton, folderWordEditing ? styles.folderEditButtonActive : null]}
            >
              <Text style={styles.folderModeText}>選択</Text>
            </Pressable>
          </View>
          {folderActionMessage ? <Text style={styles.folderActionMessage}>{folderActionMessage}</Text> : null}

          {folderWordEditing ? (
            <View style={styles.bulkActionPanel}>
              <Text style={styles.bulkActionTitle}>{selectedWordKeys.length}語を選択中</Text>
              <View style={styles.bulkActionGrid}>
                <BulkAction label="○ に変更" onPress={() => updateSelectedWords({ status: "known" })} />
                <BulkAction label="△ に変更" onPress={() => updateSelectedWords({ status: "uncertain" })} />
                <BulkAction label="× に変更" onPress={() => updateSelectedWords({ status: "unknown" })} />
                <BulkAction destructive label="削除" onPress={deleteSelectedWords} />
              </View>
            </View>
          ) : null}

          {filteredFolderWords.length ? (
            <View style={styles.savedWordList}>
              {filteredFolderWords.map((item) => (
                <SavedWordRow
                  editing={folderWordEditing}
                  item={item}
                  key={`${item.word}-${item.savedAt}`}
                  onOpen={openSavedWord}
                  onToggleSelect={(wordKey) =>
                    setSelectedWordKeys((current) =>
                      current.includes(wordKey) ? current.filter((key) => key !== wordKey) : [...current, wordKey],
                    )
                  }
                  selected={selectedWordKeys.includes(normalizeSavedWord(item.word))}
                />
              ))}
            </View>
          ) : openFolderActiveWords.length === 0 ? (
            <View style={styles.emptyFolderBox}>
              <Text style={styles.emptyFolderTitle}>まだ単語が保存されていません。</Text>
              <Text style={styles.emptyFolderText}>検索結果から単語を保存すると、このフォルダに追加されます。</Text>
            </View>
          ) : null}
          <View style={styles.fixedActionSpacer} />
        </View>
      ) : candidates.length ? (
        <SectionCard eyebrow="Candidates" title="候補を選択">
          <View style={styles.candidateList}>
            {candidates.map((candidate) => (
              <Pressable
                key={`${candidate.headword}-${candidate.relation}`}
                onPress={() => {
                  void searchWord(candidate);
                }}
                style={styles.candidateButton}
              >
                <Text style={styles.candidateTitle}>{candidate.label}</Text>
                <Text style={styles.candidateDescription}>
                  {candidate.definitionPreview || "意味を表示します"}
                </Text>
              </Pressable>
            ))}
          </View>
        </SectionCard>
      ) : null}

      {word ? (
        <View style={styles.wordResult}>
          {reviewSession ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setWord(null);
                setWordLookup(null);
                setCandidates([]);
                setError(null);
              }}
              style={styles.returnReviewButton}
            >
              <Text style={styles.returnReviewText}>復習中のカードに戻る</Text>
            </Pressable>
          ) : null}
          <View style={styles.wordHero}>
            <View style={styles.wordHeroText}>
              <Text style={styles.wordTitle}>{word.word}</Text>
              <Text style={styles.stress}>{formatIpa(word.stress)}</Text>
              <Text style={styles.phonetic}>{word.phonetic_jp}</Text>
            </View>
            <Pressable
              accessibilityLabel={`${word.word}を再生`}
              accessibilityRole="button"
              onPress={() => setWordAudioPlaying((value) => !value)}
              style={styles.audioButton}
            >
              <Text style={styles.audioIcon}>{wordAudioPlaying ? "Ⅱ" : "▷"}</Text>
            </Pressable>
          </View>
          {wordLookup ? (
            <View style={styles.lookupNotice}>
              <Text style={styles.lookupNoticeText}>{formatLookupNotice(wordLookup)}</Text>
            </View>
          ) : null}

          <View style={styles.wordSection}>
            <Text style={styles.wordSectionTitle}>意味</Text>
            <View style={styles.definitionList}>
              {word.definitions.map((definition, index) => (
                <View key={`${definition.part_of_speech}-${index}`} style={styles.definitionItem}>
                  <View style={styles.definitionHeader}>
                    <View style={styles.definitionNumber}>
                      <Text style={styles.definitionNumberText}>{index + 1}</Text>
                    </View>
                    <Text style={styles.partOfSpeech}>{definition.part_of_speech}</Text>
                  </View>
                  <Text style={styles.definitionJp}>{shortDefinitionJp(definition.definition_jp)}</Text>
                  {definition.common_scenes?.length ? (
                    <View style={styles.definitionScenesBlock}>
                      <Text style={styles.definitionScenesLabel}>よく使う場面:</Text>
                      <View style={styles.definitionSceneTags}>
                        {definition.common_scenes.map((scene) => (
                          <View key={scene} style={styles.definitionSceneTag}>
                            <Text style={styles.definitionSceneTagText}>{scene}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </View>

          <View style={styles.wordSection}>
            <Text style={styles.wordSectionTitle}>例文</Text>
            <View style={styles.exampleContextRow}>
              {(["casual", "business"] as const).map((context) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: wordExampleContext === context }}
                  key={context}
                  onPress={() => setWordExampleContextOverride(context)}
                  style={[
                    styles.exampleContextButton,
                    wordExampleContext === context ? styles.exampleContextButtonActive : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.exampleContextText,
                      wordExampleContext === context ? styles.exampleContextTextActive : null,
                    ]}
                  >
                    {wordExampleContextLabel(context)}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.exampleList}>
              {word.definitions.map((definition, index) => {
                const definitionExample = selectDefinitionExample(definition, wordExampleContext);
                if (!definitionExample) {
                  return null;
                }

                return (
                  <View key={`${definition.part_of_speech}-example-${index}`} style={styles.definitionExampleBox}>
                    <View style={styles.exampleNumber}>
                      <Text style={styles.exampleNumberText}>{index + 1}</Text>
                    </View>
                    <HighlightedSentence
                      onLongPressWord={setInlineLookupWord}
                      sentence={definitionExample.example.sentence_en}
                      word={word.word}
                    />
                    <Text style={styles.exampleJp}>{definitionExample.example.sentence_jp}</Text>
                    <View style={styles.exampleActions}>
                      <Pressable
                        accessibilityLabel="例文を再生"
                        accessibilityRole="button"
                        onPress={() => setExampleAudioPlaying(true)}
                      >
                        <Text style={styles.exampleActionIcon}>▷</Text>
                      </Pressable>
                      <Pressable
                        accessibilityLabel="例文を一時停止"
                        accessibilityRole="button"
                        onPress={() => setExampleAudioPlaying(false)}
                      >
                        <Text style={exampleAudioPlaying ? styles.exampleActionIcon : styles.exampleActionIconMuted}>
                          Ⅱ
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {wordUsage && hasWordUsage(wordUsage, word.usage_notes) ? (
            <View style={styles.wordSection}>
              <Text style={styles.wordSectionTitle}>用法</Text>
              <View style={styles.usageBox}>
                {wordUsage.core ? (
                  <View style={styles.usageBlock}>
                    <Text style={styles.usageLabel}>基本</Text>
                    <Text style={styles.usageNotes}>{wordUsage.core}</Text>
                  </View>
                ) : null}
                {wordUsage.patterns.length ? (
                  <View style={styles.usageBlock}>
                    <Text style={styles.usageLabel}>よく使う形</Text>
                    {wordUsage.patterns.map((pattern) => (
                      <View key={`${pattern.phrase}-${pattern.meaning}`} style={styles.usagePatternRow}>
                        <Text style={styles.usagePatternPhrase}>{pattern.phrase}</Text>
                        <Text style={styles.usagePatternMeaning}>{pattern.meaning}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {wordUsage.nuance ? (
                  <View style={styles.usageBlock}>
                    <Text style={styles.usageLabel}>ニュアンス</Text>
                    <Text style={styles.usageNotes}>{wordUsage.nuance}</Text>
                  </View>
                ) : null}
                {wordUsage.common_mistake ? (
                  <View style={styles.usageBlock}>
                    <Text style={styles.usageLabel}>注意</Text>
                    <Text style={styles.usageNotes}>{wordUsage.common_mistake}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}
          {word.synonyms.length ? (
            <View style={styles.wordSection}>
              <Text style={styles.wordSectionTitle}>類義語</Text>
              <View style={styles.synonymBox}>
                {word.synonyms.map((synonym) => (
                  <Pressable
                    key={synonym}
                    onPress={() => {
                      setQuery(synonym);
                      void searchWord({ definitionPreview: "", headword: synonym, input: synonym, label: synonym, relation: "exact" });
                    }}
                    style={styles.synonymButton}
                  >
                    <Text style={styles.synonymText}>{synonym}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          <View style={styles.wordSection}>
            <Text style={styles.wordSectionTitle}>単語メモ</Text>
            <TextInput
              accessibilityLabel="単語メモ入力"
              multiline
              onChangeText={(value) => {
                setWordMemo(value);
                setSaveWordMessage(null);
              }}
              placeholder="発音で気をつけること、例文で覚えたいポイントなどをメモ"
              placeholderTextColor={colors.mutedSoft}
              style={styles.memoInput}
              textAlignVertical="top"
              value={wordMemo}
            />
            {isWordSaved ? (
              <View style={styles.statusSelectorBlock}>
                <Text style={styles.wordSectionTitle}>定着度</Text>
                <View style={styles.statusSelectorRow}>
                  <Pressable
                    accessibilityLabel="覚えたに変更"
                    accessibilityRole="button"
                    accessibilityState={{ selected: wordStatusDraft === "known" }}
                    onPress={() => {
                      setWordStatusDraft("known");
                      setSaveWordMessage(null);
                    }}
                    style={[
                      styles.statusOption,
                      wordStatusDraft === "known" ? styles.statusOptionKnownActive : styles.statusOptionInactive,
                    ]}
                  >
                    <Text style={[styles.statusOptionText, wordStatusDraft === "known" ? styles.statusOptionTextActive : null]}>○</Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel="あいまいに変更"
                    accessibilityRole="button"
                    accessibilityState={{ selected: wordStatusDraft === "uncertain" }}
                    onPress={() => {
                      setWordStatusDraft("uncertain");
                      setSaveWordMessage(null);
                    }}
                    style={[
                      styles.statusOption,
                      wordStatusDraft === "uncertain" ? styles.statusOptionUncertainActive : styles.statusOptionInactive,
                    ]}
                  >
                    <Text style={[styles.statusOptionText, wordStatusDraft === "uncertain" ? styles.statusOptionTextActive : null]}>△</Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel="覚えていないに変更"
                    accessibilityRole="button"
                    accessibilityState={{ selected: wordStatusDraft === "unknown" }}
                    onPress={() => {
                      setWordStatusDraft("unknown");
                      setSaveWordMessage(null);
                    }}
                    style={[
                      styles.statusOption,
                      wordStatusDraft === "unknown" ? styles.statusOptionUnknownActive : styles.statusOptionInactive,
                    ]}
                  >
                    <Text style={[styles.statusOptionText, wordStatusDraft === "unknown" ? styles.statusOptionTextActive : null]}>×</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (isWordSaved) {
                  updateCurrentSavedWordMemo();
                  return;
                }
                setSaveWordMessage(null);
                setPendingSaveFolderId(null);
                setSaveSheetVisible(true);
              }}
              style={[styles.saveWordButton, isWordSaved ? styles.saveWordButtonSaved : null]}
            >
              {isWordSaved ? null : <Text style={styles.saveWordIcon}>▱</Text>}
              <Text style={styles.saveWordButtonText}>{isWordSaved ? "更新" : "単語を保存"}</Text>
            </Pressable>
            {isWordSaved ? (
              <Pressable accessibilityRole="button" onPress={removeCurrentSavedWord} style={styles.removeSavedWordButton}>
                <Text style={styles.removeSavedWordText}>保存を解除</Text>
              </Pressable>
            ) : null}
            {saveWordMessage ? <Text style={styles.saveWordMessage}>{saveWordMessage}</Text> : null}
          </View>
        </View>
      ) : null}

      {isSearchTop ? (
        <View style={styles.folderPanel}>
          <View style={styles.folderPanelHeader}>
            <Text style={styles.folderPanelTitle}>単語フォルダ</Text>
            <Pressable
              accessibilityLabel="単語フォルダを編集"
              accessibilityRole="button"
              accessibilityState={{ selected: folderEditing }}
              onPress={() => {
                setFolderActionMessage(null);
                setFolderEditing((value) => !value);
              }}
              style={[styles.folderEditButton, folderEditing ? styles.folderEditButtonActive : null]}
            >
              <Image
                resizeMode="contain"
                source={editFolderIcon}
                style={[styles.folderEditIcon, folderEditing ? styles.folderEditIconActive : null]}
              />
            </Pressable>
          </View>
          <View style={styles.folderList}>
            {folders.map((folder) => (
              <FolderRow
                editing={folderEditing}
                folder={folder}
                key={folder.id}
                onDelete={confirmDeleteFolder}
                onMove={moveFolder}
                onOpen={openFolderDetail}
              />
            ))}
          </View>
          {folderActionMessage ? <Text style={styles.folderActionMessage}>{folderActionMessage}</Text> : null}
        </View>
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => {
          setPendingSaveFolderId(null);
          setSaveSheetVisible(false);
        }}
        transparent
        visible={saveSheetVisible}
      >
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setPendingSaveFolderId(null);
            setSaveSheetVisible(false);
          }}
          style={styles.modalBackdrop}
        >
          <Pressable style={styles.saveSheet}>
            <Text style={styles.saveSheetEyebrow}>保存先</Text>
            <Text style={styles.saveSheetTitle}>{word?.word} を保存</Text>
            {pendingSaveFolderId ? (
              <View>
                <Text style={styles.saveSheetLead}>定着度を選択してください。</Text>
                <View style={styles.saveStatusList}>
                  <Pressable accessibilityRole="button" onPress={() => saveWordToFolder(pendingSaveFolderId, "known")} style={styles.knownButton}>
                    <Text style={styles.ratingButtonText}>○ 覚えた</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => saveWordToFolder(pendingSaveFolderId, "uncertain")} style={styles.uncertainButton}>
                    <Text style={styles.ratingButtonText}>△ あいまい</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => saveWordToFolder(pendingSaveFolderId, "unknown")} style={styles.unknownButton}>
                    <Text style={styles.ratingButtonText}>× 覚えていない</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View>
                <Text style={styles.saveSheetLead}>
                  {purposeLabel(selectedPurpose)}の例文設定で保存します。
                </Text>
                <View style={styles.saveFolderList}>
                  {folders.map((folder) => (
                    <Pressable
                      accessibilityRole="button"
                      key={folder.id}
                      onPress={() => setPendingSaveFolderId(folder.id)}
                      style={styles.saveFolderRow}
                    >
                      <Text style={styles.saveFolderName}>{truncateFolderName(folder.name)}</Text>
                      <Text style={styles.saveFolderCount}>{visibleWords(folder.words).length}</Text>
                    </Pressable>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setPendingSaveFolderId(null);
                      setSaveSheetVisible(false);
                      setCreateFolderVisible(true);
                    }}
                    style={styles.createFolderRow}
                  >
                    <Text style={styles.createFolderPlus}>＋</Text>
                    <Text style={styles.createFolderText}>新規フォルダを作成</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal animationType="fade" onRequestClose={() => setCreateFolderVisible(false)} transparent visible={createFolderVisible}>
        <Pressable accessibilityRole="button" onPress={() => setCreateFolderVisible(false)} style={styles.modalBackdrop}>
          <Pressable style={styles.folderEditSheet}>
            <View style={styles.folderEditSheetHeader}>
              <Text style={styles.saveSheetEyebrow}>新規フォルダ</Text>
              <Pressable accessibilityLabel="新規フォルダ作成を閉じる" accessibilityRole="button" onPress={() => setCreateFolderVisible(false)} style={styles.sheetCloseButton}>
                <Text style={styles.sheetCloseText}>×</Text>
              </Pressable>
            </View>
            <Text style={styles.saveSheetTitle}>フォルダを作成</Text>
            <TextInput
              autoFocus
              onChangeText={(value) => {
                setNewFolderName(value);
                setFolderActionMessage(null);
              }}
              placeholder="フォルダ名"
              placeholderTextColor={colors.mutedSoft}
              style={styles.folderNameInput}
              value={newFolderName}
            />
            <Pressable accessibilityRole="button" onPress={createFolder} style={styles.saveWordButton}>
              <Text style={styles.saveWordButtonText}>作成する</Text>
            </Pressable>
            {folderActionMessage ? <Text style={styles.folderActionMessage}>{folderActionMessage}</Text> : null}
          </Pressable>
        </Pressable>
      </Modal>
      </AppScrollView>
      {openFolder ? (
        <View style={styles.fixedReviewActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => startReview(openFolder.id, "due")}
            style={[styles.fixedReviewButton, openFolderFilterCounts.due ? null : styles.disabledButton]}
            disabled={!openFolderFilterCounts.due}
          >
            <Text style={styles.fixedReviewButtonText}>今日の復習</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={folderWordEditing ? startSelectedReview : () => startReview(openFolder.id, folderFilter)}
            style={[
              styles.fixedReviewButton,
              styles.fixedReviewButtonSecondary,
              folderWordEditing
                ? selectedWordKeys.length ? null : styles.disabledButton
                : filteredFolderWords.length ? null : styles.disabledButton,
            ]}
            disabled={folderWordEditing ? !selectedWordKeys.length : !filteredFolderWords.length}
          >
            <Text style={styles.fixedReviewButtonText}>{folderWordEditing ? "選択して復習" : "まとめて復習"}</Text>
          </Pressable>
        </View>
      ) : null}
      <WordMeaningModal
        onClose={() => setInlineLookupWord(null)}
        onOpenDetail={(wordToOpen) => {
          const normalizedWord = normalizeLookupWord(wordToOpen);
          if (!normalizedWord) {
            return;
          }
          setInlineLookupWord(null);
          setQuery(normalizedWord);
          void searchWordText(normalizedWord, {
            definitionPreview: "",
            headword: normalizedWord,
            input: normalizedWord,
            label: normalizedWord,
            relation: "exact",
          });
        }}
        word={inlineLookupWord}
      />
    </View>
  );
}

function formatIpa(value: string) {
  if (!value) {
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.startsWith("/") && trimmed.endsWith("/")) {
    return trimmed;
  }
  return `/${trimmed}/`;
}

function formatLookupNotice(lookup: WordLookupInfo) {
  if (!lookup.input || !lookup.headword || lookup.input === lookup.headword) {
    return `${lookup.label} の検索結果を表示しています。`;
  }
  return `「${lookup.input}」は ${lookup.label} です。${lookup.headword} の検索結果を表示しています。`;
}

function normalizeSavedWord(value: string) {
  return value.trim().toLocaleLowerCase("en-US");
}

function hasLocalSavedWords(folders: LocalWordFolder[]) {
  return folders.some((folder) => folder.words.length > 0);
}

async function migrateLocalFoldersToRemote(
  userId: string,
  folders: LocalWordFolder[],
  existingRemoteFolders: LocalWordFolder[],
) {
  const remoteFolders: LocalWordFolder[] = [...existingRemoteFolders];

  for (const [index, folder] of folders.entries()) {
    if (remoteFolders.some((item) => item.name === folder.name)) {
      continue;
    }
    const remoteFolder = await createRemoteWordFolder(userId, folder.name, index);
    remoteFolders.push(remoteFolder);
  }

  for (const folder of folders) {
    const remoteFolder = remoteFolders.find((item) => item.name === folder.name);
    if (!remoteFolder) {
      continue;
    }
    for (const item of folder.words) {
      await saveRemoteWord({
        folderId: remoteFolder.id,
        level: item.level,
        note: item.note ?? "",
        purpose: item.purpose,
        reviewCount: item.reviewCount ?? 0,
        savedAt: item.savedAt,
        status: item.status,
        userId,
        word: normalizeSavedWord(item.word) || item.word,
      });
    }
  }
}

function normalizeStoredFolders(value: unknown[]): LocalWordFolder[] {
  const folders: LocalWordFolder[] = [];

  value.forEach((folder) => {
    if (!folder || typeof folder !== "object") {
      return;
    }
    const rawFolder = folder as Partial<LocalWordFolder>;
    const words: SavedWord[] = [];
    if (Array.isArray(rawFolder.words)) {
      rawFolder.words.forEach((entry) => {
        if (!entry || typeof entry !== "object") {
          return;
        }
        const rawEntry = entry as Partial<SavedWord>;
        const savedWord = String(rawEntry.word ?? "");
        if (!savedWord) {
          return;
        }
        words.push({
          dueAt: typeof rawEntry.dueAt === "string" ? rawEntry.dueAt : undefined,
          entry: normalizeStoredWordEntry(rawEntry.entry),
          fsrsDifficulty: typeof rawEntry.fsrsDifficulty === "number" ? rawEntry.fsrsDifficulty : undefined,
          fsrsStability: typeof rawEntry.fsrsStability === "number" ? rawEntry.fsrsStability : undefined,
          fsrsState: normalizeFsrsState(rawEntry.fsrsState),
          lastReviewedAt: typeof rawEntry.lastReviewedAt === "string" ? rawEntry.lastReviewedAt : undefined,
          level: normalizeLevel(rawEntry.level),
          note: typeof rawEntry.note === "string" ? rawEntry.note : "",
          purpose: normalizePurpose(rawEntry.purpose),
          reviewCount: typeof rawEntry.reviewCount === "number" ? rawEntry.reviewCount : 0,
          savedAt: typeof rawEntry.savedAt === "string" ? rawEntry.savedAt : new Date().toISOString(),
          simpleJapanese: typeof rawEntry.simpleJapanese === "string" ? rawEntry.simpleJapanese : "",
          status: normalizeReviewStatus(rawEntry.status),
          word: savedWord,
        });
      });
    }
    const normalizedFolder: LocalWordFolder = {
        count: visibleWords(words).length,
        id: String(rawFolder.id || `folder-${Date.now()}`),
        name: String(rawFolder.name || "単語フォルダ"),
        words,
    };
    if (normalizedFolder.id && normalizedFolder.name) {
      folders.push(normalizedFolder);
    }
  });

  return folders.length ? folders : initialWordFolders;
}

function normalizeLevel(value: unknown): UserProfile["englishLevel"] {
  return value === "beginner" || value === "advanced" || value === "intermediate" ? value : "intermediate";
}

function normalizePurpose(value: unknown): UserProfile["learningPurpose"] {
  return value === "casual" ? "casual" : "business";
}

function wordExampleContextFromPurpose(value: UserProfile["learningPurpose"] | null | undefined): WordExampleContext {
  return value === "casual" ? "casual" : "business";
}

function wordExampleContextLabel(context: WordExampleContext) {
  return context === "casual" ? "カジュアル" : "ビジネス";
}

function shortDefinitionJp(value: string) {
  return value
    .replace(/であること$/u, "")
    .replace(/であるさま$/u, "")
    .replace(/すること$/u, "する")
    .replace(/のこと$/u, "")
    .replace(/こと$/u, "")
    .replace(/さま$/u, "");
}

function selectDefinitionExample(
  definition: WordEntry["definitions"][number],
  context: WordExampleContext,
) {
  const examples = definition.examples ?? {};
  const fallbackContext: WordExampleContext = context === "casual" ? "business" : "casual";
  const example = examples[context] ?? examples[fallbackContext];

  if (!example?.sentence_en || !example.sentence_jp) {
    return null;
  }

  return {
    context: examples[context] ? context : fallbackContext,
    example,
    isFallback: !examples[context],
  };
}

function normalizeReviewStatus(value: unknown): SavedWord["status"] {
  if (value === "known" || value === "uncertain" || value === "unknown") {
    return value;
  }
  if (value === "good") {
    return "known";
  }
  if (value === "fair") {
    return "uncertain";
  }
  if (value === "bad") {
    return "unknown";
  }
  return "uncertain";
}

function normalizeFsrsState(value: unknown): SavedWord["fsrsState"] {
  return value === "new" || value === "learning" || value === "review" || value === "relearning"
    ? value
    : undefined;
}

function normalizeStoredWordEntry(value: unknown) {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const entry = value as Partial<WordEntry>;
  if (typeof entry.word !== "string" || !Array.isArray(entry.definitions)) {
    return undefined;
  }
  return {
    definitions: entry.definitions,
    examples: entry.examples ?? {},
    phonetic_jp: typeof entry.phonetic_jp === "string" ? entry.phonetic_jp : "",
    stress: typeof entry.stress === "string" ? entry.stress : "",
    synonyms: Array.isArray(entry.synonyms) ? entry.synonyms.filter((item): item is string => typeof item === "string") : [],
    usage: normalizeWordUsage(entry.usage, entry.usage_notes),
    usage_notes: typeof entry.usage_notes === "string" ? entry.usage_notes : "",
    word: entry.word,
  } as WordEntry;
}

function hasSentenceStyleCommonScenes(entry: WordEntry) {
  return entry.definitions.some((definition) =>
    (definition.common_scenes ?? []).some((scene) => scene.length > 14 || /とき|場合|説明/.test(scene)),
  );
}

function normalizeWordUsage(value: unknown, fallback: unknown): WordEntry["usage"] {
  const usage = value && typeof value === "object" ? (value as Partial<WordEntry["usage"]>) : {};
  return {
    core: typeof usage.core === "string" ? usage.core : typeof fallback === "string" ? fallback : "",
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

function hasWordUsage(usage: WordEntry["usage"], fallback = "") {
  return Boolean(
    usage.core ||
      usage.patterns.length ||
      usage.nuance ||
      usage.common_mistake ||
      fallback,
  );
}

function truncateFolderName(value: string) {
  return value.length > 12 ? `${value.slice(0, 12)}...` : value;
}

function visibleWords(words: SavedWord[]) {
  return words;
}

function filterWords(words: SavedWord[], filter: WordFilter) {
  if (filter === "all") {
    return words;
  }
  if (filter === "due") {
    return words.filter(isWordDueToday);
  }
  return words.filter((item) => item.status === filter);
}

function countWordsByStatus(words: SavedWord[]) {
  return words.reduce(
    (counts, item) => {
      counts.all += 1;
      if (isWordDueToday(item)) counts.due += 1;
      counts[item.status] += 1;
      return counts;
    },
    { all: 0, due: 0, known: 0, uncertain: 0, unknown: 0 } as Record<WordFilter, number>,
  );
}

function wordFilterTabs(counts: Record<WordFilter, number>) {
  return [
    { count: counts.due, id: "due" as const, label: "今日" },
    { count: counts.all, id: "all" as const, label: "すべて" },
    { count: counts.known, id: "known" as const, label: "○" },
    { count: counts.uncertain, id: "uncertain" as const, label: "△" },
    { count: counts.unknown, id: "unknown" as const, label: "×" },
  ];
}

function statusLabel(status: WordStatus) {
  switch (status) {
    case "known":
      return "○";
    case "uncertain":
      return "△";
    case "unknown":
      return "×";
    default:
      return "△";
  }
}

function statusBadgeStyle(status: WordStatus) {
  switch (status) {
    case "known":
      return styles.wordStatusBadgeKnown;
    case "unknown":
      return styles.wordStatusBadgeUnknown;
    case "uncertain":
    default:
      return styles.wordStatusBadgeUncertain;
  }
}

function filterTabActiveStyle(filter: WordFilter) {
  switch (filter) {
    case "due":
      return styles.filterTabDueActive;
    case "known":
      return styles.filterTabKnownActive;
    case "uncertain":
      return styles.filterTabUncertainActive;
    case "unknown":
      return styles.filterTabUnknownActive;
    case "all":
    default:
      return styles.filterTabActive;
  }
}

function filterTabTextActiveStyle(filter: WordFilter) {
  return filter === "all" || filter === "due" ? styles.filterTabTextAllActive : styles.filterTabTextActive;
}

function isWordDueToday(item: SavedWord) {
  if (!item.dueAt) {
    return true;
  }
  const dueDate = new Date(item.dueAt);
  if (Number.isNaN(dueDate.getTime())) {
    return true;
  }
  return dueDate.getTime() <= Date.now();
}

function initialDueAtForStatus(status: WordStatus, baseDate: Date) {
  if (status === "known") return addDays(baseDate, 3).toISOString();
  if (status === "uncertain") return addDays(baseDate, 1).toISOString();
  return baseDate.toISOString();
}

function initialDifficultyForStatus(status: WordStatus) {
  if (status === "known") return 4;
  if (status === "uncertain") return 6;
  return 8;
}

function initialStabilityForStatus(status: WordStatus) {
  if (status === "known") return 3;
  if (status === "uncertain") return 1;
  return 0.5;
}

function scheduleNextReview(status: WordStatus, reviewCount: number, baseDate: Date) {
  const intervalDays = nextReviewIntervalDays(status, reviewCount);
  return {
    dueAt: addDays(baseDate, intervalDays).toISOString(),
    fsrsDifficulty: Math.max(1, Math.min(10, initialDifficultyForStatus(status) - Math.min(reviewCount, 4) * 0.35)),
    fsrsStability: Math.max(0.5, intervalDays),
    fsrsState: status === "unknown" ? "relearning" as const : "review" as const,
  };
}

function nextReviewIntervalDays(status: WordStatus, reviewCount: number) {
  if (status === "unknown") return 1;
  if (status === "uncertain") return Math.max(1, Math.min(7, reviewCount * 2));
  return [3, 7, 14, 30, 60][Math.min(reviewCount, 5) - 1] ?? 60;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function reviewDateLabel(item: SavedWord) {
  if (isWordDueToday(item)) {
    return "次回 今日";
  }
  if (!item.dueAt) {
    return "";
  }
  return `次回 ${formatSavedDate(item.dueAt)}`;
}

function addedDateLabel(item: SavedWord) {
  return `追加 ${formatSavedDate(item.savedAt)}`;
}

function simpleJapaneseForWord(item: SavedWord) {
  return item.simpleJapanese || item.note || "日本語の意味を確認してください。";
}

function purposeLabel(purpose: UserProfile["learningPurpose"]) {
  switch (purpose) {
    case "casual":
      return "カジュアル";
    case "business":
    default:
      return "ビジネス";
  }
}

function HighlightedSentence({
  onLongPressWord,
  sentence,
  word,
}: {
  onLongPressWord: (word: string) => void;
  sentence: string;
  word: string;
}) {
  return (
    <LongPressableEnglishText
      highlightStyle={styles.exampleHighlight}
      highlightWord={word}
      onLongPressWord={onLongPressWord}
      style={styles.exampleEn}
      text={sentence}
    />
  );
}

function FolderRow({
  editing,
  folder,
  onDelete,
  onMove,
  onOpen,
}: {
  editing: boolean;
  folder: LocalWordFolder;
  onDelete: (folder: LocalWordFolder) => void;
  onMove: (folderId: string, direction: number) => void;
  onOpen: (folderId: string) => void;
}) {
  const panResponder = useMemo(
    () =>
      PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 5,
      onPanResponderRelease: (_, gesture) => {
        const direction = Math.round(gesture.dy / 70);
        if (direction !== 0) {
          onMove(folder.id, direction);
        }
      },
      onStartShouldSetPanResponder: () => true,
    }),
    [folder.id, onMove],
  );

  return (
    <Pressable
      accessibilityRole="button"
      disabled={editing}
      onPress={() => onOpen(folder.id)}
      style={[styles.folderCard, editing ? styles.folderCardEditing : null]}
    >
      <View style={styles.folderText}>
        <Text numberOfLines={1} style={styles.folderName}>{truncateFolderName(folder.name)}</Text>
      </View>
      {editing ? (
        <View style={styles.folderInlineActions}>
          <View
            accessibilityLabel={`${folder.name}の並び順を変更`}
            accessibilityRole="button"
            style={styles.folderInlineActionButton}
            {...panResponder.panHandlers}
          >
            <Image resizeMode="contain" source={reorderFolderIcon} style={styles.folderInlineIcon} />
          </View>
          <Pressable
            accessibilityLabel={`${folder.name}を削除`}
            accessibilityRole="button"
            onPress={() => onDelete(folder)}
            style={styles.folderInlineActionButton}
          >
            <Image resizeMode="contain" source={deleteFolderIcon} style={styles.folderInlineIcon} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.folderCountBlock}>
          {countWordsByStatus(visibleWords(folder.words)).due ? (
            <Text style={styles.folderDueCount}>今日 {countWordsByStatus(visibleWords(folder.words)).due}</Text>
          ) : null}
          <Text style={styles.folderCount}>{visibleWords(folder.words).length} words</Text>
        </View>
      )}
    </Pressable>
  );
}

function SavedWordRow({
  editing,
  item,
  onOpen,
  onToggleSelect,
  selected,
}: {
  editing: boolean;
  item: SavedWord;
  onOpen: (item: SavedWord) => void;
  onToggleSelect: (wordKey: string) => void;
  selected: boolean;
}) {
  const wordKey = normalizeSavedWord(item.word);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        if (editing) {
          onToggleSelect(wordKey);
          return;
        }
        onOpen(item);
      }}
      style={[styles.savedWordRow, selected ? styles.savedWordRowSelected : null]}
    >
      {editing ? (
        <View style={[styles.selectionDot, selected ? styles.selectionDotActive : null]}>
          <Text style={styles.selectionDotText}>{selected ? "✓" : ""}</Text>
        </View>
      ) : null}
      <View style={styles.savedWordText}>
        <Text numberOfLines={1} style={styles.savedWordName}>{item.word}</Text>
      </View>
      <View style={styles.savedWordMeta}>
        <View style={styles.savedWordDates}>
          {reviewDateLabel(item) ? <Text style={styles.savedWordDue}>{reviewDateLabel(item)}</Text> : null}
          <Text style={styles.savedWordDate}>{addedDateLabel(item)}</Text>
        </View>
        <Text style={[styles.wordStatusBadge, statusBadgeStyle(item.status)]}>{statusLabel(item.status)}</Text>
      </View>
    </Pressable>
  );
}

function BulkAction({
  destructive,
  label,
  onPress,
}: {
  destructive?: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.bulkActionButton, destructive ? styles.bulkActionButtonDanger : null]}>
      <Text style={[styles.bulkActionText, destructive ? styles.bulkActionTextDanger : null]}>{label}</Text>
    </Pressable>
  );
}

function ReviewSummary({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.reviewSummaryItem}>
      <Text style={styles.reviewSummaryLabel}>{label}</Text>
      <Text style={styles.reviewSummaryValue}>{value}</Text>
    </View>
  );
}

function formatSavedDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("ja-JP", {
    day: "2-digit",
    month: "2-digit",
  }).format(date);
}

const styles = StyleSheet.create({
  audioButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    height: 58,
    justifyContent: "center",
    width: 58,
  },
  audioIcon: {
    color: colors.blue,
    fontSize: 30,
    fontWeight: "400",
  },
  candidateButton: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  candidateDescription: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 4,
  },
  candidateList: {
    gap: 10,
  },
  candidateTitle: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 16,
    fontWeight: "400",
  },
  createFolderPlus: {
    color: colors.blue,
    fontSize: 26,
    fontWeight: "400",
    lineHeight: 28,
  },
  createFolderRow: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderStyle: "dashed",
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    marginTop: 10,
    minHeight: 62,
    paddingHorizontal: 16,
  },
  createFolderText: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "400",
  },
  definitionEn: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 24,
    marginTop: 16,
  },
  definitionHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
  },
  definitionItem: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
  },
  definitionJp: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 25,
    marginTop: 12,
  },
  definitionScenesBlock: {
    gap: 8,
    marginTop: 12,
  },
  definitionScenesLabel: {
    color: "#8a97aa",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 18,
  },
  definitionSceneTags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  definitionSceneTag: {
    backgroundColor: "#f3f8fd",
    borderColor: "#d9e8f6",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  definitionSceneTagText: {
    color: "#7f8da0",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 17,
  },
  definitionList: {
    gap: 12,
    marginTop: 14,
  },
  definitionNumber: {
    alignItems: "center",
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  definitionNumberText: {
    color: colors.blue,
    fontSize: 16,
    fontWeight: "400",
  },
  disabledButton: {
    opacity: 0.55,
  },
  definitionExampleBox: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    padding: 14,
  },
  definitionExampleLabel: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: "400",
    marginBottom: 8,
  },
  exampleContextButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 42,
  },
  exampleContextButtonActive: {
    backgroundColor: colors.surfaceBlue,
    borderColor: "#9dcbf7",
  },
  exampleContextRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  exampleContextText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
  },
  exampleContextTextActive: {
    color: colors.text,
  },
  exampleList: {
    gap: 12,
    marginTop: 12,
  },
  exampleNumber: {
    alignItems: "center",
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  exampleNumberText: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: "400",
  },
  bulkActionButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    minHeight: 36,
    paddingHorizontal: 12,
  },
  bulkActionButtonDanger: {
    borderColor: "#f0c8d0",
  },
  bulkActionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  bulkActionPanel: {
    backgroundColor: colors.surfaceBlue,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 12,
    padding: 14,
  },
  bulkActionText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 34,
  },
  bulkActionTextDanger: {
    color: "#b84c61",
  },
  bulkActionTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "400",
  },
  clearSearchButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderRadius: 999,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  clearSearchText: {
    color: colors.muted,
    fontSize: 22,
    fontWeight: "400",
    lineHeight: 24,
  },
  emptyFolderBox: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
  },
  emptyFolderText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
    marginTop: 8,
  },
  emptyFolderTitle: {
    color: colors.text,
    fontSize: 21,
    fontWeight: "400",
    lineHeight: 28,
  },
  errorText: {
    color: "#b84c61",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginBottom: 12,
    marginTop: -6,
  },
  exampleBox: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 10,
    padding: 18,
  },
  exampleActions: {
    flexDirection: "row",
    gap: 24,
    marginTop: 18,
  },
  exampleActionIcon: {
    color: colors.blue,
    fontSize: 30,
    fontWeight: "400",
  },
  exampleActionIconMuted: {
    color: colors.mutedSoft,
    fontSize: 30,
    fontWeight: "400",
  },
  exampleEn: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 25,
    marginTop: 14,
  },
  exampleHighlight: {
    color: colors.blue,
    fontWeight: "400",
  },
  exampleJp: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 23,
    marginTop: 12,
  },
  exampleLabel: {
    color: colors.blueStrong,
    alignSelf: "flex-start",
    backgroundColor: "#d7ebff",
    borderRadius: 10,
    fontSize: 14,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  memoBox: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    minHeight: 128,
    padding: 18,
  },
  memoPlaceholder: {
    color: colors.mutedSoft,
    fontSize: 18,
    fontWeight: "400",
    lineHeight: 30,
  },
  memoInput: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    color: colors.text,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 25,
    minHeight: 94,
    padding: 18,
  },
  folderCard: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 70,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  folderCardEditing: {
    backgroundColor: colors.surface,
  },
  folderDetail: {
    marginBottom: 14,
  },
  folderFilterRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginBottom: 10,
  },
  folderModeText: {
    color: colors.blueStrong,
    fontSize: 12,
    fontWeight: "400",
  },
  folderEditButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  folderEditButtonActive: {
    backgroundColor: colors.surfaceBlue,
    borderColor: colors.blue,
  },
  folderEditIcon: {
    height: 22,
    tintColor: colors.muted,
    width: 22,
  },
  folderEditIconActive: {
    tintColor: colors.blueStrong,
  },
  folderEditText: {
    color: colors.muted,
    fontSize: 21,
    fontWeight: "400",
    lineHeight: 23,
  },
  folderEditTextActive: {
    color: colors.blueStrong,
  },
  folderEditList: {
    gap: 10,
    marginTop: 18,
  },
  folderEditRow: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    minHeight: 62,
    paddingHorizontal: 14,
  },
  folderEditRowName: {
    color: colors.text,
    flex: 1,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 22,
  },
  folderEditSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingBottom: 34,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  folderEditSheetHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  folderPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 14,
    padding: 18,
  },
  folderPanelHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  folderPanelTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "400",
    lineHeight: 29,
  },
  folderActionButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  folderActionText: {
    color: colors.muted,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 18,
  },
  folderActionMessage: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 12,
    textAlign: "center",
  },
  folderActions: {
    flexDirection: "row",
    gap: 6,
  },
  folderDeleteButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: "#f0c8d0",
    borderRadius: 999,
    borderWidth: 1,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  folderDeleteText: {
    color: "#b84c61",
    fontSize: 22,
    fontWeight: "400",
    lineHeight: 22,
  },
  folderCount: {
    color: colors.muted,
    fontFamily: fonts.en,
    fontSize: 13,
    fontWeight: "400",
  },
  folderCountBlock: {
    alignItems: "flex-end",
    gap: 4,
    marginLeft: "auto",
  },
  folderDueCount: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
  },
  folderList: {
    gap: 10,
  },
  folderInlineActionButton: {
    alignItems: "center",
    borderRadius: 999,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  folderInlineActions: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  folderInlineIcon: {
    height: 24,
    tintColor: colors.muted,
    width: 24,
  },
  folderName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 22,
  },
  folderNameInput: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    color: colors.text,
    fontSize: 17,
    fontWeight: "400",
    marginTop: 18,
    minHeight: 58,
    paddingHorizontal: 16,
  },
  folderText: {
    flex: 1,
    paddingRight: 10,
  },
  headerBackButton: {
    alignItems: "center",
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  headerBackIcon: {
    height: 28,
    tintColor: colors.text,
    width: 28,
  },
  headerBackSpacer: {
    height: 30,
    width: 30,
  },
  headerTitle: {
    color: colors.text,
    flex: 1,
    fontSize: 22,
    fontWeight: "400",
    lineHeight: 28,
    paddingHorizontal: 12,
    textAlign: "center",
  },
  missingWordCard: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    gap: 8,
    padding: 18,
  },
  missingWordEyebrow: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
  },
  missingWordText: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 23,
  },
  missingWordTitle: {
    color: colors.text,
    fontSize: 21,
    fontWeight: "400",
    lineHeight: 29,
  },
  modalBackdrop: {
    backgroundColor: "rgba(23, 32, 47, 0.3)",
    flex: 1,
    justifyContent: "flex-end",
  },
  detailLinkButton: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: "center",
    marginTop: 12,
    minHeight: 48,
  },
  detailLinkText: {
    color: colors.blueStrong,
    fontSize: 15,
    fontWeight: "400",
  },
  filterTab: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 36,
    paddingHorizontal: 12,
  },
  filterTabActive: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
  },
  filterTabDueActive: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
  },
  filterTabKnownActive: {
    backgroundColor: statusColors.known,
    borderColor: statusColors.known,
  },
  filterTabText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
  },
  filterTabTextActive: {
    color: colors.text,
  },
  filterTabTextAllActive: {
    color: "#ffffff",
  },
  filterTabUncertainActive: {
    backgroundColor: statusColors.uncertain,
    borderColor: statusColors.uncertain,
  },
  filterTabUnknownActive: {
    backgroundColor: statusColors.unknown,
    borderColor: statusColors.unknown,
  },
  filterTabs: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  fixedActionSpacer: {
    height: 112,
  },
  fixedReviewActions: {
    backgroundColor: "rgba(248, 252, 255, 0.96)",
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    bottom: 108,
    flexDirection: "row",
    gap: 10,
    left: 18,
    padding: 10,
    position: "absolute",
    right: 18,
    shadowColor: "#214878",
    shadowOffset: { height: 10, width: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
  },
  fixedReviewButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 18,
    flex: 1,
    justifyContent: "center",
    minHeight: 50,
  },
  fixedReviewButtonSecondary: {
    backgroundColor: colors.blueStrong,
  },
  fixedReviewButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "400",
  },
  flashcard: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    justifyContent: "center",
    marginBottom: 14,
    minHeight: 260,
    padding: 24,
  },
  flashcardAnswer: {
    color: colors.text,
    fontSize: 24,
    fontWeight: "400",
    lineHeight: 34,
    marginTop: 18,
    textAlign: "center",
  },
  flashcardHint: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 22,
    marginTop: 18,
    textAlign: "center",
  },
  flashcardWord: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 42,
    fontWeight: "400",
    letterSpacing: 0,
    textAlign: "center",
  },
  partOfSpeech: {
    color: colors.blue,
    fontFamily: fonts.en,
    fontSize: 18,
    fontWeight: "400",
  },
  phonetic: {
    color: colors.muted,
    fontSize: 17,
    fontWeight: "400",
    marginTop: 8,
  },
  searchBox: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    marginBottom: 18,
    minHeight: 68,
    paddingHorizontal: 16,
  },
  searchButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 999,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  searchButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "400",
  },
  searchIcon: {
    color: colors.text,
    fontSize: 28,
    fontWeight: "400",
  },
  searchInput: {
    color: colors.text,
    flex: 1,
    fontFamily: fonts.en,
    fontSize: 18,
    fontWeight: "400",
    minWidth: 0,
  },
  settingsButton: {
    alignItems: "center",
    borderRadius: 999,
    height: 58,
    justifyContent: "center",
    width: 58,
  },
  saveWordButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 20,
    flexDirection: "row",
    gap: 12,
    justifyContent: "center",
    marginTop: 12,
    minHeight: 52,
  },
  saveWordButtonSaved: {
    backgroundColor: colors.blueStrong,
  },
  saveWordButtonText: {
    color: "#ffffff",
    fontSize: 20,
    fontWeight: "400",
  },
  saveWordIcon: {
    color: "#ffffff",
    fontSize: 23,
    fontWeight: "400",
  },
  saveWordMessage: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 10,
    textAlign: "center",
  },
  saveFolderCount: {
    color: colors.muted,
    fontFamily: fonts.en,
    fontSize: 16,
    fontWeight: "400",
  },
  saveFolderList: {
    gap: 10,
    marginTop: 18,
  },
  saveFolderName: {
    color: colors.text,
    flex: 1,
    fontSize: 18,
    fontWeight: "400",
  },
  saveFolderRow: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    minHeight: 62,
    paddingHorizontal: 16,
  },
  saveStatusList: {
    gap: 10,
    marginTop: 18,
  },
  saveSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingBottom: 34,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  saveSheetEyebrow: {
    color: colors.blue,
    fontSize: 12,
    fontWeight: "400",
  },
  saveSheetLead: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
    marginTop: 8,
  },
  saveSheetTitle: {
    color: colors.text,
    fontSize: 26,
    fontWeight: "400",
    lineHeight: 34,
    marginTop: 6,
  },
  sheetCloseButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  sheetCloseText: {
    color: colors.muted,
    fontSize: 21,
    fontWeight: "400",
    lineHeight: 22,
  },
  savedWordDate: {
    color: colors.muted,
    fontFamily: fonts.en,
    fontSize: 12,
    fontWeight: "400",
  },
  savedWordDates: {
    alignItems: "flex-end",
    gap: 2,
    minWidth: 74,
  },
  savedWordDue: {
    color: colors.blueStrong,
    fontFamily: fonts.en,
    fontSize: 12,
    fontWeight: "400",
  },
  savedWordList: {
    gap: 10,
  },
  savedWordName: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 21,
    fontWeight: "400",
    lineHeight: 27,
  },
  savedWordRow: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  savedWordRowSelected: {
    backgroundColor: colors.surfaceBlue,
    borderColor: colors.blue,
  },
  savedWordText: {
    flex: 1,
    paddingRight: 12,
  },
  savedWordMeta: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "flex-end",
  },
  removeSavedWordButton: {
    alignItems: "center",
    borderColor: "#f0c8d0",
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: "center",
    marginTop: 10,
    minHeight: 46,
  },
  removeSavedWordText: {
    color: "#b84c61",
    fontSize: 15,
    fontWeight: "400",
  },
  returnReviewButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceBlue,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    marginBottom: 12,
    minHeight: 42,
  },
  returnReviewText: {
    color: colors.blueStrong,
    fontSize: 14,
    fontWeight: "400",
  },
  reviewCompleteActions: {
    gap: 10,
    marginTop: 16,
  },
  reviewCompleteTitle: {
    color: colors.text,
    fontSize: 27,
    fontWeight: "400",
    lineHeight: 35,
    marginTop: 8,
  },
  reviewEyebrow: {
    color: colors.blueStrong,
    fontFamily: fonts.en,
    fontSize: 13,
    fontWeight: "400",
    letterSpacing: 0,
  },
  reviewPanel: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    marginBottom: 14,
    padding: 18,
  },
  reviewProgressRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  reviewProgressText: {
    color: colors.muted,
    fontFamily: fonts.en,
    fontSize: 14,
    fontWeight: "400",
  },
  reviewRatingRow: {
    gap: 10,
  },
  reviewSummaryGrid: {
    flexDirection: "row",
    gap: 10,
    marginTop: 16,
  },
  reviewSummaryItem: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    flex: 1,
    padding: 14,
  },
  reviewSummaryLabel: {
    color: colors.muted,
    fontSize: 18,
    fontWeight: "400",
  },
  reviewSummaryValue: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 28,
    fontWeight: "400",
    marginTop: 4,
  },
  knownButton: {
    alignItems: "center",
    backgroundColor: statusColors.known,
    borderRadius: 18,
    justifyContent: "center",
    minHeight: 48,
  },
  primaryActionButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 18,
    justifyContent: "center",
    minHeight: 52,
  },
  primaryActionText: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "400",
  },
  ratingButtonText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
  },
  secondaryActionButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 52,
  },
  secondaryActionText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "400",
  },
  selectionDot: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 2,
    height: 26,
    justifyContent: "center",
    marginRight: 10,
    width: 26,
  },
  selectionDotActive: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
  },
  selectionDotText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "400",
  },
  screen: {
    flex: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 28,
    fontWeight: "400",
    letterSpacing: 0,
  },
  titleRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
    paddingHorizontal: 18,
    paddingTop: 0,
  },
  stress: {
    color: colors.muted,
    fontSize: 17,
    fontWeight: "400",
    marginTop: 10,
  },
  statusOption: {
    alignItems: "center",
    borderRadius: 18,
    flex: 1,
    justifyContent: "center",
    minHeight: 50,
  },
  statusOptionInactive: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderWidth: 1,
    opacity: 0.42,
  },
  statusOptionKnownActive: {
    backgroundColor: statusColors.known,
  },
  statusOptionText: {
    color: colors.muted,
    fontSize: 24,
    fontWeight: "400",
  },
  statusOptionTextActive: {
    color: colors.text,
  },
  statusOptionUncertainActive: {
    backgroundColor: statusColors.uncertain,
  },
  statusOptionUnknownActive: {
    backgroundColor: statusColors.unknown,
  },
  statusSelectorBlock: {
    marginTop: 22,
  },
  statusSelectorRow: {
    flexDirection: "row",
    gap: 10,
  },
  synonymButton: {
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  synonymBox: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    padding: 14,
  },
  synonymText: {
    color: colors.blueStrong,
    fontSize: 15,
    fontWeight: "400",
  },
  uncertainButton: {
    alignItems: "center",
    backgroundColor: statusColors.uncertain,
    borderRadius: 18,
    justifyContent: "center",
    minHeight: 48,
  },
  unknownButton: {
    alignItems: "center",
    backgroundColor: statusColors.unknown,
    borderRadius: 18,
    justifyContent: "center",
    minHeight: 48,
  },
  usageNotes: {
    color: colors.muted,
    fontSize: 17,
    fontWeight: "400",
    lineHeight: 27,
  },
  usageBox: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    gap: 16,
    padding: 18,
  },
  usageBlock: {
    gap: 8,
  },
  usageLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "500",
  },
  usagePatternMeaning: {
    color: colors.muted,
    flex: 1,
    fontSize: 15,
    lineHeight: 23,
  },
  usagePatternPhrase: {
    color: colors.text,
    flex: 0.9,
    fontSize: 16,
    fontWeight: "500",
  },
  usagePatternRow: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: 14,
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  lookupNotice: {
    backgroundColor: colors.surfaceBlue,
    borderColor: "#cfe4f8",
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  lookupNoticeText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
  },
  wordHero: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderRadius: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 16,
  },
  wordHeroText: {
    flex: 1,
    paddingRight: 16,
  },
  wordResult: {
    marginBottom: 14,
  },
  wordSection: {
    marginTop: 22,
  },
  wordSectionTitle: {
    color: colors.text,
    fontSize: 24,
    fontWeight: "400",
    lineHeight: 30,
    marginBottom: 10,
  },
  wordTitle: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 34,
    fontWeight: "400",
    letterSpacing: 0,
  },
  wordStatusBadge: {
    alignItems: "center",
    borderRadius: 999,
    color: colors.text,
    fontSize: 18,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 12,
    paddingVertical: 6,
    textAlign: "center",
  },
  wordStatusBadgeKnown: {
    backgroundColor: statusColors.known,
  },
  wordStatusBadgeUncertain: {
    backgroundColor: statusColors.uncertain,
  },
  wordStatusBadgeUnknown: {
    backgroundColor: statusColors.unknown,
  },
});
