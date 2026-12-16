import type { LearningLevel, LearningPurpose } from "../types";

export const learningLevels: Array<{
  description: string;
  id: LearningLevel;
  label: string;
}> = [
  { id: "beginner", label: "初級", description: "A2〜B1 / TOEIC 400〜600" },
  { id: "intermediate", label: "中級", description: "B1〜B2 / TOEIC 600〜800" },
  { id: "advanced", label: "上級", description: "B2〜C1 / TOEIC 800〜" },
];

export const learningPurposes: Array<{
  description: string;
  id: LearningPurpose;
  label: string;
}> = [
  { id: "casual", label: "カジュアル", description: "日常会話で自然に使う例文" },
  { id: "business", label: "ビジネス", description: "仕事の場面で自然に使う例文" },
];
