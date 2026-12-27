import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import * as XLSX from "xlsx";
import type { AnalyticsTable, OrganicAnalyticsSnapshot } from "../analytics/organicStats";
import type { ProtocolRecord } from "../../db/schema";
import type { VerifiedDraftEvidence } from "./draftingEvidence";
import { renderAnnualTrendPng, renderPrismaFlowPng } from "./docxFigures";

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

export interface WordExportContext {
  protocol?: ProtocolRecord | null;
  snapshot?: OrganicAnalyticsSnapshot | null;
  title?: string;
}

const DOC_FONT = "Calibri";
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const RULE_DARK = { style: BorderStyle.SINGLE, size: 8, color: "1E293B" };
const RULE_LIGHT = { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" };

function buildBooktabsTable(headers: string[], rows: string[][]): Table {
  const isNumericCol = (colIndex: number) => {
    if (!rows.length) return false;
    const sample = rows.map((row) => (row[colIndex] ?? "").trim()).filter(Boolean);
    if (!sample.length) return false;
    return sample.every((val) => /^-?[\d,]+(?:\.\d+)?%?$/.test(val));
  };
  const numericFlags = headers.map((_, idx) => isNumericCol(idx));

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: headers.map((header, colIdx) => (
          new TableCell({
            borders: { top: RULE_DARK, bottom: RULE_DARK, left: NO_BORDER, right: NO_BORDER },
            shading: { fill: "F1F5F9" },
            margins: { top: 80, bottom: 80, left: 70, right: 70 },
            children: [
              new Paragraph({
                alignment: numericFlags[colIdx] ? AlignmentType.RIGHT : AlignmentType.LEFT,
                children: [new TextRun({ text: header, font: DOC_FONT, bold: true, size: 20, color: "0F172A" })],
              }),
            ],
          })
        )),
      }),
      ...rows.map((row, rowIdx) => {
        const isLast = rowIdx === rows.length - 1;
        return new TableRow({
          cantSplit: true,
          children: headers.map((_, colIdx) => (
            new TableCell({
              borders: {
                top: NO_BORDER,
                bottom: isLast ? RULE_DARK : RULE_LIGHT,
                left: NO_BORDER,
                right: NO_BORDER,
              },
              margins: { top: 65, bottom: 65, left: 70, right: 70 },
              children: [
                new Paragraph({
                  alignment: numericFlags[colIdx] ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  children: [new TextRun({ text: row[colIdx] ?? "", font: DOC_FONT, size: 20, color: "1E293B" })],
                }),
              ],
            })
          )),
        });
      }),
    ],
  });
}

function tableCaption(number: number, label: string): Paragraph {
  return new Paragraph({
    keepNext: true,
    spacing: { before: 220, after: 80 },
    children: [
      new TextRun({ text: `Table ${number}. `, font: DOC_FONT, bold: true, size: 20, color: "0F172A" }),
      new TextRun({ text: label, font: DOC_FONT, size: 20, color: "334155" }),
    ],
  });
}

function figureCaption(number: number, label: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 60, after: 200 },
    children: [
      new TextRun({ text: `Figure ${number}. ${label}`, font: DOC_FONT, italics: true, size: 20, color: "334155" }),
    ],
  });
}

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    keepNext: true,
    spacing: { before: 260, after: 100 },
    children: [new TextRun({ text, font: DOC_FONT, bold: true, size: 26, color: "0F172A" })],
  });
}

function formatAuthorShort(authors: string[] | undefined): string {
  const list = authors ?? [];
  if (!list.length) return "Unknown";
  const first = list[0].trim();
  return list.length > 1 ? `${first} et al.` : first;
}

export async function buildWordExport(
  content: string,
  tables: NumberedAnalyticsTable[],
  appendix: string,
  evidence: VerifiedDraftEvidence[],
  context: WordExportContext = {},
): Promise<Blob> {
  const { protocol = null, snapshot = null } = context;
  const manuscriptTitle = context.title?.trim() || "Systematic Literature Review Manuscript";
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [new TextRun({ text: manuscriptTitle, font: DOC_FONT, bold: true, size: 34, color: "0F172A" })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: `Prepared with OpenLitReview  ·  ${new Date().toLocaleDateString()}  ·  PRISMA 2020 Compliant`,
          font: DOC_FONT,
          italics: true,
          size: 20,
          color: "475569",
        }),
      ],
    }),
  ];

  // Body content from editor (converted cleanly to paragraphs)
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      children.push(new Paragraph({ spacing: { after: 60 } }));
      continue;
    }
    if (trimmed.startsWith("### ")) {
      children.push(new Paragraph({
        heading: HeadingLevel.HEADING_3,
        keepNext: true,
        spacing: { before: 160, after: 60 },
        children: [new TextRun({ text: trimmed.slice(4), font: DOC_FONT, bold: true, size: 22, color: "0F172A" })],
      }));
    } else if (trimmed.startsWith("## ")) {
      children.push(sectionHeading(trimmed.slice(3)));
    } else if (trimmed.startsWith("# ")) {
      children.push(sectionHeading(trimmed.slice(2)));
    } else {
      children.push(new Paragraph({
        spacing: { after: 90, line: 276 },
        children: [new TextRun({ text: line, font: DOC_FONT, size: 22, color: "1E293B" })],
      }));
    }
  }

  let tableCounter = 0;

  // Table 1: PICOC Protocol Specification (when protocol is provided)
  if (protocol) {
    tableCounter += 1;
    children.push(tableCaption(tableCounter, "PICOC Protocol Specification."));
    children.push(buildBooktabsTable(
      ["PICOC Element", "Specification"],
      [
        ["Population", protocol.picoc?.population || "Not recorded"],
        ["Intervention", protocol.picoc?.intervention || "Not recorded"],
        ["Comparison", protocol.picoc?.comparison || "Not recorded"],
        ["Outcome", protocol.picoc?.outcome || "Not recorded"],
        ["Context", protocol.picoc?.context || "Not recorded"],
        ["Date Range", `${protocol.startYear ?? "—"}–${protocol.endYear ?? "—"}`],
      ],
    ));
  }

  // Table 2: PRISMA 2020 Study Selection Census (when snapshot is provided)
  if (snapshot) {
    const p = snapshot.stats.prisma;
    tableCounter += 1;
    children.push(tableCaption(tableCounter, "PRISMA 2020 Study Selection Census."));
    children.push(buildBooktabsTable(
      ["Selection Stage", "Count (n)"],
      [
        ["Records identified from databases", String(p.identifiedFromDatabases)],
        ["Duplicates removed", String(p.duplicatesRemoved)],
        ["Records after deduplication", p.recordsAfterDeduplication === null ? "N/A" : String(p.recordsAfterDeduplication)],
        ["Records screened (Stage A · title & abstract)", String(p.recordsScreened)],
        ["Records excluded at Stage A", String(p.recordsExcludedAtTitleAbstract)],
        ["Reports sought for retrieval", String(p.reportsSought)],
        ["Reports not retrieved", p.reportsNotRetrieved === null ? "Not recorded" : String(p.reportsNotRetrieved)],
        ["Reports assessed (Stage B · full text)", String(p.reportsAssessed)],
        ["Reports excluded at Stage B", String(p.reportsExcludedAtFullText)],
        ["Studies included in review", String(p.studiesIncluded)],
      ],
    ));
  }

  // Selected computed analytics tables (Booktabs style)
  for (const { table, label } of tables) {
    const { headers, rows } = getTableGrid(table);
    tableCounter += 1;
    children.push(tableCaption(tableCounter, `${label}.`));
    if (headers.length) {
      children.push(buildBooktabsTable(headers, rows));
    } else {
      children.push(new Paragraph({
        spacing: { after: 100 },
        children: [new TextRun({ text: "[No tabular data supplied by the computed analytics artifact.]", font: DOC_FONT, size: 20, italics: true, color: "64748B" })],
      }));
    }
  }

  // Embedded High-DPI Figures (PNG via offscreen SVG/Canvas at 2x resolution)
  if (snapshot) {
    const [prismaPng, annualPng] = await Promise.all([
      renderPrismaFlowPng(snapshot),
      renderAnnualTrendPng(snapshot),
    ]);
    if (prismaPng) {
      children.push(new Paragraph({
        alignment: AlignmentType.CENTER,
        keepNext: true,
        spacing: { before: 240, after: 40 },
        children: [
          new ImageRun({
            data: prismaPng.data,
            transformation: { width: prismaPng.width, height: prismaPng.height },
            type: "png",
          }),
        ],
      }));
      children.push(figureCaption(1, "PRISMA 2020 study identification, screening, and inclusion flow diagram."));
    }
    if (annualPng) {
      children.push(new Paragraph({
        alignment: AlignmentType.CENTER,
        keepNext: true,
        spacing: { before: 200, after: 40 },
        children: [
          new ImageRun({
            data: annualPng.data,
            transformation: { width: annualPng.width, height: annualPng.height },
            type: "png",
          }),
        ],
      }));
      children.push(figureCaption(2, "Annual distribution of included studies."));
    }
  }

  // Appendix: Threats to Validity & AI-Use Ethics Disclosure
  children.push(sectionHeading("Appendix. Threats to Validity & AI-Use Ethics Disclosure"));
  for (const line of appendix.split(/\r?\n/)) {
    children.push(new Paragraph({
      spacing: { after: 75, line: 276 },
      children: [new TextRun({ text: line || " ", font: DOC_FONT, size: 22, color: "1E293B" })],
    }));
  }

  // Alphabetically sorted References section with full DOIs
  children.push(sectionHeading("References"));
  const references = [...new Map(evidence.map(({ paper, citeKey }) => [paper.id, { paper, citeKey }])).values()]
    .sort((a, b) => {
      const nameA = (a.paper.authors?.[0] ?? a.paper.title).toLowerCase();
      const nameB = (b.paper.authors?.[0] ?? b.paper.title).toLowerCase();
      return nameA.localeCompare(nameB) || (a.paper.year ?? 0) - (b.paper.year ?? 0);
    });

  if (references.length) {
    for (const { paper } of references) {
      const doiClean = paper.doi?.trim()
        ? (paper.doi.trim().startsWith("http") ? paper.doi.trim() : `https://doi.org/${paper.doi.trim()}`)
        : "";
      const refText = `${formatAuthorShort(paper.authors)}${paper.year ? ` (${paper.year})` : " (n.d.)"}. ${paper.title}.${paper.venue ? ` ${paper.venue}.` : ""}${doiClean ? ` ${doiClean}` : ""}`;
      children.push(new Paragraph({
        indent: { left: 360, hanging: 360 },
        spacing: { after: 80, line: 268 },
        children: [new TextRun({ text: refText, font: DOC_FONT, size: 20, color: "1E293B" })],
      }));
    }
  } else {
    children.push(new Paragraph({
      children: [new TextRun({ text: "No selected verified sources.", font: DOC_FONT, size: 20, italics: true, color: "64748B" })],
    }));
  }

  return Packer.toBlob(new Document({
    styles: {
      default: {
        document: {
          run: { font: DOC_FONT, size: 22, color: "1E293B" },
          paragraph: { spacing: { line: 276 } },
        },
      },
    },
    sections: [{
      properties: {
        page: {
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        },
      },
      headers: {
        default: new Header({
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [new TextRun({ text: manuscriptTitle.slice(0, 72), font: DOC_FONT, size: 18, italics: true, color: "64748B" })],
            }),
          ],
        }),
      },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({ text: "Page ", font: DOC_FONT, size: 18, color: "64748B" }),
                new TextRun({ children: [PageNumber.CURRENT], font: DOC_FONT, size: 18, color: "64748B" }),
                new TextRun({ text: " of ", font: DOC_FONT, size: 18, color: "64748B" }),
                new TextRun({ children: [PageNumber.TOTAL_PAGES], font: DOC_FONT, size: 18, color: "64748B" }),
              ],
            }),
          ],
        }),
      },
      children,
    }],
  }));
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
