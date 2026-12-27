import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Download, FileCode2, FileText, LoaderCircle, Sparkles } from "lucide-react";
import type { ProtocolRecord } from "../../db/schema";
import { logActivity } from "../../lib/activityLog";
import { draftGroundedSection } from "../../lib/llm";
import { buildDeterministicDraft } from "./deterministicDraft";
import {
  draftingSections,
  inspectDraftIntegrity,
  loadDraftEvidence,
  makeLlmEvidence,
  validateDraftIntegrity,
  type CitationCheck,
  type DraftingSection,
  type DraftEvidenceWorkspace,
  type VerifiedDraftEvidence,
} from "./draftingEvidence";
import {
  buildLatexExport,
  buildMarkdownExport,
  buildWordExport,
  buildWorkbook,
  downloadBlob,
  generateMethodologyEthicsAppendix,
  getTableGrid,
  numberAnalyticsTables,
} from "./draftingExports";
import {
  buildStandardTables,
  loadOrganicAnalytics,
  type AnalyticsTable,
  type OrganicAnalyticsSnapshot,
} from "../analytics/organicStats";

interface DraftingPageProps {
  projectId: string;
  protocol: ProtocolRecord | null;
}

type GroundedSectionInput = {
  section: string;
  protocol: ProtocolRecord | null;
  evidence: Array<{
    citeKey: string;
    title: string;
    year: number | null;
    doi: string | null;
    column: string;
    value: string;
    quote: string;
    pageNumber: number;
  }>;
  tables: AnalyticsTable[];
  figureReferences: Array<{ number: number; title: string }>;
};

const figureOptions = [
  { id: "prisma-flow", title: "PRISMA 2020 flow diagram" },
  { id: "annual-publications", title: "Annual publications and cumulative trend" },
  { id: "historical-timeline", title: "Historical era / decade timeline" },
  { id: "source-yield", title: "Search source yield and database precision" },
  { id: "top-venues", title: "Top venues / sources" },
  { id: "exclusion-reasons", title: "Screening exclusion reasons" },
  { id: "quality-heatmap", title: "Kitchenham quality-appraisal heatmap" },
  { id: "quality-distribution", title: "Quality score distribution" },
  { id: "research-gap-map", title: "Systematic mapping / research-gap chart" },
  { id: "evidence-network", title: "Verified-evidence co-occurrence network" },
  { id: "numeric-column-statistics", title: "Organic quantitative metrics" },
] as const;

export default function DraftingPage({ projectId, protocol }: DraftingPageProps) {
  const [workspace, setWorkspace] = useState<DraftEvidenceWorkspace | null>(null);
  const [snapshot, setSnapshot] = useState<OrganicAnalyticsSnapshot | null>(null);
  const [tables, setTables] = useState<AnalyticsTable[]>([]);
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<Set<string>>(new Set());
  const [selectedTableIds, setSelectedTableIds] = useState<Set<string>>(new Set());
  const [selectedFigureIds, setSelectedFigureIds] = useState<Set<string>>(new Set());
  const [evidenceQuery, setEvidenceQuery] = useState("");
  const [section, setSection] = useState<DraftingSection>(draftingSections[0]);
  const [draft, setDraft] = useState("");
  const [appendix, setAppendix] = useState(() => generateMethodologyEthicsAppendix(protocol));
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [analyticsError, setAnalyticsError] = useState("");
  const [integrityCheckError, setIntegrityCheckError] = useState("");
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);
  const [notice, setNotice] = useState("");
  const [integrity, setIntegrity] = useState<CitationCheck>({
    keys: [],
    invalidKeys: [],
    misplacedTableReferences: [],
    isValid: true,
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setAnalyticsError("");
    Promise.allSettled([
      loadDraftEvidence(projectId),
      loadOrganicAnalytics(projectId, protocol),
    ]).then(([evidenceResult, analyticsResult]) => {
      if (!active) return;
      if (evidenceResult.status === "fulfilled") {
        setWorkspace(evidenceResult.value);
      } else {
        setError(errorMessage(evidenceResult.reason, "Could not load verified evidence from IndexedDB."));
      }
      if (analyticsResult.status === "fulfilled") {
        const computed = buildStandardTables(analyticsResult.value);
        setSnapshot(analyticsResult.value);
        setTables(computed);
      } else {
        setSnapshot(null);
        setTables([]);
        setAnalyticsError(errorMessage(analyticsResult.reason, "Could not load computed review analytics."));
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [projectId, protocol]);

  useEffect(() => {
    setAppendix(generateMethodologyEthicsAppendix(protocol));
  }, [protocol]);

  const numberedTables = useMemo(() => numberAnalyticsTables(tables), [tables]);
  const selectedEvidence = useMemo(
    () => (workspace?.verifiedEvidence ?? []).filter((item) => selectedEvidenceIds.has(item.extraction.id)),
    [workspace, selectedEvidenceIds],
  );
  const selectedTables = useMemo(
    () => numberedTables
      .filter(({ id }) => selectedTableIds.has(id))
      .map((item, index) => ({ ...item, number: index + 1 })),
    [numberedTables, selectedTableIds],
  );
  const availableFigures = useMemo(() => {
    if (!snapshot) return [];
    const availableIds = new Set([
      "prisma-flow",
      ...(snapshot.stats.annualPublications.length ? ["annual-publications"] : []),
      ...(snapshot.stats.historicalTimeline.length ? ["historical-timeline"] : []),
      ...(snapshot.stats.sourceYield.length ? ["source-yield"] : []),
      ...(snapshot.stats.topVenues.length ? ["top-venues"] : []),
      ...(snapshot.stats.exclusionReasons.length ? ["exclusion-reasons"] : []),
      ...(snapshot.stats.qualityHeatmap.length ? ["quality-heatmap"] : []),
      ...(snapshot.stats.qualityDistribution.length ? ["quality-distribution"] : []),
      ...(snapshot.stats.gapAxes.length ? ["research-gap-map"] : []),
      ...(snapshot.stats.network.nodes.length ? ["evidence-network"] : []),
      ...(snapshot.stats.numericColumns.length ? ["numeric-column-statistics"] : []),
    ]);
    return figureOptions.filter((figure) => availableIds.has(figure.id));
  }, [snapshot]);
  const selectedFigures = useMemo(
    () => availableFigures
      .filter(({ id }) => selectedFigureIds.has(id))
      .map((figure, index) => ({ ...figure, number: index + 1 })),
    [availableFigures, selectedFigureIds],
  );
  const selectedArtifactLabels = useMemo(
    () => [
      ...selectedTables.map(({ number }) => `Table ${number}`),
      ...selectedFigures.map(({ number }) => `Figure ${number}`),
    ],
    [selectedFigures, selectedTables],
  );
  const selectedPapers = useMemo(
    () => [...new Map(selectedEvidence.map(({ paper }) => [paper.id, paper])).values()],
    [selectedEvidence],
  );
  const hasGroundingInputs = selectedEvidence.length > 0 || selectedTables.length > 0;
  const workbookReady = snapshot !== null && tables.length === 5;

  useEffect(() => {
    let active = true;
    const localCheck = inspectDraftIntegrity(draft, selectedEvidence, selectedArtifactLabels);
    setIntegrity(localCheck);
    setIntegrityCheckError("");
    setCheckingIntegrity(true);
    void validateDraftIntegrity(draft, selectedEvidence, selectedArtifactLabels, projectId)
      .then((check) => {
        if (active) setIntegrity(check);
      })
      .catch((validationError: unknown) => {
        if (!active) return;
        const invalidKeys = [...new Set([...localCheck.invalidKeys, ...localCheck.keys])];
        setIntegrity({ ...localCheck, invalidKeys, isValid: false });
        setIntegrityCheckError(errorMessage(validationError, "Citation checks could not read IndexedDB."));
      })
      .finally(() => {
        if (active) setCheckingIntegrity(false);
      });
    return () => { active = false; };
  }, [draft, selectedEvidence, selectedArtifactLabels, projectId]);

  function toggleEvidence(record: VerifiedDraftEvidence) {
    setSelectedEvidenceIds((current) => {
      const next = new Set(current);
      if (next.has(record.extraction.id)) next.delete(record.extraction.id);
      else next.add(record.extraction.id);
      return next;
    });
  }

  function toggleTable(id: string) {
    setSelectedTableIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function generateDraft() {
    if (!hasGroundingInputs) {
      setNotice("");
      setError("Select at least one verified extraction row or computed table before drafting.");
      return;
    }
    setGenerating(true);
    setError("");
    setNotice("");
    try {
      const input: GroundedSectionInput = {
        section,
        protocol,
        evidence: makeLlmEvidence(selectedEvidence),
        tables: selectedTables.map(({ table }) => table),
        figureReferences: selectedFigures.map(({ number, title }) => ({ number, title })),
      };
      const generated = await draftGroundedSection(input);
      setDraft(generated);
      setNotice("Draft generated from the selected, verified evidence and computed tables. Review every statement and citation.");
    } catch (generationError) {
      setError(errorMessage(generationError, "Could not draft this section."));
    } finally {
      setGenerating(false);
    }
  }

  function assembleDeterministicDraft() {
    setError("");
    setNotice("");
    const assembled = buildDeterministicDraft({
      protocol,
      snapshot,
      selectedEvidence,
      selectedTables,
      selectedFigures,
    });
    setDraft(assembled);
    logActivity("success", `Auto-assembled deterministic PRISMA 2020 draft (${selectedEvidence.length} evidence rows).`);
    setNotice("Deterministic PRISMA 2020 draft assembled locally (no AI key required). Word (.docx), Markdown, and LaTeX + BibTeX exports are now ready.");
  }

  function downloadMarkdown() {
    downloadBlob(
      new Blob([buildMarkdownExport(draft, selectedTables, appendix, selectedEvidence)], { type: "text/markdown;charset=utf-8" }),
      "review.md",
    );
  }

  function downloadLatex() {
    const { tex, bib } = buildLatexExport(draft, selectedTables, appendix, selectedEvidence);
    downloadBlob(new Blob([tex], { type: "application/x-tex;charset=utf-8" }), "review.tex");
    downloadBlob(new Blob([bib], { type: "text/plain;charset=utf-8" }), "references.bib");
  }

  async function downloadWord() {
    setExporting(true);
    setError("");
    try {
      downloadBlob(
        await buildWordExport(draft, selectedTables, appendix, selectedEvidence, {
          protocol,
          snapshot,
          title: protocol?.problemStatement
            ? `Systematic Review: ${protocol.problemStatement.slice(0, 72)}`
            : "Systematic Literature Review Manuscript",
        }),
        "review.docx",
      );
    } catch (exportError) {
      setError(errorMessage(exportError, "Could not create the Word document."));
    } finally {
      setExporting(false);
    }
  }

  function downloadWorkbook() {
    if (!workbookReady) {
      setError("The workbook requires all five computed standard tables; no values will be invented to fill missing tables.");
      return;
    }
    try {
      downloadBlob(buildWorkbook(tables), "review-tables.xlsx");
    } catch (exportError) {
      setError(errorMessage(exportError, "Could not create the Excel workbook."));
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Step 8 · Drafting</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Drafting &amp; synthesis</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          Draft from human-approved, page-verifiable extraction cells and computed review tables. Nothing is added to the evidence base by the writing assistant.
        </p>
      </header>

      {(error || analyticsError) && (
        <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">
          {error && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>{error}</p>
              {/api key|ai settings|provider/i.test(error) && (
                <button
                  className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                  onClick={() => window.dispatchEvent(new CustomEvent("openlitreview:open-settings", {
                    detail: { notice: "Configure your Gemini, Groq/OpenAI-compatible API key, or local Ollama endpoint to draft grounded sections." },
                  }))}
                  type="button"
                >
                  Open AI Settings
                </button>
              )}
            </div>
          )}
          {analyticsError && <p>{analyticsError}</p>}
        </div>
      )}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {loading ? (
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading verified evidence and review analytics…
        </div>
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <label className="block w-full max-w-xl text-sm font-medium text-slate-800">
                Section
                <select
                  value={section}
                  onChange={(event) => setSection(event.target.value as DraftingSection)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {draftingSections.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={assembleDeterministicDraft}
                  title="Assemble a complete structured PRISMA 2020 draft from local records with zero AI/LLM calls"
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  <FileCode2 className="h-4 w-4" />
                  Auto-Assemble Draft (No AI)
                </button>
                <button
                  type="button"
                  onClick={() => void generateDraft()}
                  disabled={generating || !hasGroundingInputs}
                  title={!hasGroundingInputs ? "Select at least one verified evidence row or computed table first" : "Generate a section using your configured BYOK AI provider"}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {generating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {generating ? "Drafting…" : "Draft section"}
                </button>
              </div>
            </div>

            {!workspace?.verifiedEvidence.length && !selectedTables.length && (
              <div className="mt-4 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>Insufficient evidence: no included studies have eligible verified extraction rows. Complete human-confirmed screening and verify quotations with page numbers before drafting.</p>
              </div>
            )}
            {workspace && workspace.verifiedEvidence.length > 0 && !hasGroundingInputs && (
              <div className="mt-4 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>Insufficient selected evidence. Select one or more verified rows; broad claims must not be inferred from a limited subset.</p>
              </div>
            )}
            {workspace && workspace.verifiedEvidence.length > 0 && (
              <p className="mt-3 text-xs text-slate-500">
                {workspace.verifiedEvidence.length} eligible extraction row(s) available across {workspace.papers.length} included paper(s). Rows are eligible only when quotation and page checks pass or a researcher has manually verified them.
              </p>
            )}
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="text-lg font-semibold text-slate-900">Evidence inputs</h2>
              <p className="mt-1 text-sm text-slate-600">Select only the verified cells to pass to the writing assistant. Citation keys are assigned to these source papers.</p>
              {(() => {
                const allRows = workspace?.verifiedEvidence ?? [];
                const q = evidenceQuery.trim().toLowerCase();
                const visibleRows = q
                  ? allRows.filter((item) => (
                      item.citeKey.toLowerCase().includes(q)
                      || item.paper.title.toLowerCase().includes(q)
                      || item.column.toLowerCase().includes(q)
                      || item.extraction.claim.toLowerCase().includes(q)
                    ))
                  : allRows;
                return (
                  <>
                    {allRows.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          aria-label="Filter verified evidence rows"
                          className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:bg-white"
                          onChange={(event) => setEvidenceQuery(event.target.value)}
                          placeholder="Filter by cite key, title, or column…"
                          type="search"
                          value={evidenceQuery}
                        />
                        <button
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          disabled={!visibleRows.length}
                          onClick={() => setSelectedEvidenceIds((current) => {
                            const next = new Set(current);
                            for (const row of visibleRows) next.add(row.extraction.id);
                            return next;
                          })}
                          type="button"
                        >
                          Select all visible ({visibleRows.length})
                        </button>
                        <button
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                          disabled={selectedEvidenceIds.size === 0}
                          onClick={() => setSelectedEvidenceIds(new Set())}
                          type="button"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                    <div className="mt-4 max-h-[30rem] space-y-3 overflow-auto">
                      {!allRows.length && <p className="text-sm text-slate-500">No eligible evidence rows are available.</p>}
                      {allRows.length > 0 && !visibleRows.length && <p className="text-sm text-slate-500">No evidence rows match "{evidenceQuery}".</p>}
                      {visibleRows.map((item) => (
                        <label key={item.extraction.id} className="flex cursor-pointer gap-3 rounded-lg border border-slate-200 p-3 hover:border-indigo-300">
                          <input
                            type="checkbox"
                            checked={selectedEvidenceIds.has(item.extraction.id)}
                            onChange={() => toggleEvidence(item)}
                            className="mt-1 h-4 w-4 accent-indigo-600"
                          />
                          <span className="min-w-0 text-sm">
                            <span className="block font-semibold text-slate-900">{item.paper.title}</span>
                            <span className="text-xs text-slate-500">
                              {item.paper.year ?? "Year unavailable"} · {item.column} · p. {item.extraction.pageNumber} · <code>{item.citeKey}</code>
                            </span>
                            <span className="mt-1 block text-slate-700">{item.extraction.claim}</span>
                            <q className="mt-1 block border-l-2 border-indigo-200 pl-2 text-xs italic text-slate-600">{item.extraction.quote}</q>
                          </span>
                        </label>
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="text-lg font-semibold text-slate-900">Computed table inputs</h2>
              <p className="mt-1 text-sm text-slate-600">Select computed artifacts for this section. Only selected table and figure numbers may be referenced in the generated text.</p>
              {analyticsError && <p className="mt-3 text-sm text-amber-800">Computed tables unavailable until review analytics can be loaded.</p>}
              <div className="mt-4 space-y-3">
                {!numberedTables.length && <p className="text-sm text-slate-500">No computed tables are available.</p>}
                {numberedTables.map(({ table, id, number, label }) => {
                  const grid = getTableGrid(table);
                  return (
                    <details key={id} className="rounded-lg border border-slate-200 p-3">
                      <summary className="flex cursor-pointer list-none items-center gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={selectedTableIds.has(id)}
                          onClick={(event) => event.stopPropagation()}
                          onChange={() => toggleTable(id)}
                          aria-label={`Include Table ${number}: ${label}`}
                          className="h-4 w-4 accent-indigo-600"
                        />
                        <span className="font-medium text-slate-900">Computed artifact {number}. {label}</span>
                      </summary>
                      <div className="mt-3 overflow-auto">
                        {grid.headers.length ? (
                          <table className="min-w-full border-collapse text-left text-xs">
                            <thead><tr>{grid.headers.map((header, index) => <th key={`${header}-${index}`} className="border-b border-slate-200 px-2 py-1 font-semibold">{header}</th>)}</tr></thead>
                            <tbody>{grid.rows.slice(0, 8).map((row, rowIndex) => (
                              <tr key={rowIndex}>{grid.headers.map((_, cellIndex) => <td key={cellIndex} className="border-b border-slate-100 px-2 py-1">{row[cellIndex] ?? ""}</td>)}</tr>
                            ))}</tbody>
                          </table>
                        ) : <p className="text-xs text-slate-500">No tabular values in this computed artifact.</p>}
                        {grid.rows.length > 8 && <p className="mt-2 text-xs text-slate-500">Preview shows 8 of {grid.rows.length} rows; the complete computed table is passed and exported.</p>}
                      </div>
                    </details>
                  );
                })}
              </div>
              {availableFigures.length > 0 && (
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <h3 className="text-sm font-semibold text-slate-900">Computed figures</h3>
                  <p className="mt-1 text-xs text-slate-500">Figure numbers follow the order of selected figures in this draft.</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {availableFigures.map((figure) => {
                      const selectedNumber = selectedFigures.findIndex((item) => item.id === figure.id);
                      return (
                        <label key={figure.id} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-sm">
                          <input
                            type="checkbox"
                            checked={selectedFigureIds.has(figure.id)}
                            onChange={() => setSelectedFigureIds((current) => {
                              const next = new Set(current);
                              if (next.has(figure.id)) next.delete(figure.id);
                              else next.add(figure.id);
                              return next;
                            })}
                            className="mt-0.5 h-4 w-4 accent-indigo-600"
                          />
                          <span>{selectedNumber >= 0 ? `Figure ${selectedNumber + 1}. ` : ""}{figure.title}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <p className="mt-3 text-xs text-slate-500">
                XLSX exports all five standard computed tables, not only the tables selected above.
              </p>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Draft editor and integrity checks</h2>
                <p className="mt-1 text-sm text-slate-600">Review and edit the output. Every citation must map to a selected verified row and an IndexedDB paper.</p>
              </div>
              {draft && (
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${integrity.isValid ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                  {checkingIntegrity ? "Checking citations…" : integrity.isValid ? "Citation and table checks passed" : "Integrity issues"}
                </span>
              )}
            </div>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={14}
              placeholder="Generate a section or write/edit the draft here. Use LaTeX citation syntax such as \cite{Key}."
              className="mt-4 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm leading-6 text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              aria-label="Draft text"
            />
            {draft && (
              <div className="mt-3 space-y-2 text-sm">
                {integrityCheckError && <p role="alert" className="text-rose-700">{integrityCheckError}</p>}
                {integrity.invalidKeys.length > 0 && (
                  <p className="text-rose-700">
                    Invalid or unverified citation key(s): {integrity.invalidKeys.map((key) => <code key={key} className="mx-1 rounded bg-rose-100 px-1 font-semibold">{key}</code>)}
                  </p>
                )}
                {integrity.misplacedTableReferences.length > 0 && (
                  <p className="text-rose-700">
                    Table/figure reference(s) without a selected computed artifact: {integrity.misplacedTableReferences.map((label) => <code key={label} className="mx-1 rounded bg-rose-100 px-1 font-semibold">{label}</code>)}
                  </p>
                )}
                <div className="rounded-lg bg-slate-50 p-3" aria-label="Citation-integrity preview">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Citation-integrity preview</p>
                  <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-6 text-slate-700">
                    {renderCitationPreview(draft, integrity.invalidKeys, integrity.misplacedTableReferences)}
                  </pre>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-lg font-semibold text-slate-900">Methodology &amp; AI Ethics Disclosure Appendix</h2>
            <p className="mt-1 text-sm text-slate-600">Generated from the saved protocol where available. Complete bracketed disclosures and verify the target journal’s requirements.</p>
            <textarea
              value={appendix}
              onChange={(event) => setAppendix(event.target.value)}
              rows={12}
              className="mt-4 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm leading-6 text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              aria-label="Methodology and AI Ethics Disclosure Appendix"
            />
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-lg font-semibold text-slate-900">Export review bundle</h2>
            <p className="mt-1 text-sm text-slate-600">The manuscript exports include selected computed tables and the editable disclosure appendix. The workbook includes all five standard tables.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <ExportButton onClick={downloadMarkdown} disabled={!draft} disabledHint="Generate or enter draft text above to enable Markdown export" label="Markdown" />
              <ExportButton onClick={downloadLatex} disabled={!draft} disabledHint="Generate or enter draft text above to enable LaTeX + BibTeX export" label="LaTeX + BibTeX" />
              <ExportButton onClick={() => void downloadWord()} disabled={!draft || exporting} disabledHint="Generate or enter draft text above to enable Word export" label="Word (.docx)" busy={exporting} />
              <ExportButton onClick={downloadWorkbook} disabled={!workbookReady} disabledHint="All five computed analytics tables must be ready before exporting XLSX" label="XLSX (five tables)" />
            </div>
            <div className="mt-3 text-xs text-slate-500">
              {selectedPapers.length} cited source paper(s) selected · {selectedTables.length} computed table(s) included in manuscript exports
              {!workbookReady && <span className="ml-1 text-amber-700">Workbook unavailable until all five computed tables are present.</span>}
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function ExportButton({
  onClick,
  disabled,
  disabledHint,
  label,
  busy = false,
}: {
  onClick: () => void;
  disabled: boolean;
  disabledHint?: string;
  label: string;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={disabled && disabledHint ? disabledHint : `Export ${label}`}
      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : label === "Word (.docx)" ? <FileText className="h-4 w-4" /> : <Download className="h-4 w-4" />}
      {label}
    </button>
  );
}

function renderCitationPreview(text: string, invalidKeys: string[], invalidTables: string[]) {
  const invalidCitations = new Set(invalidKeys.map((key) => key.toLowerCase()));
  const invalidTableNames = new Set(invalidTables.map((item) => item.toLowerCase()));
  const tokenPattern = /(\\cite(?:\[[^\]]*\])?\{[^}]*\}|\b(?:Table|Figure)\s+\d+\b)/gi;
  const parts = [];
  let start = 0;
  for (const match of text.matchAll(tokenPattern)) {
    const index = match.index ?? 0;
    if (index > start) parts.push(text.slice(start, index));
    const token = match[0];
    const citationMatch = token.match(/\\cite(?:\[[^\]]*\])?\{([^}]*)\}/i);
    const isInvalidCitation = citationMatch
      ? (citationMatch[1] ?? "").split(",").some((key) => invalidCitations.has(key.trim().toLowerCase()))
      : false;
    const isInvalidTable = !citationMatch && invalidTableNames.has(token.toLowerCase());
    parts.push(isInvalidCitation || isInvalidTable
      ? <span key={`${index}-${token}`} className="rounded bg-rose-200 text-rose-900">{token}</span>
      : <span key={`${index}-${token}`} className="text-emerald-800">{token}</span>);
    start = index + token.length;
  }
  if (start < text.length) parts.push(text.slice(start));
  return parts;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
