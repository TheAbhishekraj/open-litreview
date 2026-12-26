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
import { buildProtocolSearchTerms, enrichWithCrossref, fetchSnowballCandidates, searchAcademicSources } from "./academicSearch";
import { parseBibTeX, parseCsv, parseRis } from "./importers";
import { importCandidates, loadIntakeSummary, recordSearchResults, type ImportResult } from "./intakeStorage";
import { extractPdfRecord } from "./pdf";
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
  const [processingFiles, setProcessingFiles] = useState("");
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
    const failures: string[] = [];

    for (const [index, file] of selected.entries()) {
      setProcessingFiles(`Reading ${file.name} (${index + 1} of ${selected.length})…`);
      try {
        const extension = file.name.split(".").pop()?.toLowerCase();
        if (extension === "pdf") {
          let candidate = await extractPdfRecord(file);
          try {
            candidate = await enrichWithCrossref(candidate);
          } catch (metadataError) {
            failures.push(`${file.name}: PDF text extracted; Crossref metadata was unavailable (${messageOf(metadataError)}).`);
          }
          candidates.push(candidate);
        } else {
          const contents = await file.text();
          if (extension === "bib" || extension === "bibtex") candidates.push(...parseBibTeX(contents));
          else if (extension === "ris") candidates.push(...parseRis(contents));
          else if (extension === "csv") candidates.push(...parseCsv(contents, file.name));
          else throw new Error(`Unsupported file type: ${file.name}. Use PDF, BibTeX, RIS, or CSV.`);
        }
      } catch (fileError) {
        failures.push(`${file.name}: ${messageOf(fileError)}`);
      }
    }

    try {
      if (candidates.length) {
        const outcome = await importCandidates(projectId, candidates);
        setNotice(`${importMessage(outcome)}${failures.length ? ` ${failures.length} file or metadata issue(s) need attention.` : ""}`);
        await loadSummary();
      }
      if (failures.length) setError(failures.join("\n"));
      if (!candidates.length && failures.length === 0) {
        setNotice("No records with titles were found in the selected files.");
      }
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "The batch could not be imported.");
    } finally {
      setProcessing(false);
      setProcessingFiles("");
      if (fileInput.current) fileInput.current.value = "";
    }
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
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
        <SectionTitle icon={<BookOpen size={16} />} title="Library" subtitle="Saved records are deduplicated across every source. Citation discoveries are queued for screening." />
        {papers.length ? (
          <div className="mt-5 divide-y divide-slate-100">
            {papers.map((paper) => (
              <LibraryPaper key={paper.id} paper={paper} snowballing={Boolean(snowballing[paper.id])} onSnowball={() => void snowball(paper)} />
            ))}
          </div>
        ) : (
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
              <div className="text-xs font-semibold leading-relaxed text-slate-800">{candidate.title}</div>
              <div className="mt-1 text-[10px] leading-relaxed text-slate-400">
                {[candidate.authors.slice(0, 3).join(", "), candidate.year, candidate.doi].filter(Boolean).join(" · ") || "No author or publication metadata"}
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

function LibraryPaper({ paper, snowballing, onSnowball }: { paper: PaperRecord; snowballing: boolean; onSnowball: () => void }) {
  return (
    <article className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h3 className="text-xs font-semibold leading-relaxed text-slate-800">{paper.title}</h3>
        <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
          {[paper.authors.slice(0, 4).join(", "), paper.year, paper.sourceDb, paper.doi, paper.pdfFilename].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {paper.pages?.length ? <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-500">{paper.pages.length} PDF pages extracted</span> : null}
          {paper.openAccessPdfUrl && <a className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:underline" href={paper.openAccessPdfUrl} rel="noreferrer" target="_blank">Open-access PDF <ArrowUpRight size={11} /></a>}
        </div>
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
