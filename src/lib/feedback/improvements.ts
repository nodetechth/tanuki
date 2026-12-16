import type {
  FeedbackResult,
  PronunciationAssessment,
  SubmissionWithFeedback,
} from "@/lib/types";

function normalizeWord(value: string) {
  return value.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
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

function withImprovementRawJson(
  rawJson: unknown,
  improvementPoints: FeedbackResult["improvementPoints"],
) {
  if (typeof rawJson === "object" && rawJson !== null && !Array.isArray(rawJson)) {
    return {
      ...(rawJson as Record<string, unknown>),
      improvementPoints,
    };
  }

  return {
    response: rawJson,
    improvementPoints,
  };
}

export function addImprovementComparison(input: {
  feedback: FeedbackResult;
  assessment: PronunciationAssessment;
  previousSubmission: SubmissionWithFeedback | null;
}): FeedbackResult {
  const previousProblemWords = input.previousSubmission?.feedback?.problemWords ?? [];
  const focusImprovements = buildFocusTypeImprovements(input);

  if (!previousProblemWords.length && !focusImprovements.length) {
    return {
      ...input.feedback,
      improvementPoints: [],
      rawJson: withImprovementRawJson(input.feedback.rawJson, []),
    };
  }

  const currentWords = new Map(
    input.assessment.words.map((word) => [normalizeWord(word.word), word]),
  );
  const seen = new Set<string>();
  const wordImprovementPoints = previousProblemWords
    .map((previous) => {
      const key = normalizeWord(previous.word);
      const current = currentWords.get(key);
      if (!key || seen.has(key) || !current) {
        return null;
      }
      seen.add(key);

      const improved =
        current.accuracyScore >= 82 &&
        current.errorType !== "Omission" &&
        current.errorType !== "Mispronunciation";

      if (!improved) {
        return null;
      }

      return {
        word: previous.word,
        message: "前回より良くなっています",
        previousReason: previous.reason,
        currentScore: Math.round(current.accuracyScore),
      };
    })
    .filter((item): item is FeedbackResult["improvementPoints"][number] => Boolean(item))
    .slice(0, 4);
  const improvementPoints = [...focusImprovements, ...wordImprovementPoints].slice(0, 4);

  return {
    ...input.feedback,
    improvementPoints,
    rawJson: withImprovementRawJson(input.feedback.rawJson, improvementPoints),
  };
}

function buildFocusTypeImprovements(input: {
  feedback: FeedbackResult;
  assessment: PronunciationAssessment;
  previousSubmission: SubmissionWithFeedback | null;
}): FeedbackResult["improvementPoints"] {
  const previousFocusWords = input.previousSubmission?.feedback?.focusWords ?? [];
  const currentGoodWords = input.feedback.goodWords ?? [];
  const previousByType = new Map<string, { reason: string; word: string }>();

  for (const marker of previousFocusWords) {
    for (const focusType of marker.focusTypes ?? []) {
      if (!focusTypeLabels[focusType] || previousByType.has(focusType)) continue;
      previousByType.set(focusType, {
        reason: marker.reason,
        word: marker.word,
      });
    }
  }

  if (!previousByType.size) {
    return [];
  }

  const overallScore = Math.round(
    (input.assessment.accuracyScore + input.assessment.fluencyScore + input.assessment.completenessScore) / 3,
  );
  const seen = new Set<string>();

  return currentGoodWords
    .flatMap((marker) =>
      (marker.focusTypes ?? []).map((focusType) => ({
        focusType,
        currentWord: marker.word,
        previous: previousByType.get(focusType),
      })),
    )
    .filter((item) => {
      if (!item.previous || seen.has(item.focusType)) return false;
      seen.add(item.focusType);
      return Boolean(focusTypeLabels[item.focusType]);
    })
    .map((item) => {
      const focusLabel = focusTypeLabels[item.focusType];
      return {
        currentScore: overallScore,
        focusLabel,
        focusType: item.focusType,
        message: `${focusLabel}が前回より自然になっています`,
        previousReason: item.previous?.reason ?? "",
        word: item.currentWord || item.previous?.word || focusLabel,
      };
    })
    .slice(0, 2);
}
