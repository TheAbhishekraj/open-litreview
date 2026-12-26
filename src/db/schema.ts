import Dexie, { type EntityTable } from "dexie";
import type { ProtocolDraft } from "../types/protocol";

export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  extractionDefaultsVersion?: number;
  isDemo?: boolean;
  isShowcaseReference?: boolean;
  prismaChecklist?: Record<string, boolean>;
}

export interface ProtocolRecord extends ProtocolDraft {
  id: string;
  projectId: string;
  createdAt: string;
  updatedAt: string;
  lockedAt: string | null;
}

export interface PaperRecord {
  id: string;
  projectId: string;
  title: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  bibtexKey?: string | null;
  abstract: string;
  source: string;
  sourceDb: string;
  sourceDbs?: string[];
  pdfFilename: string | null;
  pages?: Array<{ page: number; text: string }>;
  openAlexId?: string | null;
  openAccessPdfUrl?: string | null;
  isRetracted?: boolean;
  venue?: string | null;
  importedAt: string;
}

export interface IntakeLogRecord {
  id: string;
  projectId: string;
  sourceDb: string;
  recordsIdentified: number;
  uniqueAdded: number;
  duplicatesRemoved: number;
  createdAt: string;
}

export interface ScreeningLogRecord {
  id: string;
  projectId: string;
  paperId: string;
  stage: "title-abstract" | "full-text";
  decision: "include" | "exclude" | "maybe";
  reason: string;
  reviewer: string;
  createdAt: string;
  humanConfirmed?: boolean;
  aiDecision?: "include" | "exclude" | "borderline";
  aiConfidence?: number;
  aiRationaleQuote?: string;
  aiSuggestedExclusionReason?: string;
  aiAgreement?: boolean | null;
  humanOverride?: boolean;
  exclusionReason?: string | null;
}

export interface ExtractionRecord {
  id: string;
  projectId: string;
  paperId: string;
  columnKey?: string;
  claim: string;
  quote: string;
  pageNumber: number | null;
  verifiedAt: string | null;
  humanVerifiedAt?: string | null;
  verificationStatus?: "matched" | "unverified" | "manual";
  createdAt: string;
}

export interface ExtractionColumnRecord {
  id: string;
  projectId: string;
  key: string;
  label: string;
  position: number;
  updatedAt: string;
}

export interface QualityCriterion {
  id: string;
  question: string;
}

export interface QualityRubricRecord {
  id: string;
  projectId: string;
  criteria: QualityCriterion[];
  updatedAt: string;
}

export interface QualityScoreCriterion {
  criterionId?: string;
  question: string;
  score: number | null;
  note: string;
  aiScore?: number | null;
  aiJustification?: string;
}

export interface QualityScoreRecord {
  id: string;
  projectId: string;
  paperId: string;
  criteria: QualityScoreCriterion[];
  totalScore: number | null;
  assessedAt: string;
  aiSuggestedAt?: string | null;
  humanConfirmedAt?: string | null;
  rubricSignature?: string;
}

class OpenLitReviewDatabase extends Dexie {
  projects!: EntityTable<ProjectRecord, "id">;
  protocols!: EntityTable<ProtocolRecord, "id">;
  papers!: EntityTable<PaperRecord, "id">;
  intakeLogs!: EntityTable<IntakeLogRecord, "id">;
  screeningLogs!: EntityTable<ScreeningLogRecord, "id">;
  extractions!: EntityTable<ExtractionRecord, "id">;
  extractionColumns!: EntityTable<ExtractionColumnRecord, "id">;
  qualityRubrics!: EntityTable<QualityRubricRecord, "id">;
  qualityScores!: EntityTable<QualityScoreRecord, "id">;

  constructor() {
    super("open-litreview");
    this.version(1).stores({
      projects: "&id, name, createdAt, updatedAt",
      protocols: "&id, projectId, lockedAt, updatedAt",
      papers: "&id, projectId, title, year, doi",
      screeningLogs: "&id, projectId, paperId, stage, decision, createdAt",
      extractions: "&id, projectId, paperId, verifiedAt, createdAt",
      qualityScores: "&id, projectId, paperId, assessedAt",
    });
    this.version(2)
      .stores({
        projects: "&id, name, createdAt, updatedAt",
        protocols: "&id, projectId, lockedAt, updatedAt",
        papers: "&id, projectId, title, year, doi, sourceDb, importedAt",
        intakeLogs: "&id, projectId, sourceDb, createdAt",
        screeningLogs: "&id, projectId, paperId, stage, decision, createdAt",
        extractions: "&id, projectId, paperId, verifiedAt, createdAt",
        qualityScores: "&id, projectId, paperId, assessedAt",
      })
      .upgrade(async (transaction) => {
        await transaction.table("papers").toCollection().modify((paper: PaperRecord) => {
          paper.sourceDb ??= paper.source || "Unknown";
          paper.doi ??= null;
          paper.bibtexKey ??= null;
          paper.pdfFilename ??= null;
        });
      });
    this.version(3).stores({
      projects: "&id, name, createdAt, updatedAt",
      protocols: "&id, projectId, lockedAt, updatedAt",
      papers: "&id, projectId, title, year, doi, sourceDb, importedAt",
      intakeLogs: "&id, projectId, sourceDb, createdAt",
      screeningLogs: "&id, projectId, paperId, stage, decision, createdAt",
      extractions: "&id, projectId, paperId, columnKey, verificationStatus, verifiedAt, createdAt",
      extractionColumns: "&id, projectId, key, position",
      qualityRubrics: "&id, projectId, updatedAt",
      qualityScores: "&id, projectId, paperId, assessedAt, humanConfirmedAt",
    });
  }
}

export const db = new OpenLitReviewDatabase();

export const backupTables = [
  "projects",
  "protocols",
  "papers",
  "intakeLogs",
  "screeningLogs",
  "extractions",
  "extractionColumns",
  "qualityRubrics",
  "qualityScores",
] as const;

export type BackupTable = (typeof backupTables)[number];
export type BackupData = Record<BackupTable, unknown[]>;

export async function ensureDefaultProject(): Promise<ProjectRecord> {
  return db.transaction("rw", db.projects, async () => {
    const existing = await db.projects.orderBy("createdAt").first();
    if (existing) return existing;

    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: crypto.randomUUID(),
      name: "My first systematic review",
      createdAt: now,
      updatedAt: now,
    };
    await db.projects.add(project);
    return project;
  });
}
