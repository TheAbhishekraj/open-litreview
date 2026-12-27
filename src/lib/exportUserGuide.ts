import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

const FONT = "Calibri";
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const RULE_DARK = { style: BorderStyle.SINGLE, size: 8, color: "1E293B" };
const RULE_LIGHT = { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" };

const workflowRows: Array<[string, string, string, string]> = [
  ["01 Protocol", "Define PICOC, research questions, search strings, and inclusion/exclusion rules; lock before intake.", "Manual entry or optional BYOK AI draft", "Locked PRISMA-P protocol"],
  ["02 Paper intake", "Search OpenAlex & Crossref or import citation exports; auto-deduplicate records.", "CSV (Scopus/WoS/IEEE/Zotero), BibTeX (.bib), RIS (.ris)", "Deduplicated local library & intake logs"],
  ["03 Screening", "Stage A title & abstract screening with standardized PRISMA exclusion reasons.", "Abstract metadata + advisory AI pre-screen", "Human-confirmed Stage A decisions & audit log"],
  ["04 Full-text", "Stage B eligibility review with bulk PDF drag-and-drop DOI/title auto-matching.", "Bulk local PDFs (any filename) or optional Google Drive Picker", "Extracted per-page text & Stage B decisions"],
  ["05 Extraction", "Capture structured claims paired with verbatim PDF quotes and exact page numbers.", "Local extracted PDF page text", "Evidence-locked extraction matrix"],
  ["06 Quality appraisal", "Score included studies on a 5–7 item Kitchenham rubric (0 / 0.5 / 1).", "Human segmented pill scores + optional AI notes", "Human-confirmed quality scores"],
  ["07 Analytics", "Deterministic PRISMA 2020 flow, YoY growth, source yield, heatmap, gap map, TF-IDF network, κ.", "Verified IndexedDB records only", "SVG, PNG, CSV, XLSX, LaTeX exports"],
  ["08 Drafting", "Auto-assemble a PRISMA 2020 draft (no AI needed) or draft sections via BYOK AI with live citation checks.", "Selected verified evidence rows & computed tables", "Word (.docx), Markdown, LaTeX + BibTeX, XLSX"],
];

function heading(text: string) {
  return new Paragraph({
    children: [new TextRun({ text, font: FONT, bold: true, size: 26, color: "0F172A" })],
    heading: HeadingLevel.HEADING_1,
    keepNext: true,
    spacing: { before: 280, after: 100 },
  });
}

function body(text: string, boldPrefix?: string) {
  const children: TextRun[] = [];
  if (boldPrefix) {
    children.push(new TextRun({ text: boldPrefix, font: FONT, bold: true, size: 22, color: "0F172A" }));
  }
  children.push(new TextRun({ text, font: FONT, size: 22, color: "1E293B" }));
  return new Paragraph({
    children,
    spacing: { after: 110, line: 276 },
  });
}

function bullet(text: string, boldPrefix?: string) {
  const children: TextRun[] = [];
  if (boldPrefix) {
    children.push(new TextRun({ text: boldPrefix, font: FONT, bold: true, size: 22, color: "0F172A" }));
  }
  children.push(new TextRun({ text, font: FONT, size: 22, color: "1E293B" }));
  return new Paragraph({
    children,
    bullet: { level: 0 },
    spacing: { after: 70, line: 268 },
  });
}

export async function generateUserGuideDocx(): Promise<Blob> {
  const workflowTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: ["Stage", "Purpose", "Accepted Inputs", "Output"].map((label) => (
          new TableCell({
            borders: { top: RULE_DARK, bottom: RULE_DARK, left: NO_BORDER, right: NO_BORDER },
            shading: { fill: "F1F5F9" },
            margins: { top: 80, bottom: 80, left: 80, right: 80 },
            children: [new Paragraph({ children: [new TextRun({ text: label, font: FONT, bold: true, size: 20, color: "0F172A" })] })],
          })
        )),
      }),
      ...workflowRows.map((row, rowIndex) => {
        const isLast = rowIndex === workflowRows.length - 1;
        return new TableRow({
          cantSplit: true,
          children: row.map((cell, colIndex) => (
            new TableCell({
              borders: {
                top: NO_BORDER,
                bottom: isLast ? RULE_DARK : RULE_LIGHT,
                left: NO_BORDER,
                right: NO_BORDER,
              },
              margins: { top: 70, bottom: 70, left: 80, right: 80 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children: [new TextRun({ text: cell, font: FONT, bold: colIndex === 0, size: 20, color: "1E293B" })],
                }),
              ],
            })
          )),
        });
      }),
    ],
  });

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: 22, color: "1E293B" },
          paragraph: { spacing: { line: 276 } },
        },
      },
    },
    sections: [
      {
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
                children: [new TextRun({ text: "OpenLitReview v1.4 — User Manual", font: FONT, size: 18, italics: true, color: "64748B" })],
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
                  new TextRun({ text: "Page ", font: FONT, size: 18, color: "64748B" }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: "64748B" }),
                  new TextRun({ text: " of ", font: FONT, size: 18, color: "64748B" }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 18, color: "64748B" }),
                ],
              }),
            ],
          }),
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: "OpenLitReview — Official User Manual", font: FONT, bold: true, size: 34, color: "0F172A" })],
            spacing: { after: 80 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: "Version 1.4  ·  Created by Abhishek Raj  ·  Open Source (MIT License)", font: FONT, italics: true, size: 20, color: "475569" }),
            ],
            spacing: { after: 200 },
          }),
          body("Live web app: https://theabhishekraj.github.io/open-litreview/"),
          body("Source repository: https://github.com/TheAbhishekraj/open-litreview"),

          heading("1. Core Research Guarantees"),
          bullet("All projects, protocols, PDF page text, screening logs, extractions, and quality scores stay inside your browser IndexedDB. Nothing is uploaded to an OpenLitReview server.", "Private by Design: "),
          bullet("Every extracted claim requires a verbatim PDF quotation and page number verified deterministically against the extracted page text. Unmatched cells are blocked from analytics and drafting to prevent AI hallucinations.", "Evidence Lock: "),
          bullet("PRISMA 2020 counts, Cohen's kappa (κ), YoY growth, source yield, quality heatmaps, TF-IDF co-occurrence networks, and quantitative statistics are computed strictly from verified local records.", "Deterministic Analytics: "),
          bullet("AI is strictly advisory. Every screening decision, evidence verification, and Kitchenham quality score requires explicit researcher confirmation.", "Human-in-the-Loop: "),

          heading("2. The 8-Step Systematic Review Workflow"),
          new Paragraph({
            keepNext: true,
            spacing: { before: 80, after: 80 },
            children: [
              new TextRun({ text: "Table 1. ", font: FONT, bold: true, size: 20, color: "0F172A" }),
              new TextRun({ text: "OpenLitReview eight-stage PRISMA 2020 workflow overview.", font: FONT, size: 20, color: "334155" }),
            ],
          }),
          workflowTable,

          heading("3. Zero-Cost BYOK AI & Local Ollama Setup"),
          body("AI assistance is completely optional. You can run the entire review—including Step 08's Auto-Assemble Draft (No AI) button—with zero API keys."),
          bullet("Free-tier API key pasted into Settings. Stored only in browser localStorage.", "Google Gemini: "),
          bullet("Enter your compatible API base URL (default: https://api.groq.com/openai/v1) and API key.", "Groq / OpenAI-compatible: "),
          bullet("Run Ollama locally at http://localhost:11434 with CORS enabled for your browser origin.", "Ollama (Local): "),

          heading("4. Optional Google Drive Cloud Sync & PDF Picker"),
          body("Google Drive sync uses browser-only Google Identity Services with minimal scope https://www.googleapis.com/auth/drive.file. Access tokens are stored in memory only and never persisted to localStorage or IndexedDB."),
          bullet("Open Google Cloud Console and enable Google Drive API and Google Picker API.", "Step 1: "),
          bullet("Create an OAuth 2.0 Web Client ID with Authorized JavaScript origins: https://theabhishekraj.github.io and http://localhost:5173.", "Step 2: "),
          bullet("(Optional) Create an API Key restricted to Google Picker API for the native Picker modal.", "Step 3: "),
          bullet("Open Settings → Cloud Sync in OpenLitReview, paste your Client ID (and optional API Key), and click Sign in with Google.", "Step 4: "),

          heading("5. Copyright-Safe Showcase JSON Sharing"),
          body("Use Data → Showcase JSON to export a real SLR project while stripping raw full PDF page text (paper.pages). Metadata, DOIs, PRISMA counts, screening logs, verified short verbatim quotes with page numbers, and quality scores are preserved so anyone can inspect your review via Data → Load SLR Reference (.json) without overwriting their own workspace."),

          heading("6. Citation & Zenodo DOI Archiving"),
          body("OpenLitReview includes a machine-readable CITATION.cff file in the repository root. Use the 1-click Cite button in the top bar or sidebar to copy BibTeX or APA citations:"),
          body("Raj, A. (2026). OpenLitReview (Version 1.0.0) [Computer software]. https://github.com/TheAbhishekraj/open-litreview"),
          body("To mint a permanent DOI, connect your GitHub fork or release to Zenodo and publish a tagged release; Zenodo automatically reads CITATION.cff metadata."),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function downloadUserGuideDocx(): Promise<void> {
  const blob = await generateUserGuideDocx();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "OpenLitReview-User-Manual.docx";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
