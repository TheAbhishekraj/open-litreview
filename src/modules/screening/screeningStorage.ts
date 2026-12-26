import {
  db,
  type PaperRecord,
  type ScreeningLogRecord,
} from "../../db/schema";
import { prismaExclusionReasons, type ScreeningStage, type ScreeningSuggestion } from "./types";

export interface ScreeningWorkspace {
  papers: PaperRecord[];
  logs: ScreeningLogRecord[];
  suggestions: Map<string, ScreeningSuggestion>;
  agreementPercent: number | null;
  humanOverrideCount: number;
  confirmedDecisionCount: number;
}

export async function loadScreeningWorkspace(
  projectId: string,
  stage: ScreeningStage,
): Promise<ScreeningWorkspace> {
  const [allPapers, logs] = await Promise.all([
    db.papers.where("projectId").equals(projectId).toArray(),
    db.screeningLogs.where("projectId").equals(projectId).toArray(),
  ]);
  const latestDecisions = latestHumanDecisions(logs);
  const stageAPaperIds = new Set(
    [...latestDecisions.entries()]
      .filter(([key, log]) => key.endsWith("|title-abstract") && log.decision === "include")
      .map(([key]) => key.slice(0, key.lastIndexOf("|"))),
  );
  const papers = allPapers.filter((paper) => {
    const key = decisionKey(paper.id, stage);
    const latest = latestDecisions.get(key);
    if (stage === "title-abstract") return !latest || latest.decision === "maybe";
    if (!stageAPaperIds.has(paper.id)) return false;
    return !latest || latest.decision === "maybe";
  }).sort((left, right) => left.title.localeCompare(right.title));

  const suggestions = new Map<string, ScreeningSuggestion>();
  for (const log of logs
    .filter((item) => item.stage === stage && item.humanConfirmed !== true && item.aiDecision)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))) {
    suggestions.set(log.paperId, {
      decision: log.aiDecision as ScreeningSuggestion["decision"],
      confidence: log.aiConfidence ?? 0,
      rationaleQuote: log.aiRationaleQuote ?? "",
      suggestedExclusionReason: log.aiSuggestedExclusionReason ?? "",
    });
  }
  const confirmed = logs.filter((log) => log.humanConfirmed === true);
  const agreementDecisions = confirmed.filter((log) => typeof log.aiAgreement === "boolean");
  const agreements = agreementDecisions.filter((log) => log.aiAgreement).length;
  return {
    papers,
    logs,
    suggestions,
    agreementPercent: agreementDecisions.length
      ? Math.round((agreements / agreementDecisions.length) * 100)
      : null,
    humanOverrideCount: confirmed.filter((log) => log.humanOverride === true).length,
    confirmedDecisionCount: confirmed.length,
  };
}

export async function saveAiScreeningSuggestion(
  projectId: string,
  paperId: string,
  stage: ScreeningStage,
  suggestion: ScreeningSuggestion,
): Promise<void> {
  const pending = await db.screeningLogs
    .where("paperId")
    .equals(paperId)
    .filter((log) => log.projectId === projectId && log.stage === stage && log.humanConfirmed !== true)
    .toArray();
  pending.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const existing = pending[0];
  const record = {
    aiDecision: suggestion.decision,
    aiConfidence: suggestion.confidence,
    aiRationaleQuote: suggestion.rationaleQuote,
    aiSuggestedExclusionReason: suggestion.suggestedExclusionReason,
  };
  if (existing) {
    await db.screeningLogs.update(existing.id, record);
    return;
  }
  const now = new Date().toISOString();
  await db.screeningLogs.add({
    id: crypto.randomUUID(),
    projectId,
    paperId,
    stage,
    decision: "maybe",
    reason: "AI suggestion awaits human confirmation.",
    reviewer: "AI (unconfirmed)",
    createdAt: now,
    humanConfirmed: false,
    ...record,
  });
}

export async function saveHumanScreeningDecision(
  projectId: string,
  paperId: string,
  stage: ScreeningStage,
  decision: "include" | "exclude" | "maybe",
  suggestion: ScreeningSuggestion | undefined,
  exclusionReason: string | null,
): Promise<void> {
  if (
    decision === "exclude"
    && (!exclusionReason || !prismaExclusionReasons.some((reason) => reason === exclusionReason))
  ) {
    throw new Error("Choose a standardized PRISMA exclusion reason before excluding this paper.");
  }
  const aiDecision = suggestion ? toHumanDecision(suggestion.decision) : null;
  const aiAgreement = aiDecision ? aiDecision === decision : null;
  const now = new Date().toISOString();
  const record: ScreeningLogRecord = {
    id: crypto.randomUUID(),
    projectId,
    paperId,
    stage,
    decision,
    reason: exclusionReason ?? `Human confirmed ${decision} after ${stage === "title-abstract" ? "title and abstract" : "full-text"} review.`,
    reviewer: "Researcher",
    createdAt: now,
    humanConfirmed: true,
    aiAgreement,
    humanOverride: aiAgreement === null ? false : !aiAgreement,
    ...(suggestion ? {
      aiDecision: suggestion.decision,
      aiConfidence: suggestion.confidence,
      aiRationaleQuote: suggestion.rationaleQuote,
      aiSuggestedExclusionReason: suggestion.suggestedExclusionReason,
    } : {}),
    ...(decision === "exclude" ? { exclusionReason } : {}),
  };
  await db.screeningLogs.add(record);
}

export async function loadIncludedPapers(projectId: string): Promise<PaperRecord[]> {
  const [papers, logs] = await Promise.all([
    db.papers.where("projectId").equals(projectId).toArray(),
    db.screeningLogs.where("projectId").equals(projectId).toArray(),
  ]);
  const decisions = latestHumanDecisions(logs);
  return papers
    .filter((paper) =>
      decisions.get(decisionKey(paper.id, "title-abstract"))?.decision === "include"
      && decisions.get(decisionKey(paper.id, "full-text"))?.decision === "include")
    .sort((left, right) => left.title.localeCompare(right.title));
}

export function latestHumanDecisions(logs: ScreeningLogRecord[]): Map<string, ScreeningLogRecord> {
  const decisions = new Map<string, ScreeningLogRecord>();
  for (const log of logs
    .filter((item) => item.humanConfirmed === true)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))) {
    decisions.set(decisionKey(log.paperId, log.stage), log);
  }
  return decisions;
}

function decisionKey(paperId: string, stage: ScreeningStage): string {
  return `${paperId}|${stage}`;
}

function toHumanDecision(decision: ScreeningSuggestion["decision"]): "include" | "exclude" | "maybe" {
  return decision === "borderline" ? "maybe" : decision;
}
