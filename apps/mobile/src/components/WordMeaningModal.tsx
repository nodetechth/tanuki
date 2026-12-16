import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { fetchWordEntry, type WordLookupCandidate, type WordEntry } from "../api/words";
import { errorMessageFromUnknown, userError } from "../lib/errorMessages";
import { colors, fonts } from "../theme";

type WordMeaningModalProps = {
  onClose: () => void;
  onOpenDetail: (word: string) => void;
  word: string | null;
};

export function WordMeaningModal({ onClose, onOpenDetail, word }: WordMeaningModalProps) {
  const [entry, setEntry] = useState<WordEntry | null>(null);
  const [candidates, setCandidates] = useState<WordLookupCandidate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const visible = Boolean(word);
  const detailWord = entry?.word ?? candidates[0]?.headword ?? word ?? "";

  useEffect(() => {
    let mounted = true;
    const lookupWord = word?.trim();
    if (!lookupWord) {
      return;
    }
    const wordToLookup = lookupWord;

    async function loadMeaning() {
      setLoading(true);
      setEntry(null);
      setCandidates([]);
      setError(null);
      try {
        const result = await fetchWordEntry(wordToLookup);
        if (!mounted) return;
        if (result.status === "single" && result.word) {
          setEntry(result.word);
          return;
        }
        if (result.status === "candidates" && result.candidates?.length) {
          setCandidates(result.candidates);
          return;
        }
        setError(userError("単語DBに見つかりませんでした。", "E-WORD-001"));
      } catch (lookupError) {
        if (!mounted) return;
        setError(errorMessageFromUnknown(lookupError, "単語の意味を取得できませんでした。", "E-WORD-001"));
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadMeaning();

    return () => {
      mounted = false;
    };
  }, [word]);

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Pressable accessibilityLabel="閉じる" accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
            <Text style={styles.closeText}>×</Text>
          </Pressable>
          <Text style={styles.label}>WORD</Text>
          <Text style={styles.word}>{entry?.word ?? word}</Text>
          {loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.blue} />
              <Text style={styles.helperText}>意味を確認しています。</Text>
            </View>
          ) : entry ? (
            <>
              <Text style={styles.partOfSpeech}>{entry.definitions[0]?.part_of_speech}</Text>
              <Text style={styles.meaning}>{entry.definitions[0]?.definition_jp ?? "日本語の意味が未登録です。"}</Text>
            </>
          ) : candidates.length ? (
            <>
              <Text style={styles.partOfSpeech}>候補があります</Text>
              <Text style={styles.meaning}>{candidates[0]?.definitionPreview || "詳細で候補を確認してください。"}</Text>
            </>
          ) : (
            <Text style={styles.errorText}>{error ?? userError("単語の意味を取得できませんでした。", "E-WORD-001")}</Text>
          )}
          <Pressable
            accessibilityRole="button"
            disabled={!detailWord}
            onPress={() => {
              if (!detailWord) return;
              onOpenDetail(detailWord);
            }}
            style={[styles.detailButton, !detailWord && styles.detailButtonDisabled]}
          >
            <Text style={styles.detailButtonText}>詳細を確認する</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: "center",
    backgroundColor: "rgba(16, 24, 40, 0.42)",
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    padding: 22,
    width: "100%",
  },
  closeButton: {
    alignItems: "center",
    height: 36,
    justifyContent: "center",
    position: "absolute",
    right: 14,
    top: 14,
    width: 36,
    zIndex: 2,
  },
  closeText: {
    color: colors.muted,
    fontSize: 28,
    fontWeight: "400",
    lineHeight: 30,
  },
  detailButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 16,
    justifyContent: "center",
    marginTop: 20,
    minHeight: 52,
  },
  detailButtonDisabled: {
    opacity: 0.5,
  },
  detailButtonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "400",
  },
  errorText: {
    color: "#C64D68",
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 23,
    marginTop: 10,
  },
  helperText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
  },
  label: {
    color: colors.blueStrong,
    fontFamily: fonts.en,
    fontSize: 13,
    fontWeight: "400",
    letterSpacing: 0,
  },
  loadingRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginTop: 16,
  },
  meaning: {
    color: colors.text,
    fontSize: 19,
    fontWeight: "400",
    lineHeight: 29,
    marginTop: 10,
  },
  partOfSpeech: {
    color: colors.muted,
    fontFamily: fonts.en,
    fontSize: 15,
    fontWeight: "400",
    marginTop: 12,
  },
  word: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 30,
    fontWeight: "400",
    lineHeight: 36,
    marginRight: 34,
    marginTop: 6,
  },
});
