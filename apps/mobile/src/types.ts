export type TabId = "home" | "shadowing" | "listening" | "search";

export type LearningLevel = "beginner" | "intermediate" | "advanced";

export type LearningPurpose = "casual" | "business";

export type ShadowingFocusType =
  | "linking"
  | "reduction"
  | "weak_form"
  | "flap_t"
  | "final_consonant"
  | "assimilation"
  | "contraction"
  | "rhythm"
  | "intonation"
  | "chunking"
  | "r_l"
  | "th"
  | "v_b"
  | "schwa";

export type ShadowingFocus = {
  type: ShadowingFocusType;
  title: string;
  targetText: string;
  actualSound?: string;
  description: string;
};

export type Article = {
  audioSources?: Partial<Record<"us" | "uk", string | null>>;
  audioUrl?: string | null;
  id: string;
  contentType: "shadowing" | "listening";
  title: string;
  description: string;
  imageUrl?: string | null;
  imageAlt?: string | null;
  category: string;
  level: string;
  duration: string;
  date: string;
  isFavorite?: boolean;
  isCompleted?: boolean;
  shadowingCompletionCount?: number;
  readCompletedAt?: string | null;
  shadowingCompletedAt?: string | null;
  paragraphs?: {
    en: string;
    ja: string;
    sentences?: {
      id: string;
      en: string;
      ja: string;
      start: number | null;
      end: number | null;
      timings?: Partial<Record<"us" | "uk", { start: number | null; end: number | null } | undefined>>;
    }[];
  }[];
  readTimeMinutes?: number;
  wordCount?: number;
  wpm?: number;
  shadowingFocus?: ShadowingFocus[];
};

export type WordFolder = {
  id: string;
  name: string;
  count: number;
};

export type UserProfile = {
  userId: string;
  email: string | null;
  englishLevel: LearningLevel;
  learningPurpose: LearningPurpose;
  preferredStudyTime: string | null;
  studyReminderEnabled: boolean;
  expoPushToken: string | null;
  onboardingCompletedAt: string | null;
};
