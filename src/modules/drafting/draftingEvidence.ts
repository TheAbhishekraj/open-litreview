import {
  db,
  type ExtractionRecord,
  type PaperRecord,
} from "../../db/schema";
import { isEvidenceSynthesisEligible } from "../extraction/evidence";
import { latestHumanDecisions } from "../screening/screeningStorage";

export interface VerifiedDraftEvidence {
  paper: PaperRecord;
  extraction: ExtractionRecord;
  column: string;
  citeKey: string;
}

export interface DraftEvidenceWorkspace {
  papers: PaperRecord[];
  verifiedEvidence: VerifiedDraftEvidence[];
}

export const draftingSections = [
  "Methodology & PRISMA Reporting",
  "Historical Evolution & Chronological Background",
  "RQ Synthesis",
  "Comparative Analysis",
  "Research Gaps",
] as const;

export type DraftingSection = (typeof draftingSections)[number];

export async function loadDraftEvidence(projectId: string): Promise<DraftEvidenceWorkspace> {
  const [project, papers, logs, extractions, columns] = await Promise.all([
    db.projects.get(projectId),
    db.papers.where("projectId").equals(projectId).toArray(),
    db.screeningLogs.where("projectId").equals(projectId).toArray(),
    db.extractions.where("projectId").equals(projectId).toArray(),
    db.extractionColumns.where("projectId").equals(projectId).toArray(),
  ]);
  const isShowcaseReference = project?.isShowcaseReference === true;
  const decisions = latestHumanDecisions(logs);
  const includedPapers = papers.filter((paper) =>
    decisions.get(`${paper.id}|title-abstract`)?.decision === "include"
    && decisions.get(`${paper.id}|full-text`)?.decision === "include");
  const columnsByKey = new Map(columns.map((column) => [column.key, column.label]));
  const eligible = includedPapers.flatMap((paper) =>
    extractions
      .filter((record) =>
        record.paperId === paper.id
        && isDraftEvidenceEligible(record, paper.pages ?? [], isShowcaseReference))
      .map((extraction) => ({
        paper,
        extraction,
        column: columnsByKey.get(extraction.columnKey ?? "") ?? extraction.columnKey ?? "Unlabelled extraction",
        citeKey: "",
      })),
  );
  const citeKeys = buildCitationKeys([...new Set(eligible.map(({ paper }) => paper))]);
  return {
    papers: includedPapers,
    verifiedEvidence: eligible.map((item) => ({ ...item, citeKey: citeKeys.get(item.paper.id) ?? "" })),
  };
}

function isDraftEvidenceEligible(
  record: ExtractionRecord,
  pages: Array<{ page: number; text: string }>,
  isShowcaseReference: boolean,
): boolean {
  if (isShowcaseReference && pages.length === 0) {
    return (
      record.verificationStatus === "matched"
      && Boolean(record.humanVerifiedAt)
      && Boolean(record.quote.trim())
      && typeof record.pageNumber === "number"
      && Number.isInteger(record.pageNumber)
      && record.pageNumber >= 1
    );
  }
  return isEvidenceSynthesisEligible(record, pages);
}

export function buildCitationKeys(papers: PaperRecord[]): Map<string, string> {
  const keys = new Map<string, string>();
  const used = new Set<string>();
  for (const paper of [...papers].sort((left, right) => left.id.localeCompare(right.id))) {
    const preferred = paper.bibtexKey?.trim() || fallbackCitationKey(paper);
    const base = preferred.replace(/[^A-Za-z0-9:_-]/g, "") || `paper${shortId(paper.id)}`;
    let key = base;
    let suffix = 2;
    while (used.has(key.toLowerCase())) {
      key = `${base}${suffix}`;
      suffix += 1;
    }
    used.add(key.toLowerCase());
    keys.set(paper.id, key);
  }
  return keys;
}

export function makeLlmEvidence(
  evidence: VerifiedDraftEvidence[],
): Array<{
  citeKey: string;
  title: string;
  year: number | null;
  doi: string | null;
  column: string;
  value: string;
  quote: string;
  pageNumber: number;
}> {
  return evidence.map(({ paper, extraction, column, citeKey }) => ({
    citeKey,
    title: paper.title,
    year: paper.year,
    doi: paper.doi,
    column,
    value: extraction.claim,
    quote: extraction.quote,
    pageNumber: extraction.pageNumber as number,
  }));
}

export interface CitationCheck {
  keys: string[];
  invalidKeys: string[];
  misplacedTableReferences: string[];
  isValid: boolean;
}

export function inspectDraftIntegrity(
  text: string,
  allowedEvidence: VerifiedDraftEvidence[],
  tableLabels: string[],
): CitationCheck {
  const permittedKeys = new Set(allowedEvidence.map((item) => item.citeKey));
  const keys: string[] = [];
  const invalidKeys: string[] = [];
  const citePattern = /\\cite(?:\[[^\]]*\])?\{([^}]*)\}/g;
  for (const match of text.matchAll(citePattern)) {
    for (const rawKey of (match[1] ?? "").split(",")) {
      const key = rawKey.trim();
      if (!key) continue;
      keys.push(key);
      if (!permittedKeys.has(key) && !invalidKeys.includes(key)) invalidKeys.push(key);
    }
  }

  const allowedLabels = new Set(tableLabels.map(normalizeTableLabel));
  const references = text.match(/\b(?:Table|Figure)\s+\d+\b/gi) ?? [];
  const misplacedTableReferences = [...new Set(references.filter((reference) =>
    !allowedLabels.has(normalizeTableLabel(reference))))];
  return {
    keys,
    invalidKeys,
    misplacedTableReferences,
    isValid: invalidKeys.length === 0 && misplacedTableReferences.length === 0,
  };
}

export async function validateDraftIntegrity(
  text: string,
  allowedEvidence: VerifiedDraftEvidence[],
  tableLabels: string[],
  projectId: string,
): Promise<CitationCheck> {
  const check = inspectDraftIntegrity(text, allowedEvidence, tableLabels);
  if (!check.keys.length) return check;
  const project = await db.projects.get(projectId);
  const isShowcaseReference = project?.isShowcaseReference === true;
  const sourceRecords = [...new Map(allowedEvidence.map((item) => [item.extraction.id, item])).values()];
  const persisted = await Promise.all(sourceRecords.map(async (item) => {
    const [paper, extraction] = await Promise.all([
      db.papers.get(item.paper.id),
      db.extractions.get(item.extraction.id),
    ]);
    return Boolean(
      paper
      && paper.projectId === projectId
      && paper.id === item.paper.id
      && extraction
      && extraction.projectId === projectId
      && extraction.paperId === paper.id
      && isDraftEvidenceEligible(extraction, paper.pages ?? [], isShowcaseReference),
    ) ? item.citeKey : null;
  }));
  const persistedKeys = new Set(persisted.filter((key): key is string => Boolean(key)));
  const invalidKeys = [...new Set([
    ...check.invalidKeys,
    ...check.keys.filter((key) => !persistedKeys.has(key)),
  ])];
  return {
    ...check,
    invalidKeys,
    isValid: invalidKeys.length === 0 && check.misplacedTableReferences.length === 0,
  };
}

function fallbackCitationKey(paper: PaperRecord): string {
  const lastName = paper.authors?.[0]?.split(/[\s,]+/).filter(Boolean).pop() ?? "paper";
  return `${lastName}${paper.year ?? "nd"}${shortId(paper.id)}`;
}

function shortId(id: string): string {
  return id.replace(/[^A-Za-z0-9]/g, "").slice(-6) || "source";
}

function normalizeTableLabel(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}
