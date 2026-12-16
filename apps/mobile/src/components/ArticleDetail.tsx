import { useEffect, useRef, useState } from "react";
import { Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { AppScrollView } from "./AppScrollView";
import { LongPressableEnglishText, normalizeLookupWord, type HighlightedWord } from "./LongPressableEnglishText";
import { WordMeaningModal } from "./WordMeaningModal";
import foxTutorIcon from "../../assets/icons/tutor-fox.png";
import tanukiTutorIcon from "../../assets/icons/tutor-tanuki.png";
import { fetchArticleSubmissions, submitShadowingRecording, type MobileSubmission } from "../api/submissions";
import { notifySubmissionChanged, subscribeSubmissionChanged } from "../events/submissionEvents";
import { features } from "../features";
import { errorMessageFromUnknown, userError } from "../lib/errorMessages";
import { getPronunciationTipById } from "../lib/pronunciationTips";
import { colors, fonts } from "../theme";
import type { Article } from "../types";

type ExpoAudioModule = typeof import("expo-audio");
type ArticleSentence = NonNullable<NonNullable<Article["paragraphs"]>[number]["sentences"]>[number];
type SeekRequest = {
  id: string;
  start: number;
  token: number;
};

const ExpoAudio = loadExpoAudio();
const MINIMUM_SHADOWING_RECORDING_SECONDS = 5;
const WAV_RECORDING_EXTENSION = ".wav";

type ArticleDetailProps = {
  accessToken?: string | null;
  article: Article;
  onBack: () => void;
  onMarkCompleted?: (article: Article) => void;
  onOpenWordDetail?: (word: string) => void;
  onShadowingCompleted?: (article: Article) => void;
};

type AccentMode = "us" | "uk";
type TextMode = "both" | "english" | "japanese";
type TutorOption = {
  accentColor: string;
  description: string;
  id: "a_san" | "b_san";
  image: number;
  name: string;
  role: string;
};

const tutorOptions: TutorOption[] = [
  {
    accentColor: "#dff5e8",
    description: "良かったところを見つけながら、次の一歩をやさしく整理します。",
    id: "a_san",
    image: tanukiTutorIcon,
    name: "たぬき先生",
    role: "やさしい添削",
  },
  {
    accentColor: "#ffe3ea",
    description: "改善点をはっきり伝え、直す場所をしぼって確認します。",
    id: "b_san",
    image: foxTutorIcon,
    name: "キツネ先生",
    role: "厳しめ添削",
  },
];

export function ArticleDetail({
  accessToken,
  article,
  onBack,
  onMarkCompleted,
  onOpenWordDetail,
  onShadowingCompleted,
}: ArticleDetailProps) {
  const [accentMode, setAccentMode] = useState<AccentMode>("us");
  const [textMode, setTextMode] = useState<TextMode>("both");
  const [lookupWord, setLookupWord] = useState<string | null>(null);
  const [activeSentenceId, setActiveSentenceId] = useState<string | null>(null);
  const [articleSubmissions, setArticleSubmissions] = useState<MobileSubmission[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [expandedSubmissionId, setExpandedSubmissionId] = useState<string | null>(null);
  const [feedbackMarkers, setFeedbackMarkers] = useState<HighlightedWord[]>([]);
  const [selectedPronunciationTipId, setSelectedPronunciationTipId] = useState<string | null>(null);
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const [latestSubmission, setLatestSubmission] = useState<MobileSubmission | null>(null);
  const paragraphs = article.paragraphs ?? [];
  const isListening = article.contentType === "listening";
  const showEnglish = textMode === "both" || textMode === "english";
  const showJapanese = textMode === "both" || textMode === "japanese";
  const audioSource = audioSourceForArticle(article, accentMode);

  useEffect(() => {
    let cancelled = false;

    async function loadArticleSubmissions() {
      if (!features.shadowingFeedback || !accessToken || article.contentType !== "shadowing") {
        setArticleSubmissions([]);
        return;
      }
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const submissions = await fetchArticleSubmissions(accessToken, article.id);
        if (!cancelled) {
          setArticleSubmissions(submissions);
        }
      } catch (error) {
        if (!cancelled) {
          setHistoryError(errorMessageFromUnknown(error, "添削履歴を取得できませんでした。", "E-API-002"));
        }
      } finally {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      }
    }

    void loadArticleSubmissions();
    const unsubscribe = subscribeSubmissionChanged(() => {
      void loadArticleSubmissions();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [accessToken, article.contentType, article.id]);

  const handleSentencePress = (sentence: ArticleSentence) => {
    const start = timingForSentence(sentence, accentMode)?.start ?? sentence.start;
    if (typeof start !== "number" || !Number.isFinite(start)) {
      return;
    }
    setActiveSentenceId(sentence.id);
    setSeekRequest({ id: sentence.id, start, token: Date.now() });
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="記事一覧へ戻る" accessibilityRole="button" onPress={onBack} style={styles.backButton}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          {article.contentType === "shadowing" ? "Shadowing" : "Listening"}
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      <AppScrollView>
        <View style={styles.hero}>
          <View style={styles.metaRow}>
            <Text style={styles.metaPill}>{article.category}</Text>
            <Text style={styles.metaPill}>{article.level}</Text>
            {article.wpm ? <Text style={styles.metaPill}>WPM {article.wpm}</Text> : null}
          </View>
          <Text style={styles.title}>{article.title}</Text>
          <Text style={styles.description}>{article.description}</Text>
          <Text style={styles.date}>{article.date}</Text>
        </View>

        <View style={styles.settingsBlock}>
          <View style={styles.segmentRow}>
            <SegmentButton active={accentMode === "us"} disabled={!article.audioSources?.us} label="アメリカ英語" onPress={() => setAccentMode("us")} />
            <SegmentButton active={accentMode === "uk"} disabled={!article.audioSources?.uk} label="イギリス英語" onPress={() => setAccentMode("uk")} />
          </View>
          <View style={styles.segmentRow}>
            <SegmentButton active={textMode === "both"} label="英日" onPress={() => setTextMode("both")} />
            <SegmentButton active={textMode === "english"} label="英語" onPress={() => setTextMode("english")} />
            <SegmentButton active={textMode === "japanese"} label="日本語" onPress={() => setTextMode("japanese")} />
          </View>
        </View>

        {paragraphs.length ? (
          <ArticleParagraphs
            activeSentenceId={activeSentenceId}
            accentMode={accentMode}
            markers={feedbackMarkers}
            onLongPressWord={setLookupWord}
            onSentencePress={handleSentencePress}
            paragraphs={paragraphs}
            showEnglish={showEnglish}
            showJapanese={showJapanese}
          />
        ) : (
          <View style={styles.emptyBox}>
            <Text style={styles.panelText}>本文がありません。</Text>
          </View>
        )}

        {article.contentType === "shadowing" && article.shadowingFocus?.length ? (
          <ShadowingFocusPanel items={article.shadowingFocus} />
        ) : null}

        {article.contentType === "shadowing" && features.shadowingFeedback ? (
          <>
            {latestSubmission?.feedback ? (
              <FeedbackSummary onOpenPronunciationTip={setSelectedPronunciationTipId} submission={latestSubmission} />
            ) : null}
            <ArticleSubmissionHistory
              expandedSubmissionId={expandedSubmissionId}
              error={historyError}
              loading={historyLoading}
              onToggleSubmission={(submission) => {
                if (expandedSubmissionId === submission.id) {
                  setExpandedSubmissionId(null);
                  setFeedbackMarkers([]);
                  return;
                }
                setExpandedSubmissionId(submission.id);
                setFeedbackMarkers(feedbackMarkersForSubmission(submission));
              }}
              onOpenPronunciationTip={setSelectedPronunciationTipId}
              submissions={articleSubmissions}
            />
          </>
        ) : null}

        {isListening && features.shadowingFeedback ? (
          <Text style={styles.listeningPracticeNote}>
            リスニング教材のため、添削は行われません。下のバーで録音して聞き直せます。
          </Text>
        ) : null}
        {!isListening && !features.shadowingFeedback ? (
          <Text style={styles.listeningPracticeNote}>
            下のバーでお手本の音声に続けて録音し、録音再生で聞き比べてみましょう。
          </Text>
        ) : null}
      </AppScrollView>
      <ArticlePracticeDock
        accessToken={accessToken}
        article={article}
        audio={ExpoAudio}
        audioSource={audioSource}
        onCompletedArticle={(completedArticle) => {
          if (completedArticle.contentType === "shadowing") {
            onShadowingCompleted?.(completedArticle);
          } else {
            onMarkCompleted?.(completedArticle);
          }
        }}
        onFeedbackMarkersChange={setFeedbackMarkers}
        onLatestSubmission={setLatestSubmission}
        seekRequest={seekRequest}
      />
      <WordMeaningModal
        onClose={() => setLookupWord(null)}
        onOpenDetail={(wordToOpen) => {
          setLookupWord(null);
          onOpenWordDetail?.(wordToOpen);
        }}
        word={lookupWord}
      />
      <PronunciationTipModal onClose={() => setSelectedPronunciationTipId(null)} tipId={selectedPronunciationTipId} />
    </View>
  );
}

function ArticlePracticeDock({
  accessToken,
  article,
  audio,
  audioSource,
  onCompletedArticle,
  onFeedbackMarkersChange,
  onLatestSubmission,
  seekRequest,
}: {
  accessToken?: string | null;
  article: Article;
  audio: ExpoAudioModule | null;
  audioSource: string | null;
  onCompletedArticle: (article: Article) => void;
  onFeedbackMarkersChange: (markers: HighlightedWord[]) => void;
  onLatestSubmission: (submission: MobileSubmission | null) => void;
  seekRequest: SeekRequest | null;
}) {
  if (!audio) {
    return (
      <View style={styles.practiceDock}>
        <Text style={styles.practiceDockTitle}>音声・録音機能を使うにはDevelopment Buildの再作成が必要です。</Text>
      </View>
    );
  }

  return (
    <NativeArticlePracticeDock
      accessToken={accessToken}
      article={article}
      audio={audio}
      audioSource={audioSource}
      onCompletedArticle={onCompletedArticle}
      onFeedbackMarkersChange={onFeedbackMarkersChange}
      onLatestSubmission={onLatestSubmission}
      seekRequest={seekRequest}
    />
  );
}

function NativeArticlePracticeDock({
  accessToken,
  article,
  audio,
  audioSource,
  onCompletedArticle,
  onFeedbackMarkersChange,
  onLatestSubmission,
  seekRequest,
}: {
  accessToken?: string | null;
  article: Article;
  audio: ExpoAudioModule;
  audioSource: string | null;
  onCompletedArticle: (article: Article) => void;
  onFeedbackMarkersChange: (markers: HighlightedWord[]) => void;
  onLatestSubmission: (submission: MobileSubmission | null) => void;
  seekRequest: SeekRequest | null;
}) {
  const isShadowing = article.contentType === "shadowing";
  // 添削が無効なときは、シャドーイングもリスニングと同じく完了チェックで記録する
  const submitsForFeedback = isShadowing && features.shadowingFeedback;
  const [countdown, setCountdown] = useState<number | null>(null);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [recordedDurationMillis, setRecordedDurationMillis] = useState(0);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [tutorModalOpen, setTutorModalOpen] = useState(false);
  const countdownRunRef = useRef(0);
  const player = audio.useAudioPlayer(audioSource ? { uri: audioSource } : undefined);
  const playerStatus = audio.useAudioPlayerStatus(player);
  const recordingOptions = isShadowing ? {
    ...audio.RecordingPresets.HIGH_QUALITY,
    bitRate: 256000,
    extension: WAV_RECORDING_EXTENSION,
    numberOfChannels: 1,
    sampleRate: 16000,
    ios: {
      ...audio.RecordingPresets.HIGH_QUALITY.ios,
      extension: WAV_RECORDING_EXTENSION,
      linearPCMBitDepth: 16,
      linearPCMIsBigEndian: false,
      linearPCMIsFloat: false,
      outputFormat: "lpcm",
    },
  } : audio.RecordingPresets.HIGH_QUALITY;
  const audioRecorder = audio.useAudioRecorder(recordingOptions);
  const recorderState = audio.useAudioRecorderState(audioRecorder, 200);
  const recordingPlayer = audio.useAudioPlayer(recordedUri ? { uri: recordedUri } : undefined);
  const recordingStatus = audio.useAudioPlayerStatus(recordingPlayer);

  useEffect(() => {
    if (!seekRequest || !audioSource) return;
    void player.seekTo(seekRequest.start).then(() => {
      player.play();
    });
  }, [audioSource, player, seekRequest]);

  useEffect(() => {
    if (audioSource) {
      player.replace({ uri: audioSource });
    }
  }, [audioSource, player]);

  const toggleArticleAudio = () => {
    if (!audioSource) {
      setPracticeError("音声はまだ未生成です。本文表示の確認に使えます。");
      return;
    }
    setPracticeError(null);
    if (playerStatus.playing) {
      player.pause();
      return;
    }
    player.play();
  };

  const seekArticleAudio = (deltaSeconds: number) => {
    if (!audioSource) return;
    const currentTime = Number(playerStatus.currentTime ?? 0);
    void player.seekTo(Math.max(0, currentTime + deltaSeconds));
  };

  const startCountdown = async () => {
    if (submitting || recorderState.isRecording) return;
    player.pause();
    recordingPlayer.pause();
    setPracticeError(null);
    const runId = countdownRunRef.current + 1;
    countdownRunRef.current = runId;
    for (const value of [3, 2, 1]) {
      setCountdown(value);
      await wait(850);
      if (countdownRunRef.current !== runId) {
        return;
      }
    }
    setCountdown(null);
    await startRecording();
  };

  const startRecording = async () => {
    const permission = await audio.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setPracticeError(userError("マイクの使用が許可されていません。設定アプリから許可してください。", "E-REC-001"));
      return;
    }

    onLatestSubmission(null);
    onFeedbackMarkersChange([]);
    setRecordedUri(null);
    setRecordedDurationMillis(0);
    await audio.setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      shouldRouteThroughEarpiece: false,
    });
    await audioRecorder.prepareToRecordAsync(recordingOptions);
    audioRecorder.record();
  };

  const stopRecording = async () => {
    const durationMillis = recorderState.durationMillis;
    await audioRecorder.stop();
    setRecordedUri(audioRecorder.uri);
    setRecordedDurationMillis(durationMillis);
    await audio.setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      shouldRouteThroughEarpiece: false,
    });
  };

  const handleRecordPress = () => {
    if (countdown !== null) {
      countdownRunRef.current += 1;
      setCountdown(null);
      return;
    }
    void (recorderState.isRecording ? stopRecording() : startCountdown()).catch(() => {
      setCountdown(null);
      setPracticeError(userError("録音を開始できませんでした。もう一度お試しください。", "E-REC-002"));
    });
  };

  const toggleRecordedAudio = () => {
    if (!recordedUri) return;
    if (recordingStatus.playing) {
      recordingPlayer.pause();
      return;
    }
    void recordingPlayer.seekTo(recordingStatus.didJustFinish ? 0 : recordingStatus.currentTime || 0).finally(() => {
      recordingPlayer.play();
    });
  };

  const validateBeforeSubmit = () => {
    const durationMillis = recordedDurationMillis || recorderState.durationMillis;
    if (!accessToken) {
      setPracticeError(userError("添削を利用するにはログインしてください。", "E-AUTH-001"));
      return null;
    }
    if (!recordedUri) {
      setPracticeError(userError("先に録音してください。", "E-REC-002"));
      return null;
    }
    if (durationMillis < MINIMUM_SHADOWING_RECORDING_SECONDS * 1000) {
      setPracticeError(userError(`${MINIMUM_SHADOWING_RECORDING_SECONDS}秒以上録音してから添削に出してください。`, "E-REC-002"));
      return null;
    }
    setPracticeError(null);
    return { durationMillis, recordedUri };
  };

  const handleShadowingSubmitPress = () => {
    if (!validateBeforeSubmit()) return;
    setTutorModalOpen(true);
  };

  const handleSubmit = async (tutorId: TutorOption["id"]) => {
    const submitTarget = validateBeforeSubmit();
    if (!submitTarget || !accessToken) return;

    setTutorModalOpen(false);
    setSubmitting(true);
    setPracticeError(null);
    try {
      const nextSubmission = await submitShadowingRecording({
        accessToken,
        articleId: article.id,
        durationMillis: submitTarget.durationMillis,
        recordedUri: submitTarget.recordedUri,
        tutorId,
      });
      onLatestSubmission(nextSubmission);
      onFeedbackMarkersChange(feedbackMarkersForSubmission(nextSubmission));
      notifySubmissionChanged();
      if (nextSubmission.status === "completed") {
        onCompletedArticle({ ...article, isCompleted: true });
      }
    } catch (error) {
      setPracticeError(errorMessageFromUnknown(error, "添削に出せませんでした。", "E-SUBMIT-001"));
    } finally {
      setSubmitting(false);
    }
  };

  const recordLabel = countdown !== null
    ? "キャンセル"
    : recorderState.isRecording
      ? "停止"
      : recordedUri
        ? "録り直す"
        : "録音";
  const durationText = formatMillis(recorderState.isRecording ? recorderState.durationMillis : recordedDurationMillis);

  return (
    <View style={styles.practiceDock}>
      {countdown !== null ? (
        <View style={styles.countdownLayer} pointerEvents="none">
          <Text style={styles.countdownNumber}>{countdown}</Text>
        </View>
      ) : null}
      <View style={styles.practiceDockTop}>
        <Text style={styles.practiceDockTitle}>
          {recorderState.isRecording ? `録音中 ${durationText}` : recordedUri ? `録音 ${durationText}` : "本文タップで再生 / 長押しで単語"}
        </Text>
        {recordedUri ? (
          <Pressable accessibilityRole="button" onPress={toggleRecordedAudio} style={styles.recordingPlaybackButton}>
            <Text style={styles.recordingPlaybackText}>{recordingStatus.playing ? "録音停止" : "録音再生"}</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.practiceControlRow}>
        <DockIconButton disabled={!audioSource || recorderState.isRecording} label="1秒戻す" onPress={() => seekArticleAudio(-1)} text="−1" />
        <DockIconButton disabled={!audioSource || recorderState.isRecording} label="再生または一時停止" onPress={toggleArticleAudio} text={playerStatus.playing ? "Ⅱ" : "▷"} primary />
        <DockIconButton disabled={!audioSource || recorderState.isRecording} label="1秒進む" onPress={() => seekArticleAudio(1)} text="+1" />
        <Pressable
          accessibilityRole="button"
          disabled={submitting}
          onPress={handleRecordPress}
          style={[styles.dockRecordButton, recorderState.isRecording && styles.dockStopButton, submitting && styles.disabledButton]}
        >
          <Text style={[styles.dockRecordButtonText, recorderState.isRecording && styles.stopButtonText]}>{recordLabel}</Text>
        </Pressable>
      </View>
      {(!submitsForFeedback || recordedUri) ? (
        <Pressable
          accessibilityRole="button"
          disabled={submitting}
          onPress={submitsForFeedback ? handleShadowingSubmitPress : () => onCompletedArticle({ ...article, isCompleted: true })}
          style={[styles.dockCtaButton, submitting && styles.disabledButton, !submitsForFeedback && article.isCompleted && styles.completedButton]}
        >
          <Text style={styles.dockCtaText}>
            {submitsForFeedback
              ? (submitting ? "添削中..." : "添削に出す")
              : article.isCompleted
                ? (isShadowing ? "完了済み（もう一度チェックする）" : "完了済み")
                : "この記事を完了にチェックする"}
          </Text>
        </Pressable>
      ) : null}
      {practiceError ? <Text style={styles.dockErrorText}>{practiceError}</Text> : null}
      <TutorSelectModal
        onClose={() => setTutorModalOpen(false)}
        onSelect={(tutorId) => {
          void handleSubmit(tutorId);
        }}
        submitting={submitting}
        visible={tutorModalOpen}
      />
    </View>
  );
}

function DockIconButton({
  disabled,
  label,
  onPress,
  primary,
  text,
}: {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  primary?: boolean;
  text: string;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.dockIconButton, primary && styles.dockIconButtonPrimary, disabled && styles.disabledButton]}
    >
      <Text style={[styles.dockIconText, primary && styles.dockIconTextPrimary]}>{text}</Text>
    </Pressable>
  );
}

function ShadowingFocusPanel({ items }: { items: NonNullable<Article["shadowingFocus"]> }) {
  return (
    <View style={styles.focusPanel}>
      <Text style={styles.panelTitle}>練習ポイント</Text>
      <Text style={styles.panelText}>この教材で意識する音声変化です。</Text>
      <View style={styles.focusList}>
        {items.map((item, index) => (
          <View key={`${item.type}-${item.targetText}-${index}`} style={styles.focusCard}>
            <View style={styles.focusCardHeader}>
              <Text style={styles.focusType}>{item.title}</Text>
            </View>
            {item.actualSound ? <Text style={styles.focusSound}>{item.actualSound}</Text> : null}
            <Text style={styles.focusDescription}>{item.description}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function ArticleParagraphs({
  activeSentenceId,
  accentMode,
  markers,
  onLongPressWord,
  onSentencePress,
  paragraphs,
  showEnglish,
  showJapanese,
}: {
  activeSentenceId: string | null;
  accentMode: AccentMode;
  markers?: HighlightedWord[];
  onLongPressWord: (word: string) => void;
  onSentencePress: (sentence: ArticleSentence) => void;
  paragraphs: NonNullable<Article["paragraphs"]>;
  showEnglish: boolean;
  showJapanese: boolean;
}) {
  return (
    <View style={styles.reader}>
      {paragraphs.map((paragraph, index) => {
        const sentences = paragraph.sentences?.length ? paragraph.sentences : null;
        if (!sentences) {
          return (
            <View key={`paragraph-${index}`} style={styles.paragraph}>
              {showEnglish ? (
                <LongPressableEnglishText
                  highlightedWords={markers}
                  onLongPressWord={onLongPressWord}
                  style={styles.englishText}
                  text={paragraph.en}
                />
              ) : null}
              {showJapanese ? <Text style={[styles.japaneseText, !showEnglish && styles.japaneseOnly]}>{paragraph.ja}</Text> : null}
            </View>
          );
        }

        return (
          <View key={`paragraph-${index}`} style={styles.paragraph}>
            {sentences.map((sentence) => {
              const timing = timingForSentence(sentence, accentMode);
              const canSeek = typeof timing?.start === "number" || typeof sentence.start === "number";
              const isActive = activeSentenceId === sentence.id;
              return (
                <Pressable
                  accessibilityRole="button"
                  disabled={!canSeek}
                  key={sentence.id}
                  onPress={() => onSentencePress(sentence)}
                  style={[styles.sentenceBlock, isActive && styles.sentenceBlockActive]}
                >
                  {showEnglish ? (
                    <LongPressableEnglishText
                      highlightedWords={markers}
                      onLongPressWord={onLongPressWord}
                      onPress={canSeek ? () => onSentencePress(sentence) : undefined}
                      style={styles.englishText}
                      text={sentence.en}
                    />
                  ) : null}
                  {showJapanese ? (
                    <Text style={[styles.japaneseText, !showEnglish && styles.japaneseOnly]}>{sentence.ja}</Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

function TutorSelectModal({
  onClose,
  onSelect,
  submitting,
  visible,
}: {
  onClose: () => void;
  onSelect: (tutorId: TutorOption["id"]) => void;
  submitting: boolean;
  visible: boolean;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.tutorModalBackdrop}>
        <View style={styles.tutorModal}>
          <View style={styles.tutorModalHeader}>
            <View style={styles.tutorModalHeading}>
              <Text style={styles.tutorModalEyebrow}>AIチューター</Text>
              <Text style={styles.tutorModalTitle}>誰に添削してもらいますか？</Text>
              <Text style={styles.tutorModalText}>選んだチューターの目線で、今回の録音をチェックします。</Text>
            </View>
            <Pressable accessibilityLabel="チューター選択を閉じる" accessibilityRole="button" onPress={onClose} style={styles.tutorModalClose}>
              <Text style={styles.tutorModalCloseText}>×</Text>
            </Pressable>
          </View>
          <View style={styles.tutorOptionList}>
            {tutorOptions.map((tutor) => (
              <Pressable
                accessibilityRole="button"
                disabled={submitting}
                key={tutor.id}
                onPress={() => onSelect(tutor.id)}
                style={[styles.tutorOptionCard, { backgroundColor: tutor.accentColor }, submitting && styles.disabledButton]}
              >
                <Image source={tutor.image} style={styles.tutorOptionImage} />
                <View style={styles.tutorOptionCopy}>
                  <Text style={styles.tutorOptionName}>{tutor.name}</Text>
                  <Text style={styles.tutorOptionRole}>{tutor.role}</Text>
                  <Text style={styles.tutorOptionDescription}>{tutor.description}</Text>
                </View>
                <Text style={styles.tutorOptionArrow}>›</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function FeedbackSummary({
  onOpenPronunciationTip,
  submission,
}: {
  onOpenPronunciationTip: (tipId: string) => void;
  submission: MobileSubmission;
}) {
  if (!submission.feedback) {
    return null;
  }
  const score = Math.round(
    (submission.feedback.accuracyScore + submission.feedback.fluencyScore + submission.feedback.completenessScore) / 3,
  );
  const goodPoints = submission.feedback.goodPoints ?? [];
  const developmentPoints = submission.feedback.developmentPoints ?? [];
  const improvementPoints = submission.feedback.improvementPoints ?? [];
  return (
    <View style={styles.feedbackBox}>
      <View style={styles.scoreCard}>
        <View>
          <Text style={styles.scoreLabel}>総合スコア</Text>
          <View style={styles.scoreBar}>
            <View style={[styles.scoreBarFill, { width: `${Math.min(100, Math.max(0, score))}%` }]} />
          </View>
        </View>
        <Text style={styles.feedbackScore}>{score}</Text>
      </View>

      <View style={styles.scoreDetailList}>
        <ScoreDetail label="Accuracy" meaning="正確さ" score={submission.feedback.accuracyScore} />
        <ScoreDetail label="Fluency" meaning="流暢さ" score={submission.feedback.fluencyScore} />
        <ScoreDetail label="Completeness" meaning="完成度" score={submission.feedback.completenessScore} />
      </View>

      {improvementPoints.length ? (
        <View style={styles.feedbackSection}>
          <Text style={styles.feedbackSectionTitle}>前回からの改善</Text>
          {improvementPoints.map((point) => (
            <View key={`${point.focusType ?? point.word}-${point.currentScore}`} style={styles.improvementCard}>
              <Text style={styles.improvementMessage}>{point.message}</Text>
              <Text style={styles.improvementWord}>{point.word}</Text>
              <Text style={styles.improvementMeta}>
                {point.focusLabel ? `${point.focusLabel} / ` : null}前回の指摘: {point.previousReason} / 今回 {point.currentScore}点
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <FeedbackPointCards markers={submission.feedback.goodWords ?? []} points={goodPoints} title="Good Point" tone="good" />
      <FeedbackPointCards
        markers={submission.feedback.focusWords ?? []}
        onOpenPronunciationTip={onOpenPronunciationTip}
        points={developmentPoints}
        title="気になったところ"
        tone="focus"
      />

      {submission.feedback.aiComment ? (
        <View style={styles.commentBox}>
          <Text style={styles.commentTitle}>コーチコメント</Text>
          <Text style={styles.commentText}>{submission.feedback.aiComment}</Text>
        </View>
      ) : null}
      {submission.feedback.nextFocus ? (
        <View style={styles.nextFocusBox}>
          <Text style={styles.nextFocusTitle}>次回のフォーカス</Text>
          <Text style={styles.nextFocusText}>{submission.feedback.nextFocus}</Text>
        </View>
      ) : null}
    </View>
  );
}

function ArticleSubmissionHistory({
  expandedSubmissionId,
  error,
  loading,
  onToggleSubmission,
  onOpenPronunciationTip,
  submissions,
}: {
  expandedSubmissionId: string | null;
  error: string | null;
  loading: boolean;
  onToggleSubmission: (submission: MobileSubmission) => void;
  onOpenPronunciationTip: (tipId: string) => void;
  submissions: MobileSubmission[];
}) {
  const visibleSubmissions = submissions.filter((submission) => submission.status === "completed" && submission.feedback);

  return (
    <View style={styles.articleHistoryPanel}>
      <Text style={styles.panelTitle}>過去の添削結果</Text>
      {loading ? <Text style={styles.panelText}>読み込み中...</Text> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {!loading && !error && !visibleSubmissions.length ? (
        <Text style={styles.panelText}>この教材の添削結果はまだありません。</Text>
      ) : null}
      {visibleSubmissions.map((submission) => {
        const isExpanded = expandedSubmissionId === submission.id;
        return (
          <View key={submission.id} style={styles.historyItem}>
            <Pressable
              accessibilityRole="button"
              onPress={() => onToggleSubmission(submission)}
              style={[styles.historyRow, isExpanded && styles.historyRowActive]}
            >
              <View style={styles.historyText}>
                <Text style={styles.historyTitle}>添削結果</Text>
                <Text style={styles.historyMeta}>{formatHistoryDate(submission.createdAt)}</Text>
              </View>
              <View style={styles.historyRight}>
                <Text style={styles.historyScore}>総合 {overallScore(submission.feedback!)}</Text>
                <Text style={styles.historyToggle}>{isExpanded ? "閉じる" : "見る"}</Text>
              </View>
            </Pressable>
            {isExpanded ? (
              <View style={styles.historyDetail}>
                <FeedbackSummary onOpenPronunciationTip={onOpenPronunciationTip} submission={submission} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function overallScore(feedback: NonNullable<MobileSubmission["feedback"]>) {
  return Math.round((feedback.accuracyScore + feedback.fluencyScore + feedback.completenessScore) / 3);
}

function formatHistoryDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("ja-JP", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
  }).format(date);
}

function feedbackMarkersForSubmission(submission: MobileSubmission): HighlightedWord[] {
  const explicitFocusWords = (submission.feedback?.focusWords ?? [])
    .map((item) => normalizeLookupWord(item.word))
    .filter(Boolean);
  const focusWords = new Set(
    (explicitFocusWords.length ? explicitFocusWords : (submission.feedback?.problemWords ?? [])
      .map((item) => normalizeLookupWord(item.word))
      .filter(Boolean)),
  );
  const explicitGoodWords = (submission.feedback?.goodWords ?? [])
    .map((item) => normalizeLookupWord(item.word))
    .filter(Boolean);
  const goodWords = explicitGoodWords.length ? new Set(explicitGoodWords) : extractGoodWords(submission.azureRawJson, focusWords);

  return [
    ...Array.from(goodWords).map((word) => ({
      style: styles.goodWordMarker,
      tone: "good" as const,
      word,
    })),
    ...Array.from(focusWords).map((word) => ({
      style: styles.focusWordMarker,
      tone: "focus" as const,
      word,
    })),
  ];
}

function extractGoodWords(rawJson: unknown, excludedWords: Set<string>) {
  const words = new Set<string>();
  const nbest = isRecord(rawJson) && Array.isArray(rawJson.NBest) ? rawJson.NBest : [];
  const first = nbest[0];
  const rawWords = isRecord(first) && Array.isArray(first.Words) ? first.Words : [];

  rawWords.forEach((item) => {
    if (!isRecord(item)) return;
    const word = normalizeLookupWord(String(item.Word ?? ""));
    const assessment = item.PronunciationAssessment;
    const score = isRecord(assessment) ? Number(assessment.AccuracyScore ?? 0) : 0;
    if (word.length >= 3 && score >= 88 && !excludedWords.has(word) && !commonFunctionWords.has(word)) {
      words.add(word);
    }
  });

  return new Set(Array.from(words).slice(0, 5));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const commonFunctionWords = new Set([
  "and",
  "are",
  "for",
  "from",
  "has",
  "have",
  "her",
  "his",
  "is",
  "of",
  "that",
  "the",
  "their",
  "this",
  "to",
  "was",
  "were",
  "with",
  "you",
]);

function ScoreDetail({ label, meaning, score }: { label: string; meaning: string; score: number }) {
  return (
    <View style={styles.scoreDetailRow}>
      <View style={styles.scoreDetailHeading}>
        <Text style={styles.scoreDetailLabel}>{label}</Text>
        <Text style={styles.scoreDetailMeaning}>{meaning}</Text>
      </View>
      <Text style={styles.scoreDetailValue}>{score}</Text>
      <View style={styles.scoreDetailBar}>
        <View style={[styles.scoreDetailBarFill, { width: `${Math.min(100, Math.max(0, score))}%` }]} />
      </View>
    </View>
  );
}

function FeedbackPointCards({
  markers,
  onOpenPronunciationTip,
  points,
  title,
  tone,
}: {
  markers?: { focusTypes?: string[]; pointIndex?: number; tipIds?: string[]; word: string }[];
  onOpenPronunciationTip?: (tipId: string) => void;
  points: string[];
  title: string;
  tone: "good" | "focus";
}) {
  if (!points.length) {
    return null;
  }
  return (
    <View style={styles.feedbackSection}>
      <Text style={[styles.feedbackSectionTitle, tone === "focus" && styles.feedbackSectionTitleFocus]}>{title}</Text>
      {points.slice(0, 2).map((point, index) => (
        <View key={`${tone}-${point}`} style={styles.feedbackPointCard}>
          <Text style={[styles.feedbackChip, tone === "focus" && styles.feedbackChipFocus]}>
            {tone === "good" ? "Good" : "Focus"}
          </Text>
          <Text style={styles.feedbackPointText}>{point}</Text>
          {markers?.some((marker) => marker.pointIndex === index) ? (
            <View style={styles.feedbackMarkerRow}>
              {markers
                .filter((marker) => marker.pointIndex === index)
                .slice(0, 3)
                .map((marker) => (
                  <Text
                    key={`${tone}-${index}-${marker.word}`}
                    style={[styles.feedbackMarkerChip, tone === "focus" && styles.feedbackMarkerChipFocus]}
                  >
                    {marker.word}
                  </Text>
                ))}
            </View>
          ) : null}
          <FeedbackFocusTypeChips markers={(markers ?? []).filter((marker) => marker.pointIndex === index)} />
          {tone === "focus" && onOpenPronunciationTip ? (
            <PronunciationTipLinks
              markers={(markers ?? []).filter((marker) => marker.pointIndex === index)}
              onOpenPronunciationTip={onOpenPronunciationTip}
            />
          ) : null}
        </View>
      ))}
    </View>
  );
}

function FeedbackFocusTypeChips({ markers }: { markers: { focusTypes?: string[] }[] }) {
  const types = Array.from(new Set(markers.flatMap((marker) => marker.focusTypes ?? [])));
  if (!types.length) {
    return null;
  }
  return (
    <View style={styles.feedbackMarkerRow}>
      {types.slice(0, 3).map((type) => (
        <Text key={type} style={styles.feedbackFocusTypeChip}>
          {focusTypeLabel(type)}
        </Text>
      ))}
    </View>
  );
}

function focusTypeLabel(type: string) {
  return focusTypeLabels[type] ?? type;
}

const focusTypeLabels: Record<string, string> = {
  assimilation: "同化",
  chunking: "意味のかたまり",
  contraction: "短縮",
  final_consonant: "語末子音",
  flap_t: "フラップT",
  intonation: "抑揚",
  linking: "リンキング",
  r_l: "r/l",
  reduction: "消失・脱落",
  rhythm: "強弱リズム",
  schwa: "曖昧母音",
  th: "th",
  v_b: "v/b",
  weak_form: "弱形",
};

function PronunciationTipLinks({
  markers,
  onOpenPronunciationTip,
}: {
  markers: { tipIds?: string[] }[];
  onOpenPronunciationTip: (tipId: string) => void;
}) {
  const tipIds = Array.from(new Set(markers.flatMap((marker) => marker.tipIds ?? [])));
  if (!tipIds.length) {
    return null;
  }

  return (
    <View style={styles.tipLinkRow}>
      {tipIds.slice(0, 2).map((tipId) => {
        const tip = getPronunciationTipById(tipId);
        if (!tip) return null;
        return (
          <Pressable
            accessibilityRole="button"
            key={tip.id}
            onPress={() => onOpenPronunciationTip(tip.id)}
            style={styles.tipLinkButton}
          >
            <Text style={styles.tipLinkText}>発声のコツ: {tip.title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function PronunciationTipModal({ onClose, tipId }: { onClose: () => void; tipId: string | null }) {
  const tip = tipId ? getPronunciationTipById(tipId) : undefined;
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(tip)}>
      <View style={styles.tipModalBackdrop}>
        <View style={styles.tipModal}>
          <View style={styles.tipModalHeader}>
            <View style={styles.tipModalHeading}>
              <Text style={styles.tipModalEyebrow}>発声のコツ</Text>
              <Text style={styles.tipModalTitle}>{tip?.title}</Text>
            </View>
            <Pressable accessibilityLabel="発声のコツを閉じる" accessibilityRole="button" onPress={onClose} style={styles.tipModalClose}>
              <Text style={styles.tipModalCloseText}>×</Text>
            </Pressable>
          </View>
          {tip ? (
            <View style={styles.tipModalBody}>
              <Text style={styles.tipDescription}>{tip.shortDescription}</Text>
              <View style={styles.tipSection}>
                <Text style={styles.tipSectionTitle}>口・舌・息の使い方</Text>
                <Text style={styles.tipSectionText}>{tip.mouthPosition}</Text>
              </View>
              <View style={styles.tipSection}>
                <Text style={styles.tipSectionTitle}>練習例</Text>
                <View style={styles.tipExampleRow}>
                  {tip.practiceExamples.slice(0, 5).map((example) => (
                    <Text key={example} style={styles.tipExampleChip}>
                      {example}
                    </Text>
                  ))}
                </View>
              </View>
              <View style={styles.tipSection}>
                <Text style={styles.tipSectionTitle}>よくあるミス</Text>
                {tip.commonMistakes.map((mistake) => (
                  <Text key={mistake} style={styles.tipMistakeText}>・{mistake}</Text>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function SegmentButton({
  active,
  disabled,
  label,
  onPress,
}: {
  active: boolean;
  disabled?: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled), selected: active }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.segmentButton, active && styles.segmentButtonActive, disabled && styles.segmentButtonDisabled]}
    >
      <Text style={[styles.segmentButtonText, active && styles.segmentButtonTextActive, disabled && styles.segmentButtonTextDisabled]}>{label}</Text>
    </Pressable>
  );
}

function audioSourceForArticle(article: Article, accentMode: AccentMode) {
  return article.audioSources?.[accentMode] ?? article.audioUrl ?? article.audioSources?.us ?? article.audioSources?.uk ?? null;
}

function timingForSentence(sentence: ArticleSentence, accentMode: AccentMode) {
  const accentTiming = sentence.timings?.[accentMode];
  if (typeof accentTiming?.start === "number" && typeof accentTiming.end === "number") {
    return accentTiming;
  }
  if (typeof sentence.start === "number" && typeof sentence.end === "number") {
    return { start: sentence.start, end: sentence.end };
  }
  return accentTiming;
}

function formatMillis(value: number) {
  const totalSeconds = Math.max(0, Math.floor(value / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = `${totalSeconds % 60}`.padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function wait(milliseconds: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function loadExpoAudio() {
  try {
    // expo-audio is optional in older development builds, so this must stay lazy.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-audio") as ExpoAudioModule;
  } catch {
    return null;
  }
}

const styles = StyleSheet.create({
  articleHistoryPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    gap: 6,
    marginTop: 14,
    padding: 16,
  },
  backButton: {
    alignItems: "center",
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  backIcon: {
    color: colors.text,
    fontSize: 42,
    fontWeight: "400",
    lineHeight: 42,
  },
  date: {
    color: colors.mutedSoft,
    fontFamily: fonts.en,
    fontSize: 13,
    fontWeight: "400",
    marginTop: 12,
  },
  completedButton: {
    backgroundColor: colors.muted,
  },
  description: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 23,
    marginTop: 10,
  },
  emptyBox: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  disabledButton: {
    opacity: 0.55,
  },
  englishText: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 20,
    fontWeight: "400",
    lineHeight: 31,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    paddingHorizontal: 18,
  },
  headerSpacer: {
    height: 34,
    width: 34,
  },
  headerTitle: {
    color: colors.text,
    flex: 1,
    fontFamily: fonts.en,
    fontSize: 22,
    fontWeight: "400",
    textAlign: "center",
  },
  hero: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 14,
    padding: 18,
  },
  historyMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
    marginTop: 4,
  },
  historyItem: {
    borderTopColor: colors.line,
    borderTopWidth: 1,
    marginTop: 6,
  },
  historyDetail: {
    paddingTop: 10,
  },
  historyRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 13,
  },
  historyRowActive: {
    paddingBottom: 8,
  },
  historyRight: {
    alignItems: "flex-end",
    gap: 4,
  },
  historyScore: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: "400",
  },
  historyToggle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
  },
  historyText: {
    flex: 1,
    paddingRight: 12,
  },
  historyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "400",
  },
  japaneseText: {
    color: colors.muted,
    fontSize: 16,
    fontWeight: "400",
    lineHeight: 27,
    marginTop: 12,
  },
  japaneseOnly: {
    marginTop: 0,
  },
  listeningPracticeNote: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 22,
    marginTop: 14,
    padding: 16,
  },
  scoreCard: {
    alignItems: "center",
    backgroundColor: "#f5faff",
    borderColor: "#d9e8f6",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 14,
    justifyContent: "space-between",
    padding: 14,
  },
  scoreLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
  },
  scoreBar: {
    backgroundColor: "#dbeafe",
    borderRadius: 999,
    height: 8,
    marginTop: 10,
    overflow: "hidden",
    width: 150,
  },
  scoreBarFill: {
    backgroundColor: colors.blueStrong,
    borderRadius: 999,
    height: "100%",
  },
  scoreDetailList: {
    backgroundColor: "#ffffff",
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    padding: 14,
  },
  scoreDetailRow: {
    gap: 7,
  },
  scoreDetailHeading: {
    alignItems: "baseline",
    flexDirection: "row",
    gap: 8,
    justifyContent: "space-between",
  },
  scoreDetailLabel: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 15,
    fontWeight: "400",
  },
  scoreDetailMeaning: {
    color: colors.muted,
    flex: 1,
    fontSize: 13,
    fontWeight: "400",
  },
  scoreDetailValue: {
    color: colors.blueStrong,
    fontFamily: fonts.en,
    fontSize: 18,
    fontWeight: "400",
    position: "absolute",
    right: 0,
    top: -2,
  },
  scoreDetailBar: {
    backgroundColor: "#edf5ff",
    borderRadius: 999,
    height: 6,
    overflow: "hidden",
  },
  scoreDetailBarFill: {
    backgroundColor: colors.blue,
    borderRadius: 999,
    height: "100%",
  },
  feedbackBox: {
    backgroundColor: colors.surfaceBlue,
    borderColor: "#d9e8f6",
    borderRadius: 18,
    borderWidth: 1,
    gap: 14,
    marginTop: 14,
    padding: 14,
  },
  focusWordMarker: {
    backgroundColor: "#f9dce5",
    borderRadius: 6,
    color: colors.text,
  },
  focusPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    gap: 10,
    marginTop: 14,
    padding: 16,
  },
  focusList: {
    gap: 8,
  },
  focusCard: {
    backgroundColor: colors.surfaceBlue,
    borderColor: "#d9e8f6",
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
    padding: 12,
  },
  focusCardHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "space-between",
  },
  focusType: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
  },
  focusTarget: {
    color: colors.text,
    flexShrink: 1,
    fontFamily: fonts.en,
    fontSize: 15,
    fontWeight: "400",
    textAlign: "right",
  },
  focusSound: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 20,
  },
  focusDescription: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
  },
  feedbackChip: {
    alignSelf: "flex-start",
    backgroundColor: "#58b4bf",
    borderRadius: 999,
    color: "#ffffff",
    fontFamily: fonts.en,
    fontSize: 13,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  feedbackChipFocus: {
    backgroundColor: "#f5c9d3",
    color: "#7f3447",
  },
  feedbackPointCard: {
    backgroundColor: "#f8fbff",
    borderColor: colors.line,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    padding: 14,
  },
  feedbackPointText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 24,
  },
  feedbackMarkerChip: {
    backgroundColor: "#def6e8",
    borderRadius: 999,
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 12,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  feedbackMarkerChipFocus: {
    backgroundColor: "#f9dce5",
  },
  feedbackFocusTypeChip: {
    backgroundColor: colors.surfaceBlue,
    borderColor: "#d9e8f6",
    borderRadius: 999,
    borderWidth: 1,
    color: colors.blueStrong,
    fontSize: 12,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  feedbackMarkerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  feedbackScore: {
    color: colors.blueStrong,
    fontFamily: fonts.en,
    fontSize: 46,
    fontWeight: "400",
    lineHeight: 50,
  },
  feedbackSection: {
    gap: 10,
  },
  feedbackSectionTitle: {
    color: "#58b4bf",
    fontSize: 18,
    fontWeight: "400",
  },
  feedbackSectionTitleFocus: {
    color: "#b85f73",
  },
  goodWordMarker: {
    backgroundColor: "#def6e8",
    borderRadius: 6,
    color: colors.text,
  },
  improvementCard: {
    backgroundColor: "#ffffff",
    borderColor: colors.line,
    borderRadius: 14,
    borderWidth: 1,
    gap: 5,
    padding: 14,
  },
  improvementMessage: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
  },
  improvementMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 18,
  },
  improvementWord: {
    color: colors.blueStrong,
    fontFamily: fonts.en,
    fontSize: 18,
    fontWeight: "400",
  },
  commentBox: {
    backgroundColor: "#eef0d9",
    borderRadius: 14,
    gap: 8,
    padding: 14,
  },
  commentText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 23,
  },
  commentTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
  },
  nextFocusBox: {
    backgroundColor: "#d7ff6b",
    borderRadius: 14,
    gap: 8,
    padding: 14,
  },
  nextFocusText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 23,
  },
  nextFocusTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
  },
  metaPill: {
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    color: colors.blueStrong,
    fontSize: 12,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  panelText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
    marginTop: 4,
  },
  panelTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "400",
  },
  countdownLayer: {
    alignItems: "center",
    backgroundColor: "rgba(77, 148, 223, 0.92)",
    borderRadius: 24,
    bottom: 0,
    justifyContent: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 2,
  },
  countdownNumber: {
    color: "#ffffff",
    fontFamily: fonts.en,
    fontSize: 72,
    fontWeight: "400",
    lineHeight: 78,
  },
  dockCtaButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 18,
    justifyContent: "center",
    marginTop: 10,
    minHeight: 50,
  },
  dockCtaText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "400",
  },
  dockErrorText: {
    color: "#C64D68",
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 18,
    marginTop: 8,
  },
  dockIconButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    height: 48,
    justifyContent: "center",
    width: 50,
  },
  dockIconButtonPrimary: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
    width: 58,
  },
  dockIconText: {
    color: colors.muted,
    fontFamily: fonts.en,
    fontSize: 16,
    fontWeight: "400",
  },
  dockIconTextPrimary: {
    color: "#ffffff",
    fontSize: 21,
  },
  dockRecordButton: {
    alignItems: "center",
    backgroundColor: "#e3f7ea",
    borderColor: "#bde8cd",
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 48,
  },
  dockRecordButtonText: {
    color: "#347a50",
    fontSize: 15,
    fontWeight: "400",
  },
  dockStopButton: {
    backgroundColor: "#FDE2EA",
    borderColor: "#f2b9c8",
  },
  paragraph: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  practiceControlRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  practiceDock: {
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    bottom: 14,
    left: 12,
    padding: 12,
    position: "absolute",
    right: 12,
    shadowColor: "#102033",
    shadowOffset: { height: 10, width: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 24,
    zIndex: 5,
  },
  practiceDockTitle: {
    color: colors.text,
    flex: 1,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 18,
  },
  practiceDockTop: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  recordingPlaybackButton: {
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  recordingPlaybackText: {
    color: colors.blueStrong,
    fontSize: 12,
    fontWeight: "400",
  },
  reader: {
    gap: 12,
  },
  screen: {
    flex: 1,
  },
  sentenceBlock: {
    borderRadius: 14,
    padding: 8,
  },
  sentenceBlockActive: {
    backgroundColor: colors.surfaceBlue,
  },
  segmentButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 48,
  },
  segmentButtonActive: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
  },
  segmentButtonDisabled: {
    opacity: 0.42,
  },
  segmentButtonText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
  },
  segmentButtonTextActive: {
    color: "#ffffff",
  },
  segmentButtonTextDisabled: {
    color: colors.muted,
  },
  segmentRow: {
    flexDirection: "row",
    gap: 8,
  },
  settingsBlock: {
    gap: 10,
    marginBottom: 14,
  },
  stopButtonText: {
    color: "#C64D68",
  },
  tutorModalBackdrop: {
    alignItems: "center",
    backgroundColor: "rgba(23, 32, 47, 0.32)",
    flex: 1,
    justifyContent: "center",
    padding: 18,
  },
  tutorModal: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    gap: 18,
    padding: 18,
    width: "100%",
  },
  tutorModalClose: {
    alignItems: "center",
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  tutorModalCloseText: {
    color: colors.text,
    fontSize: 30,
    fontWeight: "400",
    lineHeight: 32,
  },
  tutorModalEyebrow: {
    color: colors.blueStrong,
    fontFamily: fonts.en,
    fontSize: 12,
    fontWeight: "400",
    letterSpacing: 0,
  },
  tutorModalHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  tutorModalHeading: {
    flex: 1,
    paddingRight: 10,
  },
  tutorModalText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 6,
  },
  tutorModalTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "400",
    lineHeight: 27,
    marginTop: 5,
  },
  tutorOptionArrow: {
    color: colors.muted,
    fontSize: 30,
    fontWeight: "400",
  },
  tutorOptionCard: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 13,
    minHeight: 112,
    padding: 14,
  },
  tutorOptionCopy: {
    flex: 1,
  },
  tutorOptionDescription: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 18,
    marginTop: 5,
  },
  tutorOptionImage: {
    borderRadius: 18,
    height: 70,
    width: 70,
  },
  tutorOptionList: {
    gap: 10,
  },
  tutorOptionName: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "400",
  },
  tutorOptionRole: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
    marginTop: 3,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 28,
    fontWeight: "400",
    lineHeight: 35,
    marginTop: 12,
  },
  tipDescription: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 22,
  },
  tipExampleChip: {
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 13,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  tipExampleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  tipLinkButton: {
    alignSelf: "flex-start",
    backgroundColor: "#fff3c9",
    borderColor: "#f3df9f",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  tipLinkRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  tipLinkText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "400",
  },
  tipMistakeText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
  },
  tipModal: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    gap: 16,
    maxHeight: "82%",
    padding: 18,
    width: "100%",
  },
  tipModalBackdrop: {
    alignItems: "center",
    backgroundColor: "rgba(23, 32, 47, 0.32)",
    flex: 1,
    justifyContent: "center",
    padding: 18,
  },
  tipModalBody: {
    gap: 14,
  },
  tipModalClose: {
    alignItems: "center",
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  tipModalCloseText: {
    color: colors.text,
    fontSize: 30,
    fontWeight: "400",
    lineHeight: 32,
  },
  tipModalEyebrow: {
    color: colors.blueStrong,
    fontSize: 12,
    fontWeight: "400",
  },
  tipModalHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  tipModalHeading: {
    flex: 1,
    paddingRight: 10,
  },
  tipModalTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "400",
    lineHeight: 29,
    marginTop: 4,
  },
  tipSection: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    padding: 13,
  },
  tipSectionText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 22,
  },
  tipSectionTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "400",
  },
  errorText: {
    color: "#C64D68",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 19,
    marginTop: 10,
  },
});
