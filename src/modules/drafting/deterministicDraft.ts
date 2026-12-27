import type { ProtocolRecord } from "../../db/schema";
import type { OrganicAnalyticsSnapshot } from "../analytics/organicStats";
import type { VerifiedDraftEvidence } from "./draftingEvidence";
import type { NumberedAnalyticsTable } from "./draftingExports";

export interface DeterministicDraftInput {
  protocol: ProtocolRecord | null;
  snapshot: OrganicAnalyticsSnapshot | null;
  selectedEvidence: VerifiedDraftEvidence[];
  selectedTables: NumberedAnalyticsTable[];
  selectedFigures: Array<{ id: string; title: string; number: number }>;
}

/**
 * Deterministically assembles a complete, structured PRISMA 2020 manuscript draft
 * directly from local IndexedDB records without invoking any LLM or inventing numbers.
 */
export function buildDeterministicDraft(input: DeterministicDraftInput): string {
  const { protocol, snapshot, selectedEvidence, selectedTables, selectedFigures } = input;
  const prisma = snapshot?.stats.prisma;
  const kappa = snapshot?.stats.kappa;
  const annual = snapshot?.stats.annualPublications ?? [];
  const cagr = snapshot?.stats.cagr ?? null;
  const qualityDist = snapshot?.stats.qualityDistribution ?? [];
  const exclusions = snapshot?.stats.exclusionReasons ?? [];
  const numericCols = snapshot?.stats.numericColumns ?? [];

  const yearBounds = protocol?.startYear || protocol?.endYear
    ? `${protocol.startYear ?? "start not recorded"}–${protocol.endYear ?? "end not recorded"}`
    : "not specified in protocol";

  const lines: string[] = [
    "# Systematic Literature Review Draft (Deterministic PRISMA 2020 Assembly)",
    "",
    "Note: This draft was assembled deterministically from verified local IndexedDB records with zero AI/LLM generation. Review and refine prose before submission.",
    "",
    "## Abstract",
    prisma
      ? `Background: ${protocol?.problemStatement?.trim() || "Review objective recorded in local protocol."} Methods: Following a locked PRISMA-P/PICOC protocol (${yearBounds}), records were retrieved, deduplicated, and screened by human reviewers. Results: Of ${prisma.identifiedFromDatabases} identified records (${prisma.duplicatesRemoved} duplicates removed), ${prisma.recordsScreened} were screened at title/abstract, ${prisma.reportsAssessed} full-text reports were assessed, and ${prisma.studiesIncluded} studies were included. ${selectedEvidence.length} verified evidence row(s) are cited in this draft. Conclusions: All findings remain traceable to verbatim PDF quotations and page numbers.`
      : "No computed PRISMA census is available yet. Complete Steps 01–06 to populate deterministic counts.",
    "",
    "## 1. Introduction & Review Scope",
    protocol?.problemStatement?.trim() || "[Problem statement not yet recorded in Step 01.]",
    "",
    "### PICOC Framework",
    `- Population: ${protocol?.picoc?.population?.trim() || "Not recorded"}`,
    `- Intervention: ${protocol?.picoc?.intervention?.trim() || "Not recorded"}`,
    `- Comparison: ${protocol?.picoc?.comparison?.trim() || "Not recorded"}`,
    `- Outcome: ${protocol?.picoc?.outcome?.trim() || "Not recorded"}`,
    `- Context: ${protocol?.picoc?.context?.trim() || "Not recorded"}`,
    "",
    "### Research Questions",
    ...((protocol?.researchQuestions ?? []).filter(Boolean).length
      ? (protocol?.researchQuestions ?? []).filter(Boolean).map((rq, index) => `${index + 1}. ${rq}`)
      : ["- [No research questions recorded in Step 01.]"]),
    "",
    "## 2. Methods (PRISMA 2020)",
    `Publication date bounds: ${yearBounds}. Protocol status: ${protocol?.lockedAt ? `Locked (${new Date(protocol.lockedAt).toLocaleDateString()})` : "Not yet locked"}.`,
    "",
    "### Search Strings",
    ...((protocol?.searchStrings ?? []).filter(Boolean).length
      ? (protocol?.searchStrings ?? []).filter(Boolean).map((s) => `- ${s}`)
      : ["- [No search strings recorded.]"]),
    "",
    "### Inclusion Criteria",
    ...((protocol?.inclusionCriteria ?? []).filter(Boolean).length
      ? (protocol?.inclusionCriteria ?? []).filter(Boolean).map((c) => `- ${c}`)
      : ["- [No inclusion criteria recorded.]"]),
    "",
    "### Exclusion Criteria",
    ...((protocol?.exclusionCriteria ?? []).filter(Boolean).length
      ? (protocol?.exclusionCriteria ?? []).filter(Boolean).map((c) => `- ${c}`)
      : ["- [No exclusion criteria recorded.]"]),
    "",
    "All screening and quality appraisal decisions required explicit human confirmation. Extracted claims are enforced by Evidence Lock (requiring a verbatim quotation and PDF page number).",
    "",
    "## 3. Results & Descriptive Analytics",
  ];

  if (prisma) {
    lines.push(
      `- Records identified from databases: ${prisma.identifiedFromDatabases}`,
      `- Duplicates removed: ${prisma.duplicatesRemoved}`,
      `- Records after deduplication: ${prisma.recordsAfterDeduplication ?? "Not calculable"}`,
      `- Records screened (title & abstract): ${prisma.recordsScreened}`,
      `- Records excluded at title & abstract: ${prisma.recordsExcludedAtTitleAbstract}`,
      `- Reports sought for retrieval: ${prisma.reportsSought}`,
      `- Reports not retrieved: ${prisma.reportsNotRetrieved ?? "Not recorded"}`,
      `- Reports assessed at full text: ${prisma.reportsAssessed}`,
      `- Reports excluded at full text: ${prisma.reportsExcludedAtFullText}`,
      `- Studies included in review: ${prisma.studiesIncluded}`,
      "",
    );
  } else {
    lines.push("PRISMA 2020 counts are not yet available.", "");
  }

  if (annual.length > 0) {
    const first = annual[0];
    const last = annual[annual.length - 1];
    lines.push(
      `Publication timeline spans ${first.year} to ${last.year}${cagr !== null ? ` (observed publication-count CAGR: ${cagr.toFixed(2)}%)` : ""}.`,
      "",
    );
  }

  if (exclusions.length > 0) {
    lines.push("### Recorded Exclusion Reasons");
    for (const item of exclusions) {
      lines.push(`- ${item.stage}: ${item.reason} (n = ${item.count})`);
    }
    lines.push("");
  }

  if (kappa && kappa.pairedDecisions > 0) {
    lines.push(
      `### Human–AI Screening Agreement`,
      `Across ${kappa.pairedDecisions} paired decisions, observed agreement was ${kappa.observedAgreement !== null ? `${(kappa.observedAgreement * 100).toFixed(1)}%` : "not calculable"} and Cohen's κ was ${kappa.value !== null ? kappa.value.toFixed(3) : "not calculable"}.`,
      "",
    );
  }

  if (qualityDist.length > 0) {
    lines.push(
      "### Kitchenham Quality Appraisal Summary",
      `Human-confirmed quality assessments are recorded across ${qualityDist.reduce((sum, item) => sum + item.count, 0)} included study/studies:`,
      ...qualityDist.map((item) => `- Total score ${item.score}: ${item.count} study/studies`),
      "",
    );
  }

  if (numericCols.length > 0) {
    lines.push("### Quantitative Extraction Summary");
    for (const col of numericCols) {
      lines.push(
        `- ${col.label} (n = ${col.n}): mean = ${fmt(col.mean)}, median = ${fmt(col.median)}, SD = ${fmt(col.standardDeviation)}, IQR = ${fmt(col.iqr)}, min = ${fmt(col.min)}, max = ${fmt(col.max)}.`,
      );
    }
    lines.push("");
  }

  lines.push("## 4. Evidence-Locked Findings");
  if (selectedEvidence.length > 0) {
    const grouped = new Map<string, VerifiedDraftEvidence[]>();
    for (const item of selectedEvidence) {
      const group = grouped.get(item.column) ?? [];
      group.push(item);
      grouped.set(item.column, group);
    }
    for (const [columnLabel, items] of grouped) {
      lines.push(`### ${columnLabel}`);
      for (const item of items) {
        const firstAuthor = item.paper.authors?.[0]?.trim() || "Unknown";
        const authorTag = (item.paper.authors?.length ?? 0) > 1 ? `${firstAuthor} et al.` : firstAuthor;
        const yearTag = item.paper.year ?? "n.d.";
        lines.push(
          `- ${item.extraction.claim} (${authorTag}, ${yearTag}, p. ${item.extraction.pageNumber}) \\cite{${item.citeKey}}: "${item.extraction.quote}"`,
        );
      }
      lines.push("");
    }
  } else {
    lines.push("No verified evidence rows were selected. Select one or more rows on the left and click Auto-Assemble Draft (No AI) again to include them.", "");
  }

  if (selectedTables.length > 0 || selectedFigures.length > 0) {
    lines.push("## 5. Selected Computed Tables & Figures");
    for (const t of selectedTables) {
      lines.push(`- Table ${t.number}: ${t.label}`);
    }
    for (const f of selectedFigures) {
      lines.push(`- Figure ${f.number}: ${f.title}`);
    }
    lines.push("");
  }

  lines.push("## 6. Limitations & Evidence Governance");
  if (snapshot && snapshot.unresolvedCellCount > 0) {
    lines.push(`${snapshot.unresolvedCellCount} extraction cell(s) are pending human verification or missing a matching PDF quote/page and were excluded from synthesis.`);
  } else {
    lines.push("All configured extraction cells for included studies are verified under Evidence Lock.");
  }
  lines.push(
    "This deterministic assembly uses local IndexedDB data only and does not replace researcher interpretation, peer review, or target-journal formatting.",
    "",
  );

  return lines.join("\n");
}

function fmt(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "—" : Number(value.toFixed(3)).toString();
}
