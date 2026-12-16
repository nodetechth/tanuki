import { appConfig } from "../config";
import { apiConnectionError, normalizeApiPayloadError, normalizeSubmissionError } from "../lib/errorMessages";

export type MobileSubmission = {
  azureRawJson?: unknown;
  errorMessage?: string | null;
  id: string;
  sourceId: string;
  sourceTitle?: string;
  status: "uploaded" | "azure_processing" | "llm_processing" | "completed" | "failed";
  createdAt: string;
  feedback: {
    accuracyScore: number;
    fluencyScore: number;
    completenessScore: number;
    aiComment?: string;
    developmentPoints?: string[];
    focusWords?: {
      focusTypes?: string[];
      pointIndex?: number;
      reason: string;
      tipIds?: string[];
      word: string;
    }[];
    goodWords?: {
      focusTypes?: string[];
      pointIndex?: number;
      reason: string;
      tipIds?: string[];
      word: string;
    }[];
    goodPoints?: string[];
    improvementPoints?: {
      currentScore: number;
      focusLabel?: string;
      focusType?: string;
      message: string;
      previousReason: string;
      word: string;
    }[];
    nextFocus?: string;
    problemWords?: {
      reason: string;
      word: string;
    }[];
  } | null;
};

export type SubmissionSummary = {
  totalCount: number;
  weekCount: number;
  weekStart: string;
};

type SubmissionsResponse = {
  error?: string;
  submissions?: MobileSubmission[];
  summary?: SubmissionSummary;
};

export async function fetchMySubmissions(accessToken: string) {
  let response: Response;
  try {
    response = await fetch(`${appConfig.appUrl}/api/submissions?scope=mine`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new Error(apiConnectionError("添削履歴サーバー"));
  }

  const payload = (await response.json().catch(() => ({}))) as SubmissionsResponse;

  if (!response.ok) {
    throw new Error(normalizeApiPayloadError(payload.error, "添削履歴を取得できませんでした。", "E-API-002"));
  }

  return {
    submissions: payload.submissions ?? [],
    summary: payload.summary ?? { totalCount: 0, weekCount: 0, weekStart: "" },
  };
}

export async function fetchArticleSubmissions(accessToken: string, articleId: string) {
  const data = await fetchMySubmissions(accessToken);
  return data.submissions.filter((submission) => submission.sourceId === articleId);
}

export async function submitShadowingRecording(input: {
  accessToken: string;
  articleId: string;
  durationMillis: number;
  recordedUri: string;
  tutorId?: string;
}) {
  const formData = new FormData();
  formData.append("sourceType", "listening_article");
  formData.append("sourceId", input.articleId);
  formData.append("tutorId", input.tutorId ?? "a_san");
  formData.append("duration", String(Math.max(1, Math.round(input.durationMillis / 1000))));
  formData.append("audio", {
    name: "shadowing.wav",
    type: "audio/wav",
    uri: input.recordedUri,
  } as unknown as Blob);

  let uploadResponse: Response;
  try {
    uploadResponse = await fetch(`${appConfig.appUrl}/api/submissions`, {
      body: formData,
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
      },
      method: "POST",
    });
  } catch {
    throw new Error(apiConnectionError("録音提出サーバー"));
  }
  const uploadPayload = (await uploadResponse.json().catch(() => ({}))) as {
    error?: string;
    submission?: MobileSubmission;
  };

  if (!uploadResponse.ok || !uploadPayload.submission) {
    throw new Error(normalizeSubmissionError(uploadPayload.error, "録音の提出に失敗しました。"));
  }

  let processResponse: Response;
  try {
    processResponse = await fetch(`${appConfig.appUrl}/api/assessment/process`, {
      body: JSON.stringify({ submissionId: uploadPayload.submission.id, tutorId: input.tutorId ?? "a_san" }),
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": "application/json",
      },
      method: "POST",
    });
  } catch {
    throw new Error(apiConnectionError("添削サーバー"));
  }
  const processPayload = (await processResponse.json().catch(() => ({}))) as {
    error?: string;
    submission?: MobileSubmission;
  };

  if (!processResponse.ok || !processPayload.submission) {
    throw new Error(normalizeSubmissionError(processPayload.error, "添削処理に失敗しました。"));
  }

  return processPayload.submission;
}
