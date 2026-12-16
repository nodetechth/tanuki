import { useCallback, useEffect, useState } from "react";

import { completeUserOnboarding, fetchUserProfile } from "../api/userProfile";
import { errorMessageFromUnknown, userError } from "../lib/errorMessages";
import { hasSupabaseConfig } from "../lib/supabase";
import { cancelStudyReminder, scheduleStudyReminder } from "../lib/studyReminder";
import type { LearningLevel, LearningPurpose, UserProfile } from "../types";

type OnboardingDraft = {
  englishLevel: LearningLevel | null;
  learningPurpose: LearningPurpose | null;
  preferredStudyTime: string | null;
  studyReminderEnabled: boolean;
};

type OnboardingState = {
  completed: boolean;
  draft: OnboardingDraft;
  error: string | null;
  loading: boolean;
  profile: UserProfile | null;
  setEnglishLevel: (level: LearningLevel) => void;
  setLearningPurpose: (purpose: LearningPurpose) => void;
  setPreferredStudyTime: (time: string) => void;
  setStudyReminderEnabled: (enabled: boolean) => void;
  submit: () => Promise<void>;
  updatePreferences: (input: {
    englishLevel: LearningLevel;
    learningPurpose: LearningPurpose;
    preferredStudyTime: string | null;
    studyReminderEnabled: boolean;
  }) => Promise<void>;
};

const initialDraft: OnboardingDraft = {
  englishLevel: null,
  learningPurpose: null,
  preferredStudyTime: null,
  studyReminderEnabled: true,
};

export function useOnboarding(user: { email?: string | null; id: string } | null): OnboardingState {
  const [draft, setDraft] = useState<OnboardingDraft>(initialDraft);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        if (user?.id && hasSupabaseConfig) {
          const nextProfile = await fetchUserProfile(user.id);
          if (isMounted) {
            setProfile(nextProfile);
          }
        } else if (isMounted) {
          setProfile(null);
        }
      } catch (loadError) {
        if (isMounted) {
          setError(errorMessageFromUnknown(loadError, "オンボーディング情報を読み込めませんでした。", "E-PROFILE-001"));
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  const updateDraft = useCallback((nextDraft: Partial<OnboardingDraft>) => {
    setDraft((current) => ({
      ...current,
      ...nextDraft,
    }));
  }, []);

  const submit = useCallback(async () => {
    if (!user?.id) {
      setError(userError("メール認証が完了すると学習設定を保存できます。", "E-AUTH-001"));
      return;
    }
    if (!draft.englishLevel || !draft.preferredStudyTime) {
      setError(userError("レベルと学習しやすい時間を選択してください。", "E-PROFILE-001"));
      return;
    }

    setSaving(true);
    setError(null);

    try {
      let reminderEnabled = draft.studyReminderEnabled;
      if (draft.studyReminderEnabled) {
        const reminderResult = await scheduleStudyReminder(draft.preferredStudyTime);
        if (!reminderResult.ok) {
          reminderEnabled = false;
          setError(reminderResult.message);
        }
      } else {
        await cancelStudyReminder();
      }

      const nextProfile = await completeUserOnboarding({
        email: user.email ?? null,
        englishLevel: draft.englishLevel,
        learningPurpose: draft.learningPurpose ?? "business",
        preferredStudyTime: draft.preferredStudyTime,
        studyReminderEnabled: reminderEnabled,
        userId: user.id,
      });
      setProfile(nextProfile);
    } catch (submitError) {
      setError(errorMessageFromUnknown(submitError, "学習設定を保存できませんでした。", "E-PROFILE-001"));
    } finally {
      setSaving(false);
    }
  }, [draft.englishLevel, draft.learningPurpose, draft.preferredStudyTime, draft.studyReminderEnabled, user]);

  const updatePreferences = useCallback(async (input: {
    englishLevel: LearningLevel;
    learningPurpose: LearningPurpose;
    preferredStudyTime: string | null;
    studyReminderEnabled: boolean;
  }) => {
    if (!user?.id) {
      setError(userError("ログインすると学習設定を保存できます。", "E-AUTH-001"));
      return;
    }

    setSaving(true);
    setError(null);

    try {
      let reminderEnabled = input.studyReminderEnabled;
      if (input.studyReminderEnabled && input.preferredStudyTime) {
        const reminderResult = await scheduleStudyReminder(input.preferredStudyTime);
        if (!reminderResult.ok) {
          reminderEnabled = false;
          setError(reminderResult.message);
        }
      } else {
        await cancelStudyReminder();
      }

      const nextProfile = await completeUserOnboarding({
        email: user.email ?? null,
        englishLevel: input.englishLevel,
        learningPurpose: input.learningPurpose,
        preferredStudyTime: input.preferredStudyTime,
        studyReminderEnabled: reminderEnabled,
        userId: user.id,
      });
      setProfile(nextProfile);
      setDraft({
        englishLevel: input.englishLevel,
        learningPurpose: input.learningPurpose,
        preferredStudyTime: input.preferredStudyTime,
        studyReminderEnabled: reminderEnabled,
      });
    } catch (submitError) {
      setError(errorMessageFromUnknown(submitError, "学習設定を保存できませんでした。", "E-PROFILE-001"));
    } finally {
      setSaving(false);
    }
  }, [user]);

  const completed = Boolean(profile?.onboardingCompletedAt);

  return {
    completed,
    draft,
    error,
    loading: loading || saving,
    profile,
    setEnglishLevel: useCallback((englishLevel: LearningLevel) => updateDraft({ englishLevel }), [updateDraft]),
    setLearningPurpose: useCallback((learningPurpose: LearningPurpose) => updateDraft({ learningPurpose }), [updateDraft]),
    setPreferredStudyTime: useCallback((preferredStudyTime: string) => updateDraft({ preferredStudyTime }), [updateDraft]),
    setStudyReminderEnabled: useCallback((studyReminderEnabled: boolean) => updateDraft({ studyReminderEnabled }), [updateDraft]),
    submit,
    updatePreferences,
  };
}
