import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import * as XLSX from "xlsx";
import type { ExtractionRecord, PaperRecord, ProtocolRecord } from "../../db/schema";
import {
  buildStandardTables,
  loadOrganicAnalytics,
  prismaChecklist,
  savePrismaChecklistItem,
  type AnalyticsTable,
  type OrganicAnalyticsSnapshot,
} from "./organicStats";

interface AnalyticsPageProps {
  projectId: string;
  protocol: ProtocolRecord | null;
}

export default function AnalyticsPage({ projectId, protocol }: AnalyticsPageProps) {
  const [snapshot, setSnapshot] = useState<OrganicAnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [xColumn, setXColumn] = useState("");
  const [yColumn, setYColumn] = useState("");
  const [gapMode, setGapMode] = useState<"heatmap" | "bubble">("heatmap");
  const [activeTableId, setActiveTableId] = useState("search-yield");
  const [activeEvidence, setActiveEvidence] = useState<ExtractionRecord | null>(null);
  const [checklistSaveError, setChecklistSaveError] = useState("");

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    setActiveEvidence(null);
    loadOrganicAnalytics(projectId, protocol)
      .then((result) => {
        if (!current) return;
        setSnapshot(result);
        const gapKey = result.extractionColumns.find((column) => /gap/i.test(`${column.key} ${column.label}`))?.key;
        const otherKey = result.extractionColumns.find((column) => column.key !== gapKey)?.key;
        const firstKey = result.extractionColumns[0]?.key ?? "";
        setXColumn((previous) => result.extractionColumns.some((column) => column.key === previous)
          ? previous
          : gapKey ?? firstKey);
        setYColumn((previous) => result.extractionColumns.some((column) => column.key === previous)
          ? previous
          : otherKey ?? firstKey);
      })
      .catch((loadError: unknown) => {
        if (current) setError(loadError instanceof Error ? loadError.message : "Analytics could not be loaded from IndexedDB.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [projectId, protocol]);

  const tables = useMemo(() => snapshot ? buildStandardTables(snapshot) : [], [snapshot]);
  const activeTable = tables.find((table) => table.id === activeTableId) ?? tables[0];
  const columns = snapshot?.extractionColumns ?? [];

  function updateChecklist(itemNumber: number, complete: boolean) {
    setChecklistSaveError("");
    setSnapshot((current) => current
      ? { ...current, prismaChecklist: { ...current.prismaChecklist, [String(itemNumber)]: complete } }
      : current);
    void savePrismaChecklistItem(projectId, itemNumber, complete).catch(async (saveError: unknown) => {
      setChecklistSaveError(saveError instanceof Error ? saveError.message : "The checklist change could not be saved.");
      try {
        const refreshed = await loadOrganicAnalytics(projectId, protocol);
        setSnapshot(refreshed);
      } catch {
        setChecklistSaveError((current) => `${current} Reload the project to confirm saved state.`);
      }
    });
  }

  if (loading) return <div className="p-6 text-sm text-slate-600">Loading project analytics from IndexedDB…</div>;
  if (error) return <div role="alert" className="m-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>;
  if (!snapshot) return null;

  return (
    <main className="space-y-6 p-4 sm:p-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-600">Step 7 · Analytics</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Review analytics and evidence</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          Descriptive results use project records stored locally. Evidence cells require human verification and a matching quotation/page in the stored PDF text.
        </p>
      </header>

      {snapshot.unresolvedCellWarning && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>{snapshot.unresolvedCellCount} unresolved extraction cells.</strong> {snapshot.unresolvedCellWarning}
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Observed review counts">
        <Metric label="Records identified" value={snapshot.stats.prisma.identifiedFromDatabases} />
        <Metric label="Screening decisions" value={snapshot.stats.prisma.recordsScreened} />
        <Metric label="Included studies" value={snapshot.stats.prisma.studiesIncluded} />
        <Metric label="Verified evidence cells" value={snapshot.verifiedExtractions.length} />
      </section>

      <AnalyticsChart id="prisma-flow" title="PRISMA 2020 flow diagram" description="Flow counts are derived from intake logs and the latest human-confirmed screening decisions. Untracked reports-not-retrieved data are shown as not recorded.">
        <PrismaFlow snapshot={snapshot} />
      </AnalyticsChart>

      <div className="grid gap-5 xl:grid-cols-2">
        <AnalyticsChart id="annual-publications" title="Annual publications, YoY growth, and cumulative total" description={snapshot.stats.cagr === null ? "YoY growth is undefined when the prior-year baseline is zero; CAGR is not calculable from the observed publication years." : `Observed publication-count CAGR: ${formatNumber(snapshot.stats.cagr)}%. YoY growth is undefined when the prior-year baseline is zero.`}>
          {(() => {
            const yoyAxis = computeYoyAxis(snapshot.stats.annualPublications);
            return (
              <ResponsiveContainer width="100%" height={320}>
                <ComposedChart data={snapshot.stats.annualPublications} margin={{ top: 12, right: 24, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="year" />
                  <YAxis yAxisId="count" allowDecimals={false} />
                  <YAxis
                    yAxisId="growth"
                    orientation="right"
                    domain={yoyAxis.domain}
                    ticks={yoyAxis.ticks}
                    tickFormatter={(value: number) => `${value}%`}
                    width={54}
                  />
                  <Tooltip formatter={(value, name) => (name === "YoY growth (%)" && typeof value === "number" ? `${formatNumber(value)}%` : value)} />
                  <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
                  <Bar yAxisId="count" dataKey="count" name="Papers per year" fill="#6366f1" />
                  <Line yAxisId="count" dataKey="cumulative" name="Cumulative papers" stroke="#0f766e" strokeWidth={2} />
                  <Line yAxisId="growth" dataKey="yearOverYearPercent" name="YoY growth (%)" stroke="#d97706" strokeWidth={2} connectNulls={false} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            );
          })()}
          {!snapshot.stats.annualPublications.length && <EmptyChart>No included papers with a recorded publication year.</EmptyChart>}
        </AnalyticsChart>

        <AnalyticsChart id="historical-timeline" title="Historical era / decade timeline" description="The range includes the locked protocol decades; blank bars indicate no verified era extraction in that decade.">
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={timelineRows(snapshot)} margin={{ top: 12, right: 18, bottom: 8, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="decade" interval={0} angle={-35} textAnchor="end" height={58} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              {eraNames(snapshot).map((era, index) => <Bar key={era} dataKey={era} stackId="era" fill={palette[index % palette.length]} />)}
            </BarChart>
          </ResponsiveContainer>
          {!snapshot.stats.historicalTimeline.length && !snapshot.stats.historicalDecades.length && <EmptyChart>No verified historical-era extraction or locked protocol decade range is available.</EmptyChart>}
        </AnalyticsChart>

        <AnalyticsChart id="source-yield" title="Search source yield" description="Precision is included papers divided by identified/retrieved records. Papers with multiple recorded retrieval sources contribute to each source's included count.">
          <ResponsiveContainer width="100%" height={330}>
            <ComposedChart data={snapshot.stats.sourceYield} margin={{ top: 12, right: 24, bottom: 16, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="source" angle={-15} textAnchor="end" height={58} interval={0} />
              <YAxis yAxisId="count" allowDecimals={false} />
              <YAxis yAxisId="precision" orientation="right" domain={[0, 100]} unit="%" width={48} />
              <Tooltip formatter={(value, name) => (String(name).includes("%") && typeof value === "number" ? `${formatNumber(value)}%` : value)} />
              <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "10px" }} />
              <Bar yAxisId="count" dataKey="identified" name="Identified" fill="#6366f1" />
              <Bar yAxisId="count" dataKey="uniqueAdded" name="Unique added" fill="#14b8a6" />
              <Bar yAxisId="count" dataKey="duplicatesRemoved" name="Duplicates removed" fill="#f59e0b" />
              <Bar yAxisId="count" dataKey="included" name="Included papers" fill="#8b5cf6" />
              <Line yAxisId="precision" dataKey="includedRetrievedPrecisionPercent" name="Precision: included / retrieved (%)" stroke="#b45309" strokeWidth={2} dot />
            </ComposedChart>
          </ResponsiveContainer>
          {!snapshot.stats.sourceYield.length && <EmptyChart>No search-yield logs are recorded.</EmptyChart>}
        </AnalyticsChart>

        <AnalyticsChart id="top-venues" title="Top venues / sources">
          <ResponsiveContainer width="100%" height={Math.max(300, snapshot.stats.topVenues.length * 32)}>
            <BarChart data={snapshot.stats.topVenues} layout="vertical" margin={{ top: 8, right: 24, bottom: 8, left: 16 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" allowDecimals={false} />
              <YAxis
                type="category"
                dataKey="venue"
                width={200}
                tick={{ fontSize: 11 }}
                tickFormatter={(value: string) => truncate(value, 38)}
              />
              <Tooltip />
              <Bar dataKey="count" name="Included papers" fill="#0f766e" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
          {!snapshot.stats.topVenues.length && <EmptyChart>No included-paper venue/source values are recorded.</EmptyChart>}
        </AnalyticsChart>

        <AnalyticsChart id="exclusion-reasons" title="Exclusion reasons by screening stage">
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={exclusionRows(snapshot)} margin={{ top: 12, right: 18, bottom: 8, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="stage" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              {exclusionNames(snapshot).map((reason, index) => <Bar key={reason} dataKey={reason} stackId="reason" fill={palette[index % palette.length]} />)}
            </BarChart>
          </ResponsiveContainer>
          {!snapshot.stats.exclusionReasons.length && <EmptyChart>No human-confirmed exclusions have been recorded.</EmptyChart>}
        </AnalyticsChart>

        <AnalyticsChart id="quality-heatmap" title="Kitchenham quality-appraisal heatmap" description="Only human-confirmed quality scores are included.">
          <QualityHeatmap snapshot={snapshot} />
          {!snapshot.stats.qualityHeatmap.length && <EmptyChart>No human-confirmed quality scores are available.</EmptyChart>}
        </AnalyticsChart>

        <AnalyticsChart id="quality-distribution" title="Human-confirmed quality score distribution">
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={snapshot.stats.qualityDistribution} margin={{ top: 12, right: 18, bottom: 8, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="score" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="count" name="Studies" fill="#8b5cf6" />
            </BarChart>
          </ResponsiveContainer>
          {!snapshot.stats.qualityDistribution.length && <EmptyChart>No human-confirmed quality assessments are available.</EmptyChart>}
        </AnalyticsChart>
      </div>

      <AnalyticsChart id="research-gap-map" title="Selectable research-gap heatmap / bubble view" description="Pairs are formed only when the same included paper has verified values for both selected extraction fields.">
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">X field
            <select className="rounded-md border border-slate-300 bg-white px-2 py-1" value={xColumn} onChange={(event) => setXColumn(event.target.value)}>
              {columns.map((column) => <option key={column.key} value={column.key}>{column.label}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2">Y field
            <select className="rounded-md border border-slate-300 bg-white px-2 py-1" value={yColumn} onChange={(event) => setYColumn(event.target.value)}>
              {columns.map((column) => <option key={column.key} value={column.key}>{column.label}</option>)}
            </select>
          </label>
          <div className="ml-auto inline-flex rounded-md border border-slate-300 p-1">
            <button type="button" className={modeClass(gapMode === "heatmap")} onClick={() => setGapMode("heatmap")}>Heatmap</button>
            <button type="button" className={modeClass(gapMode === "bubble")} onClick={() => setGapMode("bubble")}>Bubble</button>
          </div>
        </div>
        <GapMap snapshot={snapshot} xColumn={xColumn} yColumn={yColumn} mode={gapMode} />
        {!snapshot.stats.gapAxes.length && <EmptyChart>No included papers have verified values in both selected fields.</EmptyChart>}
      </AnalyticsChart>

      <AnalyticsChart id="evidence-network" title="Verified-evidence TF-IDF / co-occurrence network" description="Terms use deterministic tokenization and TF-IDF weighting; links count included papers in which two terms co-occur.">
        <EvidenceNetwork snapshot={snapshot} />
        {!snapshot.stats.network.nodes.length && <EmptyChart>No verified evidence claims are available for a term network.</EmptyChart>}
      </AnalyticsChart>

      <AnalyticsChart id="numeric-column-statistics" title="Numeric extraction-column statistics" description="Values are parsed from verified claims only (standalone calendar years 1900–2099 are ignored). Empty statistics are not imputed.">
        <NumericStatsSvg snapshot={snapshot} />
      </AnalyticsChart>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Reporting tables</h2>
            <p className="mt-1 text-sm text-slate-600">Citations and evidence quotes come from project records. Checklist completion is saved to this project; ethics details are not recorded by the current schema.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={exportButtonStyle} onClick={() => exportWorkbook(tables)}>Export XLSX</button>
            {activeTable && <>
                <button type="button" className={exportButtonStyle} onClick={() => exportCsv(activeTable)}>Export CSV</button>
                <button type="button" className={exportButtonStyle} onClick={() => exportLatex(activeTable)}>Export LaTeX</button>
            </>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Analytics tables">
          {tables.map((table) => (
            <button key={table.id} type="button" role="tab" aria-selected={activeTable?.id === table.id}
              className={modeClass(activeTable?.id === table.id)} onClick={() => setActiveTableId(table.id)}>
              {table.title}
            </button>
          ))}
        </div>
        {checklistSaveError && <div role="alert" className="mt-3 rounded-md bg-rose-50 p-3 text-sm text-rose-800">{checklistSaveError}</div>}
        {activeTable && <TableView
          table={activeTable}
          checklistState={snapshot.prismaChecklist}
          onChecklistChange={updateChecklist}
          onEvidenceClick={(rowIndex) => setActiveEvidence(snapshot.verifiedExtractions[rowIndex] ?? null)}
        />}
        <div className="mt-5 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          <strong>Human–AI screening agreement:</strong>{" "}
          κ {formatNullable(snapshot.stats.kappa.value)}; observed agreement {formatPercent(snapshot.stats.kappa.observedAgreement)} across {snapshot.stats.kappa.pairedDecisions} paired decisions.
        </div>
      </section>
      {activeEvidence && <EvidenceDrawer snapshot={snapshot} record={activeEvidence} onClose={() => setActiveEvidence(null)} />}
    </main>
  );
}

const palette = ["#4f46e5", "#0891b2", "#059669", "#d97706", "#dc2626", "#7c3aed", "#0284c7", "#65a30d"];

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-xl border border-slate-200/80 bg-white/95 p-4 shadow-sm transition-all duration-200 hover:shadow"><div className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</div><div className="tabular-nums mt-1.5 text-2xl font-bold text-slate-900">{value}</div></div>;
}

function AnalyticsChart({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-nowrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className={exportButtonStyle} onClick={() => downloadChart(id, "svg")}>SVG</button>
          <button type="button" className={exportButtonStyle} onClick={() => downloadChart(id, "png")}>PNG</button>
        </div>
      </div>
      <div id={`chart-${id}`} className="relative min-h-[260px] w-full">
        {children}
      </div>
    </section>
  );
}

function EmptyChart({ children }: { children: ReactNode }) {
  return <div className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2 text-center text-sm text-slate-500">{children}</div>;
}

function PrismaFlow({ snapshot }: { snapshot: OrganicAnalyticsSnapshot }) {
  const flow = snapshot.stats.prisma;
  const mainRows: Array<[string, string]> = [
    ["Records identified from databases", String(flow.identifiedFromDatabases)],
    ["Records after deduplication", flow.recordsAfterDeduplication === null ? "Not calculable from recorded totals" : String(flow.recordsAfterDeduplication)],
    ["Records screened (title / abstract)", String(flow.recordsScreened)],
    ["Reports sought for retrieval", String(flow.reportsSought)],
    ["Reports assessed for eligibility", String(flow.reportsAssessed)],
    ["Studies included in review", String(flow.studiesIncluded)],
  ];
  const excludedRows: Array<[number, string, string]> = [
    [1, "Duplicates removed", String(flow.duplicatesRemoved)],
    [2, "Records excluded", String(flow.recordsExcludedAtTitleAbstract)],
    [3, "Reports not retrieved", flow.reportsNotRetrieved === null ? "Not recorded" : String(flow.reportsNotRetrieved)],
    [4, "Reports excluded (full text)", String(flow.reportsExcludedAtFullText)],
  ];
  return (
    <svg className="h-auto min-h-[460px] w-full" viewBox="0 0 980 510" role="img" aria-label="PRISMA 2020 flow diagram">
      <rect x="0" y="0" width="980" height="510" fill="#fff" />
      <text x="24" y="30" fontSize="16" fontWeight="700" fill="#0f172a">Identification, screening, eligibility, and inclusion</text>
      <text x="250" y="47" textAnchor="middle" fontSize="11" fontWeight="600" fill="#475569">Records through the review</text>
      <text x="700" y="47" textAnchor="middle" fontSize="11" fontWeight="600" fill="#475569">Removed / excluded</text>
      {mainRows.map(([label, value], index) => {
        const y = 58 + index * 70;
        return <g key={label}>
          <rect x="48" y={y} width="404" height="46" rx="6" fill={index === mainRows.length - 1 ? "#dcfce7" : "#f8fafc"} stroke={index === mainRows.length - 1 ? "#16a34a" : "#94a3b8"} />
          <text x="60" y={y + 18} fontSize="11" fill="#334155">{label}</text>
          <text x="438" y={y + 33} textAnchor="end" fontSize="12" fontWeight="700" fill="#0f172a">{value}</text>
          {index < mainRows.length - 1 && <path d={`M 250 ${y + 46} v 19`} stroke="#64748b" strokeWidth="1.5" markerEnd="url(#flow-arrow)" />}
        </g>;
      })}
      {excludedRows.map(([sourceRow, label, value]) => {
        const y = 58 + sourceRow * 70 + 4;
        return <g key={label}>
          <path d={`M 452 ${y + 19} h 32`} stroke="#64748b" strokeWidth="1.5" markerEnd="url(#flow-arrow)" />
          <rect x="492" y={y} width="400" height="42" rx="6" fill="#fff7ed" stroke="#fdba74" />
          <text x="504" y={y + 17} fontSize="11" fill="#7c2d12">{label}</text>
          <text x="878" y={y + 31} textAnchor="end" fontSize="12" fontWeight="700" fill="#0f172a">{value}</text>
        </g>;
      })}
      <defs><marker id="flow-arrow" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#64748b" /></marker></defs>
      <text x="24" y="500" fontSize="10" fill="#64748b">PRISMA counts reflect captured records; unsupported or missing fields are identified as not recorded.</text>
    </svg>
  );
}

function timelineRows(snapshot: OrganicAnalyticsSnapshot) {
  const eras = eraNames(snapshot);
  const countsByDecade = new Map<number, Map<string, number>>();
  for (const point of snapshot.stats.historicalTimeline) {
    const counts = countsByDecade.get(point.decade) ?? new Map<string, number>();
    counts.set(point.era, point.count);
    countsByDecade.set(point.decade, counts);
  }
  return snapshot.stats.historicalDecades.map((decade) => {
    const row: Record<string, number | string> = { decade: `${decade}s` };
    for (const era of eras) row[era] = countsByDecade.get(decade)?.get(era) ?? 0;
    return row;
  });
}

function eraNames(snapshot: OrganicAnalyticsSnapshot): string[] {
  return [...new Set(snapshot.stats.historicalTimeline.map((item) => item.era))].sort();
}

function exclusionRows(snapshot: OrganicAnalyticsSnapshot) {
  const stages = ["title-abstract", "full-text", "not-retrieved"];
  return stages.map((stage) => {
    const stageLabel = stage === "title-abstract"
      ? "Title / abstract"
      : stage === "not-retrieved" ? "Not retrieved" : "Full text";
    const row: Record<string, string | number> = { stage: stageLabel };
    for (const item of snapshot.stats.exclusionReasons.filter((entry) => entry.stage === stage)) row[item.reason] = item.count;
    return row;
  });
}

function exclusionNames(snapshot: OrganicAnalyticsSnapshot): string[] {
  return [...new Set(snapshot.stats.exclusionReasons.map((item) => item.reason))].sort();
}

function QualityHeatmap({ snapshot }: { snapshot: OrganicAnalyticsSnapshot }) {
  const criteria = [...new Set(snapshot.stats.qualityHeatmap.map((item) => item.criterion))].sort();
  const paperNames = [...new Map(snapshot.stats.qualityHeatmap.map((item) => [item.paperId, item.title] as const)).entries()];
  if (!criteria.length || !paperNames.length) return null;
  const cellW = Math.max(55, Math.min(100, 850 / paperNames.length));
  const rowH = 38;
  const labelW = 220;
  const width = labelW + cellW * paperNames.length + 20;
  const height = 46 + rowH * criteria.length;
  const scores = new Map(snapshot.stats.qualityHeatmap.map((item) => [`${item.paperId}|${item.criterion}`, item.score] as const));
  return (
    <div className="overflow-x-auto">
      <svg width={width} height={height} role="img" aria-label="Quality score heatmap">
        {paperNames.map(([paperId, title], index) => <text key={paperId} x={labelW + index * cellW + cellW / 2} y="38" textAnchor="middle" fontSize="10" fill="#334155">{truncate(title, 12)}</text>)}
        {criteria.map((criterion, row) => <g key={criterion}>
          <text x="4" y={58 + row * rowH} fontSize="11" fill="#334155">{truncate(criterion, 30)}</text>
          {paperNames.map(([paperId], col) => {
            const score = scores.get(`${paperId}|${criterion}`);
            const color = score === undefined ? "#f1f5f9" : score >= 1 ? "#16a34a" : score >= 0.5 ? "#fbbf24" : "#ef4444";
            return <g key={paperId}><rect x={labelW + col * cellW} y={42 + row * rowH} width={cellW - 3} height={rowH - 4} rx="3" fill={color} /><text x={labelW + col * cellW + cellW / 2} y={64 + row * rowH} textAnchor="middle" fontSize="11" fill={score === undefined ? "#94a3b8" : "#111827"}>{score ?? "—"}</text></g>;
          })}
        </g>)}
      </svg>
    </div>
  );
}

function GapMap({ snapshot, xColumn, yColumn, mode }: { snapshot: OrganicAnalyticsSnapshot; xColumn: string; yColumn: string; mode: "heatmap" | "bubble" }) {
  const papers = snapshot.includedPapers;
  const values = new Map(snapshot.verifiedExtractions.map((record) => [`${record.paperId}|${record.columnKey ?? ""}`, record.claim.trim()] as const));
  const pairs = papers.flatMap((paper) => {
    const x = values.get(`${paper.id}|${xColumn}`);
    const y = values.get(`${paper.id}|${yColumn}`);
    return x && y ? [{ x, y, paperId: paper.id }] : [];
  });
  const xs = [...new Set(pairs.map((item) => item.x))].sort().slice(0, 8);
  const ys = [...new Set(pairs.map((item) => item.y))].sort().slice(0, 8);
  if (!pairs.length || !xs.length || !ys.length) return <div className="h-[300px]" />;
  const counts = new Map<string, number>();
  for (const pair of pairs) {
    const key = `${pair.x}|${pair.y}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const cellW = 118;
  const cellH = 48;
  const left = 190;
  const top = 54;
  const width = left + cellW * xs.length + 20;
  const height = top + cellH * ys.length + 16;
  const max = Math.max(...counts.values());
  return (
    <div className="overflow-x-auto">
      <svg width={width} height={height} role="img" aria-label={`${mode} of selected research fields`}>
        <text x={left + cellW * xs.length / 2} y="18" textAnchor="middle" fontSize="12" fill="#475569">X: {snapshot.extractionColumns.find((column) => column.key === xColumn)?.label ?? xColumn}</text>
        <text x="8" y="18" fontSize="12" fill="#475569">Y: {snapshot.extractionColumns.find((column) => column.key === yColumn)?.label ?? yColumn}</text>
        {xs.map((x, col) => <text key={x} x={left + col * cellW + cellW / 2} y="46" textAnchor="middle" fontSize="10" fill="#334155">{truncate(x, 16)}</text>)}
        {ys.map((y, row) => <g key={y}>
          <text x={left - 6} y={top + row * cellH + 25} textAnchor="end" fontSize="10" fill="#334155">{truncate(y, 28)}</text>
          {xs.map((x, col) => {
            const count = counts.get(`${x}|${y}`) ?? 0;
            const opacity = count ? 0.18 + 0.72 * (count / max) : 0.04;
            return <g key={x}>
              <rect x={left + col * cellW} y={top + row * cellH} width={cellW - 3} height={cellH - 3} rx="4" fill={mode === "heatmap" ? `rgba(79,70,229,${opacity})` : "#f8fafc"} stroke="#cbd5e1" />
              {mode === "bubble" && count > 0 && <circle cx={left + col * cellW + cellW / 2} cy={top + row * cellH + (cellH - 3) / 2} r={Math.min(15, 4 + count * 2)} fill="#0f766e" opacity="0.75" />}
              <text x={left + col * cellW + cellW / 2} y={top + row * cellH + 26} textAnchor="middle" fontSize="11" fontWeight="600" fill={mode === "heatmap" && opacity > 0.55 ? "#fff" : "#0f172a"}>{count || ""}</text>
              <title>{`${x} × ${y}: ${count} included paper${count === 1 ? "" : "s"}`}</title>
            </g>;
          })}
        </g>)}
      </svg>
    </div>
  );
}

function EvidenceNetwork({ snapshot }: { snapshot: OrganicAnalyticsSnapshot }) {
  const { nodes, edges } = snapshot.stats.network;
  if (!nodes.length) return <div className="h-[400px]" />;
  const width = 960;
  const height = 560;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(185, 72 + nodes.length * 4.5);
  const positions = new Map(nodes.map((node, index) => {
    const angle = (2 * Math.PI * index) / nodes.length - Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [
      node.term,
      {
        x: cx + radius * cos,
        y: cy + radius * sin,
        cos,
        sin,
      },
    ] as const;
  }));
  const maxWeight = Math.max(...nodes.map((node) => node.weight));
  return (
    <div className="w-full overflow-hidden">
      <svg
        className="mx-auto block h-auto w-full max-w-[960px]"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Verified evidence TF-IDF term co-occurrence network"
      >
        <rect width={width} height={height} fill="#fff" />
        {edges.map((edge) => {
          const source = positions.get(edge.source);
          const target = positions.get(edge.target);
          if (!source || !target) return null;
          return <line key={`${edge.source}-${edge.target}`} x1={source.x} y1={source.y} x2={target.x} y2={target.y} stroke="#94a3b8" strokeWidth={Math.min(4, 0.7 + edge.weight)} opacity="0.4">
            <title>{`${edge.source} ↔ ${edge.target}: co-occur in ${edge.weight} included paper${edge.weight === 1 ? "" : "s"}`}</title>
          </line>;
        })}
        {nodes.map((node) => {
          const position = positions.get(node.term)!;
          const r = 6 + (node.weight / maxWeight) * 11;
          const labelOffset = r + 10;
          const lx = position.x + position.cos * labelOffset;
          const ly = position.y + position.sin * labelOffset;
          const textAnchor = position.cos > 0.25 ? "start" : position.cos < -0.25 ? "end" : "middle";
          const dy = position.sin > 0.35 ? "0.75em" : position.sin < -0.35 ? "-0.15em" : "0.35em";
          return <g key={node.term} tabIndex={0} role="img" aria-label={`${node.term}, TF-IDF weight ${formatNumber(node.weight)}`}>
            <title>{`${node.term}: TF-IDF weight ${formatNumber(node.weight)}`}</title>
            <circle cx={position.x} cy={position.y} r={r} fill="#6366f1" fillOpacity="0.85" stroke="#fff" strokeWidth="1.5" />
            <text x={lx} y={ly} dy={dy} textAnchor={textAnchor} fontSize="11.5" fontWeight="500" fill="#1e293b">{node.term}</text>
          </g>;
        })}
      </svg>
    </div>
  );
}

function NumericStatsSvg({ snapshot }: { snapshot: OrganicAnalyticsSnapshot }) {
  const headers = ["Column", "n", "Mean", "Median", "SD", "IQR", "Min", "Max"];
  const columnWidths = [250, 72, 106, 106, 106, 106, 106, 106];
  const rowHeight = 36;
  const width = columnWidths.reduce((sum, value) => sum + value, 0) + 2;
  const height = rowHeight * (Math.max(1, snapshot.stats.numericColumns.length) + 1) + 2;
  const rows = snapshot.stats.numericColumns.map((item) => [
    item.label,
    String(item.n),
    formatNullable(item.mean),
    formatNullable(item.median),
    formatNullable(item.standardDeviation),
    formatNullable(item.iqr),
    formatNullable(item.min),
    formatNullable(item.max),
  ]);
  if (!rows.length) rows.push(["No numeric values in verified extraction claims", "—", "—", "—", "—", "—", "—", "—"]);
  return (
    <div className="w-full overflow-hidden">
      <svg
        className="block h-auto w-full"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Summary statistics for numeric extraction values"
      >
        {[headers, ...rows].map((row, rowIndex) => {
          let x = 1;
          return <g key={rowIndex}>
            {row.map((value, columnIndex) => {
              const cellX = x;
              const colWidth = columnWidths[columnIndex];
              x += colWidth;
              return <g key={columnIndex}>
                <rect
                  x={cellX}
                  y={1 + rowIndex * rowHeight}
                  width={colWidth}
                  height={rowHeight}
                  fill={rowIndex === 0 ? "#eef2ff" : rowIndex % 2 === 0 ? "#f8fafc" : "#fff"}
                  stroke="#cbd5e1"
                />
                <text
                  x={columnIndex === 0 ? cellX + 10 : cellX + colWidth - 10}
                  y={1 + rowIndex * rowHeight + 23}
                  textAnchor={columnIndex === 0 ? "start" : "end"}
                  fontSize="12"
                  fontWeight={rowIndex === 0 ? "700" : "400"}
                  fill="#1e293b"
                >
                  {truncate(value, columnIndex === 0 ? 34 : 14)}
                </text>
              </g>;
            })}
          </g>;
        })}
      </svg>
    </div>
  );
}

function TableView({
  table,
  checklistState = {},
  onChecklistChange,
  onEvidenceClick,
}: {
  table: AnalyticsTable;
  checklistState?: Record<string, boolean>;
  onChecklistChange?: (itemNumber: number, complete: boolean) => void;
  onEvidenceClick?: (rowIndex: number) => void;
}) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="min-w-full border-collapse text-left text-sm">
        <thead><tr>{table.headers.map((header) => <th key={header} className="border-b bg-slate-50 px-3 py-2 font-semibold">{header}</th>)}</tr></thead>
        <tbody>
          {table.rows.map((row, rowIndex) => <tr key={`${table.id}-${rowIndex}`} className="align-top even:bg-slate-50/60">
            {row.map((value, cell) => {
              const checklistItem = table.id === "prisma-checklist-ethics-kappa"
                && rowIndex < prismaChecklist.length
                && cell === 2;
              const evidenceCell = table.id === "comparative-evidence"
                && table.headers[cell] === "Verified quotation";
              if (checklistItem) {
                const itemNumber = Number(row[0]);
                const key = String(itemNumber);
                const isRecorded = Object.prototype.hasOwnProperty.call(checklistState, key);
                const checked = checklistState[key] === true;
                return <td key={cell} className="border-b px-3 py-2">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`PRISMA checklist item ${itemNumber} complete`}
                      onChange={(event) => onChecklistChange?.(itemNumber, event.target.checked)}
                    />
                    <span>{isRecorded ? checked ? "Complete" : "Incomplete" : "Not recorded"}</span>
                  </label>
                </td>;
              }
              if (evidenceCell) {
                return <td key={cell} className="max-w-xl border-b px-3 py-2 whitespace-pre-wrap">
                  <button
                    type="button"
                    className="text-left text-indigo-700 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-900"
                    aria-label={`Open verified evidence for ${row[0]}`}
                    onClick={() => onEvidenceClick?.(rowIndex)}
                  >
                    {value}
                  </button>
                </td>;
              }
              return <td key={cell} className="max-w-xl border-b px-3 py-2 whitespace-pre-wrap">{value}</td>;
            })}
          </tr>)}
          {!table.rows.length && <tr><td colSpan={table.headers.length} className="px-3 py-6 text-center text-slate-500">No records are available for this table.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function EvidenceDrawer({
  snapshot,
  record,
  onClose,
}: {
  snapshot: OrganicAnalyticsSnapshot;
  record: ExtractionRecord;
  onClose: () => void;
}) {
  const paper: PaperRecord | undefined = snapshot.papers.find((item) => item.id === record.paperId);
  const column = snapshot.extractionColumns.find((item) => item.key === record.columnKey);
  const doi = paper?.doi?.trim();
  const doiUrl = doi ? (doi.startsWith("http") ? doi : `https://doi.org/${doi}`) : null;
  return (
    <div className="fixed inset-0 z-50">
      <button type="button" className="absolute inset-0 h-full w-full bg-slate-950/40" aria-label="Close evidence details" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-labelledby="evidence-drawer-title" className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col overflow-y-auto bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">{column?.label ?? record.columnKey ?? "Verified evidence"}</p>
            <h2 id="evidence-drawer-title" className="mt-1 text-lg font-semibold text-slate-900">Supervisor Defense Inspector</h2>
          </div>
          <button type="button" className="rounded-md px-3 py-1 text-sm text-slate-600 hover:bg-slate-100" onClick={onClose}>Close</button>
        </div>
        <p className="mt-4 text-sm font-medium text-slate-900">{paper?.title ?? "Paper record unavailable"}</p>
        <p className="mt-1 text-sm text-slate-600">{paper ? citationForDrawer(paper) : record.paperId}</p>
        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="font-semibold text-slate-700">PDF page</dt>
          <dd className="text-slate-900">{record.pageNumber ?? "Not recorded"}</dd>
          <dt className="font-semibold text-slate-700">DOI</dt>
          <dd className="break-all text-slate-900">{doiUrl
            ? <a href={doiUrl} target="_blank" rel="noreferrer" className="text-indigo-700 underline">{doi}</a>
            : "Not recorded"}</dd>
          {paper?.openAccessPdfUrl && (
            <>
              <dt className="font-semibold text-slate-700">Open-access PDF</dt>
              <dd className="break-all text-slate-900">
                <a href={paper.openAccessPdfUrl} target="_blank" rel="noreferrer" className="text-indigo-700 underline">
                  {paper.openAccessPdfUrl}
                </a>
              </dd>
            </>
          )}
          <dt className="font-semibold text-slate-700">BibTeX key</dt>
          <dd className="text-slate-900">{paper?.bibtexKey || "Not recorded"}</dd>
        </dl>
        <h3 className="mt-6 text-sm font-semibold text-slate-900">Exact verified quotation</h3>
        <blockquote className="mt-2 rounded-lg border-l-4 border-indigo-500 bg-slate-50 p-4 text-sm leading-6 text-slate-800 whitespace-pre-wrap">{record.quote}</blockquote>
        <h3 className="mt-5 text-sm font-semibold text-slate-900">Extracted claim</h3>
        <p className="mt-2 text-sm leading-6 text-slate-700 whitespace-pre-wrap">{record.claim}</p>
      </aside>
    </div>
  );
}

function citationForDrawer(paper: PaperRecord): string {
  const authors = paper.authors?.[0]
    ? `${paper.authors[0]}${paper.authors.length > 1 ? " et al." : ""}`
    : "Author not recorded";
  return `${authors}${paper.year ? ` (${paper.year})` : " (year not recorded)"}`;
}

function modeClass(active: boolean): string {
  return `rounded-md px-3 py-1.5 text-sm ${active ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`;
}

function formatNullable(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "—" : formatNumber(value);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(value);
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : `${formatNumber(value * 100)}%`;
}

function computeYoyAxis(
  rows: OrganicAnalyticsSnapshot["stats"]["annualPublications"],
): { domain: [number, number]; ticks: number[] } {
  const values = rows
    .map((row) => row.yearOverYearPercent)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (!values.length) {
    return { domain: [-100, 100], ticks: [-100, -50, 0, 50, 100] };
  }
  const rawMin = Math.min(0, ...values);
  const rawMax = Math.max(0, ...values);
  const span = rawMax - rawMin || 100;
  const step = Math.max(25, Math.ceil(span / 4 / 25) * 25);
  const min = Math.floor((rawMin - step * 0.25) / step) * step;
  const max = Math.ceil((rawMax + step * 0.25) / step) * step;
  const ticks: number[] = [];
  for (let tick = min; tick <= max; tick += step) {
    ticks.push(tick);
  }
  return { domain: [min, max], ticks };
}

function truncate(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function downloadChart(id: string, format: "svg" | "png") {
  const svg = document.querySelector(`#chart-${CSS.escape(id)} svg`);
  if (!(svg instanceof SVGSVGElement)) return;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  if (!copy.getAttribute("xmlns")) copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  if (!copy.getAttribute("width")) copy.setAttribute("width", String(Math.max(1, rect.width)));
  if (!copy.getAttribute("height")) copy.setAttribute("height", String(Math.max(1, rect.height)));
  const markup = new XMLSerializer().serializeToString(copy);
  if (format === "svg") {
    saveBlob(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }), `${id}.svg`);
    return;
  }
  const image = new Image();
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }));
  image.onload = () => {
    const width = Math.max(1, Math.round(Number(copy.getAttribute("width")) || rect.width));
    const height = Math.max(1, Math.round(Number(copy.getAttribute("height")) || rect.height));
    const scale = 3;
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.scale(scale, scale);
      context.drawImage(image, 0, 0, width, height);
      canvas.toBlob((blob) => { if (blob) saveBlob(blob, `${id}.png`); }, "image/png");
    }
    URL.revokeObjectURL(url);
  };
  image.onerror = () => URL.revokeObjectURL(url);
  image.src = url;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportWorkbook(tables: AnalyticsTable[]) {
  const workbook = XLSX.utils.book_new();
  for (const table of tables) {
    const sheet = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows]);
    XLSX.utils.book_append_sheet(workbook, sheet, table.title.slice(0, 31));
  }
  XLSX.writeFile(workbook, "open-litreview-analytics.xlsx");
}

function exportCsv(table: AnalyticsTable) {
  const csv = [table.headers, ...table.rows].map((row) => row.map(csvValue).join(",")).join("\r\n");
  saveBlob(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), `${table.id}.csv`);
}

function csvValue(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportLatex(table: AnalyticsTable) {
  const columns = "l".repeat(table.headers.length);
  const escape = (value: string | number) => String(value).replace(/[\\{}_$%&#^~]/g, (character) => {
    const escaped: Record<string, string> = {
      "\\": "\\textbackslash{}",
      "{": "\\{",
      "}": "\\}",
      "_": "\\_",
      "$": "\\$",
      "%": "\\%",
      "&": "\\&",
      "#": "\\#",
      "^": "\\textasciicircum{}",
      "~": "\\textasciitilde{}",
    };
    return escaped[character];
  });
  const lines = [
    `\\begin{table}`,
    `\\centering`,
    `\\caption{${escape(table.title)}}`,
    `\\begin{tabular}{${columns}}`,
    `\\toprule`,
    table.headers.map(escape).join(" & ") + " \\\\",
    `\\midrule`,
    ...table.rows.map((row) => row.map(escape).join(" & ") + " \\\\"),
    `\\bottomrule`,
    `\\end{tabular}`,
    `\\end{table}`,
  ];
  saveBlob(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }), `${table.id}.tex`);
}

const exportButtonStyle = "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50";
