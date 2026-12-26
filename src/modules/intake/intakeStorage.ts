import {
  db,
  type IntakeLogRecord,
  type PaperRecord,
  type ScreeningLogRecord,
} from "../../db/schema";
import { findDuplicate } from "./normalization";
import type { IntakeCandidate, IntakeSummary } from "./types";

export interface ImportResult {
  recordsProcessed: number;
  uniqueAdded: number;
  duplicatesRemoved: number;
}

export interface ImportOptions {
  queueForScreening?: boolean;
  countAsIdentified?: boolean;
}

export interface PdfAttachmentOutcome {
  status: "attached" | "already-attached";
  paper: PaperRecord;
}

export async function attachPdfToPaper(
  projectId: string,
  paperId: string,
  candidate: IntakeCandidate,
): Promise<PdfAttachmentOutcome> {
  if (!candidate.pages?.length) {
    throw new Error("The selected PDF did not produce any page text to attach.");
  }
  return db.transaction("rw", [db.papers, db.projects], async () => {
    const paper = await db.papers.get(paperId);
    if (!paper || paper.projectId !== projectId) {
      throw new Error("The selected existing paper is no longer in this review.");
    }
    if (paper.pages?.length) return { status: "already-attached", paper };

    const updated: PaperRecord = {
      ...paper,
      pages: candidate.pages,
      pdfFilename: candidate.pdfFilename ?? paper.pdfFilename,
      ...(paper.doi ? {} : { doi: candidate.doi }),
    };
    const now = new Date().toISOString();
    await db.papers.put(updated);
    await db.projects.update(projectId, { updatedAt: now });
    return { status: "attached", paper: updated };
  });
}

export async function importCandidates(
  projectId: string,
  candidates: IntakeCandidate[],
  options: ImportOptions = {},
): Promise<ImportResult> {
  const groups = groupBySource(candidates);
  const now = new Date().toISOString();
  let uniqueAdded = 0;
  let duplicatesRemoved = 0;

  await db.transaction(
    "rw",
    [db.projects, db.papers, db.intakeLogs, db.screeningLogs],
    async () => {
      const known: PaperRecord[] = await db.papers.where("projectId").equals(projectId).toArray();
      const importedLogs: IntakeLogRecord[] = [];
      const screeningQueue: ScreeningLogRecord[] = [];

      for (const [sourceDb, sourceCandidates] of groups) {
        let sourceUniqueAdded = 0;
        let sourceDuplicatesRemoved = 0;
        for (const candidate of sourceCandidates) {
          const title = candidate.title.trim();
          if (!title) {
            throw new Error(`A ${sourceDb} record is missing a title; the batch was not imported.`);
          }
          const duplicate = findDuplicate(candidate, known);
          if (duplicate) {
            const sourceDbs = [...new Set([...(duplicate.sourceDbs ?? [duplicate.sourceDb]), sourceDb])];
            const update: Partial<PaperRecord> = {};
            if (sourceDbs.length !== (duplicate.sourceDbs ?? [duplicate.sourceDb]).length) {
              update.sourceDbs = sourceDbs;
              duplicate.sourceDbs = sourceDbs;
            }
            if (candidate.isRetracted === true && duplicate.isRetracted !== true) {
              update.isRetracted = true;
              duplicate.isRetracted = true;
            }
            if (Object.keys(update).length) await db.papers.update(duplicate.id, update);
            duplicatesRemoved += 1;
            sourceDuplicatesRemoved += 1;
            continue;
          }

          const paper: PaperRecord = {
            id: crypto.randomUUID(),
            projectId,
            title,
            authors: candidate.authors,
            year: candidate.year,
            doi: candidate.doi,
            bibtexKey: candidate.bibtexKey ?? null,
            abstract: candidate.abstract,
            source: sourceDb,
            sourceDb,
            sourceDbs: [sourceDb],
            pdfFilename: candidate.pdfFilename ?? null,
            ...(candidate.pages ? { pages: candidate.pages } : {}),
            ...(candidate.openAlexId ? { openAlexId: candidate.openAlexId } : {}),
            ...(candidate.openAccessPdfUrl ? { openAccessPdfUrl: candidate.openAccessPdfUrl } : {}),
            ...(candidate.isRetracted === true ? { isRetracted: true } : {}),
            ...(candidate.venue ? { venue: candidate.venue } : {}),
            importedAt: now,
          };
          known.push(paper);
          await db.papers.add(paper);
          uniqueAdded += 1;
          sourceUniqueAdded += 1;
          if (options.queueForScreening) {
            screeningQueue.push({
              id: crypto.randomUUID(),
              projectId,
              paperId: paper.id,
              stage: "title-abstract",
              decision: "maybe",
              reason: "Citation discovery; queued for title and abstract screening.",
              reviewer: "Unassigned",
              createdAt: now,
            });
          }
        }
        importedLogs.push({
          id: crypto.randomUUID(),
          projectId,
          sourceDb,
          recordsIdentified: options.countAsIdentified === false ? 0 : sourceCandidates.length,
          uniqueAdded: sourceUniqueAdded,
          duplicatesRemoved: sourceDuplicatesRemoved,
          createdAt: now,
        });
      }

      if (importedLogs.length) await db.intakeLogs.bulkAdd(importedLogs);
      if (screeningQueue.length) await db.screeningLogs.bulkAdd(screeningQueue);
      await db.projects.update(projectId, { updatedAt: now });
    },
  );

  return {
    recordsProcessed: candidates.length,
    uniqueAdded,
    duplicatesRemoved,
  };
}

export async function recordSearchResults(
  projectId: string,
  counts: Array<{ sourceDb: string; recordsIdentified: number }>,
): Promise<void> {
  const now = new Date().toISOString();
  const logs: IntakeLogRecord[] = counts.map(({ sourceDb, recordsIdentified }) => ({
    id: crypto.randomUUID(),
    projectId,
    sourceDb,
    recordsIdentified,
    uniqueAdded: 0,
    duplicatesRemoved: 0,
    createdAt: now,
  }));
  if (!logs.length) return;
  await db.transaction("rw", [db.projects, db.intakeLogs], async () => {
    await db.intakeLogs.bulkAdd(logs);
    await db.projects.update(projectId, { updatedAt: now });
  });
}

export async function loadIntakeSummary(projectId: string): Promise<IntakeSummary> {
  const [papers, logs] = await Promise.all([
    db.papers.where("projectId").equals(projectId).toArray(),
    db.intakeLogs.where("projectId").equals(projectId).toArray(),
  ]);
  const bySource = new Map<string, number>();
  let duplicatesRemoved = 0;
  let identifiedTotal = 0;
  for (const log of logs) {
    identifiedTotal += log.recordsIdentified;
    duplicatesRemoved += log.duplicatesRemoved;
    bySource.set(log.sourceDb, (bySource.get(log.sourceDb) ?? 0) + log.recordsIdentified);
  }
  return {
    papers,
    identifiedBySource: [...bySource.entries()]
      .map(([sourceDb, count]) => ({ sourceDb, count }))
      .sort((left, right) => left.sourceDb.localeCompare(right.sourceDb)),
    duplicatesRemoved,
    identifiedTotal,
  };
}

function groupBySource(candidates: IntakeCandidate[]): Map<string, IntakeCandidate[]> {
  const groups = new Map<string, IntakeCandidate[]>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.sourceDb) ?? [];
    group.push(candidate);
    groups.set(candidate.sourceDb, group);
  }
  return groups;
}
