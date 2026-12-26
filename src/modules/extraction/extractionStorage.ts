import {
  db,
  type ExtractionColumnRecord,
  type ExtractionRecord,
  type PaperRecord,
  type QualityCriterion,
  type QualityRubricRecord,
  type QualityScoreCriterion,
  type QualityScoreRecord,
} from "../../db/schema";
import type { EvidenceSuggestion, QualitySuggestion } from "../../lib/llm";
import { isEvidenceSynthesisEligible, verifyEvidenceQuote } from "./evidence";
import { loadIncludedPapers } from "../screening/screeningStorage";

export const defaultExtractionColumns = [
  { key: "problem-statement", label: "Problem Statement" },
  { key: "methodology", label: "Methodology" },
  { key: "hardware-dataset", label: "Hardware/Dataset" },
  { key: "key-metrics-results", label: "Key Metrics/Results" },
  { key: "limitations", label: "Limitations" },
  { key: "research-gap", label: "Research Gap" },
  { key: "study-period-data-span", label: "Study Period / Data Span" },
  { key: "prior-baseline-built-upon", label: "Prior Baseline Built Upon" },
  { key: "historical-era-paradigm-stage", label: "Historical Era / Paradigm Stage" },
] as const;

export const defaultQualityCriteria: QualityCriterion[] = [
  { id: "aims", question: "Are the research aims clearly stated?" },
  { id: "design", question: "Is the research design appropriate to address the aims?" },
  { id: "sampling", question: "Is the study context, sample, or dataset adequately described?" },
  { id: "analysis", question: "Are data collection and analysis methods adequately described?" },
  { id: "validity", question: "Are validity threats, limitations, or biases discussed?" },
  { id: "findings", question: "Are the findings clearly supported by the reported evidence?" },
];

export interface ExtractionWorkspace {
  papers: PaperRecord[];
  columns: ExtractionColumnRecord[];
  extractions: ExtractionRecord[];
  rubric: QualityRubricRecord;
  scores: QualityScoreRecord[];
}

export async function loadExtractionWorkspace(projectId: string): Promise<ExtractionWorkspace> {
  const [papers, columns, extractions, rubric, scores] = await Promise.all([
    loadIncludedPapers(projectId),
    loadOrCreateColumns(projectId),
    db.extractions.where("projectId").equals(projectId).toArray(),
    loadOrCreateRubric(projectId),
    db.qualityScores.where("projectId").equals(projectId).toArray(),
  ]);
  return { papers, columns, extractions, rubric, scores };
}

export async function loadEvidenceForSynthesis(projectId: string): Promise<ExtractionRecord[]> {
  const [papers, columns, records] = await Promise.all([
    loadIncludedPapers(projectId),
    loadOrCreateColumns(projectId),
    db.extractions.where("projectId").equals(projectId).toArray(),
  ]);
  const ready: ExtractionRecord[] = [];
  for (const paper of papers) {
    for (const column of sortColumns(columns)) {
      const record = records.find((item) => item.paperId === paper.id && item.columnKey === column.key);
      if (!record || !isEvidenceSynthesisEligible(record, paper.pages ?? [])) {
        throw new Error(`Synthesis is blocked: "${paper.title}" has missing or unverified evidence for "${column.label}".`);
      }
      ready.push(record);
    }
  }
  return ready;
}

export async function loadOrCreateColumns(projectId: string): Promise<ExtractionColumnRecord[]> {
  return db.transaction("rw", [db.extractionColumns, db.projects], async () => {
    const existing = await db.extractionColumns.where("projectId").equals(projectId).toArray();
    const project = await db.projects.get(projectId);
    if (existing.length) {
      if ((project?.extractionDefaultsVersion ?? 1) >= 2) return sortColumns(existing);
      const existingKeys = new Set(existing.map((column) => column.key));
      const defaults = defaultExtractionColumns.slice(6);
      const firstPosition = existing.reduce((highest, column) => Math.max(highest, column.position + 1), 0);
      const additions = defaults
        .filter((column) => !existingKeys.has(column.key))
        .map((column, index): ExtractionColumnRecord => ({
          id: crypto.randomUUID(),
          projectId,
          key: column.key,
          label: column.label,
          position: firstPosition + index,
          updatedAt: new Date().toISOString(),
        }));
      if (additions.length) await db.extractionColumns.bulkAdd(additions);
      await db.projects.update(projectId, { extractionDefaultsVersion: 2 });
      return sortColumns([...existing, ...additions]);
    }
    const now = new Date().toISOString();
    const defaults = defaultExtractionColumns.map((column, position): ExtractionColumnRecord => ({
      id: crypto.randomUUID(),
      projectId,
      key: column.key,
      label: column.label,
      position,
      updatedAt: now,
    }));
    await db.extractionColumns.bulkAdd(defaults);
    await db.projects.update(projectId, { extractionDefaultsVersion: 2 });
    return defaults;
  });
}

export async function saveExtractionColumns(
  projectId: string,
  columns: ExtractionColumnRecord[],
): Promise<void> {
  const normalized = sortColumns(columns)
    .map((column, position) => ({ ...column, position, label: column.label.trim(), updatedAt: new Date().toISOString() }));
  if (!normalized.length || normalized.some((column) => !column.label)) {
    throw new Error("Keep at least one extraction column and give every column a label.");
  }
  if (new Set(normalized.map((column) => column.key)).size !== normalized.length) {
    throw new Error("Extraction column keys must be unique.");
  }
  await db.transaction("rw", db.extractionColumns, async () => {
    const current = await db.extractionColumns.where("projectId").equals(projectId).toArray();
    const keepIds = new Set(normalized.map((column) => column.id));
    await db.extractionColumns.bulkDelete(current.filter((column) => !keepIds.has(column.id)).map((column) => column.id));
    await db.extractionColumns.bulkPut(normalized);
  });
}

export async function loadOrCreateRubric(projectId: string): Promise<QualityRubricRecord> {
  return db.transaction("rw", db.qualityRubrics, async () => {
    const existing = await db.qualityRubrics.where("projectId").equals(projectId).first();
    if (existing) return existing;
    const rubric: QualityRubricRecord = {
      id: crypto.randomUUID(),
      projectId,
      criteria: defaultQualityCriteria.map((criterion) => ({ ...criterion })),
      updatedAt: new Date().toISOString(),
    };
    await db.qualityRubrics.add(rubric);
    return rubric;
  });
}

export async function saveRubric(projectId: string, criteria: QualityCriterion[]): Promise<QualityRubricRecord> {
  const normalized = criteria.map((criterion) => ({
    id: criterion.id,
    question: criterion.question.trim(),
  }));
  if (normalized.length < 5 || normalized.length > 7) {
    throw new Error("A Kitchenham rubric must contain 5 to 7 criteria.");
  }
  if (normalized.some((criterion) => !criterion.question)) {
    throw new Error("Give every quality-appraisal criterion a question.");
  }
  if (new Set(normalized.map((criterion) => criterion.id)).size !== normalized.length) {
    throw new Error("Quality criterion IDs must be unique.");
  }
  const previous = await db.qualityRubrics.where("projectId").equals(projectId).first();
  const rubric: QualityRubricRecord = {
    id: previous?.id ?? crypto.randomUUID(),
    projectId,
    criteria: normalized,
    updatedAt: new Date().toISOString(),
  };
  await db.qualityRubrics.put(rubric);
  return rubric;
}

export async function saveAiExtractionSuggestions(
  projectId: string,
  paper: PaperRecord,
  suggestions: EvidenceSuggestion[],
): Promise<ExtractionRecord[]> {
  const existing = await db.extractions.where("paperId").equals(paper.id).toArray();
  const existingByColumn = new Map(existing.filter((item) => item.columnKey).map((item) => [item.columnKey, item]));
  const now = new Date().toISOString();
  const records = suggestions.map((suggestion): ExtractionRecord => {
    const previous = existingByColumn.get(suggestion.columnKey);
    const matched = verifyEvidenceQuote(suggestion.verbatim_quote, suggestion.page_number, paper.pages ?? []);
    return {
      id: previous?.id ?? crypto.randomUUID(),
      projectId,
      paperId: paper.id,
      columnKey: suggestion.columnKey,
      claim: suggestion.value,
      quote: suggestion.verbatim_quote,
      pageNumber: suggestion.page_number,
      verifiedAt: matched ? now : null,
      humanVerifiedAt: null,
      verificationStatus: matched ? "matched" : "unverified",
      createdAt: previous?.createdAt ?? now,
    };
  });
  await db.transaction("rw", db.extractions, async () => {
    await db.extractions.bulkPut(records);
  });
  return records;
}

export async function saveEditedExtraction(
  record: ExtractionRecord,
  claim: string,
  quote: string,
  pageNumber: number | null,
  pages: PaperRecord["pages"],
): Promise<ExtractionRecord> {
  if (pageNumber !== null && (!Number.isInteger(pageNumber) || !pages?.some((page) => page.page === pageNumber))) {
    throw new Error("Choose a valid page from this paper's extracted PDF text.");
  }
  const matched = verifyEvidenceQuote(quote, pageNumber, pages ?? []);
  const updated: ExtractionRecord = {
    ...record,
    claim,
    quote,
    pageNumber,
    verifiedAt: matched ? new Date().toISOString() : null,
    humanVerifiedAt: null,
    verificationStatus: matched ? "matched" : "unverified",
  };
  await db.extractions.put(updated);
  return updated;
}

export async function manuallyVerifyExtraction(
  record: ExtractionRecord,
  pages: PaperRecord["pages"],
): Promise<ExtractionRecord> {
  if (
    !record.quote.trim()
    || record.pageNumber === null
    || !Number.isInteger(record.pageNumber)
    || !pages?.some((page) => page.page === record.pageNumber)
  ) {
    throw new Error("A manually verified evidence cell must contain a quotation and a PDF page number.");
  }
  const now = new Date().toISOString();
  const updated: ExtractionRecord = {
    ...record,
    verifiedAt: null,
    humanVerifiedAt: now,
    verificationStatus: "manual",
  };
  await db.extractions.put(updated);
  return updated;
}

export async function saveAiQualitySuggestions(
  projectId: string,
  paper: PaperRecord,
  criteria: QualityCriterion[],
  suggestions: QualitySuggestion[],
): Promise<QualityScoreRecord> {
  const existing = await db.qualityScores.where("paperId").equals(paper.id).filter((item) => item.projectId === projectId).first();
  const previous = new Map((existing?.criteria ?? []).map((item) => [item.criterionId ?? item.question, item]));
  const byId = new Map(suggestions.map((item) => [item.criterionId, item]));
  const scoreCriteria: QualityScoreCriterion[] = criteria.map((criterion) => {
    const prior = previous.get(criterion.id);
    const suggestion = byId.get(criterion.id);
    const matchingPrior = prior?.question === criterion.question ? prior : undefined;
    return {
      criterionId: criterion.id,
      question: criterion.question,
      score: matchingPrior?.score ?? null,
      note: matchingPrior?.note ?? "",
      aiScore: suggestion?.score ?? null,
      aiJustification: suggestion?.justification ?? "",
    };
  });
  const record: QualityScoreRecord = {
    id: existing?.id ?? crypto.randomUUID(),
    projectId,
    paperId: paper.id,
    criteria: scoreCriteria,
    totalScore: null,
    assessedAt: new Date().toISOString(),
    aiSuggestedAt: new Date().toISOString(),
    humanConfirmedAt: null,
    rubricSignature: qualityRubricSignature(criteria),
  };
  await db.qualityScores.put(record);
  return record;
}

export async function saveHumanQualityAssessment(
  projectId: string,
  paper: PaperRecord,
  criteria: QualityScoreCriterion[],
): Promise<QualityScoreRecord> {
  if (criteria.length < 5 || criteria.length > 7 || criteria.some((criterion) => criterion.score !== 0 && criterion.score !== 0.5 && criterion.score !== 1)) {
    throw new Error("Confirm a Yes, Partial, or No human score for every quality criterion.");
  }
  const existing = await db.qualityScores.where("paperId").equals(paper.id).filter((item) => item.projectId === projectId).first();
  const now = new Date().toISOString();
  const record: QualityScoreRecord = {
    id: existing?.id ?? crypto.randomUUID(),
    projectId,
    paperId: paper.id,
    criteria,
    totalScore: criteria.reduce((total, criterion) => total + (criterion.score ?? 0), 0),
    assessedAt: now,
    aiSuggestedAt: existing?.aiSuggestedAt ?? null,
    humanConfirmedAt: now,
    rubricSignature: qualityRubricSignature(criteria.map(({ criterionId, question }) => ({
      id: criterionId ?? question,
      question,
    }))),
  };
  await db.qualityScores.put(record);
  return record;
}

export function sortColumns(columns: ExtractionColumnRecord[]): ExtractionColumnRecord[] {
  return [...columns].sort((left, right) => left.position - right.position || left.label.localeCompare(right.label));
}

export function qualityRubricSignature(criteria: QualityCriterion[]): string {
  return JSON.stringify(criteria.map(({ id, question }) => ({ id, question })));
}
