import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  WidthType,
} from "docx";
import * as XLSX from "xlsx";
import type { AnalyticsTable } from "../analytics/organicStats";
import type { ProtocolRecord } from "../../db/schema";
import type { VerifiedDraftEvidence } from "./draftingEvidence";

type TableShape = {
  id?: string;
  key?: string;
  title?: string;
  name?: string;
  caption?: string;
  headers?: Array<string | { key?: string; label?: string; name?: string }>;
  columns?: Array<string | { key?: string; label?: string; name?: string }>;
  rows?: unknown[];
  data?: unknown[];
  description?: string;
};

export interface NumberedAnalyticsTable {
  table: AnalyticsTable;
  number: number;
  label: string;
  id: string;
}

export function numberAnalyticsTables(tables: AnalyticsTable[]): NumberedAnalyticsTable[] {
  return tables.map((table, index) => {
    const shape = table as unknown as TableShape;
    const label = shape.title?.trim() || shape.caption?.trim() || shape.name?.trim() || `Computed table ${index + 1}`;
    return {
      table,
      number: index + 1,
      label,
      id: shape.id || shape.key || `computed-table-${index + 1}`,
    };
  });
}

export function getTableGrid(table: AnalyticsTable): { headers: string[]; rows: string[][] } {
  const shape = table as unknown as TableShape;
  const sourceRows = Array.isArray(shape.rows) ? shape.rows : Array.isArray(shape.data) ? shape.data : [];
  const headers = (shape.headers ?? shape.columns ?? []).map((header) =>
    typeof header === "string" ? header : header.label ?? header.name ?? header.key ?? "Value");
  const derivedHeaders = headers.length
    ? headers
    : sourceRows.length && isRecord(sourceRows[0])
      ? Object.keys(sourceRows[0])
      : [];
  const rows = sourceRows.map((row) => {
    if (Array.isArray(row)) return row.map(valueToText);
    if (isRecord(row)) return derivedHeaders.map((header, index) => {
      const key = (shape.headers ?? shape.columns ?? [])[index];
      const property = typeof key === "string" ? key : key?.key ?? key?.label ?? key?.name;
      return valueToText(row[property ?? header] ?? row[header]);
    });
    return [valueToText(row)];
  });
  return { headers: derivedHeaders, rows };
}

export function generateMethodologyEthicsAppendix(protocol: ProtocolRecord | null): string {
  const researchQuestions = (protocol?.researchQuestions ?? []).filter(Boolean).map((item) => `- ${item}`).join("\n")
    || "- [Research questions to be confirmed]";
  const searchStrings = (protocol?.searchStrings ?? []).filter(Boolean).map((item) => `- ${item}`).join("\n")
    || "- [Add the final search strings and databases]";
  const inclusion = (protocol?.inclusionCriteria ?? []).filter(Boolean).map((item) => `- ${item}`).join("\n")
    || "- [Add the protocol's inclusion criteria]";
  const exclusion = (protocol?.exclusionCriteria ?? []).filter(Boolean).map((item) => `- ${item}`).join("\n")
    || "- [Add the protocol's exclusion criteria]";
  const startYear = protocol?.startYear;
  const endYear = protocol?.endYear;
  const years = startYear || endYear
    ? `${startYear ?? "[start year]"}–${endYear ?? "[end year]"}`
    : "[report the searched publication-date range, if applicable]";
  return [
    "Appendix. Methodology and AI Ethics Disclosure",
    "",
    "Review scope and questions",
    protocol?.problemStatement.trim() || "[State the review objective and scope.]",
    researchQuestions,
    "",
    "Search and selection",
    `Protocol publication-date bounds: ${years}. Report the databases, platforms, complete search dates, and any limits actually used; do not infer these from the protocol.`,
    "Search strings recorded in the protocol:",
    searchStrings,
    "Inclusion criteria:",
    inclusion,
    "Exclusion criteria:",
    exclusion,
    "Describe duplicate handling, the title/abstract and full-text screening process, reviewer count, conflict resolution, and PRISMA 2020 flow counts from the computed review records. No counts are inserted here unless computed from those records.",
    "",
    "Evidence and synthesis",
    "Only human-verified or page-matched extraction cells with a verbatim PDF quotation and page number are eligible as evidence inputs. Report any deviations, missing evidence, and human review decisions. Statistical results and study counts must be traceable to the review's computed records.",
    "",
    "AI use and human oversight",
    "AI assistance disclosure: [name each tool/model and version, provider, purpose, dates, and the sections or tasks for which it was used—or state that no AI assistance was used].",
    "Any AI-generated output retained should be treated as assistance, not as a source of evidence. Researchers remain responsible for checking claims against the cited studies, verifying quotations and page numbers, reviewing citations, and approving the final manuscript. Record any AI-generated text retained and the human validation performed.",
    "Data handling: [describe whether prompts included personal, confidential, or copyrighted material and the applicable safeguards]. API credentials are configured by the user; do not include credentials in this disclosure.",
    "",
    "Reporting and publication checks",
    "Use this disclosure as a checklist aligned with relevant COPE, IEEE, and Elsevier authorship, transparency, and AI-use guidance; check the exact current requirements of the target journal or publisher before submission. Authors should disclose material AI assistance where required, must not list AI systems as authors, and retain responsibility for accuracy, originality, attribution, privacy, and publication ethics.",
    "Competing interests, funding, data availability, protocol registration, and ethics approval: [complete where applicable; state when not applicable].",
  ].join("\n");
}

export function buildMarkdownExport(
  content: string,
  tables: NumberedAnalyticsTable[],
  appendix: string,
  evidence: VerifiedDraftEvidence[],
): string {
  const tableSections = tables.map(({ table, number, label }) => {
    const { headers, rows } = getTableGrid(table);
    if (!headers.length) return `### Table ${number}. ${label}\n\n[No tabular data supplied by the computed analytics artifact.]`;
    return [
      `### Table ${number}. ${label}`,
      "",
      `| ${headers.map(escapeMarkdownCell).join(" | ")} |`,
      `| ${headers.map(() => "---").join(" | ")} |`,
      ...rows.map((row) => `| ${headers.map((_, index) => escapeMarkdownCell(row[index] ?? "")).join(" | ")} |`),
    ].join("\n");
  });
  const references = [...new Map(evidence.map(({ paper, citeKey }) => [paper.id, { paper, citeKey }])).values()]
    .map(({ paper, citeKey }) => {
      const authors = (paper.authors ?? []).join(", ") || "Author unavailable";
      const details = [authors, paper.year ? `(${paper.year})` : "", paper.title, paper.doi ? `https://doi.org/${paper.doi}` : ""]
        .filter(Boolean)
        .join(". ");
      return `- **${citeKey}.** ${details}`;
    });
  return [
    "# Review Draft",
    "",
    content,
    ...tableSections.flatMap((section) => ["", section]),
    "",
    "## References",
    "",
    ...(references.length ? references : ["No selected verified sources."]),
    "",
    "## Methodology & AI Ethics Disclosure Appendix",
    "",
    appendix,
  ].join("\n");
}

export function buildLatexExport(
  content: string,
  tables: NumberedAnalyticsTable[],
  appendix: string,
  evidence: VerifiedDraftEvidence[],
): { tex: string; bib: string } {
  const selectedPapers = [...new Map(evidence.map(({ paper }) => [paper.id, paper])).values()];
  const tableLatex = tables.map(({ table, number, label }) => {
    const { headers, rows } = getTableGrid(table);
    if (!headers.length) return `\\paragraph{Table ${number}. ${escapeLatex(label)}.} No tabular data was supplied by this computed artifact.`;
    const columnSpec = headers.map(() => "l").join("");
    const renderedRows = [
      "\\toprule",
      headers.map(escapeLatex).join(" & ") + " \\\\",
      "\\midrule",
      ...rows.map((row) => headers.map((_, index) => escapeLatex(row[index] ?? "")).join(" & ") + " \\\\"),
      "\\bottomrule",
    ].join("\n");
    return [
      "\\begin{table}[ht]",
      "\\centering",
      `\\caption{${escapeLatex(label)}}`,
      `\\label{tab:computed-${number}}`,
      `\\begin{tabular}{${columnSpec}}`,
      renderedRows,
      "\\end{tabular}",
      "\\end{table}",
    ].join("\n");
  });
  const texContent = escapeLatexText(content);
  const texAppendix = escapeLatexText(appendix);
  const tex = [
    "\\documentclass{article}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{booktabs}",
    "\\usepackage{url}",
    "\\begin{document}",
    "\\section*{Review Draft}",
    texContent,
    ...tableLatex,
    "\\appendix",
    "\\section{Methodology and AI Ethics Disclosure}",
    texAppendix,
    "\\bibliographystyle{plain}",
    "\\bibliography{references}",
    "\\end{document}",
  ].join("\n\n");
  const bib = selectedPapers.map((paper) => {
    const item = evidence.find((candidate) => candidate.paper.id === paper.id);
    const author = (paper.authors ?? []).length ? (paper.authors ?? []).map(escapeBibField).join(" and ") : "Unknown";
    return [
      `@misc{${item?.citeKey ?? "unknown"},`,
      `  author = {${author}},`,
      `  title = {${escapeBibField(paper.title)}},`,
      ...(paper.year ? [`  year = {${paper.year}},`] : []),
      ...(paper.venue ? [`  howpublished = {${escapeBibField(paper.venue)}},`] : []),
      ...(paper.doi ? [`  doi = {${escapeBibField(paper.doi)}},`] : []),
      "}",
    ].join("\n");
  }).join("\n\n");
  return { tex, bib };
}

export async function buildWordExport(
  content: string,
  tables: NumberedAnalyticsTable[],
  appendix: string,
  evidence: VerifiedDraftEvidence[],
): Promise<Blob> {
  const children: Array<Paragraph | Table> = [
    new Paragraph({ text: "Review Draft", heading: HeadingLevel.TITLE }),
    ...toParagraphs(content),
  ];
  for (const { table, number, label } of tables) {
    children.push(new Paragraph({ text: `Table ${number}. ${label}`, heading: HeadingLevel.HEADING_2 }));
    const { headers, rows } = getTableGrid(table);
    if (headers.length) {
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: headers.map((header) => new TableCell({ children: [new Paragraph(header)] })),
          }),
          ...rows.map((row) => new TableRow({
            children: headers.map((_, index) => new TableCell({
              children: [new Paragraph(row[index] ?? "")],
            })),
          })),
        ],
      }));
    } else {
      children.push(new Paragraph("[No tabular data supplied by the computed analytics artifact.]"));
    }
  }
  children.push(new Paragraph({ text: "References", heading: HeadingLevel.HEADING_1 }));
  const references = [...new Map(evidence.map(({ paper, citeKey }) => [paper.id, { paper, citeKey }])).values()];
  children.push(...(references.length
    ? references.map(({ paper, citeKey }) => new Paragraph(
        `[${citeKey}] ${(paper.authors ?? []).join(", ") || "Author unavailable"}${paper.year ? ` (${paper.year})` : ""}. ${paper.title}.${paper.doi ? ` https://doi.org/${paper.doi}` : ""}`,
      ))
    : [new Paragraph("No selected verified sources.")]));
  children.push(new Paragraph({ text: "Appendix. Methodology and AI Ethics Disclosure", heading: HeadingLevel.HEADING_1 }));
  children.push(...toParagraphs(appendix));
  return Packer.toBlob(new Document({ sections: [{ children }] }));
}

export function buildWorkbook(tables: AnalyticsTable[]): Blob {
  const workbook = XLSX.utils.book_new();
  numberAnalyticsTables(tables).forEach(({ table, number, label }) => {
    const { headers, rows } = getTableGrid(table);
    const sheet = XLSX.utils.aoa_to_sheet([
      [label],
      headers,
      ...rows,
    ]);
    const name = `Table ${number}`.slice(0, 31);
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  });
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toParagraphs(text: string): Paragraph[] {
  return text.split(/\r?\n/).map((line) => new Paragraph(line || " "));
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}

function escapeLatex(value: string): string {
  return value
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([{}#$%&_])/g, "\\$1")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\r?\n/g, " ");
}

function escapeLatexText(value: string): string {
  return value
    .split(/(\\cite(?:\[[^\]]*\])?\{[^}]*\})/g)
    .map((part) => part.startsWith("\\cite") ? part : escapeLatex(part).replace(/\r?\n/g, "\\par\n"))
    .join("");
}

function escapeBibField(value: string): string {
  return value.replace(/[{}]/g, "").replace(/\\/g, "");
}

function valueToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(valueToText).join("; ");
  return JSON.stringify(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
