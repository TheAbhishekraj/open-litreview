import type { PaperRecord } from "../../db/schema";
import type { ProtocolRecord } from "../../db/schema";

export interface IntakeCandidate {
  title: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  abstract: string;
  sourceDb: string;
  bibtexKey?: string | null;
  pdfFilename?: string | null;
  pages?: Array<{ page: number; text: string }>;
  openAlexId?: string | null;
  openAccessPdfUrl?: string | null;
  isRetracted?: boolean;
  venue?: string | null;
}

export interface AcademicSearchResults {
  openAlex: IntakeCandidate[];
  crossref: IntakeCandidate[];
  openAlexError: string | null;
  crossrefError: string | null;
}

export interface IntakeSummary {
  papers: PaperRecord[];
  identifiedBySource: Array<{ sourceDb: string; count: number }>;
  duplicatesRemoved: number;
  identifiedTotal: number;
}

export type LockedProtocol = ProtocolRecord;
