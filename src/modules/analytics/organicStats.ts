import {
  db,
  type ExtractionColumnRecord,
  type ExtractionRecord,
  type IntakeLogRecord,
  type PaperRecord,
  type ProtocolRecord,
  type QualityScoreRecord,
  type ScreeningLogRecord,
} from "../../db/schema";
import { verifyEvidenceQuote } from "../extraction/evidence";
import { loadIncludedPapers, latestHumanDecisions } from "../screening/screeningStorage";

export interface AnalyticsTable {
  id: string;
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface NumericColumnStats {
  columnKey: string;
  label: string;
  n: number;
  mean: number | null;
  median: number | null;
  standardDeviation: number | null;
  iqr: number | null;
  min: number | null;
  max: number | null;
}

export interface OrganicAnalyticsStats {
  annualPublications: Array<{
    year: number;
    count: number;
    cumulative: number;
    yearOverYearChange: number | null;
    yearOverYearPercent: number | null;
  }>;
  cagr: number | null;
  historicalTimeline: Array<{ decade: number; era: string; count: number }>;
  historicalDecades: number[];
  sourceYield: Array<{
    source: string;
    identified: number;
    uniqueAdded: number;
    duplicatesRemoved: number;
    included: number;
    includedRetrievedPrecisionPercent: number | null;
  }>;
  topVenues: Array<{ venue: string; count: number }>;
  exclusionReasons: Array<{ stage: string; reason: string; count: number }>;
  qualityHeatmap: Array<{ paperId: string; title: string; criterionId: string; criterion: string; score: number }>;
  qualityDistribution: Array<{ score: number; count: number }>;
  gapAxes: Array<{ paperId: string; x: string; y: string }>;
  gapFrequency: Array<{ gap: string; count: number; citations: string[] }>;
  numericColumns: NumericColumnStats[];
  network: {
    nodes: Array<{ term: string; weight: number }>;
    edges: Array<{ source: string; target: string; weight: number }>;
  };
  kappa: {
    pairedDecisions: number;
    observedAgreement: number | null;
    expectedAgreement: number | null;
    value: number | null;
  };
  prisma: {
    identifiedFromDatabases: number;
    duplicatesRemoved: number;
    recordsAfterDeduplication: number | null;
    recordsScreened: number;
    recordsExcludedAtTitleAbstract: number;
    reportsSought: number;
    reportsNotRetrieved: number | null;
    reportsAssessed: number;
    reportsExcludedAtFullText: number;
    studiesIncluded: number;
  };
}

export interface OrganicAnalyticsSnapshot {
  projectId: string;
  protocol: ProtocolRecord | null;
  papers: PaperRecord[];
  includedPapers: PaperRecord[];
  screeningLogs: ScreeningLogRecord[];
  intakeLogs: IntakeLogRecord[];
  extractionColumns: ExtractionColumnRecord[];
  verifiedExtractions: ExtractionRecord[];
  qualityScores: QualityScoreRecord[];
  prismaChecklist: Record<string, boolean>;
  unresolvedCellCount: number;
  unresolvedCellWarning: string | null;
  stats: OrganicAnalyticsStats;
}

const stopWords = new Set([
  "the", "and", "for", "with", "from", "that", "this", "using", "are", "was", "but", "not",
  "you", "all", "can", "had", "her", "one", "our", "out", "has", "his", "how", "its", "may",
  "new", "now", "old", "see", "two", "way", "who", "did", "get", "let", "put", "say", "she",
  "too", "use", "onto", "upon", "then", "them", "some", "only", "just", "like", "make", "many",
  "much", "well", "about", "after", "also", "among", "because", "been", "being", "between",
  "both", "could", "does", "each", "have", "into", "more", "most", "other", "over", "same",
  "should", "such", "than", "their", "there", "these", "they", "those", "through", "under",
  "very", "were", "what", "when", "where", "which", "while", "within", "would", "study",
  "paper", "result", "results", "research", "approach", "method", "methods", "used", "based",
]);

export async function loadOrganicAnalytics(
  projectId: string,
  protocol: ProtocolRecord | null,
): Promise<OrganicAnalyticsSnapshot> {
  const [project, papers, includedPapers, screeningLogs, intakeLogs, extractionColumns, allExtractions, qualityScores] =
    await Promise.all([
      db.projects.get(projectId),
      db.papers.where("projectId").equals(projectId).toArray(),
      loadIncludedPapers(projectId),
      db.screeningLogs.where("projectId").equals(projectId).toArray(),
      db.intakeLogs.where("projectId").equals(projectId).toArray(),
      db.extractionColumns.where("projectId").equals(projectId).toArray(),
      db.extractions.where("projectId").equals(projectId).toArray(),
      db.qualityScores.where("projectId").equals(projectId).toArray(),
    ]);
  papers.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  includedPapers.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  extractionColumns.sort((a, b) => a.position - b.position || a.key.localeCompare(b.key));

  const paperById = new Map(papers.map((paper) => [paper.id, paper] as const));
  const includedIds = new Set(includedPapers.map((paper) => paper.id));
  const isShowcaseReference = project?.isShowcaseReference === true;
  const eligibleExtractions = allExtractions.filter((record) => {
    const paper = paperById.get(record.paperId);
    if (!paper || !includedIds.has(record.paperId) || !record.humanVerifiedAt) return false;
    if (isShowcaseReference && (!paper.pages || paper.pages.length === 0)) {
      return Boolean(record.quote.trim() && Number.isInteger(record.pageNumber) && (record.pageNumber as number) > 0);
    }
    return verifyEvidenceQuote(record.quote, record.pageNumber, paper.pages ?? []);
  }).sort((a, b) =>
    a.paperId.localeCompare(b.paperId)
    || (a.columnKey ?? "").localeCompare(b.columnKey ?? "")
    || a.id.localeCompare(b.id),
  );

  const configuredKeys = new Set(extractionColumns.map((column) => column.key));
  const eligibleByCell = new Set(eligibleExtractions
    .filter((record) => record.columnKey && configuredKeys.has(record.columnKey))
    .map((record) => `${record.paperId}|${record.columnKey}`));
  const expectedCells = includedPapers.length * extractionColumns.length;
  const unresolvedCellCount = Math.max(0, expectedCells - eligibleByCell.size);
  const unresolvedCellWarning = unresolvedCellCount
    ? `${unresolvedCellCount} extraction cell${unresolvedCellCount === 1 ? " is" : "s are"} pending human verification or missing a valid matching quotation/page; excluded from analytics.`
    : null;

  const base = {
    projectId,
    protocol,
    papers,
    includedPapers,
    screeningLogs: [...screeningLogs].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    intakeLogs: [...intakeLogs].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    extractionColumns,
    verifiedExtractions: eligibleExtractions,
    qualityScores: [...qualityScores].sort((a, b) => a.paperId.localeCompare(b.paperId) || a.assessedAt.localeCompare(b.assessedAt)),
    prismaChecklist: { ...(project?.prismaChecklist ?? {}) },
    unresolvedCellCount,
    unresolvedCellWarning,
  };
  return { ...base, stats: computeOrganicStats(base) };
}

export async function savePrismaChecklistItem(
  projectId: string,
  itemNumber: number,
  complete: boolean,
): Promise<Record<string, boolean>> {
  if (!prismaChecklist.some(([number]) => number === itemNumber)) {
    throw new Error("Choose one of the 27 PRISMA checklist items.");
  }
  return db.transaction("rw", db.projects, async () => {
    const project = await db.projects.get(projectId);
    if (!project) throw new Error("The review project no longer exists.");
    const nextState = { ...(project.prismaChecklist ?? {}), [String(itemNumber)]: complete };
    await db.projects.update(projectId, { prismaChecklist: nextState, updatedAt: new Date().toISOString() });
    return nextState;
  });
}

export function computeOrganicStats(
  snapshot: Pick<OrganicAnalyticsSnapshot, "protocol" | "papers" | "includedPapers" | "screeningLogs" | "intakeLogs" | "extractionColumns" | "verifiedExtractions" | "qualityScores">,
): OrganicAnalyticsStats {
  const includedIds = new Set(snapshot.includedPapers.map((paper) => paper.id));
  const annualCounts = new Map<number, number>();
  for (const paper of snapshot.includedPapers) {
    if (Number.isInteger(paper.year)) annualCounts.set(paper.year as number, (annualCounts.get(paper.year as number) ?? 0) + 1);
  }
  let runningTotal = 0;
  const observedYears = [...annualCounts.keys()].sort((a, b) => a - b);
  const annualPublications: OrganicAnalyticsStats["annualPublications"] = [];
  if (observedYears.length) {
    for (let year = observedYears[0]; year <= observedYears[observedYears.length - 1]; year += 1) {
      const count = annualCounts.get(year) ?? 0;
      const previousCount = year === observedYears[0] ? null : (annualCounts.get(year - 1) ?? 0);
      runningTotal += count;
      annualPublications.push({
        year,
        count,
        cumulative: runningTotal,
        yearOverYearChange: previousCount === null ? null : count - previousCount,
        yearOverYearPercent: previousCount ? ((count - previousCount) / previousCount) * 100 : null,
      });
    }
  }
  const firstYear = annualPublications[0];
  const lastYear = annualPublications[annualPublications.length - 1];
  const cagr = firstYear && lastYear && lastYear.year > firstYear.year && firstYear.count > 0
    ? (Math.pow(lastYear.count / firstYear.count, 1 / (lastYear.year - firstYear.year)) - 1) * 100
    : null;

  const historicalColumn = snapshot.extractionColumns.find((column) =>
    /historical|era|paradigm/i.test(`${column.key} ${column.label}`),
  );
  const lockedStartYear = snapshot.protocol?.lockedAt && Number.isInteger(snapshot.protocol.startYear)
    ? snapshot.protocol.startYear as number
    : null;
  const lockedEndYear = snapshot.protocol?.lockedAt && Number.isInteger(snapshot.protocol.endYear)
    ? snapshot.protocol.endYear as number
    : null;
  const hasLockedYearBounds = lockedStartYear !== null
    && lockedEndYear !== null
    && lockedStartYear <= lockedEndYear;
  const paperById = new Map(snapshot.includedPapers.map((paper) => [paper.id, paper] as const));
  const eras = new Map<string, number>();
  if (historicalColumn) {
    for (const record of snapshot.verifiedExtractions) {
      if (record.columnKey !== historicalColumn.key) continue;
      const paper = paperById.get(record.paperId);
      if (!paper || !Number.isInteger(paper.year)) continue;
      if (
        hasLockedYearBounds
        && ((paper.year as number) < (lockedStartYear as number) || (paper.year as number) > (lockedEndYear as number))
      ) continue;
      const era = cleanLabel(record.claim);
      if (!era) continue;
      const decade = Math.floor((paper.year as number) / 10) * 10;
      const key = `${decade}|${era}`;
      eras.set(key, (eras.get(key) ?? 0) + 1);
    }
  }
  const historicalTimeline = [...eras.entries()]
    .map(([key, count]) => {
      const [decadeText, ...label] = key.split("|");
      return { decade: Number(decadeText), era: label.join("|"), count };
    })
    .sort((a, b) => a.decade - b.decade || a.era.localeCompare(b.era));
  const observedDecades = historicalTimeline.map((item) => item.decade);
  const historicalDecades: number[] = [];
  if (hasLockedYearBounds) {
    const firstDecade = Math.floor((lockedStartYear as number) / 10) * 10;
    const lastDecade = Math.floor((lockedEndYear as number) / 10) * 10;
    for (let decade = firstDecade; decade <= lastDecade; decade += 10) historicalDecades.push(decade);
  } else if (observedDecades.length) {
    const firstDecade = Math.min(...observedDecades);
    const lastDecade = Math.max(...observedDecades);
    for (let decade = firstDecade; decade <= lastDecade; decade += 10) historicalDecades.push(decade);
  }

  const yieldBySource = new Map<string, { identified: number; uniqueAdded: number; duplicatesRemoved: number }>();
  for (const log of snapshot.intakeLogs) {
    const source = cleanLabel(log.sourceDb) || "Unspecified source";
    const totals = yieldBySource.get(source) ?? { identified: 0, uniqueAdded: 0, duplicatesRemoved: 0 };
    totals.identified += finiteNonnegative(log.recordsIdentified);
    totals.uniqueAdded += finiteNonnegative(log.uniqueAdded);
    totals.duplicatesRemoved += finiteNonnegative(log.duplicatesRemoved);
    yieldBySource.set(source, totals);
  }
  const includedBySource = new Map<string, number>();
  for (const paper of snapshot.includedPapers) {
    for (const source of paperSourceLabels(paper)) {
      includedBySource.set(source, (includedBySource.get(source) ?? 0) + 1);
    }
  }
  const sourceYield = [...yieldBySource.entries()]
    .map(([source, counts]) => {
      const included = includedBySource.get(source) ?? 0;
      return {
        source,
        ...counts,
        included,
        includedRetrievedPrecisionPercent: counts.identified > 0
          ? (included / counts.identified) * 100
          : null,
      };
    });
  for (const [source, included] of includedBySource) {
    if (yieldBySource.has(source)) continue;
    sourceYield.push({
      source,
      identified: 0,
      uniqueAdded: 0,
      duplicatesRemoved: 0,
      included,
      includedRetrievedPrecisionPercent: null,
    });
  }
  sourceYield.sort((a, b) => a.source.localeCompare(b.source));

  const venueCounts = new Map<string, number>();
  for (const paper of snapshot.includedPapers) {
    const venue = venueLabel(paper);
    venueCounts.set(venue, (venueCounts.get(venue) ?? 0) + 1);
  }
  const topVenues = [...venueCounts.entries()]
    .map(([venue, count]) => ({ venue, count }))
    .sort((a, b) => b.count - a.count || a.venue.localeCompare(b.venue))
    .slice(0, 12);

  const decisions = latestHumanDecisions(snapshot.screeningLogs);
  const decisionLogs = [...decisions.values()];
  const exclusions = new Map<string, number>();
  for (const log of decisionLogs) {
    if (log.decision !== "exclude") continue;
    const reason = cleanLabel(log.exclusionReason ?? log.reason) || "Reason not recorded";
    const stage = isFullTextUnavailable(log) ? "not-retrieved" : log.stage;
    const key = `${stage}|${reason}`;
    exclusions.set(key, (exclusions.get(key) ?? 0) + 1);
  }
  const exclusionReasons = [...exclusions.entries()]
    .map(([key, count]) => {
      const [stage, ...reason] = key.split("|");
      return { stage, reason: reason.join("|"), count };
    })
    .sort((a, b) => a.stage.localeCompare(b.stage) || b.count - a.count || a.reason.localeCompare(b.reason));

  const humanQualityScores = latestHumanQualityScores(
    snapshot.qualityScores.filter((score) => Boolean(score.humanConfirmedAt) && includedIds.has(score.paperId)),
  );
  const qualityHeatmap: OrganicAnalyticsStats["qualityHeatmap"] = [];
  const scoreTotals = new Map<number, number>();
  for (const assessment of humanQualityScores) {
    const paper = paperById.get(assessment.paperId);
    for (const criterion of assessment.criteria ?? []) {
      if (criterion.score === null || !Number.isFinite(criterion.score)) continue;
      qualityHeatmap.push({
        paperId: assessment.paperId,
        title: paper?.title ?? assessment.paperId,
        criterionId: criterion.criterionId ?? criterion.question,
        criterion: criterion.question,
        score: criterion.score,
      });
    }
    const total = (assessment.criteria ?? []).reduce(
      (sum, criterion) => sum + (criterion.score !== null && Number.isFinite(criterion.score) ? criterion.score : 0),
      0,
    );
    scoreTotals.set(total, (scoreTotals.get(total) ?? 0) + 1);
  }
  qualityHeatmap.sort((a, b) => a.title.localeCompare(b.title) || a.criterion.localeCompare(b.criterion));
  const qualityDistribution = [...scoreTotals.entries()]
    .map(([score, count]) => ({ score, count }))
    .sort((a, b) => a.score - b.score);

  const gapColumn = snapshot.extractionColumns.find((column) => /gap/i.test(`${column.key} ${column.label}`));
  const fallbackX = snapshot.extractionColumns.find((column) => column.key !== gapColumn?.key);
  const xColumn = gapColumn ?? snapshot.extractionColumns[0];
  const yColumn = fallbackX ?? xColumn;
  const valueByPaperAndColumn = new Map(snapshot.verifiedExtractions.map((record) => [
    `${record.paperId}|${record.columnKey ?? ""}`,
    cleanLabel(record.claim),
  ] as const));
  const gapAxes = xColumn && yColumn
    ? snapshot.includedPapers.flatMap((paper) => {
      const x = valueByPaperAndColumn.get(`${paper.id}|${xColumn.key}`);
      const y = valueByPaperAndColumn.get(`${paper.id}|${yColumn.key}`);
      return x && y ? [{ paperId: paper.id, x, y }] : [];
    })
    : [];
  const gapFrequencyMap = new Map<string, { count: number; citations: Set<string> }>();
  if (gapColumn) {
    for (const record of snapshot.verifiedExtractions) {
      if (record.columnKey !== gapColumn.key) continue;
      const gap = cleanLabel(record.claim);
      if (!gap) continue;
      const existing = gapFrequencyMap.get(gap) ?? { count: 0, citations: new Set<string>() };
      existing.count += 1;
      const paper = paperById.get(record.paperId);
      if (paper) existing.citations.add(citation(paper));
      gapFrequencyMap.set(gap, existing);
    }
  }
  const gapFrequency = [...gapFrequencyMap.entries()]
    .map(([gap, data]) => ({ gap, count: data.count, citations: [...data.citations].sort() }))
    .sort((a, b) => b.count - a.count || a.gap.localeCompare(b.gap));

  const proseColumnPattern = /problem[-_\s]?statement|limitation|research[-_\s]?gap|methodology|baseline|historical|era|paradigm/i;
  const quantitativeColumnPattern = /metric|result|score|sample|size|count|rate|accuracy|bleu|f1|perplexity|year|span|period|numeric|percent|latency|cost|param/i;
  const numericColumns = snapshot.extractionColumns
    .filter((column) => {
      const signature = `${column.key} ${column.label}`;
      if (proseColumnPattern.test(signature) && !quantitativeColumnPattern.test(signature)) {
        return false;
      }
      return quantitativeColumnPattern.test(signature) || /^custom-/i.test(column.key);
    })
    .map((column) => {
    const values = snapshot.verifiedExtractions
      .filter((record) => record.columnKey === column.key)
      .flatMap((record) => numbersFromClaim(record.claim))
      .sort((a, b) => a - b);
    return {
      columnKey: column.key,
      label: column.label,
      n: values.length,
      mean: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      median: quantile(values, 0.5),
      standardDeviation: values.length > 1
        ? Math.sqrt(values.reduce((sum, value) => sum + (value - (values.reduce((s, v) => s + v, 0) / values.length)) ** 2, 0) / (values.length - 1))
        : values.length === 1 ? 0 : null,
      iqr: values.length ? (quantile(values, 0.75) as number) - (quantile(values, 0.25) as number) : null,
      min: values.length ? values[0] : null,
      max: values.length ? values[values.length - 1] : null,
    };
  }).filter((column) => column.n > 0);

  const network = buildTermNetwork(snapshot.verifiedExtractions);
  const kappa = computeKappa(decisionLogs);
  const intakeIdentified = snapshot.intakeLogs.reduce((sum, log) => sum + finiteNonnegative(log.recordsIdentified), 0);
  const duplicatesRemoved = snapshot.intakeLogs.reduce((sum, log) => sum + finiteNonnegative(log.duplicatesRemoved), 0);
  const titleDecisions = [...decisions.values()].filter((log) => log.stage === "title-abstract");
  const includedTitleIds = new Set(titleDecisions.filter((log) => log.decision === "include").map((log) => log.paperId));
  const fullTextDecisions = [...decisions.values()].filter((log) =>
    log.stage === "full-text" && includedTitleIds.has(log.paperId),
  );
  const screened = titleDecisions.length;
  const reportsSought = includedTitleIds.size;
  const explicitlyNotRetrieved = fullTextDecisions.filter(isFullTextUnavailable).length;
  const reportsNotRetrieved = fullTextDecisions.length ? explicitlyNotRetrieved : null;
  const prisma = {
    identifiedFromDatabases: intakeIdentified,
    duplicatesRemoved,
    recordsAfterDeduplication: intakeIdentified >= duplicatesRemoved ? intakeIdentified - duplicatesRemoved : null,
    recordsScreened: screened,
    recordsExcludedAtTitleAbstract: titleDecisions.filter((log) => log.decision === "exclude").length,
    reportsSought,
    reportsNotRetrieved,
    reportsAssessed: fullTextDecisions.length - (reportsNotRetrieved ?? 0),
    reportsExcludedAtFullText: fullTextDecisions.filter((log) =>
      log.decision === "exclude" && !isFullTextUnavailable(log),
    ).length,
    studiesIncluded: snapshot.includedPapers.length,
  };

  return {
    annualPublications,
    cagr,
    historicalTimeline,
    historicalDecades,
    sourceYield,
    topVenues,
    exclusionReasons,
    qualityHeatmap,
    qualityDistribution,
    gapAxes,
    gapFrequency,
    numericColumns,
    network,
    kappa,
    prisma,
  };
}

export function buildStandardTables(snapshot: OrganicAnalyticsSnapshot): AnalyticsTable[] {
  const searchSources = new Map<string, {
    identified: number;
    unique: number;
    duplicates: number;
    runs: number;
    included?: number;
    precision?: number | null;
  }>();
  for (const log of snapshot.intakeLogs) {
    const key = cleanLabel(log.sourceDb) || "Unspecified source";
    const tally = searchSources.get(key) ?? { identified: 0, unique: 0, duplicates: 0, runs: 0 };
    tally.identified += finiteNonnegative(log.recordsIdentified);
    tally.unique += finiteNonnegative(log.uniqueAdded);
    tally.duplicates += finiteNonnegative(log.duplicatesRemoved);
    tally.runs += 1;
    searchSources.set(key, tally);
  }
  for (const source of snapshot.stats.sourceYield) {
    const tally = searchSources.get(source.source) ?? { identified: 0, unique: 0, duplicates: 0, runs: 0 };
    tally.included = source.included;
    tally.precision = source.includedRetrievedPrecisionPercent;
    searchSources.set(source.source, tally);
  }
  const lockedProtocol = snapshot.protocol?.lockedAt ? snapshot.protocol : null;
  const recordedStrategies = lockedProtocol?.searchStrings
    .map((strategy) => strategy.trim())
    .filter(Boolean)
    .join("\n");
  const protocolStrategy = lockedProtocol
    ? recordedStrategies || "Not recorded"
    : "Not recorded in a locked protocol";
  const protocolYearRange = lockedProtocol
    ? formatProtocolYearRange(lockedProtocol.startYear, lockedProtocol.endYear)
    : "Not recorded in a locked protocol";
  const searchTable: AnalyticsTable = {
    id: "search-yield",
    title: "Search and yield",
    headers: ["Source database / protocol field", "Recorded search strategy / protocol year range", "Search runs", "Records identified / retrieved", "Unique added", "Duplicates removed", "Included papers", "Precision (included / retrieved)"],
    rows: [...searchSources.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([source, item]) => [
        source,
        "",
        item.runs,
        item.identified,
        item.unique,
        item.duplicates,
        item.included ?? 0,
        item.precision === null || item.precision === undefined ? "Not calculable" : `${formatTableNumber(item.precision)}%`,
      ]),
  };
  searchTable.rows.unshift(
    ["Locked protocol search strategy", protocolStrategy, "", "", "", "", "", ""],
    ["Locked protocol year range", protocolYearRange, "", "", "", "", "", ""],
  );

  const papersById = new Map(snapshot.papers.map((paper) => [paper.id, paper] as const));
  const evidencePapers = [...new Map(snapshot.verifiedExtractions
    .map((record) => papersById.get(record.paperId))
    .filter((paper): paper is PaperRecord => Boolean(paper))
    .map((paper) => [paper.id, paper] as const)).values()];
  const bibtexKeys = buildBibtexCitationKeys(evidencePapers);
  const evidenceTable: AnalyticsTable = {
    id: "comparative-evidence",
    title: "Comparative evidence — Supervisor Defense Inspector",
    headers: ["Citation", "BibTeX key", "Title", "Year", "Venue", "Source database", "Extraction field", "Claim", "Verified quotation", "PDF page", "DOI"],
    rows: snapshot.verifiedExtractions.map((record) => {
      const paper = papersById.get(record.paperId);
      const column = snapshot.extractionColumns.find((item) => item.key === record.columnKey);
      return [
        paper ? citation(paper) : record.paperId,
        paper ? bibtexKeys.get(paper.id) ?? "" : "",
        paper?.title ?? "",
        paper?.year ?? "",
        paper ? venueLabel(paper) : "Unknown venue",
        paper ? paperSourceLabels(paper).join("; ") : "",
        column?.label ?? record.columnKey ?? "",
        record.claim,
        record.quote,
        record.pageNumber ?? "",
        paper?.doi ?? "",
      ];
    }),
  };

  const qualityRows: Array<Array<string | number>> = [];
  const includedIds = new Set(snapshot.includedPapers.map((paper) => paper.id));
  for (const score of latestHumanQualityScores(
    snapshot.qualityScores.filter((record) => Boolean(record.humanConfirmedAt) && includedIds.has(record.paperId)),
  )) {
    const paper = papersById.get(score.paperId);
    for (const criterion of score.criteria ?? []) {
      qualityRows.push([
        paper ? citation(paper) : score.paperId,
        paper?.title ?? "",
        criterion.question,
        criterion.score ?? "",
        criterion.note,
        score.assessedAt,
      ]);
    }
  }
  const qualityTable: AnalyticsTable = {
    id: "quality-appraisal",
    title: "Kitchenham quality appraisal",
    headers: ["Citation", "Title", "Criterion", "Human score", "Researcher note", "Assessed at"],
    rows: qualityRows,
  };

  const gapTable: AnalyticsTable = {
    id: "research-gaps",
    title: "Research-gap frequency",
    headers: ["Verified gap claim", "Frequency", "Citations"],
    rows: snapshot.stats.gapFrequency.map((item) => [item.gap, item.count, item.citations.join("; ")]),
  };
  const checklist = prismaChecklist.map(([number, item]) => {
    const state = snapshot.prismaChecklist[String(number)];
    return [number, item, state === true ? "Complete" : state === false ? "Incomplete" : "Not recorded"];
  });
  const latestDecisions = [...latestHumanDecisions(snapshot.screeningLogs).values()];
  checklist.push(
    ["Ethics", "Ethics approval / consent information", "Not recorded in project data"],
    ["AI disclosure", "AI tools, model versions, purposes, and dates", "Not recorded in project data"],
    ["Privacy audit", "Sensitive prompt data and applicable safeguards", "Not recorded in project data"],
    ["Funding / interests", "Funding, funder role, and competing interests", "Not recorded in project data"],
    ["Author accountability", "Human responsibility for AI-assisted content", "Not recorded in project data"],
    ["Kappa", "Cohen's κ (human–AI paired screening decisions)", snapshot.stats.kappa.value ?? "Not calculable"],
    ["Agreement", "Observed agreement", snapshot.stats.kappa.observedAgreement ?? "Not calculable"],
    ["Paired decisions", "Human-confirmed decisions with AI comparator", snapshot.stats.kappa.pairedDecisions],
    ["Human decisions", "Latest human-confirmed screening decisions", latestDecisions.length],
    ["Overrides", "Human overrides of AI screening suggestions", latestDecisions.filter((log) => log.humanOverride === true).length],
    ["Unresolved cells", "Extraction cells excluded pending verification", snapshot.unresolvedCellCount],
  );
  const checklistTable: AnalyticsTable = {
    id: "prisma-checklist-ethics-kappa",
    title: "PRISMA 2020 checklist, ethics, and agreement",
    headers: ["Item", "Checklist / reporting field", "Status / observed value"],
    rows: checklist,
  };
  return [searchTable, evidenceTable, qualityTable, gapTable, checklistTable];
}

export const prismaChecklist: Array<[number, string]> = [
  [1, "Title identifies the report as a systematic review."],
  [2, "Structured abstract: objectives, eligibility, sources, methods, results, limitations, interpretation, funding, registration."],
  [3, "Rationale described in the context of existing knowledge."],
  [4, "Objectives or review questions stated explicitly."],
  [5, "Eligibility criteria and synthesis groupings specified."],
  [6, "Information sources, platforms, and last-searched dates reported."],
  [7, "Full search strategies for all sources provided."],
  [8, "Selection process and number of reviewers described."],
  [9, "Data-collection process and reviewers described."],
  [10, "Outcomes and other data items defined; assumptions stated."],
  [11, "Risk-of-bias / quality assessment methods and reviewers described."],
  [12, "Effect measures for each outcome specified."],
  [13, "Synthesis eligibility, data preparation, display, synthesis methods, heterogeneity, and sensitivity analyses described."],
  [14, "Methods used to assess reporting bias described."],
  [15, "Certainty / confidence assessment methods described."],
  [16, "Search and selection results shown, ideally with a flow diagram; excluded full-text studies and reasons cited."],
  [17, "Characteristics of included studies cited and presented."],
  [18, "Risk-of-bias / quality assessments for included studies presented."],
  [19, "Results for individual studies presented."],
  [20, "Synthesis results and contributing study characteristics presented."],
  [21, "Reporting-bias assessments presented."],
  [22, "Certainty / confidence assessments for outcomes presented."],
  [23, "Interpretation, evidence-base limitations, review-process limitations, and implications discussed."],
  [24, "Registration, protocol access, and amendments reported."],
  [25, "Support and funder role reported."],
  [26, "Competing interests declared."],
  [27, "Availability of data, code, and other materials stated."],
];

function formatTableNumber(value: number): string {
  return Number(value.toFixed(2)).toString();
}

function formatProtocolYearRange(startYear: number | null, endYear: number | null): string {
  if (startYear !== null && endYear !== null) return `${startYear}–${endYear}`;
  if (startYear !== null) return `From ${startYear}`;
  if (endYear !== null) return `Through ${endYear}`;
  return "Not recorded";
}

function isFullTextUnavailable(log: ScreeningLogRecord): boolean {
  if (log.stage !== "full-text" || log.decision !== "exclude") return false;
  const reason = cleanLabel(log.exclusionReason ?? log.reason).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
  return reason === "full text unavailable";
}

function latestHumanQualityScores(scores: QualityScoreRecord[]): QualityScoreRecord[] {
  const latestByPaper = new Map<string, QualityScoreRecord>();
  for (const score of [...scores].sort((a, b) =>
    a.assessedAt.localeCompare(b.assessedAt) || a.id.localeCompare(b.id),
  )) {
    latestByPaper.set(score.paperId, score);
  }
  return [...latestByPaper.values()].sort((a, b) => a.paperId.localeCompare(b.paperId));
}

export function computeKappa(logs: ScreeningLogRecord[]): OrganicAnalyticsStats["kappa"] {
  const latest = latestHumanDecisions(logs);
  const paired = [...latest.values()].filter((log) => log.aiDecision !== undefined && log.aiDecision !== null);
  if (!paired.length) return { pairedDecisions: 0, observedAgreement: null, expectedAgreement: null, value: null };
  const humanCounts = new Map<string, number>();
  const aiCounts = new Map<string, number>();
  let agreements = 0;
  for (const log of paired) {
    const human = log.decision;
    const ai = log.aiDecision === "borderline" ? "maybe" : log.aiDecision;
    if (!ai) continue;
    humanCounts.set(human, (humanCounts.get(human) ?? 0) + 1);
    aiCounts.set(ai, (aiCounts.get(ai) ?? 0) + 1);
    if (human === ai) agreements += 1;
  }
  const n = paired.length;
  const observedAgreement = agreements / n;
  const categories = new Set([...humanCounts.keys(), ...aiCounts.keys()]);
  const expectedAgreement = [...categories].reduce(
    (sum, category) => sum + ((humanCounts.get(category) ?? 0) / n) * ((aiCounts.get(category) ?? 0) / n),
    0,
  );
  const value = 1 - expectedAgreement === 0 ? null : (observedAgreement - expectedAgreement) / (1 - expectedAgreement);
  return { pairedDecisions: n, observedAgreement, expectedAgreement, value };
}

function buildTermNetwork(extractions: ExtractionRecord[]): OrganicAnalyticsStats["network"] {
  const documents = new Map<string, Map<string, number>>();
  for (const record of extractions) {
    const terms = tokenize(record.claim);
    if (!terms.length) continue;
    const counts = documents.get(record.paperId) ?? new Map<string, number>();
    for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
    documents.set(record.paperId, counts);
  }
  const documentFrequency = new Map<string, number>();
  const termFrequency = new Map<string, number>();
  for (const counts of documents.values()) {
    for (const [term, count] of counts) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
      termFrequency.set(term, (termFrequency.get(term) ?? 0) + count);
    }
  }
  const documentCount = documents.size;
  const weights = new Map<string, number>();
  for (const [term, frequency] of termFrequency) {
    const idf = Math.log((1 + documentCount) / (1 + (documentFrequency.get(term) ?? 0))) + 1;
    weights.set(term, frequency * idf);
  }
  const nodes = [...weights.entries()]
    .map(([term, weight]) => ({ term, weight }))
    .sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term))
    .slice(0, 28);
  const selectedTerms = new Set(nodes.map((node) => node.term));
  const edgeCounts = new Map<string, number>();
  for (const counts of documents.values()) {
    const present = [...counts.keys()].filter((term) => selectedTerms.has(term)).sort();
    for (let i = 0; i < present.length; i += 1) {
      for (let j = i + 1; j < present.length; j += 1) {
        const key = `${present[i]}|${present[j]}`;
        edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
      }
    }
  }
  const edges = [...edgeCounts.entries()]
    .map(([key, weight]) => {
      const [source, target] = key.split("|");
      return { source, target, weight };
    })
    .sort((a, b) => b.weight - a.weight || a.source.localeCompare(b.source) || a.target.localeCompare(b.target))
    .slice(0, 70);
  return { nodes, edges };
}

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
    .filter((term) => !stopWords.has(term) && !/^\d{4}$/.test(term));
}

function numbersFromClaim(text: string): number[] {
  const matches = text.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  return matches
    .map((item) => item.replace(/,/g, ""))
    .filter((cleaned) => !/^(?:19|20)\d{2}$/.test(cleaned))
    .map(Number)
    .filter((value) => Number.isFinite(value));
}

function quantile(sorted: number[], probability: number): number | null {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function citation(paper: PaperRecord): string {
  const firstAuthor = paper.authors?.[0]?.trim();
  const author = firstAuthor ? `${firstAuthor}${paper.authors.length > 1 ? " et al." : ""}` : "Author not recorded";
  return `${author}${paper.year ? ` (${paper.year})` : " (year not recorded)"}`;
}

function buildBibtexCitationKeys(papers: PaperRecord[]): Map<string, string> {
  const keys = new Map<string, string>();
  const used = new Set<string>();
  for (const paper of [...papers].sort((left, right) => left.id.localeCompare(right.id))) {
    const lastName = paper.authors?.[0]?.split(/[\s,]+/).filter(Boolean).pop() ?? "paper";
    const fallback = `${lastName}${paper.year ?? "nd"}${paper.id.replace(/[^A-Za-z0-9]/g, "").slice(-6) || "source"}`;
    const base = (paper.bibtexKey?.trim() || fallback).replace(/[^A-Za-z0-9:_-]/g, "") || "paper";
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

function cleanLabel(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function venueLabel(paper: PaperRecord): string {
  return cleanLabel(paper.venue) || "Unknown venue";
}

function paperSourceLabels(paper: PaperRecord): string[] {
  const candidates = paper.sourceDbs ?? [paper.sourceDb];
  const sources = [...new Set(candidates.map((source) => cleanLabel(source)).filter(Boolean))];
  return sources.length ? sources : ["Unspecified source"];
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
