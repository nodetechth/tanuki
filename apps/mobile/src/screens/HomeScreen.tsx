import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { fetchRemoteWordFolders, type RemoteWordFolder } from "../api/savedWords";
import type { MobileSubmission } from "../api/submissions";
import { AppScrollView } from "../components/AppScrollView";
import { SectionCard } from "../components/SectionCard";
import { SettingsIcon } from "../components/SettingsIcon";
import { useArticles } from "../hooks/useArticles";
import type { AuthState } from "../hooks/useAuth";
import { useSubmissionDashboard } from "../hooks/useSubmissionDashboard";
import { features } from "../features";
import { errorMessageFromUnknown } from "../lib/errorMessages";
import { colors, fonts } from "../theme";
import type { Article } from "../types";

type HomeScreenProps = {
  auth: AuthState;
  onOpenSettings: () => void;
  onOpenRecommendedArticle: (tab: "shadowing" | "listening", articleId: string) => void;
  onStartPractice: () => void;
  onStartWordReview: () => void;
  visible: boolean;
};

export function HomeScreen({
  auth,
  onOpenRecommendedArticle,
  onOpenSettings,
  onStartPractice,
  onStartWordReview,
  visible,
}: HomeScreenProps) {
  const dashboard = useSubmissionDashboard(features.shadowingFeedback ? auth.session?.access_token : null);
  const shadowingArticles = useArticles("shadowing", auth.session?.access_token);
  const listeningArticles = useArticles("listening", auth.session?.access_token);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const [hiddenFailedSubmissionIds, setHiddenFailedSubmissionIds] = useState<string[]>([]);
  const [loginDays, setLoginDays] = useState<string[]>([]);
  const [wordFoldersForReview, setWordFoldersForReview] = useState<RemoteWordFolder[]>([]);
  const [wordReviewError, setWordReviewError] = useState<string | null>(null);
  const calendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth]);
  const markedLoginDays = useMemo(() => new Set(loginDays), [loginDays]);
  const wordReviewSummary = useMemo(() => buildWordReviewSummary(wordFoldersForReview), [wordFoldersForReview]);
  const streak = calculateStreak(loginDays);
  const visibleSubmissions = useMemo(
    () =>
      dashboard.submissions.filter(
        (item) =>
          item.status === "completed" ||
          (isStaleProcessingFailure(item) && !hiddenFailedSubmissionIds.includes(item.id)),
      ),
    [dashboard.submissions, hiddenFailedSubmissionIds],
  );
  const recentImprovementPoints = useMemo(
    () => buildRecentImprovementPoints(visibleSubmissions),
    [visibleSubmissions],
  );
  const recommendedShadowing = useMemo(
    () => buildShadowingRecommendation(shadowingArticles.articles, visibleSubmissions),
    [shadowingArticles.articles, visibleSubmissions],
  );
  const recommendedListening = useMemo(
    () => buildListeningRecommendation(listeningArticles.articles),
    [listeningArticles.articles],
  );
  const wordReviewCompleted = Boolean(auth.user && wordReviewSummary.totalWords > 0 && wordReviewSummary.totalDue === 0);
  const shadowingCompletedToday = features.shadowingFeedback
    ? hasTodayShadowingSubmission(visibleSubmissions, shadowingArticles.articles)
    : hasTodayShadowingCompletion(shadowingArticles.articles);
  const practiceSummary = useMemo(
    () => buildCompletionSummary([...shadowingArticles.articles, ...listeningArticles.articles]),
    [listeningArticles.articles, shadowingArticles.articles],
  );
  const listeningCompletedToday = hasTodayListeningCompletion(listeningArticles.articles);

  useEffect(() => {
    let cancelled = false;

    async function recordLoginDay() {
      if (!auth.user?.id) {
        setLoginDays([]);
        return;
      }

      const storageKey = `tanuki-login-days-${auth.user.id}`;
      const today = dateKey(new Date());
      const storedValue = await AsyncStorage.getItem(storageKey);
      const storedDays = parseLoginDays(storedValue);
      const nextDays = Array.from(new Set([...storedDays, today])).sort();
      await AsyncStorage.setItem(storageKey, JSON.stringify(nextDays));

      if (!cancelled) {
        setLoginDays(nextDays);
      }
    }

    void recordLoginDay();

    return () => {
      cancelled = true;
    };
  }, [auth.user?.id]);

  useEffect(() => {
    let cancelled = false;

    async function loadWordReviewSummary() {
      if (!visible || !auth.user?.id) {
        setWordFoldersForReview([]);
        return;
      }

      try {
        setWordReviewError(null);
        const folders = await fetchRemoteWordFolders(auth.user.id);
        if (!cancelled) {
          setWordFoldersForReview(folders);
        }
      } catch (error) {
        if (!cancelled) {
          setWordReviewError(errorMessageFromUnknown(error, "単語復習を取得できませんでした。", "E-WORD-002"));
        }
      }
    }

    void loadWordReviewSummary();

    return () => {
      cancelled = true;
    };
  }, [auth.user?.id, visible]);

  useEffect(() => {
    let cancelled = false;

    async function loadHiddenFailedSubmissions() {
      if (!auth.user?.id) {
        setHiddenFailedSubmissionIds([]);
        return;
      }
      const value = await AsyncStorage.getItem(hiddenFailedSubmissionKey(auth.user.id));
      if (!cancelled) {
        setHiddenFailedSubmissionIds(parseHiddenSubmissionIds(value));
      }
    }

    void loadHiddenFailedSubmissions();

    return () => {
      cancelled = true;
    };
  }, [auth.user?.id]);

  const hideFailedSubmission = (submissionId: string) => {
    if (!auth.user?.id) return;
    Alert.alert("失敗した履歴を削除しますか？", "この端末の直近の添削履歴から非表示にします。", [
      { style: "cancel", text: "キャンセル" },
      {
        onPress: () => {
          setHiddenFailedSubmissionIds((current) => {
            const next = Array.from(new Set([...current, submissionId]));
            void AsyncStorage.setItem(hiddenFailedSubmissionKey(auth.user!.id), JSON.stringify(next));
            return next;
          });
        },
        style: "destructive",
        text: "削除",
      },
    ]);
  };

  return (
    <AppScrollView>
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <Text style={styles.logo}>tanuki</Text>
          <Pressable accessibilityLabel="設定を開く" accessibilityRole="button" onPress={onOpenSettings} style={styles.settingsButton}>
            <SettingsIcon />
          </Pressable>
        </View>
      </View>

      <View style={styles.streakPanel}>
        <Text style={styles.streakValue}>{streak}日連続学習中</Text>
        <Text style={styles.streakNote}>
          {auth.user ? "今日のログインを記録しました" : "ログインすると学習日が記録されます"}
        </Text>
      </View>

      <View style={styles.calendarPanel}>
        <View style={styles.calendarHeader}>
          <Pressable
            accessibilityLabel="前の月"
            accessibilityRole="button"
            onPress={() => setCalendarMonth((current) => addMonths(current, -1))}
            style={styles.monthButton}
          >
            <Text style={styles.monthButtonText}>‹</Text>
          </Pressable>
          <Text style={styles.monthLabel}>{monthLabel(calendarMonth)}</Text>
          <Pressable
            accessibilityLabel="次の月"
            accessibilityRole="button"
            onPress={() => setCalendarMonth((current) => addMonths(current, 1))}
            style={styles.monthButton}
          >
            <Text style={styles.monthButtonText}>›</Text>
          </Pressable>
        </View>
        <View style={styles.weekdayRow}>
          {["日", "月", "火", "水", "木", "金", "土"].map((day) => (
            <Text key={day} style={styles.weekdayText}>{day}</Text>
          ))}
        </View>
        <View style={styles.calendarGrid}>
          {calendarDays.map((day, index) => {
            const currentDate = day
              ? new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day)
              : null;
            const isMarked = currentDate ? markedLoginDays.has(dateKey(currentDate)) : false;
            return (
              <View
                key={`${calendarMonth.getFullYear()}-${calendarMonth.getMonth()}-${index}`}
                style={styles.calendarDay}
              >
                <View style={[styles.calendarDayMarker, isMarked ? styles.calendarDayMarked : null]}>
                  <Text style={[styles.calendarDayText, isMarked ? styles.calendarDayTextMarked : null]}>
                    {day ?? ""}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>

      <SectionCard title="今週の練習">
        {features.shadowingFeedback ? (
          <View style={styles.stats}>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>総添削回数</Text>
              <Text style={styles.statValue}>{dashboard.summary.totalCount}回</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>今週</Text>
              <Text style={styles.statValue}>{dashboard.summary.weekCount}回</Text>
            </View>
          </View>
        ) : (
          <View style={styles.stats}>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>完了した教材</Text>
              <Text style={styles.statValue}>{practiceSummary.totalCount}本</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>今週</Text>
              <Text style={styles.statValue}>{practiceSummary.weekCount}本</Text>
            </View>
          </View>
        )}
        <Pressable accessibilityRole="button" onPress={onStartPractice} style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>新しく練習する</Text>
        </Pressable>
      </SectionCard>

      <SectionCard right={wordReviewCompleted ? <CompletionBadge /> : null} title="今日の単語復習">
        {!auth.user ? (
          <Text style={styles.authNotice}>ログインすると、今日復習する単語を表示します。</Text>
        ) : wordReviewError ? (
          <Text style={styles.authError}>{wordReviewError}</Text>
        ) : (
          <>
            <View style={styles.wordReviewHero}>
              <Text style={styles.wordReviewCount}>{wordReviewSummary.totalDue}語</Text>
              <Text style={styles.wordReviewNote}>
                {wordReviewSummary.totalDue ? "今日復習すると定着しやすい単語です" : "今日の復習はありません"}
              </Text>
            </View>
            {wordReviewSummary.folders.length ? (
              <View style={styles.wordReviewFolderList}>
                {wordReviewSummary.folders.map((folder) => (
                  <View key={folder.id} style={styles.wordReviewFolderRow}>
                    <Text numberOfLines={1} style={styles.wordReviewFolderName}>{folder.name}</Text>
                    <Text style={styles.wordReviewFolderCount}>{folder.dueCount}語</Text>
                  </View>
                ))}
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={!wordReviewSummary.totalDue}
              onPress={onStartWordReview}
              style={[styles.primaryButton, !wordReviewSummary.totalDue ? styles.disabledButton : null]}
            >
              <Text style={styles.primaryButtonText}>今日の復習を始める</Text>
            </Pressable>
          </>
        )}
      </SectionCard>

      <SectionCard right={shadowingCompletedToday ? <CompletionBadge /> : null} title="今日のおすすめのシャドーイング">
        {recommendedShadowing ? (
          <RecommendationCard
            article={recommendedShadowing.article}
            note={recommendedShadowing.note}
            onPress={() => onOpenRecommendedArticle("shadowing", recommendedShadowing.article.id)}
          />
        ) : (
          <Text style={styles.authNotice}>おすすめできるシャドーイング教材を読み込み中です。</Text>
        )}
      </SectionCard>

      <SectionCard right={listeningCompletedToday ? <CompletionBadge /> : null} title="今日のおすすめリスニング">
        {recommendedListening ? (
          <RecommendationCard
            article={recommendedListening.article}
            note={recommendedListening.note}
            onPress={() => onOpenRecommendedArticle("listening", recommendedListening.article.id)}
          />
        ) : (
          <Text style={styles.authNotice}>おすすめできるリスニング教材を読み込み中です。</Text>
        )}
      </SectionCard>

      {features.shadowingFeedback ? (
      <>
      <SectionCard title="最近改善しているポイント">
        {!auth.user ? (
          <Text style={styles.authNotice}>ログインすると、添削履歴から伸びている音を表示します。</Text>
        ) : recentImprovementPoints.length ? (
          <View style={styles.improvementList}>
            {recentImprovementPoints.map((point) => (
              <View key={`${point.label}-${point.message}`} style={styles.improvementRow}>
                <Text style={styles.improvementLabel}>{point.label}</Text>
                <Text style={styles.improvementText}>{point.message}</Text>
                <Text style={styles.improvementMeta}>{point.sourceTitle}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.authNotice}>
            まだ改善ポイントはありません。2回以上添削すると、前回から伸びた音声変化が表示されます。
          </Text>
        )}
      </SectionCard>

      <SectionCard title="直近の添削履歴">
        {!auth.user ? (
          <Text style={styles.authNotice}>ログインすると、直近の添削履歴を表示します。</Text>
        ) : dashboard.loading ? (
          <Text style={styles.authNotice}>読み込み中...</Text>
        ) : dashboard.error ? (
          <Text style={styles.authError}>{dashboard.error}</Text>
        ) : visibleSubmissions.length ? (
          visibleSubmissions.slice(0, 5).map((item) => (
            <Pressable
              accessibilityRole={item.status === "failed" ? "button" : undefined}
              key={item.id}
              onPress={item.status === "failed" ? () => hideFailedSubmission(item.id) : undefined}
              style={styles.historyRow}
            >
              <View style={styles.historyText}>
                <Text numberOfLines={1} style={styles.historyTitle}>
                  {item.sourceTitle ?? item.sourceId}
                </Text>
                <Text style={styles.historyMeta}>{formatHistoryDate(item.createdAt)}</Text>
              </View>
              <Text style={item.status === "failed" ? styles.errorScore : styles.score}>
                {item.feedback ? `総合 ${overallScore(item.feedback)}` : statusLabel(item.status)}
              </Text>
            </Pressable>
          ))
        ) : (
          <Text style={styles.authNotice}>
            まだ提出履歴はありません。録音を提出するとここに追加されます。
          </Text>
        )}
      </SectionCard>
      </>
      ) : null}
    </AppScrollView>
  );
}

function RecommendationCard({
  article,
  note,
  onPress,
}: {
  article: Article;
  note: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.recommendationCard}>
      <Text numberOfLines={2} style={styles.recommendationTitle}>{article.title}</Text>
      <Text numberOfLines={2} style={styles.recommendationNote}>{note}</Text>
    </Pressable>
  );
}

function CompletionBadge() {
  return (
    <View accessibilityLabel="完了" style={styles.completionBadge}>
      <Text style={styles.completionIcon}>✿</Text>
      <Text style={styles.completionText}>完了</Text>
    </View>
  );
}

function dateKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Tokyo",
    year: "numeric",
  }).format(date);
}

function monthLabel(date: Date) {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "long",
    timeZone: "Asia/Tokyo",
    year: "numeric",
  }).format(date);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function buildCalendarDays(monthDate: Date) {
  const firstDay = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
  return [
    ...Array.from({ length: startOffset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
}

function calculateStreak(loginDays: string[]) {
  const marked = new Set(loginDays);
  let cursor = new Date();
  let streak = 0;

  while (marked.has(dateKey(cursor))) {
    streak += 1;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
  }

  return streak;
}

function parseLoginDays(value: string | null) {
  if (!value) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function hiddenFailedSubmissionKey(userId: string) {
  return `tanuki-hidden-failed-submissions-${userId}`;
}

function parseHiddenSubmissionIds(value: string | null) {
  if (!value) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function buildWordReviewSummary(folders: RemoteWordFolder[]) {
  const folderSummaries = folders
    .map((folder) => ({
      dueCount: folder.words.filter((word) => isDueToday(word.dueAt)).length,
      id: folder.id,
      name: folder.name,
    }))
    .filter((folder) => folder.dueCount > 0);

  return {
    folders: folderSummaries,
    totalDue: folderSummaries.reduce((sum, folder) => sum + folder.dueCount, 0),
    totalWords: folders.reduce((sum, folder) => sum + folder.words.length, 0),
  };
}

function hasTodayShadowingSubmission(submissions: MobileSubmission[], articles: Article[]) {
  const articleIds = new Set(articles.map((article) => article.id));
  if (!articleIds.size) return false;
  const today = dateKey(new Date());
  return submissions.some(
    (submission) =>
      articleIds.has(submission.sourceId) &&
      submission.status === "completed" &&
      isSameTokyoDate(submission.createdAt, today),
  );
}

function hasTodayShadowingCompletion(articles: Article[]) {
  const today = dateKey(new Date());
  return articles.some((article) => {
    if (article.contentType !== "shadowing" || !article.shadowingCompletedAt) return false;
    return isSameTokyoDate(article.shadowingCompletedAt, today);
  });
}

// 添削なしのリリース用：完了チェックした教材数（記事ごとに最新の完了日時で今週分を数える）
function buildCompletionSummary(articles: Article[]) {
  const weekStart = startOfTokyoWeek(new Date());
  let totalCount = 0;
  let weekCount = 0;
  for (const article of articles) {
    const completedAt = article.contentType === "shadowing" ? article.shadowingCompletedAt : article.readCompletedAt;
    if (!article.isCompleted && !completedAt) continue;
    totalCount += 1;
    const completedTime = completedAt ? new Date(completedAt).getTime() : Number.NaN;
    if (Number.isFinite(completedTime) && completedTime >= weekStart.getTime()) {
      weekCount += 1;
    }
  }
  return { totalCount, weekCount };
}

// 日本時間の今週月曜 0:00
function startOfTokyoWeek(now: Date) {
  const [year, month, day] = dateKey(now).split("-").map(Number);
  const tokyoMidnightUtc = Date.UTC(year, month - 1, day) - 9 * 60 * 60 * 1000;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  return new Date(tokyoMidnightUtc - daysSinceMonday * 24 * 60 * 60 * 1000);
}

function hasTodayListeningCompletion(articles: Article[]) {
  const today = dateKey(new Date());
  return articles.some((article) => {
    if (article.contentType !== "listening" || !article.readCompletedAt) return false;
    return isSameTokyoDate(article.readCompletedAt, today);
  });
}

function isSameTokyoDate(value: string, today: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return dateKey(date) === today;
}

function buildRecentImprovementPoints(submissions: MobileSubmission[]) {
  const seen = new Set<string>();
  return submissions
    .filter((submission) => submission.status === "completed" && submission.feedback)
    .flatMap((submission) =>
      (submission.feedback?.improvementPoints ?? []).map((point) => ({
        key: point.focusType ?? point.word,
        label: point.focusLabel ?? focusTypeLabel(point.focusType) ?? point.word,
        message: point.focusLabel
          ? point.message
          : `${point.word} が前回より聞き取りやすくなっています`,
        sourceTitle: submission.sourceTitle ?? submission.sourceId,
      })),
    )
    .filter((point) => {
      if (!point.key || seen.has(point.key)) return false;
      seen.add(point.key);
      return true;
    })
    .slice(0, 2);
}

function buildShadowingRecommendation(articles: Article[], submissions: MobileSubmission[]) {
  if (!articles.length) {
    return null;
  }
  const recentFocusTypes = collectRecentFocusTypes(submissions);
  const completedSubmissions = submissions.filter((submission) => submission.status === "completed" && submission.feedback);
  const scored = articles
    .map((article) => {
      const articleSubmissions = completedSubmissions.filter((submission) => submission.sourceId === article.id);
      const practiceCount = articleSubmissions.length;
      const latest = articleSubmissions[0];
      const latestScore = latest?.feedback ? overallScore(latest.feedback) : null;
      if (practiceCount >= 3) {
        return null;
      }

      const articleFocusTypes = article.shadowingFocus?.map((focus) => focus.type) ?? [];
      const matchedType = articleFocusTypes
        .map((type) => ({ count: recentFocusTypes.get(type) ?? 0, type }))
        .sort((a, b) => b.count - a.count)[0];
      const hasFocusMatch = Boolean(matchedType?.count);
      const shouldRepeat = practiceCount > 0 && practiceCount < 3 && latestScore !== null && latestScore < SHADOWING_TARGET_SCORE;
      const score =
        (hasFocusMatch ? (matchedType?.count ?? 0) * 60 : 0) +
        (shouldRepeat ? 35 : 0) +
        (practiceCount === 0 ? 22 : 0) +
        freshnessScore(article) +
        (article.isFavorite ? 4 : 0) -
        (latestScore !== null && latestScore >= SHADOWING_TARGET_SCORE ? 20 : 0);

      return {
        article,
        label: hasFocusMatch
          ? `${focusTypeLabel(matchedType?.type) ?? "音声変化"}を練習できる教材`
          : shouldRepeat
            ? "もう一度仕上げたい教材"
            : "今日のシャドーイング",
        note: shouldRepeat
          ? `前回の総合スコアは${latestScore}。${SHADOWING_TARGET_SCORE}点を超えるまで、あと${3 - practiceCount}回までおすすめします。`
          : hasFocusMatch
            ? "直近の添削で気になった音声変化に合わせて選んでいます。"
            : "まだ練習していない教材を優先しています。",
        score,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => b.score - a.score);

  return scored[0] ?? null;
}

function buildListeningRecommendation(articles: Article[]) {
  if (!articles.length) {
    return null;
  }
  const scored = articles
    .map((article) => ({
      article,
      label: article.isCompleted ? "もう一度聞きたいリスニング" : "今日のリスニング",
      note: article.isCompleted
        ? "完了済みですが、復習しやすい新しい教材です。"
        : "未完了の記事を優先して、広く聞く練習にしています。",
      score:
        (article.isCompleted ? 0 : 55) +
        freshnessScore(article) +
        (article.isFavorite ? 6 : 0),
    }))
    .sort((a, b) => b.score - a.score);

  return scored[0] ?? null;
}

function collectRecentFocusTypes(submissions: MobileSubmission[]) {
  const counts = new Map<string, number>();
  submissions
    .filter((submission) => submission.status === "completed" && submission.feedback)
    .slice(0, 8)
    .forEach((submission, index) => {
      const weight = Math.max(1, 8 - index);
      for (const marker of submission.feedback?.focusWords ?? []) {
        for (const focusType of marker.focusTypes ?? []) {
          counts.set(focusType, (counts.get(focusType) ?? 0) + weight);
        }
      }
    });
  return counts;
}

function freshnessScore(article: Article) {
  const time = new Date(article.date.replaceAll(".", "-")).getTime();
  if (!Number.isFinite(time)) {
    return 0;
  }
  const days = Math.max(0, (Date.now() - time) / 86_400_000);
  return Math.max(0, 18 - Math.min(18, Math.floor(days / 3)));
}

const SHADOWING_TARGET_SCORE = 82;

function focusTypeLabel(type: string | undefined) {
  if (!type) return undefined;
  return focusTypeLabels[type];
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

function isDueToday(value: string | undefined) {
  if (!value) {
    return true;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return true;
  }
  return date.getTime() <= Date.now();
}

function overallScore(feedback: NonNullable<MobileSubmission["feedback"]>) {
  return Math.round((feedback.accuracyScore + feedback.fluencyScore + feedback.completenessScore) / 3);
}

function statusLabel(status: MobileSubmission["status"]) {
  switch (status) {
    case "completed":
      return "完了";
    case "failed":
      return "失敗";
    case "azure_processing":
    case "llm_processing":
      return "添削中";
    case "uploaded":
    default:
      return "";
  }
}

function isStaleProcessingFailure(submission: MobileSubmission) {
  return submission.status === "failed" && submission.errorMessage === "添削処理が完了しませんでした。";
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

const styles = StyleSheet.create({
  hero: {
    marginBottom: 14,
  },
  heroTop: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  historyMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
    marginTop: 4,
  },
  historyRow: {
    alignItems: "center",
    borderTopColor: colors.line,
    borderTopWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 13,
  },
  historyText: {
    flex: 1,
    paddingRight: 12,
  },
  authError: {
    color: "#b84c61",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 12,
  },
  authNotice: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
  },
  calendarDay: {
    alignItems: "center",
    flexBasis: "14.285%",
    height: 34,
    justifyContent: "center",
    maxWidth: "14.285%",
    minWidth: "14.285%",
  },
  calendarDayMarker: {
    alignItems: "center",
    borderRadius: 999,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  calendarDayMarked: {
    backgroundColor: colors.blue,
  },
  calendarDayText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
  },
  calendarDayTextMarked: {
    color: "#ffffff",
  },
  calendarGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 6,
  },
  completionBadge: {
    alignItems: "center",
    backgroundColor: "#e3f7ea",
    borderColor: "#bde8cd",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  completionIcon: {
    color: "#4d9b68",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 16,
  },
  completionText: {
    color: "#347a50",
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 16,
  },
  calendarHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  calendarPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 14,
    padding: 16,
    paddingBottom: 16,
  },
  historyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "400",
  },
  improvementLabel: {
    alignSelf: "flex-start",
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    color: colors.blueStrong,
    fontSize: 12,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  improvementList: {
    gap: 10,
  },
  improvementMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
  },
  improvementRow: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    gap: 7,
    padding: 12,
  },
  improvementText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 22,
  },
  logo: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "400",
  },
  monthButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  monthButtonText: {
    color: colors.text,
    fontSize: 27,
    fontWeight: "400",
    lineHeight: 29,
  },
  monthLabel: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "400",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 18,
    justifyContent: "center",
    marginTop: 16,
    minHeight: 56,
  },
  disabledButton: {
    opacity: 0.55,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "400",
  },
  recommendationCard: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    padding: 14,
  },
  recommendationLabel: {
    alignSelf: "flex-start",
    backgroundColor: colors.surfaceBlue,
    borderRadius: 999,
    color: colors.blueStrong,
    fontSize: 12,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  recommendationNote: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 19,
  },
  recommendationTitle: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 18,
    fontWeight: "400",
    lineHeight: 24,
  },
  score: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: "400",
  },
  errorScore: {
    color: "#b84c61",
    fontSize: 13,
    fontWeight: "400",
  },
  settingsButton: {
    alignItems: "center",
    borderRadius: 999,
    height: 58,
    justifyContent: "center",
    width: 58,
  },
  statBox: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    padding: 14,
  },
  statLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
  },
  stats: {
    flexDirection: "row",
    gap: 10,
  },
  streakNote: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 6,
  },
  streakPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 14,
    padding: 18,
  },
  streakValue: {
    color: colors.text,
    fontSize: 27,
    fontWeight: "400",
    lineHeight: 34,
  },
  statValue: {
    color: colors.text,
    fontSize: 26,
    fontWeight: "400",
    marginTop: 4,
  },
  weekdayRow: {
    flexDirection: "row",
    marginBottom: 6,
  },
  weekdayText: {
    color: colors.muted,
    flex: 1,
    fontSize: 12,
    fontWeight: "400",
    textAlign: "center",
  },
  wordReviewCount: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 34,
    fontWeight: "400",
    lineHeight: 40,
  },
  wordReviewFolderCount: {
    color: colors.blueStrong,
    fontSize: 14,
    fontWeight: "400",
  },
  wordReviewFolderList: {
    gap: 8,
    marginTop: 12,
  },
  wordReviewFolderName: {
    color: colors.text,
    flex: 1,
    fontSize: 15,
    fontWeight: "400",
  },
  wordReviewFolderRow: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 42,
    paddingHorizontal: 12,
  },
  wordReviewHero: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  wordReviewNote: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 19,
    marginTop: 4,
  },
});
