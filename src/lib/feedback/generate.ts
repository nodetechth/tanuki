import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { pronunciationTips } from "@/lib/pronunciation-tips";
import { getTutorProfile } from "@/lib/tutors";
import type { Material } from "@/lib/types";
import type { FeedbackResult, PronunciationAssessment } from "@/lib/types";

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

const focusTypes = Object.keys(focusTypeLabels);

const systemPrompt =
  [
    "あなたは英語シャドーイング学習者向けの発音コーチです。",
    "日本語は自然で、学習者を責めず、次の録音で何を直すかが分かる表現にしてください。",
    "スコアが低い場合は無理に褒めず、確認できた事実と改善点を中心にしてください。",
    "毎回同じ定型文を避け、教材文・スコア・単語別エラーに合わせて言い換えてください。",
  ].join("\n");

function extractJson(text: string) {
  const trimmed = text.trim();
  const match = trimmed.match(/\{[\s\S]*\}/);
  return JSON.parse(match ? match[0] : trimmed) as {
    goodPoints?: string[];
    developmentPoints?: string[];
    problemWords?: Array<{
      word?: string;
      reason?: string;
    }>;
    goodWords?: Array<{
      focusTypes?: string[];
      pointIndex?: number;
      reason?: string;
      tipIds?: string[];
      word?: string;
    }>;
    focusWords?: Array<{
      focusTypes?: string[];
      pointIndex?: number;
      reason?: string;
      tipIds?: string[];
      word?: string;
    }>;
    nextFocus?: string;
    aiComment?: string;
  };
}

function demoFeedback(
  material: Material,
  assessment: PronunciationAssessment,
  tutorId?: string | null,
): FeedbackResult {
  const tutor = getTutorProfile(tutorId);
  const weakWords = getProblemWords(assessment)
    .slice(0, 3)
    .map((word) => ({
      word: word.word,
      reason:
        word.errorType === "Omission"
          ? "音が抜けて聞こえています"
          : `${word.word} の音があと一歩です`,
    }));
  const lowScore = isLowScore(assessment);
  const goodWords = fallbackGoodWords(assessment, new Set(weakWords.map((word) => normalizeMarkerWord(word.word))));
  const focusWords = weakWords.map((word, index) => ({
    focusTypes: inferFocusTypes(`${word.word} ${word.reason}`, inferPronunciationTipIds(`${word.word} ${word.reason}`)),
    pointIndex: Math.min(index, 1),
    reason: word.reason,
    tipIds: inferPronunciationTipIds(`${word.word} ${word.reason}`),
    word: word.word,
  }));
  const goodPoints = lowScore
    ? [
        "録音を提出し、教材文に取り組めていることは確認できました。",
        "一部の語句は声として拾えているので、短く区切るとさらに確認しやすくなります。",
      ]
    : [
        "文全体を止めずに読もうとしている点は良いです。",
        `${material.accent}のリズムに近づけようとする流れがあります。`,
      ];
  const developmentPoints = [
    weakWords.length
      ? `${weakWords.map((word) => word.word).join("、")} を重点的に確認しよう。`
      : "機能語を少し弱くして、内容語を前に出すとより自然です。",
    material.focus[0],
  ];

  return {
    accuracyScore: assessment.accuracyScore,
    fluencyScore: assessment.fluencyScore,
    completenessScore: assessment.completenessScore,
    focusWords,
    goodWords,
    goodPoints,
    improvementPoints: [],
    developmentPoints,
    problemWords: weakWords,
    nextFocus: weakWords[0]
      ? `${weakWords[0].word} の音を1つだけ丁寧に録音してみよう！`
      : "内容語を1つだけ強く読むことを意識して録音してみよう！",
    aiComment: lowScore
      ? "今回は音が拾えた部分が少なめ。まずは教材文を短く区切って、最初の数語をしっかり声に出してみよう。次はもっと細かくチェックできるはずです。"
      : "文全体の流れは作れています。次は1文を2〜3ブロックに分けて、弱く読む語と強く読む語の差をつけて録音してみよう。",
    rawJson: {
      mode: "demo",
      tutor: {
        id: tutor.id,
        name: tutor.displayName,
      },
      note: "OPENAI_API_KEY / ANTHROPIC_API_KEY が未設定のためデモ添削です。",
      goodWords,
      focusWords,
    },
  };
}

function isLowScore(assessment: PronunciationAssessment) {
  return (
    assessment.accuracyScore < 60 ||
    assessment.fluencyScore < 60 ||
    assessment.completenessScore < 60
  );
}

function getProblemWords(assessment: PronunciationAssessment) {
  return assessment.words
    .filter(
      (word) =>
        word.errorType === "Mispronunciation" ||
        word.errorType === "Omission" ||
        word.accuracyScore < 78,
    )
    .sort((a, b) => {
      if (a.errorType === "Omission" && b.errorType !== "Omission") return -1;
      if (b.errorType === "Omission" && a.errorType !== "Omission") return 1;
      return a.accuracyScore - b.accuracyScore;
    });
}

export async function generateFeedback(input: {
  material: Material;
  assessment: PronunciationAssessment;
  tutorId?: string | null;
}): Promise<FeedbackResult> {
  const tutor = getTutorProfile(input.tutorId);
  const problemWords = getProblemWords(input.assessment).slice(0, 10);
  const lowScore = isLowScore(input.assessment);
  const tutorSystemPrompt = [systemPrompt, tutor.promptProfile.systemAddendum]
    .filter(Boolean)
    .join("\n");
  const payload = {
    script: input.material.scriptText,
    focus: input.material.focus,
    availablePronunciationTips: pronunciationTips.map((tip) => ({
      id: tip.id,
      title: tip.title,
      whenToUse: tip.shortDescription,
    })),
    availableFocusTypes: focusTypes.map((type) => ({
      type,
      label: focusTypeLabels[type],
    })),
    level: input.material.levelLabel,
    scores: {
      accuracy: input.assessment.accuracyScore,
      fluency: input.assessment.fluencyScore,
      completeness: input.assessment.completenessScore,
      pronunciation: input.assessment.pronunciationScore,
    },
    lowScore,
    problemWords: problemWords.map((word) => ({
      word: word.word,
      score: word.accuracyScore,
      errorType: word.errorType ?? "LowScore",
      weakPhonemes: word.phonemes
        ?.filter((phoneme) => phoneme.accuracyScore < 75)
        .slice(0, 3),
    })),
    tutor: {
      id: tutor.id,
      name: tutor.displayName,
      role: tutor.roleLabel,
    },
    coachingPolicy: tutor.promptProfile.coachingPolicy,
  };

  const userPrompt = `以下の発音評価をもとに添削してください。
JSONのみで返してください: {"goodPoints": string[], "developmentPoints": string[], "goodWords": [{"word": string, "reason": string, "pointIndex": number, "focusTypes": string[], "tipIds": string[]}], "focusWords": [{"word": string, "reason": string, "pointIndex": number, "focusTypes": string[], "tipIds": string[]}], "problemWords": [{"word": string, "reason": string}], "nextFocus": string, "aiComment": string}
制約:
- goodPointsは必ず2件だけ。1件につき1つの良かった点を、教材文や評価結果に基づいて具体的に書く。
- developmentPointsは必ず2件だけ。1件につき1つの気になった点を、具体的な単語名・音のつながり・口/舌/息の使い方が分かる形で書く。
- goodWordsは、goodPointsの根拠として本文中で緑マーカーにしたい英単語を1〜5件入れる。pointIndexは対応するgoodPointsのindex（0または1）にする。
- focusWordsは、developmentPointsの根拠として本文中でピンクマーカーにしたい英単語を1〜5件入れる。pointIndexは対応するdevelopmentPointsのindex（0または1）にする。
- focusWords[].tipIdsは、availablePronunciationTipsのidから0〜2件だけ選ぶ。該当が自然な時だけ入れ、無理に付けない。
- goodWords[].focusTypes / focusWords[].focusTypesは、availableFocusTypesのtypeから0〜2件だけ選ぶ。該当が自然な時だけ入れ、無理に付けない。
- focusTypesは、今後「最近改善している音声変化」として集計するために使う。リンキング・弱形・語末子音・フラップT・リズムなど、コメントと対応するカテゴリだけを入れる。
- goodWords/focusWordsのwordは、必ずscript内に出てくる英単語をそのまま使う。
- goodPoints/developmentPointsの各要素は40〜90字程度の自然な日本語にする。
${tutor.promptProfile.constraints.map((constraint) => `- ${constraint}`).join("\n")}

${JSON.stringify(payload)}`;

  if (process.env.OPENAI_API_KEY) {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await openai.responses.create({
      model: process.env.OPENAI_MODEL ?? "gpt-5.5",
      input: [
        { role: "system", content: tutorSystemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.7,
    });
    const parsed = extractJson(response.output_text);
    return buildFeedbackResult({
      assessment: input.assessment,
      material: input.material,
      parsed,
      problemWords,
      providerResponse: response,
      tutor,
    });
  }

  if (process.env.ANTHROPIC_API_KEY) {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const response = await anthropic.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5",
      max_tokens: 900,
      system: tutorSystemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    });
    const text = response.content
      .map((item) => (item.type === "text" ? item.text : ""))
      .join("");
    const parsed = extractJson(text);
    return buildFeedbackResult({
      assessment: input.assessment,
      material: input.material,
      parsed,
      problemWords,
      providerResponse: response,
      tutor,
    });
  }

  return demoFeedback(input.material, input.assessment, tutor.id);
}

function buildFeedbackResult(input: {
  assessment: PronunciationAssessment;
  material: Material;
  parsed: ReturnType<typeof extractJson>;
  problemWords: PronunciationAssessment["words"];
  providerResponse: unknown;
  tutor: ReturnType<typeof getTutorProfile>;
}): FeedbackResult {
  const lowScore = isLowScore(input.assessment);
  const goodPoints = normalizeFeedbackPoints(input.parsed.goodPoints, fallbackGoodPoints(input.material, lowScore));
  const developmentPoints = normalizeFeedbackPoints(
    input.parsed.developmentPoints,
    fallbackDevelopmentPoints(input.problemWords, input.material),
  );
  const problemWords = normalizeProblemWords(input.parsed.problemWords, input.problemWords);
  const focusWords = normalizeFeedbackWordMarkers(
    input.parsed.focusWords,
    problemWords.map((word, index) => ({
      pointIndex: Math.min(index, developmentPoints.length - 1),
      reason: word.reason,
      tipIds: inferPronunciationTipIds(`${word.word} ${word.reason}`),
      word: word.word,
    })),
    input.material.scriptText,
  );
  const goodWords = normalizeFeedbackWordMarkers(
    input.parsed.goodWords,
    fallbackGoodWords(input.assessment, new Set(focusWords.map((word) => normalizeMarkerWord(word.word)))),
    input.material.scriptText,
  );

  return {
    accuracyScore: input.assessment.accuracyScore,
    fluencyScore: input.assessment.fluencyScore,
    completenessScore: input.assessment.completenessScore,
    focusWords,
    goodWords,
    goodPoints,
    improvementPoints: [],
    developmentPoints,
    problemWords,
    nextFocus: input.parsed.nextFocus ?? fallbackNextFocus(input.problemWords),
    aiComment: input.parsed.aiComment ?? "",
    rawJson: {
      tutor: {
        id: input.tutor.id,
        name: input.tutor.displayName,
      },
      goodWords,
      focusWords,
      response: input.providerResponse,
    },
  };
}

function normalizeFeedbackPoints(
  points: string[] | undefined,
  fallbackPoints: string[],
  count = 2,
) {
  const normalized = (points ?? [])
    .map((point) => point.trim())
    .filter(Boolean);
  const unique = Array.from(new Set([...normalized, ...fallbackPoints]));
  return unique.slice(0, count);
}

function normalizeFeedbackWordMarkers(
  markers: Array<{ focusTypes?: string[]; pointIndex?: number; reason?: string; tipIds?: string[]; word?: string }> | undefined,
  fallbackMarkers: FeedbackResult["goodWords"],
  scriptText: string,
) {
  const scriptWords = new Set(
    Array.from(scriptText.matchAll(/[A-Za-z]+(?:[-'][A-Za-z]+)?/g)).map((match) => normalizeMarkerWord(match[0])),
  );
  const normalized = (markers ?? [])
    .map((marker) => ({
      focusTypes: normalizeFocusTypes(marker.focusTypes, `${marker.word ?? ""} ${marker.reason ?? ""}`, marker.tipIds),
      pointIndex: typeof marker.pointIndex === "number" ? Math.max(0, Math.min(1, marker.pointIndex)) : undefined,
      reason: String(marker.reason ?? "").trim(),
      tipIds: normalizeTipIds(marker.tipIds),
      word: String(marker.word ?? "").trim(),
    }))
    .filter((marker) => marker.word && scriptWords.has(normalizeMarkerWord(marker.word)));
  const merged = [...normalized, ...fallbackMarkers];
  const seen = new Set<string>();

  return merged
    .filter((marker) => {
      const key = normalizeMarkerWord(marker.word);
      if (!key || seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}

function normalizeTipIds(value: string[] | undefined) {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const availableIds = new Set<string>(pronunciationTips.map((tip) => tip.id));
  const normalized = Array.from(new Set(value.map(String).filter((id) => availableIds.has(id))));
  return normalized.length ? normalized.slice(0, 2) : undefined;
}

function normalizeFocusTypes(value: string[] | undefined, text: string, tipIds?: string[]) {
  const explicit = Array.isArray(value)
    ? Array.from(new Set(value.map(String).filter((type) => type in focusTypeLabels))).slice(0, 2)
    : [];
  const normalized = explicit.length ? explicit : inferFocusTypes(text, tipIds);
  return normalized.length ? normalized.slice(0, 2) : undefined;
}

function inferFocusTypes(text: string, tipIds?: string[]) {
  const normalized = text.toLocaleLowerCase("en-US");
  const ids = new Set(tipIds ?? []);
  const types: string[] = [];
  const add = (type: string) => {
    if (!types.includes(type)) types.push(type);
  };

  if (/つなが|連結|link|connected/.test(normalized) || ids.has("consonant-clusters")) add("linking");
  if (/弱く|弱形|機能語|内容語|weak/.test(normalized) || ids.has("weak-forms")) add("weak_form");
  if (/語尾|最後.*音|final|ending/.test(normalized) || ids.has("final-t-d") || ids.has("final-k-g")) add("final_consonant");
  if (/flap|フラップ|ラ行/.test(normalized)) add("flap_t");
  if (/消失|脱落|抜け|落ち|reduction|reduced/.test(normalized)) add("reduction");
  if (/同化|did you|would you|assimilat/.test(normalized)) add("assimilation");
  if (/短縮|contraction|don't|i'm|i'll/.test(normalized)) add("contraction");
  if (/リズム|強弱|stress|rhythm/.test(normalized)) add("rhythm");
  if (/イントネーション|抑揚|intonation/.test(normalized) || ids.has("intonation")) add("intonation");
  if (/区切|まとまり|ブロック|chunk/.test(normalized) || ids.has("thought-groups")) add("chunking");
  if (/\br\b|\bl\b| r | l |アール|エル/.test(normalized) || ids.has("r-sound") || ids.has("l-sound")) add("r_l");
  if (/th/.test(normalized) || ids.has("th-sound")) add("th");
  if (/\bv\b|\bb\b| v | b /.test(normalized) || ids.has("v-b-difference")) add("v_b");
  if (/schwa|シュワ|曖昧母音|ə/.test(normalized) || ids.has("schwa")) add("schwa");

  return types.slice(0, 2);
}

function inferPronunciationTipIds(text: string) {
  const normalized = text.toLocaleLowerCase("en-US");
  const ids: string[] = [];
  const add = (id: string) => {
    if (!ids.includes(id)) ids.push(id);
  };

  if (/\br\b| r |アール|舌.*奥|ラ行/.test(normalized)) add("r-sound");
  if (/\bl\b| l |エル|舌先/.test(normalized)) add("l-sound");
  if (/th|舌.*歯/.test(normalized)) add("th-sound");
  if (/\bv\b| b |下唇|唇.*閉じ/.test(normalized)) add("v-b-difference");
  if (/\bf\b| h |息/.test(normalized)) add("f-h-difference");
  if (/語尾.*[td]|最後.*[td]|t \/ d/.test(normalized)) add("final-t-d");
  if (/語尾.*[kg]|最後.*[kg]|k \/ g/.test(normalized)) add("final-k-g");
  if (/子音.*連|つなが|連結/.test(normalized)) add("consonant-clusters");
  if (/弱く|弱形|機能語|内容語/.test(normalized)) add("weak-forms");
  if (/区切|まとまり|ブロック/.test(normalized)) add("thought-groups");
  if (/イントネーション|抑揚|語尾.*上|語尾.*下/.test(normalized)) add("intonation");
  if (/母音.*伸|短い母音/.test(normalized)) add("short-vowels");
  if (/シュワ|ə/.test(normalized)) add("schwa");
  if (/\bw\b|唇.*丸/.test(normalized)) add("w-sound");
  if (/母音.*足|余分な.*母音|日本語.*母音/.test(normalized)) add("avoid-extra-vowels");

  return ids.length ? ids.slice(0, 2) : undefined;
}

function fallbackGoodPoints(material: Material, lowScore: boolean) {
  return lowScore
    ? [
        "録音を提出し、教材文に取り組めていることは確認できました。",
        "一部の語句は声として拾えているので、短く区切るとさらに確認しやすくなります。",
      ]
    : [
        "文全体を止めずに読もうとしている点は良いです。",
        `${material.accent}のリズムに近づけようとする流れがあります。`,
      ];
}

function fallbackDevelopmentPoints(
  problemWords: PronunciationAssessment["words"],
  material: Material,
) {
  const first = problemWords[0]?.word;
  const second = problemWords[1]?.word;
  return [
    first
      ? `${first} は口の形を少し大きく作り、最初の音を短くはっきり出してみよう。`
      : "内容語を少し強く、機能語を少し弱く読むと文全体の流れが自然になります。",
    second
      ? `${second} は前後の語とつなげすぎず、息を残して最後の音まで確認してみよう。`
      : material.focus[0],
  ];
}

function normalizeProblemWords(
  parsedWords: Array<{ word?: string; reason?: string }> | undefined,
  fallbackWords: PronunciationAssessment["words"],
) {
  const normalized = (parsedWords ?? [])
    .map((item) => ({
      word: String(item.word ?? "").trim(),
      reason: String(item.reason ?? "").trim(),
    }))
    .filter((item) => item.word)
    .slice(0, 4);

  if (normalized.length) {
    return normalized;
  }

  return fallbackWords.slice(0, 4).map((word) => ({
    word: word.word,
    reason:
      word.errorType === "Omission"
        ? "音が抜けて聞こえています"
        : "発音をもう少し丁寧に確認したい単語です",
  }));
}

function fallbackGoodWords(
  assessment: PronunciationAssessment,
  excludedWords: Set<string>,
): FeedbackResult["goodWords"] {
  return assessment.words
    .filter((word) => {
      const normalized = normalizeMarkerWord(word.word);
      return (
        normalized.length >= 3 &&
        word.accuracyScore >= 88 &&
        !excludedWords.has(normalized) &&
        !commonFunctionWords.has(normalized)
      );
    })
    .slice(0, 5)
    .map((word, index) => ({
      pointIndex: Math.min(index, 1),
      reason: `${word.word} は音が比較的はっきり出ています`,
      word: word.word,
    }));
}

function normalizeMarkerWord(word: string) {
  return word.trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "").toLocaleLowerCase("en-US");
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

function fallbackNextFocus(problemWords: PronunciationAssessment["words"]) {
  const firstWord = problemWords[0]?.word;
  return firstWord
    ? `${firstWord} の音を1つだけ丁寧に録音してみよう！`
    : "内容語を1つだけ強く読むことを意識して録音してみよう！";
}
