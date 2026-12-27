import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Cloud,
  FileText,
  LoaderCircle,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Upload,
  X,
} from "lucide-react";
import { db, type PaperRecord, type ProtocolRecord } from "../../db/schema";
import PaginationBar from "../../components/PaginationBar";
import RetractionBadge from "../../components/RetractionBadge";
import { logActivity } from "../../lib/activityLog";
import {
  downloadDrivePdfAsFile,
  getDriveStatus,
  listDrivePdfs,
  pickPdfsFromDriveWithPicker,
  subscribeDriveStatus,
  type DriveFileSummary,
  type DriveStatus,
} from "../../lib/googleDriveSync";
import { preScreenPaper } from "../../lib/llm";
import { attachPdfToPaper, importCandidates } from "../intake/intakeStorage";
import { findPdfMatch, normalizeDoi } from "../intake/normalization";
import { extractPdfRecord, isPdfFile } from "../intake/pdf";
import type { IntakeCandidate } from "../intake/types";
import {
  loadScreeningWorkspace,
  saveAiScreeningSuggestion,
  saveHumanScreeningDecision,
  type ScreeningWorkspace,
} from "./screeningStorage";
import { prismaExclusionReasons, type ScreeningStage, type ScreeningSuggestion } from "./types";

interface PendingScreeningPdf {
  id: string;
  candidate: IntakeCandidate;
  fileName: string;
  searchText: string;
  selectedPaperId: string;
}

interface ScreeningPdfOutcome {
  id: string;
  fileName: string;
  message: string;
  alreadyAttached: boolean;
}

interface ScreeningPageProps {
  projectId: string;
  protocol: ProtocolRecord | null;
  stage: ScreeningStage;
  onNavigate: (step: string) => void;
}

export default function ScreeningPage({ projectId, protocol, stage, onNavigate }: ScreeningPageProps) {
  const [workspace, setWorkspace] = useState<ScreeningWorkspace | null>(null);
  const [libraryPapers, setLibraryPapers] = useState<PaperRecord[]>([]);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [exclusionReasons, setExclusionReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pdfProcessing, setPdfProcessing] = useState(false);
  const [pdfDragActive, setPdfDragActive] = useState(false);
  const [pendingPdfs, setPendingPdfs] = useState<PendingScreeningPdf[]>([]);
  const [pdfOutcomes, setPdfOutcomes] = useState<ScreeningPdfOutcome[]>([]);
  const [driveStatus, setDriveStatus] = useState<DriveStatus>(getDriveStatus);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [drivePdfList, setDrivePdfList] = useState<DriveFileSummary[]>([]);
  const [selectedDrivePdfIds, setSelectedDrivePdfIds] = useState<Set<string>>(new Set());
  const [queueTab, setQueueTab] = useState<"pending" | "completed" | "overrides">("pending");
  const [auditQuery, setAuditQuery] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(25);
  const pdfInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribeDriveStatus(() => setDriveStatus(getDriveStatus()));
  }, []);

  const reload = useCallback(async () => {
    const [nextWorkspace, papers] = await Promise.all([
      loadScreeningWorkspace(projectId, stage),
      db.papers.where("projectId").equals(projectId).toArray(),
    ]);
    setWorkspace(nextWorkspace);
    setLibraryPapers(papers);
  }, [projectId, stage]);

  useEffect(() => {
    void reload().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "Could not load the screening queue.");
    });
    const handleImport = () => {
      void reload().catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not reload the screening queue after backup import.");
      });
    };
    window.addEventListener("openlitreview:backup-imported", handleImport);
    return () => window.removeEventListener("openlitreview:backup-imported", handleImport);
  }, [reload]);

  async function preScreen(paper: PaperRecord) {
    if (!protocol?.lockedAt) {
      setError("Lock the review protocol before screening papers.");
      return;
    }
    setBusy((current) => ({ ...current, [paper.id]: true }));
    setError("");
    setNotice("");
    try {
      const response = await preScreenPaper({
        stage,
        title: paper.title,
        authors: paper.authors ?? [],
        year: paper.year,
        abstract: paper.abstract ?? "",
        pages: paper.pages ?? [],
        inclusionCriteria: protocol.inclusionCriteria,
        exclusionCriteria: protocol.exclusionCriteria,
      });
      const suggestion: ScreeningSuggestion = {
        decision: response.decision,
        confidence: response.confidence,
        rationaleQuote: response.rationale_quote,
        suggestedExclusionReason: response.suggested_exclusion_reason,
      };
      await saveAiScreeningSuggestion(projectId, paper.id, stage, suggestion);
      await reload();
      setNotice(`AI ${stage === "title-abstract" ? "title/abstract" : "full-text"} suggestion saved for human review.`);
    } catch (screeningError) {
      setError(screeningError instanceof Error ? screeningError.message : "AI pre-screening failed.");
    } finally {
      setBusy((current) => ({ ...current, [paper.id]: false }));
    }
  }

  async function makeDecision(
    paper: PaperRecord,
    decision: "include" | "exclude" | "maybe",
    suggestion?: ScreeningSuggestion,
  ) {
    if (stage === "full-text" && decision === "include" && !paper.pages?.some((page) => page.text.trim())) {
      setError("Extract a local PDF before including a paper at full-text eligibility.");
      return;
    }
    const exclusionReason = decision === "exclude" ? exclusionReasons[paper.id] : undefined;
    if (decision === "exclude" && !exclusionReason) {
      setError("Select a standardized PRISMA exclusion reason before excluding this paper.");
      return;
    }
    setBusy((current) => ({ ...current, [paper.id]: true }));
    setError("");
    setNotice("");
    try {
      await saveHumanScreeningDecision(
        projectId,
        paper.id,
        stage,
        decision,
        suggestion,
        exclusionReason ?? null,
      );
      await reload();
      logActivity("success", `Recorded Stage ${stage === "title-abstract" ? "A" : "B"} ${decision} for "${paper.title}".`);
      window.dispatchEvent(new CustomEvent("openlitreview:progress-changed"));
      setNotice(decision === "maybe"
        ? "Borderline decision recorded. This paper remains available for another human decision."
        : `Human ${decision} decision recorded.`);
    } catch (decisionError) {
      setError(decisionError instanceof Error ? decisionError.message : "Could not save the screening decision.");
    } finally {
      setBusy((current) => ({ ...current, [paper.id]: false }));
    }
  }

  async function attachPdf(paper: PaperRecord, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy((current) => ({ ...current, [`pdf:${paper.id}`]: true }));
    setError("");
    setNotice("");
    try {
      const extracted = await extractPdfRecord(file);
      await db.papers.update(paper.id, {
        pages: extracted.pages,
        pdfFilename: file.name,
        ...(paper.doi ? {} : { doi: extracted.doi }),
      });
      await reload();
      setNotice(`Extracted ${extracted.pages?.length ?? 0} PDF pages for ${paper.title}.`);
    } catch (attachError) {
      setError(attachError instanceof Error ? attachError.message : "Could not extract text from this PDF.");
    } finally {
      setBusy((current) => ({ ...current, [`pdf:${paper.id}`]: false }));
      event.target.value = "";
    }
  }

  async function processPdfBatch(files: FileList | File[]) {
    if (stage !== "full-text") return;
    const selected = Array.from(files);
    if (!selected.length) return;
    setPdfProcessing(true);
    setError("");
    setNotice("");
    const unmatched: PendingScreeningPdf[] = [];
    const outcomes: ScreeningPdfOutcome[] = [];
    const failures: string[] = [];

    try {
      const knownPapers = await db.papers.where("projectId").equals(projectId).toArray();
      for (const [index, file] of selected.entries()) {
        try {
          setNotice(`Reading ${file.name} (${index + 1} of ${selected.length})…`);
          if (!await isPdfFile(file)) {
            throw new Error("Only PDF files can be added to the full-text queue.");
          }
          const candidate = await extractPdfRecord(file);
          const match = findPdfMatch(candidate, knownPapers);
          if (match) {
            const attachment = await attachPdfToPaper(projectId, match.id, candidate);
            outcomes.push({
              id: crypto.randomUUID(),
              fileName: file.name,
              message: attachment.status === "attached"
                ? `Attached to existing paper: ${attachment.paper.title}`
                : `PDF already attached: ${attachment.paper.title}`,
              alreadyAttached: attachment.status === "already-attached",
            });
            if (attachment.status === "attached") {
              const paperIndex = knownPapers.findIndex((paper) => paper.id === attachment.paper.id);
              if (paperIndex >= 0) knownPapers[paperIndex] = attachment.paper;
            }
          } else {
            unmatched.push({
              id: crypto.randomUUID(),
              candidate,
              fileName: file.name,
              searchText: "",
              selectedPaperId: "",
            });
          }
        } catch (fileError) {
          failures.push(`${file.name}: ${messageOf(fileError)}`);
        }
      }

      setPendingPdfs((current) => [...current, ...unmatched]);
      setPdfOutcomes((current) => [...current, ...outcomes]);
      if (outcomes.some((outcome) => !outcome.alreadyAttached)) await reload();
      const attachedCount = outcomes.filter((outcome) => !outcome.alreadyAttached).length;
      const alreadyCount = outcomes.length - attachedCount;
      const messages = [
        attachedCount ? `${attachedCount} PDF(s) attached to matching papers.` : "",
        alreadyCount ? `${alreadyCount} paper(s) already have a PDF attached.` : "",
        unmatched.length ? `${unmatched.length} unmatched PDF(s) need Add as New or Link to Existing.` : "",
      ].filter(Boolean);
      setNotice(messages.join(" ") || (failures.length ? "" : "No PDFs were processed."));
      if (failures.length) setError(failures.join("\n"));
    } catch (batchError) {
      setError(batchError instanceof Error ? batchError.message : "The PDF batch could not be processed.");
    } finally {
      setPdfProcessing(false);
      if (pdfInput.current) pdfInput.current.value = "";
    }
  }

  async function addPendingPdfAsNew(pending: PendingScreeningPdf) {
    setPdfProcessing(true);
    setError("");
    setNotice("");
    try {
      const existing = await db.papers.where("projectId").equals(projectId).toArray();
      const match = findPdfMatch(pending.candidate, existing);
      if (match) {
        const attachment = await attachPdfToPaper(projectId, match.id, pending.candidate);
        finishPendingPdf(
          pending,
          attachment.status === "attached"
            ? `Attached to existing paper: ${attachment.paper.title}`
            : `PDF already attached: ${attachment.paper.title}`,
          attachment.status === "already-attached",
        );
        if (attachment.status === "attached") await reload();
        return;
      }
      const result = await importCandidates(projectId, [pending.candidate]);
      if (!result.uniqueAdded) {
        setError(`A matching paper already exists for ${pending.candidate.title}. Use Link to Existing Paper to attach its PDF.`);
        return;
      }
      finishPendingPdf(pending, "Added as a new paper with PDF page text.", false);
      await reload();
      setNotice(`Added ${pending.candidate.title} to the library. It will enter Stage A screening.`);
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : `Could not add ${pending.fileName} as a new paper.`);
    } finally {
      setPdfProcessing(false);
    }
  }

  async function linkPendingPdf(pending: PendingScreeningPdf) {
    if (!pending.selectedPaperId) {
      setError("Select an existing paper before linking this PDF.");
      return;
    }
    setPdfProcessing(true);
    setError("");
    setNotice("");
    try {
      const attachment = await attachPdfToPaper(projectId, pending.selectedPaperId, pending.candidate);
      if (attachment.status === "already-attached") {
        const outcome = {
          id: crypto.randomUUID(),
          fileName: pending.fileName,
          message: `PDF already attached: ${attachment.paper.title}`,
          alreadyAttached: true,
        };
        setPdfOutcomes((current) => [...current, outcome]);
        setNotice(outcome.message);
        return;
      }
      finishPendingPdf(pending, `Attached to existing paper: ${attachment.paper.title}`, false);
      await reload();
      setNotice(`Attached ${pending.fileName} to ${attachment.paper.title}.`);
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : `Could not link ${pending.fileName} to this paper.`);
    } finally {
      setPdfProcessing(false);
    }
  }

  function finishPendingPdf(pending: PendingScreeningPdf, message: string, alreadyAttached: boolean) {
    setPendingPdfs((current) => current.filter((item) => item.id !== pending.id));
    setPdfOutcomes((current) => [...current, {
      id: crypto.randomUUID(),
      fileName: pending.fileName,
      message,
      alreadyAttached,
    }]);
  }

  function updatePendingPdf(id: string, patch: Partial<Pick<PendingScreeningPdf, "searchText" | "selectedPaperId">>) {
    setPendingPdfs((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function handlePdfDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setPdfDragActive(false);
    void processPdfBatch(event.dataTransfer.files);
  }

  async function importDrivePdfs(selectedFiles: DriveFileSummary[]) {
    if (!selectedFiles.length) return;
    setPdfProcessing(true);
    setError("");
    setNotice(`Downloading ${selectedFiles.length} PDF(s) from Google Drive…`);
    try {
      const files: File[] = [];
      for (const [index, driveFile] of selectedFiles.entries()) {
        setNotice(`Downloading ${driveFile.name} (${index + 1} of ${selectedFiles.length}) from Google Drive…`);
        files.push(await downloadDrivePdfAsFile(driveFile.id, driveFile.name));
      }
      await processPdfBatch(files);
    } catch (driveError) {
      setError(driveError instanceof Error ? driveError.message : "Could not download PDFs from Google Drive.");
      setPdfProcessing(false);
    }
  }

  async function handleOpenDrivePdfPicker() {
    setError("");
    setNotice("");
    if (driveStatus.hasPickerKey) {
      try {
        const picked = await pickPdfsFromDriveWithPicker();
        if (picked.length) await importDrivePdfs(picked);
      } catch (pickerError) {
        setError(pickerError instanceof Error ? pickerError.message : "Could not open Google Drive Picker.");
      }
      return;
    }

    setPdfProcessing(true);
    try {
      const list = await listDrivePdfs();
      setDrivePdfList(list);
      setSelectedDrivePdfIds(new Set());
      setDrivePickerOpen(true);
    } catch (listError) {
      setError(listError instanceof Error ? listError.message : "Could not list PDFs from Google Drive.");
    } finally {
      setPdfProcessing(false);
    }
  }

  useEffect(() => {
    setQueueTab("pending");
    setAuditPage(1);
  }, [stage]);

  useEffect(() => {
    if (queueTab !== "pending" || !workspace?.papers.length) return;
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      const firstPaper = workspace.papers[0];
      if (!firstPaper) return;
      const suggestion = workspace.suggestions.get(firstPaper.id);
      if (key === "i") {
        event.preventDefault();
        void makeDecision(firstPaper, "include", suggestion);
      } else if (key === "m") {
        event.preventDefault();
        void makeDecision(firstPaper, "maybe", suggestion);
      } else if (key === "e") {
        event.preventDefault();
        void makeDecision(firstPaper, "exclude", suggestion);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  });

  const stageTitle = stage === "title-abstract" ? "Stage A · Title & Abstract" : "Stage B · Full-Text Eligibility";

  if (!protocol?.lockedAt) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <AlertCircle className="mx-auto text-amber-600" size={25} />
        <h1 className="mt-3 text-xl font-bold text-slate-900">Lock your protocol before screening</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Screening suggestions and human decisions must use the approved inclusion and exclusion criteria.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <div className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">
          <span className="mr-2 rounded-md bg-indigo-100 px-2 py-1">{stage === "title-abstract" ? "03" : "04"}</span>
          Human Gate 1
        </div>
        <h1 className="text-[26px] font-bold tracking-tight text-slate-900">{stageTitle}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-500">
          AI provides an unapproved suggestion only. A paper enters the next stage only after a researcher explicitly confirms Include.
        </p>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        <button
          className={`rounded-lg px-3 py-2 text-xs font-semibold ${stage === "title-abstract" ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
          onClick={() => onNavigate("screening")}
          type="button"
        >
          Stage A · Title & abstract
        </button>
        <button
          className={`rounded-lg px-3 py-2 text-xs font-semibold ${stage === "full-text" ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
          onClick={() => onNavigate("full-text")}
          type="button"
        >
          Stage B · Full text
        </button>
      </div>

      {stage === "full-text" && (
        <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-bold text-slate-800">Bulk PDF auto-attach</h2>
          <p className="mt-1 text-xs text-slate-500">Drop PDFs with any filename. Page text, DOI, and title are extracted locally and matched to your library.</p>
          <div
            className={`mt-4 rounded-xl border-2 border-dashed px-4 py-6 text-center ${pdfDragActive ? "border-indigo-400 bg-indigo-50" : "border-slate-200 bg-slate-50"}`}
            onDragEnter={(event) => { event.preventDefault(); setPdfDragActive(true); }}
            onDragLeave={(event) => { event.preventDefault(); setPdfDragActive(false); }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={handlePdfDrop}
          >
            <Upload className="mx-auto text-indigo-600" size={20} />
            <p className="mt-2 text-xs font-semibold text-slate-700">{pdfProcessing ? "Processing PDF batch…" : "Drop one or more PDFs here"}</p>
            <input
              accept="application/pdf,.pdf"
              className="sr-only"
              multiple
              onChange={(event) => {
                if (event.target.files) void processPdfBatch(event.target.files);
              }}
              ref={pdfInput}
              type="file"
            />
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
                disabled={pdfProcessing}
                onClick={() => pdfInput.current?.click()}
                type="button"
              >
                {pdfProcessing ? <LoaderCircle className="animate-spin" size={13} /> : <Upload size={13} />}
                Choose PDFs
              </button>
              {driveStatus.connected && (
                <button
                  className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50"
                  disabled={pdfProcessing}
                  onClick={() => void handleOpenDrivePdfPicker()}
                  type="button"
                >
                  <Cloud size={13} />
                  Pick PDFs from Google Drive
                </button>
              )}
            </div>
          </div>
          {pendingPdfs.length > 0 && (
            <div className="mt-4 space-y-3">
              {pendingPdfs.map((pending) => {
                const query = pending.searchText.trim().toLowerCase();
                const matchingPapers = libraryPapers.filter((paper) => (
                  !query
                  || paper.title.toLowerCase().includes(query)
                  || (paper.authors ?? []).some((author) => author.toLowerCase().includes(query))
                  || Boolean(paper.doi?.toLowerCase().includes(query))
                ));
                return (
                  <article className="rounded-xl border border-amber-200 bg-amber-50/50 p-4" key={pending.id}>
                    <div className="text-xs font-semibold text-slate-800">{pending.fileName}</div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {pending.candidate.title}{pending.candidate.doi ? ` · DOI ${pending.candidate.doi}` : ""}
                    </p>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <button
                        className="rounded-lg bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                        disabled={pdfProcessing}
                        onClick={() => void addPendingPdfAsNew(pending)}
                        type="button"
                      >
                        Add as New Paper
                      </button>
                      <input
                        aria-label={`Search existing papers for ${pending.fileName}`}
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        onChange={(event) => updatePendingPdf(pending.id, { searchText: event.target.value, selectedPaperId: "" })}
                        placeholder="Search existing papers…"
                        type="search"
                        value={pending.searchText}
                      />
                      <select
                        aria-label={`Existing paper to link ${pending.fileName}`}
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
                        onChange={(event) => updatePendingPdf(pending.id, { selectedPaperId: event.target.value })}
                        value={pending.selectedPaperId}
                      >
                        <option value="">Choose paper…</option>
                        {matchingPapers.map((paper) => (
                          <option key={paper.id} value={paper.id}>
                            {paper.title}{paper.pages?.length ? " · PDF already attached" : ""}
                          </option>
                        ))}
                      </select>
                      <button
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
                        disabled={pdfProcessing || !pending.selectedPaperId}
                        onClick={() => void linkPendingPdf(pending)}
                        type="button"
                      >
                        Link to Existing Paper
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {pdfOutcomes.length > 0 && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4" role="status">
              <h3 className="mb-2 text-xs font-bold text-slate-700">PDF intake results</h3>
              <ul className="space-y-1.5">
                {pdfOutcomes.map((outcome) => (
                  <li className={`text-[11px] ${outcome.alreadyAttached ? "text-amber-800" : "text-emerald-800"}`} key={outcome.id}>
                    <span className="font-semibold">{outcome.fileName}: </span>{outcome.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {(error || notice) && (
        <div className={`mb-4 rounded-xl px-4 py-3 text-xs ${error ? "border border-rose-200 bg-rose-50 text-rose-700" : "border border-emerald-200 bg-emerald-50 text-emerald-700"}`} role={error ? "alert" : "status"}>
          {error || notice}
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <MetricCard label="Papers in this review queue" value={workspace?.papers.length ?? "…"} />
        <MetricCard label="AI / human agreement" value={workspace ? workspace.agreementPercent === null ? "Not available" : `${workspace.agreementPercent}%` : "…"} />
        <MetricCard label="Human overrides · all stages" value={workspace?.humanOverrideCount ?? "…"} />
      </div>

      {workspace === null ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          <LoaderCircle className="mx-auto mb-2 animate-spin" size={18} /> Loading screening queue…
        </div>
      ) : (() => {
        const stageLogs = (workspace.logs ?? [])
          .filter((log) => log.stage === stage && log.humanConfirmed === true)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const latestByPaper = new Map<string, (typeof stageLogs)[number]>();
        for (const log of stageLogs) {
          if (!latestByPaper.has(log.paperId)) latestByPaper.set(log.paperId, log);
        }
        const completedEntries = [...latestByPaper.values()].filter((log) => log.decision === "include" || log.decision === "exclude");
        const overrideEntries = completedEntries.filter((log) => log.humanOverride === true);
        const paperById = new Map(libraryPapers.map((paper) => [paper.id, paper]));
        const activeAuditList = queueTab === "overrides" ? overrideEntries : completedEntries;
        const q = auditQuery.trim().toLowerCase();
        const filteredAudit = q
          ? activeAuditList.filter((log) => {
              const p = paperById.get(log.paperId);
              return (
                (p?.title ?? "").toLowerCase().includes(q)
                || (log.exclusionReason ?? log.reason ?? "").toLowerCase().includes(q)
                || log.decision.toLowerCase().includes(q)
              );
            })
          : activeAuditList;
        const auditTotalPages = Math.max(1, Math.ceil(filteredAudit.length / auditPageSize));
        const safeAuditPage = Math.min(auditPage, auditTotalPages);
        const visibleAudit = filteredAudit.slice((safeAuditPage - 1) * auditPageSize, safeAuditPage * auditPageSize);

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold shadow-sm" role="tablist">
                <button
                  className={`rounded-lg px-3 py-1.5 transition ${queueTab === "pending" ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                  onClick={() => setQueueTab("pending")}
                  role="tab"
                  type="button"
                >
                  Pending Queue ({workspace.papers.length})
                </button>
                <button
                  className={`rounded-lg px-3 py-1.5 transition ${queueTab === "completed" ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                  onClick={() => { setQueueTab("completed"); setAuditPage(1); }}
                  role="tab"
                  type="button"
                >
                  Completed Decisions ({completedEntries.length})
                </button>
                <button
                  className={`rounded-lg px-3 py-1.5 transition ${queueTab === "overrides" ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                  onClick={() => { setQueueTab("overrides"); setAuditPage(1); }}
                  role="tab"
                  type="button"
                >
                  Human Overrides ({overrideEntries.length})
                </button>
              </div>
              {queueTab === "pending" && workspace.papers.length > 0 && (
                <div className="text-[11px] text-slate-500">
                  Shortcuts for top card:{" "}
                  <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px]">I</kbd> Include ·{" "}
                  <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px]">E</kbd> Exclude ·{" "}
                  <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px]">M</kbd> Maybe
                </div>
              )}
            </div>

            {queueTab === "pending" ? (
              workspace.papers.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
                  <Check className="mx-auto text-emerald-600" size={24} />
                  <h2 className="mt-3 text-lg font-bold text-slate-800">No papers in this queue</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {stage === "title-abstract"
                      ? "All records have a human Stage A decision. Switch to 'Completed Decisions' to review them."
                      : completedEntries.length > 0
                        ? "All eligible Stage A papers have a Stage B full-text decision. Switch to 'Completed Decisions' to review them."
                        : "Only papers explicitly included by a human in Stage A can enter full-text review."}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {workspace.papers.map((paper) => (
                    <ScreeningCard
                      key={paper.id}
                      busy={Boolean(busy[paper.id] || busy[`pdf:${paper.id}`])}
                      exclusionReason={exclusionReasons[paper.id] ?? ""}
                      onAttachPdf={(event) => void attachPdf(paper, event)}
                      onExclusionReasonChange={(value) => setExclusionReasons((current) => ({ ...current, [paper.id]: value }))}
                      onDecision={(decision, suggestion) => void makeDecision(paper, decision, suggestion)}
                      onPreScreen={() => void preScreen(paper)}
                      paper={paper}
                      stage={stage}
                      suggestion={workspace.suggestions.get(paper.id)}
                    />
                  ))}
                </div>
              )
            ) : (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                <input
                  aria-label="Search completed screening decisions"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:bg-white"
                  onChange={(event) => { setAuditQuery(event.target.value); setAuditPage(1); }}
                  placeholder="Filter by title, decision, or exclusion reason…"
                  type="search"
                  value={auditQuery}
                />
                <PaginationBar
                  itemLabel="decisions"
                  onPageChange={setAuditPage}
                  onPageSizeChange={setAuditPageSize}
                  page={safeAuditPage}
                  pageSize={auditPageSize}
                  totalItems={filteredAudit.length}
                />
                {visibleAudit.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">No matching decisions found.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b bg-slate-50 text-slate-600">
                          <th className="px-3 py-2 font-semibold">Paper</th>
                          <th className="px-3 py-2 font-semibold">Human decision</th>
                          <th className="px-3 py-2 font-semibold">AI suggestion</th>
                          <th className="px-3 py-2 font-semibold">Reason</th>
                          <th className="px-3 py-2 font-semibold">Recorded</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleAudit.map((log) => {
                          const p = paperById.get(log.paperId);
                          return (
                            <tr className="border-b border-slate-100 align-top" key={log.id}>
                              <td className="max-w-sm px-3 py-2.5 font-medium text-slate-800">
                                {p?.title ?? log.paperId}
                              </td>
                              <td className="px-3 py-2.5">
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold capitalize ${
                                  log.decision === "include"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-rose-50 text-rose-700"
                                }`}>
                                  {log.decision}
                                </span>
                                {log.humanOverride && (
                                  <span className="ml-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                    Override
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 capitalize text-slate-500">{log.aiDecision ?? "—"}</td>
                              <td className="max-w-xs px-3 py-2.5 text-slate-600">{log.exclusionReason ?? log.reason}</td>
                              <td className="tabular-nums whitespace-nowrap px-3 py-2.5 text-slate-400">
                                {new Date(log.createdAt).toLocaleDateString()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {drivePickerOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setDrivePickerOpen(false); }}
        >
          <section
            aria-labelledby="drive-pdf-picker-title"
            aria-modal="true"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/20"
            role="dialog"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-sky-600">Google Drive · PDF import</div>
                <h2 className="text-lg font-bold text-slate-900" id="drive-pdf-picker-title">Pick PDFs from Google Drive</h2>
                <p className="mt-1 text-xs text-slate-500">Selected PDFs are fetched directly into your browser and passed to the DOI/title auto-match pipeline.</p>
              </div>
              <button aria-label="Close PDF picker" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" onClick={() => setDrivePickerOpen(false)} type="button">
                <X size={18} />
              </button>
            </div>
            {drivePdfList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                No accessible PDF files were found in your Google Drive. Add a Google Picker API Key in Settings to browse all Drive PDFs with scope <code>drive.file</code>.
              </div>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto">
                {drivePdfList.map((file) => {
                  const checked = selectedDrivePdfIds.has(file.id);
                  return (
                    <li key={file.id}>
                      <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-xs transition ${checked ? "border-sky-300 bg-sky-50" : "border-slate-200 hover:bg-slate-50"}`}>
                        <input
                          checked={checked}
                          className="h-4 w-4 accent-sky-600"
                          onChange={() => {
                            setSelectedDrivePdfIds((current) => {
                              const next = new Set(current);
                              if (next.has(file.id)) next.delete(file.id);
                              else next.add(file.id);
                              return next;
                            });
                          }}
                          type="checkbox"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-slate-800">{file.name}</span>
                          {file.modifiedTime && (
                            <span className="block text-[10px] text-slate-400">
                              Updated {new Date(file.modifiedTime).toLocaleDateString()}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" onClick={() => setDrivePickerOpen(false)} type="button">
                Cancel
              </button>
              <button
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                disabled={selectedDrivePdfIds.size === 0}
                onClick={() => {
                  const chosen = drivePdfList.filter((file) => selectedDrivePdfIds.has(file.id));
                  setDrivePickerOpen(false);
                  void importDrivePdfs(chosen);
                }}
                type="button"
              >
                Import {selectedDrivePdfIds.size || ""} PDF{selectedDrivePdfIds.size === 1 ? "" : "s"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function ScreeningCard({
  busy,
  exclusionReason,
  onAttachPdf,
  onExclusionReasonChange,
  onDecision,
  onPreScreen,
  paper,
  stage,
  suggestion,
}: {
  busy: boolean;
  exclusionReason: string;
  onAttachPdf: (event: ChangeEvent<HTMLInputElement>) => void;
  onExclusionReasonChange: (reason: string) => void;
  onDecision: (decision: "include" | "exclude" | "maybe", suggestion?: ScreeningSuggestion) => void;
  onPreScreen: () => void;
  paper: PaperRecord;
  stage: ScreeningStage;
  suggestion?: ScreeningSuggestion;
}) {
  const approveAi = () => {
    if (!suggestion) return;
    const decision = suggestion.decision === "borderline" ? "maybe" : suggestion.decision;
    onDecision(decision, suggestion);
  };
  const hasFullText = Boolean(paper.pages?.some((page) => page.text.trim()));
  const normalizedDoi = normalizeDoi(paper.doi);

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="grid lg:grid-cols-2">
        <section className="border-b border-slate-100 p-5 lg:border-b-0 lg:border-r">
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <FileText size={13} /> Paper evidence
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold leading-snug text-slate-900">{paper.title}</h2>
            {paper.isRetracted && <RetractionBadge />}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {(paper.authors ?? []).join(", ") || "Author not recorded"}{paper.year ? ` · ${paper.year}` : ""}
          </p>
          {stage === "title-abstract" ? (
            <div className="mt-4 max-h-64 overflow-auto rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
              {paper.abstract || "No abstract was provided. Review the available title and metadata."}
            </div>
          ) : hasFullText ? (
            <div className="mt-4 max-h-72 space-y-2 overflow-auto">
              {paper.pages?.filter((page) => page.text.trim()).map((page) => (
                <details className="rounded-xl bg-slate-50 p-3" key={page.page}>
                  <summary className="cursor-pointer text-xs font-semibold text-slate-600">PDF page {page.page}</summary>
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{page.text}</p>
                </details>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-amber-300 bg-amber-50 p-4">
              <p className="text-xs leading-relaxed text-amber-900">Attach a local PDF to extract page text for eligibility review. The PDF stays in your browser; only page text is saved.</p>
              {(paper.openAccessPdfUrl || normalizedDoi) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {paper.openAccessPdfUrl && (
                    <a className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50" href={paper.openAccessPdfUrl} rel="noreferrer" target="_blank">
                      Open OA PDF <ArrowUpRight size={12} />
                    </a>
                  )}
                  {normalizedDoi && (
                    <a className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50" href={`https://doi.org/${normalizedDoi}`} rel="noreferrer" target="_blank">
                      Open DOI <ArrowUpRight size={12} />
                    </a>
                  )}
                </div>
              )}
              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">
                {busy ? <LoaderCircle className="animate-spin" size={14} /> : <FileText size={14} />}
                {busy ? "Extracting PDF…" : "Attach PDF"}
                <input accept="application/pdf,.pdf" className="sr-only" disabled={busy} onChange={onAttachPdf} type="file" />
              </label>
            </div>
          )}
        </section>
        <section className="p-5">
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-indigo-500">
            <Sparkles size={13} /> AI suggestion · not a decision
          </div>
          {suggestion ? (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold capitalize text-indigo-700">{suggestion.decision}</span>
                <span className="text-[11px] font-semibold text-indigo-700">{Math.round(suggestion.confidence * 100)}% confidence</span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-700">
                <span className="font-semibold">Evidence quote: </span>
                {suggestion.rationaleQuote || "No quote supplied."}
              </p>
              {suggestion.suggestedExclusionReason && (
                <p className="mt-2 text-[11px] text-slate-500">Suggested reason: {suggestion.suggestedExclusionReason}</p>
              )}
            </div>
          ) : (
            <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">Run AI Pre-Screen for a criteria-based suggestion. Review the paper evidence yourself before deciding.</p>
          )}

          {stage === "full-text" && !hasFullText && (
            <p className="mt-3 text-[11px] font-medium text-amber-700">Attach an extractable PDF before full-text AI pre-screening.</p>
          )}
          <button
            className="mt-3 inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={busy || (stage === "full-text" && !hasFullText)}
            onClick={onPreScreen}
            type="button"
          >
            {busy ? <LoaderCircle className="animate-spin" size={14} /> : <Sparkles size={14} />}
            AI Pre-Screen
          </button>

          <div className="mt-4 border-t border-slate-100 pt-4">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Human decision · required</div>
            <div className="mb-2 flex flex-wrap gap-2">
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45" disabled={busy || !suggestion} onClick={approveAi} type="button">
                <Check size={13} /> Approve AI
              </button>
              <button className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45" disabled={busy} onClick={() => onDecision("include", suggestion)} type="button">
                <ThumbsUp size={13} /> Override Include
              </button>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                aria-label={`PRISMA exclusion reason for ${paper.title}`}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700"
                onChange={(event) => onExclusionReasonChange(event.target.value)}
                value={exclusionReason}
              >
                <option value="">Select exclusion reason…</option>
                {prismaExclusionReasons.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </select>
              <button className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-45" disabled={busy} onClick={() => onDecision("exclude", suggestion)} type="button">
                <ThumbsDown size={13} /> Override Exclude
              </button>
            </div>
          </div>
        </section>
      </div>
    </article>
  );
}

function MetricCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-1 text-lg font-bold text-slate-800">{value}</div>
    </div>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown PDF processing error.";
}
