import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, LoaderCircle, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { db, type ExtractionColumnRecord, type ExtractionRecord, type PaperRecord } from "../../db/schema";
import PaginationBar from "../../components/PaginationBar";
import RetractionBadge from "../../components/RetractionBadge";
import { extractPaperEvidence } from "../../lib/llm";
import { findEvidenceQuoteSpan, isEvidenceSynthesisEligible, verifyEvidenceQuote } from "./evidence";
import {
  loadExtractionWorkspace,
  saveAiExtractionSuggestions,
  saveEditedExtraction,
  saveExtractionColumns,
  manuallyVerifyExtraction,
  type ExtractionWorkspace,
} from "./extractionStorage";

interface ExtractionPageProps {
  projectId: string;
}

interface CellDraft {
  claim: string;
  quote: string;
  pageNumber: string;
}

export default function ExtractionPage({ projectId }: ExtractionPageProps) {
  const [workspace, setWorkspace] = useState<ExtractionWorkspace | null>(null);
  const [isShowcaseReference, setIsShowcaseReference] = useState(false);
  const [columnDrafts, setColumnDrafts] = useState<ExtractionColumnRecord[]>([]);
  const [cellDrafts, setCellDrafts] = useState<Record<string, CellDraft>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [paperQuery, setPaperQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "needs-check" | "verified">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const reload = useCallback(async () => {
    const [next, project] = await Promise.all([
      loadExtractionWorkspace(projectId),
      db.projects.get(projectId),
    ]);
    setWorkspace(next);
    setIsShowcaseReference(project?.isShowcaseReference === true);
    setColumnDrafts(next.columns);
  }, [projectId]);

  useEffect(() => {
    void reload().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "Could not load extraction records.");
    });
    const handleImport = () => {
      void reload().catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not reload extraction records after backup import.");
      });
    };
    window.addEventListener("openlitreview:backup-imported", handleImport);
    return () => window.removeEventListener("openlitreview:backup-imported", handleImport);
  }, [reload]);

  async function saveColumns() {
    setBusy((current) => ({ ...current, columns: true }));
    setError("");
    setNotice("");
    try {
      await saveExtractionColumns(projectId, columnDrafts);
      await reload();
      setNotice("Extraction columns saved on this device.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save extraction columns.");
    } finally {
      setBusy((current) => ({ ...current, columns: false }));
    }
  }

  function addColumn() {
    const id = crypto.randomUUID();
    setColumnDrafts((current) => [
      ...current,
      {
        id,
        projectId,
        key: `custom-${id}`,
        label: "",
        position: current.length,
        updatedAt: new Date().toISOString(),
      },
    ]);
  }

  async function runExtraction(paper: PaperRecord) {
    setBusy((current) => ({ ...current, [paper.id]: true }));
    setError("");
    setNotice("");
    try {
      const suggestions = await extractPaperEvidence(
        paper.title,
        paper.pages ?? [],
        (workspace?.columns ?? []).map(({ key, label }) => ({ key, label })),
      );
      const records = await saveAiExtractionSuggestions(projectId, paper, suggestions);
      setWorkspace((current) => current
        ? {
            ...current,
            extractions: [
              ...current.extractions.filter((item) => !records.some((record) => record.id === item.id)),
              ...records,
            ],
          }
        : current);
      setCellDrafts((current) => {
        const next = { ...current };
        for (const record of records) delete next[record.id];
        return next;
      });
      setNotice(`AI extraction saved for ${paper.title}. Each quotation is checked against its stated PDF page.`);
    } catch (extractError) {
      setError(extractError instanceof Error ? extractError.message : "Evidence extraction failed.");
    } finally {
      setBusy((current) => ({ ...current, [paper.id]: false }));
    }
  }

  function getRecord(paper: PaperRecord, column: ExtractionColumnRecord): ExtractionRecord | undefined {
    return workspace?.extractions.find((record) => record.paperId === paper.id && record.columnKey === column.key);
  }

  function getDraft(paper: PaperRecord, column: ExtractionColumnRecord, record?: ExtractionRecord): CellDraft {
    return cellDrafts[record?.id ?? `${paper.id}:${column.key}`] ?? {
      claim: record?.claim ?? "",
      quote: record?.quote ?? "",
      pageNumber: record?.pageNumber === null || record?.pageNumber === undefined ? "" : String(record.pageNumber),
    };
  }

  function updateDraft(recordKey: string, patch: Partial<CellDraft>, existing: CellDraft) {
    setCellDrafts((current) => ({ ...current, [recordKey]: { ...existing, ...patch } }));
  }

  async function saveCell(paper: PaperRecord, column: ExtractionColumnRecord, draft: CellDraft, record?: ExtractionRecord) {
    const target: ExtractionRecord = record ?? {
      id: crypto.randomUUID(),
      projectId,
      paperId: paper.id,
      columnKey: column.key,
      claim: "",
      quote: "",
      pageNumber: null,
      verifiedAt: null,
      humanVerifiedAt: null,
      verificationStatus: "unverified",
      createdAt: new Date().toISOString(),
    };
    setBusy((current) => ({ ...current, [target.id]: true }));
    setError("");
    setNotice("");
    try {
      const pageNumber = draft.pageNumber ? Number(draft.pageNumber) : null;
      const updated = await saveEditedExtraction(target, draft.claim, draft.quote, pageNumber, paper.pages ?? []);
      setWorkspace((current) => current
        ? {
            ...current,
            extractions: [
              ...current.extractions.filter((item) => item.id !== updated.id),
              updated,
            ],
          }
        : current);
      setCellDrafts((current) => {
        const next = { ...current };
        delete next[record?.id ?? `${paper.id}:${column.key}`];
        return next;
      });
      setNotice(updated.verificationStatus === "matched"
        ? "Saved: quotation matches the selected PDF page."
        : "Saved, but the quotation does not match that PDF page. Human verification is required.");
      window.dispatchEvent(new CustomEvent("openlitreview:progress-changed"));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save this evidence cell.");
    } finally {
      setBusy((current) => ({ ...current, [target.id]: false }));
    }
  }

  async function manuallyVerify(record: ExtractionRecord, paper: PaperRecord) {
    setError("");
    setNotice("");
    try {
      const verified = await manuallyVerifyExtraction(record, paper.pages ?? []);
      setWorkspace((current) => current
        ? { ...current, extractions: current.extractions.map((item) => item.id === verified.id ? verified : item) }
        : current);
      setNotice(`You confirmed the quotation against page ${record.pageNumber} of ${paper.title}.`);
      window.dispatchEvent(new CustomEvent("openlitreview:progress-changed"));
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "Could not record manual verification.");
    }
  }

  const isShowcaseVerifiedCell = (record: ExtractionRecord | undefined, paper: PaperRecord): boolean => {
    if (!record) return false;
    if (isShowcaseReference && (!paper.pages || paper.pages.length === 0)) {
      return (
        record.verificationStatus === "matched"
        && Boolean(record.humanVerifiedAt)
        && Boolean(record.quote.trim())
        && typeof record.pageNumber === "number"
        && Number.isInteger(record.pageNumber)
        && record.pageNumber >= 1
      );
    }
    return isEvidenceSynthesisEligible(record, paper.pages ?? []);
  };
  const totalCellCount = workspace ? workspace.papers.length * workspace.columns.length : 0;
  const verifiedCellCount = workspace
    ? workspace.papers.reduce((sum, paper) => {
        const paperRecords = workspace.extractions.filter((record) => record.paperId === paper.id);
        return sum + workspace.columns.filter((column) => {
          const record = paperRecords.find((item) => item.columnKey === column.key);
          return isShowcaseVerifiedCell(record, paper);
        }).length;
      }, 0)
    : 0;
  const missingCellCount = Math.max(0, totalCellCount - verifiedCellCount);
  const unresolvedCount = workspace?.papers.reduce((count, paper) => {
    const paperRecords = workspace.extractions.filter((record) => record.paperId === paper.id);
    return count + (workspace.columns.some((column) => {
      const record = paperRecords.find((item) => item.columnKey === column.key);
      return !isShowcaseVerifiedCell(record, paper);
    }) ? 1 : 0);
  }, 0) ?? 0;
  const gateTone = workspace && workspace.papers.length === 0
    ? "border-amber-200 bg-amber-50 text-amber-800"
    : isShowcaseReference
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : unresolvedCount
        ? "border-rose-200 bg-rose-50 text-rose-800"
        : "border-emerald-200 bg-emerald-50 text-emerald-800";

  return (
    <div>
      <div className="mb-6">
        <div className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">
          <span className="mr-2 rounded-md bg-indigo-100 px-2 py-1">05</span>
          Evidence Lock
        </div>
        <h1 className="text-[26px] font-bold tracking-tight text-slate-900">Evidence-Locked Extraction</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-500">
          Every extracted claim must have a verbatim PDF quotation and page. Matching is verified locally; unmatched evidence blocks synthesis until corrected or manually verified.
        </p>
      </div>

      {(error || notice) && (
        <div className={`mb-4 rounded-xl px-4 py-3 text-xs ${error ? "border border-rose-200 bg-rose-50 text-rose-700" : "border border-emerald-200 bg-emerald-50 text-emerald-700"}`} role={error ? "alert" : "status"}>
          {error || notice}
        </div>
      )}

      <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-800">Extraction columns</h2>
            <p className="mt-1 text-[11px] text-slate-500">Customize the fields used for every included study. Changes are stored in IndexedDB and JSON backups.</p>
          </div>
          <div className="flex gap-2">
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40" disabled={workspace === null} onClick={addColumn} type="button">
              <Plus size={13} /> Add column
            </button>
            <button className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50" disabled={workspace === null || busy.columns || !columnDrafts.length} onClick={() => void saveColumns()} type="button">
              {busy.columns ? <LoaderCircle className="animate-spin" size={13} /> : <Save size={13} />} Save columns
            </button>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {columnDrafts.map((column, index) => (
            <label className="flex items-center gap-2" key={column.id}>
              <span className="w-6 text-center text-[10px] font-bold text-slate-400">{index + 1}</span>
              <input
                aria-label={`Extraction column ${index + 1}`}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                onChange={(event) => setColumnDrafts((current) => current.map((item) => item.id === column.id ? { ...item, label: event.target.value } : item))}
                placeholder="Column label"
                value={column.label}
              />
              <button
                aria-label={`Remove ${column.label || `column ${index + 1}`}`}
                className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                disabled={columnDrafts.length <= 1}
                onClick={() => setColumnDrafts((current) => current.filter((item) => item.id !== column.id))}
                type="button"
              >
                <Trash2 size={14} />
              </button>
            </label>
          ))}
        </div>
      </section>

      <div className={`mb-5 rounded-xl border p-4 text-xs ${gateTone}`} role="status">
        {workspace === null
          ? "Loading evidence readiness…"
          : workspace.papers.length === 0
            ? "No included papers yet. The Phase 4 synthesis evidence gate will activate after Stage B human approvals."
          : isShowcaseReference
            ? `${verifiedCellCount.toLocaleString()} of ${totalCellCount.toLocaleString()} extraction cells verified (${missingCellCount.toLocaleString()} unreported/missing). Raw PDF page text is stripped in this Showcase Reference bundle.`
          : unresolvedCount
            ? `Phase 4 synthesis is blocked: ${unresolvedCount} included paper(s) have missing or unverified extraction cells.`
            : "All configured cells for included papers have matched or human-verified evidence."}
      </div>

      {workspace === null ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          <LoaderCircle className="mx-auto mb-2 animate-spin" size={18} /> Loading included papers…
        </div>
      ) : workspace.papers.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <AlertCircle className="mx-auto text-amber-600" size={23} />
          <h2 className="mt-3 text-lg font-bold text-slate-800">No Stage B included papers yet</h2>
          <p className="mt-1 text-sm text-slate-500">Only papers with explicit human Include decisions in both screening stages appear here.</p>
        </div>
      ) : (() => {
        const totalCells = workspace.papers.length * workspace.columns.length;
        const verifiedCells = workspace.papers.reduce((sum, paper) => {
          return sum + workspace.columns.filter((col) => {
            const rec = getRecord(paper, col);
            return Boolean(rec && (isEvidenceSynthesisEligible(rec, paper.pages ?? []) || (rec.verificationStatus === "matched" && rec.humanVerifiedAt)));
          }).length;
        }, 0);
        const q = paperQuery.trim().toLowerCase();
        const filteredPapers = workspace.papers.filter((paper) => {
          if (q) {
            const matches = paper.title.toLowerCase().includes(q)
              || (paper.authors ?? []).some((a) => a.toLowerCase().includes(q))
              || Boolean(paper.doi?.toLowerCase().includes(q))
              || String(paper.year ?? "").includes(q);
            if (!matches) return false;
          }
          if (statusFilter === "all") return true;
          const allOk = workspace.columns.every((col) => {
            const rec = getRecord(paper, col);
            return Boolean(rec && (isEvidenceSynthesisEligible(rec, paper.pages ?? []) || (rec.verificationStatus === "matched" && rec.humanVerifiedAt)));
          });
          return statusFilter === "verified" ? allOk : !allOk;
        });
        const totalPages = Math.max(1, Math.ceil(filteredPapers.length / pageSize));
        const safePage = Math.min(page, totalPages);
        const visiblePapers = filteredPapers.slice((safePage - 1) * pageSize, safePage * pageSize);

        return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <input
              aria-label="Search included papers for extraction"
              className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:bg-white"
              onChange={(event) => { setPaperQuery(event.target.value); setPage(1); }}
              placeholder="Search papers by title, author, year, or DOI…"
              type="search"
              value={paperQuery}
            />
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              {([
                ["all", "All"],
                ["needs-check", "Needs Verification / Missing"],
                ["verified", "Verified"],
              ] as const).map(([key, label]) => (
                <button
                  className={`rounded-full border px-3 py-1.5 text-[11px] transition ${
                    statusFilter === key
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                  key={key}
                  onClick={() => { setStatusFilter(key); setPage(1); }}
                  type="button"
                >
                  {label}
                </button>
              ))}
              <span className="tabular-nums ml-1 rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700">
                {verifiedCells.toLocaleString()} / {totalCells.toLocaleString()} cells verified
              </span>
            </div>
          </div>

          <PaginationBar
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            page={safePage}
            pageSize={pageSize}
            totalItems={filteredPapers.length}
          />

          {visiblePapers.map((paper) => (
            <article className="rounded-2xl border border-slate-200 bg-white p-5" key={paper.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900">{paper.title}</h2>
                    {paper.isRetracted && <RetractionBadge />}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{(paper.authors ?? []).join(", ") || "Author not recorded"}{paper.year ? ` · ${paper.year}` : ""}</p>
                </div>
                <button
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  disabled={Boolean(busy[paper.id]) || !paper.pages?.length}
                  onClick={() => void runExtraction(paper)}
                  title={!paper.pages?.length ? "Attach a PDF in Step 04 to verify quotes against full text" : "Extract evidence and verify verbatim quotes"}
                  type="button"
                >
                  {busy[paper.id] ? <LoaderCircle className="animate-spin" size={14} /> : <Sparkles size={14} />}
                  AI extract & verify quotes
                </button>
              </div>
              {!paper.pages?.length && (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">No PDF page text is available. Attach and extract a PDF in Stage B screening first.</p>
              )}
              <div className="mt-4 space-y-3">
                {workspace.columns.map((column) => {
                  const record = getRecord(paper, column);
                  const draft = getDraft(paper, column, record);
                  const recordKey = record?.id ?? `${paper.id}:${column.key}`;
                  const pageNumber = draft.pageNumber
                    ? Number(draft.pageNumber)
                    : (record?.pageNumber ?? null);
                  const deterministicMatch = verifyEvidenceQuote(draft.quote, pageNumber, paper.pages ?? []);
                  const unchanged = record
                    && draft.claim === record.claim
                    && draft.quote === record.quote
                    && pageNumber === record.pageNumber;
                  const showcaseVerified = Boolean(
                    isShowcaseReference
                    && (!paper.pages || paper.pages.length === 0)
                    && record
                    && record.verificationStatus === "matched"
                    && record.humanVerifiedAt
                    && record.quote.trim()
                    && typeof record.pageNumber === "number"
                    && Number.isInteger(record.pageNumber)
                    && record.pageNumber >= 1,
                  );
                  const manuallyVerified = Boolean(
                    unchanged
                    && record?.humanVerifiedAt
                    && pageNumber !== null
                    && paper.pages?.some((page) => page.page === pageNumber)
                    && draft.quote.trim(),
                  );
                  const verified = deterministicMatch || manuallyVerified || showcaseVerified;
                  const matchedPage = paper.pages?.find((page) => page.page === pageNumber);
                  const span = matchedPage ? findEvidenceQuoteSpan(matchedPage.text, draft.quote) : null;
                  return (
                    <section className="rounded-xl border border-slate-200 p-4" key={column.key}>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-bold text-slate-800">{column.label}</h3>
                        {verified ? (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
                            {showcaseVerified
                              ? `VERIFIED · p. ${record?.pageNumber}`
                              : manuallyVerified
                                ? "HUMAN VERIFIED"
                                : "PAGE MATCHED"}
                          </span>
                        ) : (
                          <span className="rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-bold text-rose-700" data-testid="unverified-cell">
                            UNVERIFIED — HUMAN CHECK REQUIRED
                          </span>
                        )}
                      </div>
                      <label className="mb-3 block">
                        <span className="mb-1 block text-[10px] font-semibold text-slate-500">Extracted value</span>
                        <textarea
                          className="min-h-16 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-relaxed"
                          onChange={(event) => updateDraft(recordKey, { claim: event.target.value }, draft)}
                          value={draft.claim}
                        />
                      </label>
                      <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
                        <label>
                          <span className="mb-1 block text-[10px] font-semibold text-slate-500">Verbatim PDF quotation</span>
                          <textarea
                            className="min-h-20 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-relaxed"
                            onChange={(event) => updateDraft(recordKey, { quote: event.target.value }, draft)}
                            value={draft.quote}
                          />
                        </label>
                        <label>
                          <span className="mb-1 block text-[10px] font-semibold text-slate-500">PDF page number</span>
                          {(paper.pages?.length ?? 0) > 0 ? (
                            <select
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                              onChange={(event) => updateDraft(recordKey, { pageNumber: event.target.value }, draft)}
                              value={draft.pageNumber}
                            >
                              <option value="">Select page…</option>
                              {paper.pages?.map((page) => <option key={page.page} value={page.page}>Page {page.page}</option>)}
                            </select>
                          ) : (
                            <input
                              className="tabular-nums w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
                              min={1}
                              onChange={(event) => updateDraft(recordKey, { pageNumber: event.target.value }, draft)}
                              placeholder="e.g. 4"
                              readOnly={isShowcaseReference}
                              type="number"
                              value={draft.pageNumber || (record?.pageNumber ? String(record.pageNumber) : "")}
                            />
                          )}
                        </label>
                      </div>
                      {matchedPage && (
                        <div className="mt-3 max-h-44 overflow-auto rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                          <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Page {matchedPage.page} text</div>
                          <p className="whitespace-pre-wrap">
                            {span
                              ? <>{matchedPage.text.slice(0, span.start)}<mark className="rounded bg-yellow-200 px-0.5">{matchedPage.text.slice(span.start, span.end)}</mark>{matchedPage.text.slice(span.end)}</>
                              : matchedPage.text}
                          </p>
                          {!span && <p className="mt-2 font-semibold text-rose-700">The current quotation was not found on this page.</p>}
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white hover:bg-slate-700" onClick={() => void saveCell(paper, column, draft, record)} type="button">
                          <Save size={12} /> Save edits & check quote
                        </button>
                        <button
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 px-3 py-2 text-[11px] font-semibold text-indigo-700 disabled:opacity-40"
                          disabled={!record || !unchanged || !draft.quote.trim() || pageNumber === null}
                          onClick={() => record && void manuallyVerify(record, paper)}
                          type="button"
                        >
                          <Check size={12} /> Manually verify against PDF
                        </button>
                      </div>
                    </section>
                  );
                })}
              </div>
              {paper.pages?.length ? null : (
                <p className="mt-3 text-[11px] text-slate-400">PDF text stays local in IndexedDB as page text; the PDF binary is never uploaded or stored.</p>
              )}
            </article>
          ))}
          {filteredPapers.length > pageSize && (
            <PaginationBar
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              page={safePage}
              pageSize={pageSize}
              totalItems={filteredPapers.length}
            />
          )}
        </div>
        );
      })()}
    </div>
  );
}
