export type WordLevel = "beginner" | "intermediate" | "advanced";
export type WordPurpose = "casual" | "business" | "toeic";
export type WordExampleContext = "casual" | "business";

export type WordExample = {
  sentence_en: string;
  sentence_jp: string;
};

export type WordDefinition = {
  part_of_speech: string;
  definition_en: string;
  definition_jp: string;
  common_scenes?: string[];
  examples?: Partial<Record<WordExampleContext, WordExample>>;
};

export type WordUsagePattern = {
  phrase: string;
  meaning: string;
};

export type WordUsage = {
  core: string;
  patterns: WordUsagePattern[];
  nuance: string;
  common_mistake: string;
};

export type WordEntry = {
  word: string;
  phonetic_jp: string;
  stress: string;
  definitions: WordDefinition[];
  usage: WordUsage;
  usage_notes: string;
  synonyms: string[];
  examples?: Record<WordLevel, Record<WordPurpose, WordExample>>;
};
