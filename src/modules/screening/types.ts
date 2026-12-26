export const prismaExclusionReasons = [
  "Wrong population",
  "Wrong intervention",
  "Wrong outcome",
  "Wrong context",
  "Not primary study",
  "Non-English",
  "Full text unavailable",
  "Duplicate",
  "Out of date range",
  "Other protocol criterion",
] as const;

export type PrismaExclusionReason = (typeof prismaExclusionReasons)[number];

export type ScreeningStage = "title-abstract" | "full-text";

export interface ScreeningSuggestion {
  decision: "include" | "exclude" | "borderline";
  confidence: number;
  rationaleQuote: string;
  suggestedExclusionReason: string;
}
