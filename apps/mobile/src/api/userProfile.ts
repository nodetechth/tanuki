import { supabase } from "../lib/supabase";
import { normalizeApiPayloadError, userError } from "../lib/errorMessages";
import type { LearningLevel, LearningPurpose, UserProfile } from "../types";

type UserProfileRow = {
  email: string | null;
  expo_push_token: string | null;
  english_level: LearningLevel;
  learning_purpose: string;
  onboarding_completed_at: string | null;
  preferred_study_time: string | null;
  study_reminder_enabled: boolean | null;
  user_id: string;
};

export async function fetchUserProfile(userId: string): Promise<UserProfile | null> {
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase
    .from("user_profiles")
    .select("user_id,email,english_level,learning_purpose,preferred_study_time,study_reminder_enabled,expo_push_token,onboarding_completed_at")
    .eq("user_id", userId)
    .maybeSingle<UserProfileRow>();

  if (error) {
    throw new Error(normalizeApiPayloadError(error.message, "学習設定を読み込めませんでした。", "E-PROFILE-001"));
  }

  return data ? mapUserProfile(data) : null;
}

export async function completeUserOnboarding(input: {
  email: string | null;
  englishLevel: LearningLevel;
  learningPurpose: LearningPurpose;
  preferredStudyTime?: string | null;
  studyReminderEnabled?: boolean;
  userId: string;
}): Promise<UserProfile> {
  if (!supabase) {
    throw new Error(userError("学習設定の保存先が設定されていません。開発環境の設定を確認してください。", "E-PROFILE-001"));
  }

  const completedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("user_profiles")
    .upsert(
      {
        email: input.email,
        english_level: input.englishLevel,
        learning_purpose: input.learningPurpose,
        preferred_study_time: input.preferredStudyTime ?? null,
        study_reminder_enabled: input.studyReminderEnabled ?? false,
        onboarding_completed_at: completedAt,
        updated_at: completedAt,
        user_id: input.userId,
      },
      { onConflict: "user_id" },
    )
    .select("user_id,email,english_level,learning_purpose,preferred_study_time,study_reminder_enabled,expo_push_token,onboarding_completed_at")
    .single<UserProfileRow>();

  if (error) {
    throw new Error(normalizeApiPayloadError(error.message, "学習設定を保存できませんでした。", "E-PROFILE-001"));
  }

  return mapUserProfile(data);
}

function mapUserProfile(row: UserProfileRow): UserProfile {
  return {
    email: row.email,
    englishLevel: row.english_level,
    expoPushToken: row.expo_push_token,
    learningPurpose: row.learning_purpose === "casual" ? "casual" : "business",
    onboardingCompletedAt: row.onboarding_completed_at,
    preferredStudyTime: row.preferred_study_time,
    studyReminderEnabled: row.study_reminder_enabled ?? false,
    userId: row.user_id,
  };
}
