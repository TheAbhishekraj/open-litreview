import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Check,
  FileDown,
  LoaderCircle,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { db, type PaperRecord, type ProtocolRecord } from "../../db/schema";
import PaginationBar from "../../components/PaginationBar";
import RetractionBadge from "../../components/RetractionBadge";
import { buildProtocolSearchTerms, enrichWithCrossref, fetchSnowballCandidates, searchAcademicSources } from "./academicSearch";
import { parseBibTeX, parseCsv, parseRis } from "./importers";
import { attachPdfToPaper, importCandidates, loadIntakeSummary, recordSearchResults, type ImportResult } from "./intakeStorage";
import { findPdfMatch } from "./normalization";
import { extractPdfRecord, isPdfFile } from "./pdf";
import type { AcademicSearchResults, IntakeCandidate } from "./types";

interface IntakePageProps {
  projectId: string;
  protocol: ProtocolRecord | null;
}

const emptyResults: AcademicSearchResults = {
  openAlex: [],
  crossref: [],
  openAlexError: null,
  crossrefError: null,
};

interface PendingPdf {
  id: string;
  candidate: IntakeCandidate;
  fileName: string;
  searchText: string;
  selectedPaperId: string;
}

interface PdfIntakeOutcome {
  id: string;
  fileName: string;
  message: string;
  kind: "attached" | "already" | "added";
}

export default function IntakePage({ projectId, protocol }: IntakePageProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AcademicSearchResults>(emptyResults);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof loadIntakeSummary>> | null>(null);
  const [searching, setSearching] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [handledResults, setHandledResults] = useState<Record<string, string>>({});
  const [snowballing, setSnowballing] = useState<Record<string, boolean>>({});
  const [libraryQuery, setLibraryQuery] = useState("");
  const [libraryPage, setLibraryPage] = useState(1);
  const [libraryPageSize, setLibraryPageSize] = useState(25);
  const [processingFiles, setProcessingFiles] = useState("");
  const [pendingPdfs, setPendingPdfs] = useState<PendingPdf[]>([]);
  const [pdfOutcomes, setPdfOutcomes] = useState<PdfIntakeOutcome[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadSummary = useCallback(async () => {
    const nextSummary = await loadIntakeSummary(projectId);
    setSummary(nextSummary);
  }, [projectId]);

  useEffect(() => {
    void loadSummary().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "Could not load the paper library.");
    });
  }, [loadSummary]);

  useEffect(() => {
    if (protocol) setQuery(buildProtocolSearchTerms(protocol));
  }, [protocol]);

  const papers = summary?.papers ?? [];
  const searchReady = Boolean(protocol?.lockedAt && query.trim());
  const totalDuplicates = summary?.duplicatesRemoved ?? 0;
  const totalIdentified = summary?.identifiedTotal ?? 0;

  const yearRange = useMemo(() => {
    if (!protocol) return "No locked date range";
    if (protocol.startYear !== null && protocol.endYear !== null) {
      return `${protocol.startYear}–${protocol.endYear}`;
    }
    if (protocol.startYear !== null) return `From ${protocol.startYear}`;
    if (protocol.endYear !== null) return `Through ${protocol.endYear}`;
    return "All years";
  }, [protocol]);

  async function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!protocol?.lockedAt || !query.trim()) return;
    setSearching(true);
    setError("");
    setNotice("");
    setResults(emptyResults);
    setHandledResults({});
    try {
      const response = await searchAcademicSources(query.trim(), protocol);
      setResults(response);
      await recordSearchResults(projectId, [
        ...(!response.openAlexError ? [{ sourceDb: "OpenAlex", recordsIdentified: response.openAlex.length }] : []),
        ...(!response.crossrefError ? [{ sourceDb: "Crossref", recordsIdentified: response.crossref.length }] : []),
      ]);
      await loadSummary();
      if (response.openAlexError && response.crossrefError) {
        setError(`OpenAlex: ${response.openAlexError} Crossref: ${response.crossrefError}`);
      } else if (response.openAlexError || response.crossrefError) {
        setNotice(`Search completed with one unavailable source. ${response.openAlexError ?? response.crossrefError}`);
      }
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "Academic search failed.");
    } finally {
      setSearching(false);
    }
  }

  async function addSearchResult(candidate: IntakeCandidate) {
    setError("");
    setNotice("");
    const key = candidateKey(candidate);
    try {
      const outcome = await importCandidates(projectId, [candidate], { countAsIdentified: false });
      setHandledResults((current) => ({
        ...current,
        [key]: outcome.uniqueAdded ? "Added to library" : "Duplicate removed",
      }));
      setNotice(importMessage(outcome));
      await loadSummary();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Could not add this paper.");
    }
  }

  async function handleFiles(files: FileList | File[]) {
    const selected = Array.from(files);
    if (!selected.length) return;
    setError("");
    setNotice("");
    setProcessing(true);
    const candidates: IntakeCandidate[] = [];
    const unmatchedPdfs: PendingPdf[] = [];
    const pdfResults: PdfIntakeOutcome[] = [];
    const failures: string[] = [];

    try {
      const knownPapers = await db.papers.where("projectId").equals(projectId).toArray();
      for (const [index, file] of selected.entries()) {
        setProcessingFiles(`Reading ${file.name} (${index + 1} of ${selected.length})…`);
        try {
          if (await isPdfFile(file)) {
            let candidate = await extractPdfRecord(file);
            const match = findPdfMatch(candidate, knownPapers);
            if (match) {
              const outcome = await attachPdfToPaper(projectId, match.id, candidate);
              pdfResults.push({
                id: crypto.randomUUID(),
                fileName: file.name,
                message: outcome.status === "attached"
                  ? `Attached to existing paper: ${outcome.paper.title}`
                  : `PDF already attached: ${outcome.paper.title}`,
                kind: outcome.status === "attached" ? "attached" : "already",
              });
              if (outcome.status === "attached") {
                const paperIndex = knownPapers.findIndex((paper) => paper.id === outcome.paper.id);
                if (paperIndex >= 0) knownPapers[paperIndex] = outcome.paper;
              }
              continue;
            }

            try {
              candidate = await enrichWithCrossref(candidate);
            } catch (metadataError) {
              failures.push(`${file.name}: PDF text extracted; Crossref metadata was unavailable (${messageOf(metadataError)}).`);
            }
            unmatchedPdfs.push({
              id: crypto.randomUUID(),
              fileName: file.name,
              candidate,
              searchText: "",
              selectedPaperId: "",
            });
            continue;
          }

          const extension = file.name.split(".").pop()?.toLowerCase();
          const contents = await file.text();
          if (extension === "bib" || extension === "bibtex") candidates.push(...parseBibTeX(contents));
          else if (extension === "ris") candidates.push(...parseRis(contents));
          else if (extension === "csv") candidates.push(...parseCsv(contents, file.name));
          else throw new Error(`Unsupported file type: ${file.name}. Use PDF, BibTeX, RIS, or CSV.`);
        } catch (fileError) {
          failures.push(`${file.name}: ${messageOf(fileError)}`);
        }
      }

      if (candidates.length) {
        try {
          const outcome = await importCandidates(projectId, candidates);
          setNotice(importMessage(outcome));
        } catch (importError) {
          failures.push(`Bibliographic records: ${messageOf(importError)}`);
        }
      }
      setPendingPdfs((current) => [...current, ...unmatchedPdfs]);
      setPdfOutcomes((current) => [...current, ...pdfResults]);
      if (candidates.length || pdfResults.some((result) => result.kind === "attached")) {
        try {
          await loadSummary();
        } catch (loadError) {
          failures.push(`Library refresh: ${messageOf(loadError)}`);
        }
      }

      const attachedCount = pdfResults.filter((result) => result.kind === "attached").length;
      const alreadyCount = pdfResults.filter((result) => result.kind === "already").length;
      const messages: string[] = [];
      if (candidates.length) messages.push("Bibliographic records imported.");
      if (attachedCount) messages.push(`${attachedCount} PDF(s) attached to existing papers.`);
      if (alreadyCount) messages.push(`${alreadyCount} paper(s) already have a PDF attached.`);
      if (unmatchedPdfs.length) messages.push(`${unmatchedPdfs.length} unmatched PDF(s) need Add as New or Link to Existing.`);
      if (messages.length) setNotice(messages.join(" "));
      if (failures.length) setError(failures.join("\n"));
      if (!candidates.length && !pdfResults.length && !unmatchedPdfs.length && failures.length === 0) {
        setNotice("No records with titles were found in the selected files.");
      }
    } catch (batchError) {
      setError(batchError instanceof Error ? batchError.message : "The batch could not be processed.");
    } finally {
      setProcessing(false);
      setProcessingFiles("");
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function addPendingPdfAsNew(pending: PendingPdf) {
    setProcessing(true);
    setProcessingFiles(`Adding ${pending.fileName} as a new paper…`);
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
          attachment.status === "attached" ? "attached" : "already",
        );
        await loadSummary();
        return;
      }

      const result = await importCandidates(projectId, [pending.candidate]);
      if (!result.uniqueAdded) {
        await loadSummary();
        setNotice(`A matching record already exists for ${pending.candidate.title}. Use Link to Existing Paper to attach the PDF.`);
        return;
      }
      finishPendingPdf(pending, "Added as a new paper with PDF page text.", "added");
      await loadSummary();
      setNotice(`Added ${pending.candidate.title} as a new paper.`);
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : `Could not add ${pending.fileName} as a new paper.`);
    } finally {
      setProcessing(false);
      setProcessingFiles("");
    }
  }

  async function linkPendingPdf(pending: PendingPdf) {
    if (!pending.selectedPaperId) {
      setError("Select an existing paper before linking this PDF.");
      return;
    }
    setProcessing(true);
    setProcessingFiles(`Linking ${pending.fileName}…`);
    setError("");
    setNotice("");
    try {
      const outcome = await attachPdfToPaper(projectId, pending.selectedPaperId, pending.candidate);
      if (outcome.status === "already-attached") {
        const result = {
          id: crypto.randomUUID(),
          fileName: pending.fileName,
          message: `PDF already attached: ${outcome.paper.title}`,
          kind: "already" as const,
        };
        setPdfOutcomes((current) => [...current, result]);
        setNotice(result.message);
        return;
      }
      finishPendingPdf(pending, `Attached to existing paper: ${outcome.paper.title}`, "attached");
      await loadSummary();
      setNotice(`Attached ${pending.fileName} to ${outcome.paper.title}.`);
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : `Could not link ${pending.fileName} to this paper.`);
    } finally {
      setProcessing(false);
      setProcessingFiles("");
    }
  }

  function finishPendingPdf(pending: PendingPdf, message: string, kind: PdfIntakeOutcome["kind"]) {
    setPendingPdfs((current) => current.filter((item) => item.id !== pending.id));
    setPdfOutcomes((current) => [...current, {
      id: crypto.randomUUID(),
      fileName: pending.fileName,
      message,
      kind,
    }]);
  }

  function updatePendingPdf(id: string, patch: Partial<Pick<PendingPdf, "searchText" | "selectedPaperId">>) {
    setPendingPdfs((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  async function snowball(paper: PaperRecord) {
    if (!paper.openAlexId) return;
    setSnowballing((current) => ({ ...current, [paper.id]: true }));
    setError("");
    setNotice("");
    try {
      const citations = await fetchSnowballCandidates(paper.openAlexId ?? null, paper.doi, paper.title);
      if (!paper.openAlexId) {
        await db.papers.update(paper.id, { openAlexId: citations.seedOpenAlexId });
      }
      const candidates = [
        ...citations.backward.map((candidate) => ({ ...candidate, sourceDb: "OpenAlex backward citations" })),
        ...citations.forward.map((candidate) => ({ ...candidate, sourceDb: "OpenAlex forward citations" })),
      ];
      if (!candidates.length) {
        setNotice("OpenAlex found no backward references or forward citations for this paper.");
        return;
      }
      const outcome = await importCandidates(projectId, candidates, { queueForScreening: true });
      setNotice(`${importMessage(outcome)} Newly added citations were queued for title and abstract screening.`);
      await loadSummary();
    } catch (snowballError) {
      setError(snowballError instanceof Error ? snowballError.message : "Citation search failed.");
    } finally {
      setSnowballing((current) => ({ ...current, [paper.id]: false }));
    }
  }

  async function toggleRetraction(paper: PaperRecord) {
    setError("");
    setNotice("");
    try {
      await db.papers.update(paper.id, { isRetracted: !paper.isRetracted });
      await loadSummary();
      setNotice(paper.isRetracted
        ? `Retraction flag cleared for ${paper.title}.`
        : `${paper.title} was flagged as retracted.`);
    } catch (flagError) {
      setError(flagError instanceof Error ? flagError.message : "Could not update the retraction flag.");
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    void handleFiles(event.dataTransfer.files);
  }

  if (!protocol?.lockedAt) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <AlertCircle className="mx-auto text-amber-600" size={25} />
        <h1 className="mt-3 text-xl font-bold text-slate-900">Lock your protocol before intake</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Phase 2 searches use the approved PICOC keywords and date range. Return to Protocol, review the draft with your team, and lock it before searching or importing records.
        </p>
      </div>
    );
  }

  return (
    <div>
      <header className="mb-7">
        <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">
          <span className="grid h-6 w-6 place-items-center rounded-lg bg-indigo-100">02</span>
          Review workflow
          <span className="text-slate-300">/</span>
          Protocol locked
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-bold tracking-tight text-slate-900 sm:text-[32px]">Paper Intake &amp; Deduplication</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-500">
              Search OpenAlex and Crossref, import bibliographic exports, or extract searchable text from local PDFs. Your files stay in this browser.
            </p>
          </div>
          <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[10px] font-semibold text-emerald-700">
            Locked search window · {yearRange}
          </div>
        </div>
      </header>

      {(error || notice) && (
        <div className={`mb-5 whitespace-pre-line rounded-xl border px-4 py-3 text-xs leading-relaxed ${error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`} role={error ? "alert" : "status"}>
          {error || notice}
        </div>
      )}

      <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={<Search size={16} />} label="Records identified" value={totalIdentified.toLocaleString()} detail="Across logged intake batches" tone="indigo" />
        <SummaryCard icon={<X size={16} />} label="Exact duplicates removed" value={totalDuplicates.toLocaleString()} detail="DOI match, then title similarity > 0.92" tone="rose" />
        <SummaryCard icon={<BookOpen size={16} />} label="Unique papers in library" value={(summary?.papers.length ?? 0).toLocaleString()} detail="Available for the next screening step" tone="emerald" />
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-5">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">Identified by source</div>
          {summary?.identifiedBySource.length ? (
            <div className="max-h-14 space-y-1 overflow-y-auto">
              {summary.identifiedBySource.map(({ sourceDb, count }) => (
                <div className="flex justify-between gap-3 text-[11px]" key={sourceDb}>
                  <span className="truncate text-slate-500">{sourceDb}</span>
                  <span className="font-semibold text-slate-700">{count.toLocaleString()}</span>
                </div>
              ))}
            </div>
          ) : <div className="text-xs text-slate-400">No records identified yet</div>}
        </div>
      </section>

      <section className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
        <SectionTitle icon={<Sparkles size={16} />} title="Free live academic search" subtitle="Search both open metadata indexes with your locked protocol keywords." />
        <form className="mt-5" onSubmit={(event) => void runSearch(event)}>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="intake-query">Search query</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-3 text-sm text-slate-700 placeholder:text-slate-400"
              id="intake-query"
              onChange={(event) => setQuery(event.target.value)}
              value={query}
            />
            <button className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-3 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50" disabled={!searchReady || searching} type="submit">
              {searching ? <LoaderCircle className="animate-spin" size={15} /> : <Search size={15} />}
              {searching ? "Searching…" : "Search OpenAlex + Crossref"}
            </button>
          </div>
          <p className="mt-2 text-[10px] text-slate-400">Date filter applied from the locked protocol. Search APIs may have different coverage and ranking.</p>
        </form>
        {(results.openAlexError || results.crossrefError) && (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {results.openAlexError && <ProviderError provider="OpenAlex" error={results.openAlexError} />}
            {results.crossrefError && <ProviderError provider="Crossref" error={results.crossrefError} />}
          </div>
        )}
        {(results.openAlex.length > 0 || results.crossref.length > 0) && (
          <div className="mt-6 grid gap-5 xl:grid-cols-2">
            <SearchResults title="OpenAlex" results={results.openAlex} onAdd={addSearchResult} handledResults={handledResults} />
            <SearchResults title="Crossref" results={results.crossref} onAdd={addSearchResult} handledResults={handledResults} />
          </div>
        )}
        {!searching && !results.openAlex.length && !results.crossref.length && !results.openAlexError && !results.crossrefError && (
          <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-[11px] text-slate-500">Search results will appear here. Select “Add to Library” to record imported counts and deduplicate.</div>
        )}
      </section>

      <section className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
        <SectionTitle icon={<Upload size={16} />} title="Manual batch intake" subtitle="Drop PDFs or bibliographic exports here. PDF text is extracted locally, page by page; the PDF itself is not uploaded." />
        <div
          className={`mt-5 rounded-xl border-2 border-dashed px-5 py-8 text-center transition ${dragActive ? "border-indigo-400 bg-indigo-50" : "border-slate-200 bg-slate-50/50 hover:border-indigo-200"}`}
          onDragEnter={(event) => { event.preventDefault(); setDragActive(true); }}
          onDragLeave={(event) => { event.preventDefault(); setDragActive(false); }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
        >
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-white text-indigo-600 shadow-sm"><FileDown size={20} /></span>
          <div className="mt-3 text-sm font-semibold text-slate-700">{processing ? processingFiles || "Processing files…" : "Drop PDF, .bib, .ris, or .csv files"}</div>
          <p className="mt-1 text-[11px] text-slate-400">Supports Scopus, Web of Science, IEEE Xplore, and Zotero CSV exports.</p>
          <input
            accept=".pdf,.bib,.bibtex,.ris,.csv,application/pdf,text/csv"
            className="hidden"
            multiple
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              if (event.target.files) void handleFiles(event.target.files);
            }}
            ref={fileInput}
            type="file"
          />
          <button className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 shadow-sm hover:bg-slate-50 disabled:opacity-50" disabled={processing} onClick={() => fileInput.current?.click()} type="button">
            {processing ? <LoaderCircle className="animate-spin" size={14} /> : <Upload size={14} />}
            Choose files
          </button>
        </div>
        {pendingPdfs.length > 0 && (
          <div className="mt-5 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-slate-800">PDFs need a paper record</h3>
              <p className="mt-1 text-[11px] text-slate-500">No DOI or title match was found. Add each PDF as a new paper or search and link it to an existing record.</p>
            </div>
            {pendingPdfs.map((pending) => {
              const queryText = pending.searchText.trim().toLowerCase();
              const matchingPapers = papers.filter((paper) => (
                !queryText
                || paper.title.toLowerCase().includes(queryText)
                || (paper.authors ?? []).some((author) => author.toLowerCase().includes(queryText))
                || Boolean(paper.doi?.toLowerCase().includes(queryText))
              ));
              return (
                <article className="rounded-xl border border-amber-200 bg-amber-50/50 p-4" key={pending.id}>
                  <div className="text-xs font-semibold text-slate-800">{pending.fileName}</div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {pending.candidate.title}{pending.candidate.doi ? ` · DOI ${pending.candidate.doi}` : ""}
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <button
                      className="rounded-lg bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      disabled={processing}
                      onClick={() => void addPendingPdfAsNew(pending)}
                      type="button"
                    >
                      Add as New Paper
                    </button>
                    <div className="flex gap-2">
                      <label className="min-w-0 flex-1">
                        <span className="sr-only">Search papers to link {pending.fileName}</span>
                        <input
                          aria-label={`Search existing papers for ${pending.fileName}`}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                          onChange={(event) => updatePendingPdf(pending.id, { searchText: event.target.value, selectedPaperId: "" })}
                          placeholder="Search existing papers…"
                          type="search"
                          value={pending.searchText}
                        />
                      </label>
                      <label className="min-w-0 flex-1">
                        <span className="sr-only">Existing paper to link {pending.fileName}</span>
                        <select
                          aria-label={`Existing paper to link ${pending.fileName}`}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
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
                      </label>
                      <button
                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                        disabled={processing || !pending.selectedPaperId}
                        onClick={() => void linkPendingPdf(pending)}
                        type="button"
                      >
                        Link to Existing Paper
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {pdfOutcomes.length > 0 && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4" role="status">
            <h3 className="mb-2 text-xs font-bold text-slate-700">PDF intake results</h3>
            <ul className="space-y-1.5">
              {pdfOutcomes.map((outcome) => (
                <li className={`text-[11px] ${outcome.kind === "already" ? "text-amber-800" : "text-emerald-800"}`} key={outcome.id}>
                  <span className="font-semibold">{outcome.fileName}: </span>{outcome.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
        <SectionTitle icon={<BookOpen size={16} />} title="Library" subtitle="Saved records are deduplicated across every source. Citation discoveries are queued for screening." />
        {papers.length ? (() => {
          const query = libraryQuery.trim().toLowerCase();
          const filteredPapers = query
            ? papers.filter((paper) => (
                paper.title.toLowerCase().includes(query)
                || (paper.authors ?? []).some((author) => author.toLowerCase().includes(query))
                || Boolean(paper.doi?.toLowerCase().includes(query))
                || Boolean(paper.venue?.toLowerCase().includes(query))
                || String(paper.year ?? "").includes(query)
              ))
            : papers;
          const totalPages = Math.max(1, Math.ceil(filteredPapers.length / libraryPageSize));
          const safePage = Math.min(libraryPage, totalPages);
          const visiblePapers = filteredPapers.slice((safePage - 1) * libraryPageSize, safePage * libraryPageSize);
          return (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label="Search library papers"
                  className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:bg-white"
                  onChange={(event) => {
                    setLibraryQuery(event.target.value);
                    setLibraryPage(1);
                  }}
                  placeholder="Search by title, author, year, venue, or DOI…"
                  type="search"
                  value={libraryQuery}
                />
              </div>
              <PaginationBar
                onPageChange={setLibraryPage}
                onPageSizeChange={setLibraryPageSize}
                page={safePage}
                pageSize={libraryPageSize}
                totalItems={filteredPapers.length}
              />
              {visiblePapers.length ? (
                <div className="divide-y divide-slate-100">
                  {visiblePapers.map((paper) => (
                    <LibraryPaper
                      key={paper.id}
                      paper={paper}
                      snowballing={Boolean(snowballing[paper.id])}
                      onSnowball={() => void snowball(paper)}
                      onToggleRetraction={() => void toggleRetraction(paper)}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50 px-4 py-6 text-center text-xs text-slate-400">
                  No papers match "{libraryQuery}".
                </div>
              )}
              {filteredPapers.length > libraryPageSize && (
                <PaginationBar
                  onPageChange={setLibraryPage}
                  onPageSizeChange={setLibraryPageSize}
                  page={safePage}
                  pageSize={libraryPageSize}
                  totalItems={filteredPapers.length}
                />
              )}
            </div>
          );
        })() : (
          <div className="mt-5 rounded-xl bg-slate-50 px-4 py-7 text-center text-xs text-slate-400">Your library is empty. Search or import records to get started.</div>
        )}
      </section>
    </div>
  );
}

function SearchResults({
  title,
  results,
  onAdd,
  handledResults,
}: {
  title: string;
  results: IntakeCandidate[];
  onAdd: (candidate: IntakeCandidate) => Promise<void>;
  handledResults: Record<string, string>;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-bold text-slate-700">{title}</h3>
        <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-500">{results.length} records</span>
      </div>
      {results.length ? (
        <div className="max-h-[520px] space-y-2 overflow-y-auto pr-1">
          {results.map((candidate, index) => (
            <article className="rounded-xl border border-slate-200 p-3.5" key={`${candidate.sourceDb}-${candidate.doi ?? candidate.title}-${index}`}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-xs font-semibold leading-relaxed text-slate-800">{candidate.title}</div>
                {candidate.isRetracted && <RetractionBadge />}
              </div>
              <div className="mt-1 text-[10px] leading-relaxed text-slate-400">
                {[(candidate.authors ?? []).slice(0, 3).join(", "), candidate.year, candidate.doi].filter(Boolean).join(" · ") || "No author or publication metadata"}
              </div>
              {candidate.abstract && <p className="mt-2 line-clamp-3 text-[10px] leading-relaxed text-slate-500">{candidate.abstract}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-50 px-2.5 py-1.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-default disabled:opacity-70"
                  disabled={Boolean(handledResults[candidateKey(candidate)])}
                  onClick={() => void onAdd(candidate)}
                  type="button"
                >
                  {handledResults[candidateKey(candidate)] ? <Check size={12} /> : <BookOpen size={12} />}
                  {handledResults[candidateKey(candidate)] ?? "Add to Library"}
                </button>
                {candidate.openAccessPdfUrl && (
                  <a className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:underline" href={candidate.openAccessPdfUrl} rel="noreferrer" target="_blank">
                    Open-access PDF <ArrowUpRight size={11} />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-[11px] text-slate-400">No records returned.</div>}
    </div>
  );
}

function LibraryPaper({
  paper,
  snowballing,
  onSnowball,
  onToggleRetraction,
}: {
  paper: PaperRecord;
  snowballing: boolean;
  onSnowball: () => void;
  onToggleRetraction: () => void;
}) {
  return (
    <article className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-semibold leading-relaxed text-slate-800">{paper.title}</h3>
          {paper.isRetracted && <RetractionBadge />}
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
          {[(paper.authors ?? []).slice(0, 4).join(", "), paper.year, paper.sourceDb, paper.doi, paper.pdfFilename].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {paper.pages?.length ? <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-500">{paper.pages.length} PDF pages extracted</span> : null}
          {paper.openAccessPdfUrl && <a className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:underline" href={paper.openAccessPdfUrl} rel="noreferrer" target="_blank">Open-access PDF <ArrowUpRight size={11} /></a>}
        </div>
        <button
          aria-pressed={Boolean(paper.isRetracted)}
          className={`mt-2 rounded-md border px-2.5 py-1.5 text-[10px] font-semibold ${paper.isRetracted ? "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
          onClick={onToggleRetraction}
          type="button"
        >
          {paper.isRetracted ? "Clear retraction flag" : "Mark as retracted"}
        </button>
      </div>
      <button className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-semibold text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50" disabled={snowballing} onClick={onSnowball} type="button">
        {snowballing ? <LoaderCircle className="animate-spin" size={13} /> : <Sparkles size={13} />}
        {snowballing ? "Finding citations…" : "Snowball citations"}
      </button>
    </article>
  );
}

function SummaryCard({ icon, label, value, detail, tone }: { icon: ReactNode; label: string; value: string; detail: string; tone: "indigo" | "rose" | "emerald" }) {
  const tones = {
    indigo: "bg-indigo-50 text-indigo-600",
    rose: "bg-rose-50 text-rose-600",
    emerald: "bg-emerald-50 text-emerald-600",
  };
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-5">
      <div className="flex items-start gap-3">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tones[tone]}`}>{icon}</span>
        <div>
          <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-slate-400">{label}</div>
          <div className="mt-1 text-xl font-bold tracking-tight text-slate-800">{value}</div>
          <div className="mt-1 text-[10px] leading-relaxed text-slate-400">{detail}</div>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ icon, title, subtitle }: { icon: ReactNode; title: string; subtitle: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600">{icon}</span>
      <div>
        <h2 className="text-sm font-bold text-slate-800">{title}</h2>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{subtitle}</p>
      </div>
    </div>
  );
}

function ProviderError({ provider, error }: { provider: string; error: string }) {
  return (
    <div className="rounded-lg bg-amber-50 px-3 py-2 text-[10px] text-amber-800">
      <span className="font-semibold">{provider}: </span>{error}
    </div>
  );
}

function candidateKey(candidate: IntakeCandidate): string {
  return `${candidate.sourceDb}:${candidate.doi?.toLowerCase() || candidate.title.toLowerCase()}`;
}

function importMessage(result: ImportResult): string {
  return `${result.recordsProcessed} record(s) processed; ${result.uniqueAdded} unique paper(s) added; ${result.duplicatesRemoved} duplicate(s) removed.`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown import error.";
}
