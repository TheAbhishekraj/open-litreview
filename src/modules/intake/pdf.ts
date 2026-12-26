import * as pdfjs from "pdfjs-dist";
import type { IntakeCandidate } from "./types";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export async function isPdfFile(file: File): Promise<boolean> {
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return true;
  const header = await file.slice(0, 1024).arrayBuffer();
  return new TextDecoder().decode(header).includes("%PDF-");
}

export async function extractPdfRecord(file: File): Promise<IntakeCandidate> {
  const data = await file.arrayBuffer();
  const header = new TextDecoder().decode(data.slice(0, 1024));
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf") && !header.includes("%PDF-")) {
    throw new Error(`${file.name} is not a PDF file.`);
  }

  const task = pdfjs.getDocument({ data });
  try {
    const document = await task.promise;
    const pages: Array<{ page: number; text: string }> = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => "str" in item && typeof item.str === "string" ? item.str : "")
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      pages.push({ page: pageNumber, text });
    }

    const firstPage = pages[0]?.text ?? "";
    const metadata = await document.getMetadata();
    const metadataTitle = isRecord(metadata.info) && typeof metadata.info.Title === "string"
      ? metadata.info.Title.trim()
      : "";
    const doi = firstPage.match(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i)?.[0]?.replace(/[.,;:)\]]+$/, "") ?? null;
    const title = metadataTitle || inferTitleFromFirstPage(firstPage) || file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ");
    if (!pages.some((page) => page.text)) {
      throw new Error(`${file.name} has no selectable text. Scanned PDFs need OCR before import.`);
    }
    return {
      title,
      authors: [],
      year: null,
      doi,
      abstract: "",
      sourceDb: "PDF upload",
      pdfFilename: file.name,
      pages,
    };
  } finally {
    await task.destroy();
  }
}

function inferTitleFromFirstPage(text: string): string {
  const textWithoutIdentifiers = text
    .replace(/https?:\/\/(?:dx\.)?doi\.org\/\S+/gi, " ")
    .replace(/\bdoi\s*:\s*10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi, " ")
    .replace(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi, " ");
  const lines = textWithoutIdentifiers
    .split(/(?<=[.!?])\s+|\s{2,}/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 12 && line.length <= 300);
  return lines.find((line) => !/^(abstract|introduction|keywords?)\b/i.test(line)) ?? "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
