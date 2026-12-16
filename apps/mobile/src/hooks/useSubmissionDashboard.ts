import { useEffect, useState } from "react";

import {
  fetchMySubmissions,
  type MobileSubmission,
  type SubmissionSummary,
} from "../api/submissions";
import { subscribeSubmissionChanged } from "../events/submissionEvents";
import { errorMessageFromUnknown } from "../lib/errorMessages";

type SubmissionDashboardState = {
  error: string | null;
  loading: boolean;
  submissions: MobileSubmission[];
  summary: SubmissionSummary;
};

const emptySummary: SubmissionSummary = {
  totalCount: 0,
  weekCount: 0,
  weekStart: "",
};

export function useSubmissionDashboard(accessToken: string | null | undefined) {
  const hasAccessToken = Boolean(accessToken);
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<SubmissionDashboardState>({
    error: null,
    loading: hasAccessToken,
    submissions: [],
    summary: emptySummary,
  });

  useEffect(() => subscribeSubmissionChanged(() => setReloadKey((value) => value + 1)), []);

  useEffect(() => {
    let cancelled = false;

    if (!accessToken) {
      return undefined;
    }

    const token = accessToken;

    async function loadDashboard() {
      setState((current) => ({ ...current, error: null, loading: true }));
      try {
        const data = await fetchMySubmissions(token);
        if (!cancelled) {
          setState({
            error: null,
            loading: false,
            submissions: data.submissions,
            summary: data.summary,
          });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            error: errorMessageFromUnknown(error, "添削履歴を取得できませんでした。", "E-API-002"),
            loading: false,
            submissions: [],
            summary: emptySummary,
          });
        }
      }
    }

    void loadDashboard();

    return () => {
      cancelled = true;
    };
  }, [accessToken, reloadKey]);

  if (!hasAccessToken) {
    return {
      error: null,
      loading: false,
      submissions: [],
      summary: emptySummary,
    };
  }

  return state;
}
