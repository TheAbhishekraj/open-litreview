import type { ExtractionRecord } from "../../db/schema";

export interface EvidencePage {
  page: number;
  text: string;
}

export interface EvidenceTextMatch {
  start: number;
  end: number;
}

export function verifyEvidenceQuote(
  quote: string,
  pageNumber: number | null,
  pages: EvidencePage[],
): boolean {
  if (!quote.trim() || pageNumber === null || !Number.isInteger(pageNumber)) return false;
  const page = pages.find((item) => item.page === pageNumber);
  return Boolean(page && findEvidenceQuoteSpan(page.text, quote));
}

export function findEvidenceQuoteSpan(text: string, quote: string): EvidenceTextMatch | null {
  const normalizedText = normalizeWithOffsets(text);
  const normalizedQuote = normalizeWithOffsets(quote).value;
  if (!normalizedQuote) return null;
  const position = normalizedText.value.indexOf(normalizedQuote);
  if (position < 0) return null;
  return {
    start: normalizedText.starts[position],
    end: normalizedText.ends[position + normalizedQuote.length - 1],
  };
}

export function isEvidenceSynthesisEligible(record: ExtractionRecord, pages: EvidencePage[]): boolean {
  if (!record.quote.trim() || record.pageNumber === null) return false;
  const pageExists = pages.some((page) => page.page === record.pageNumber);
  return pageExists && (Boolean(record.humanVerifiedAt) || verifyEvidenceQuote(record.quote, record.pageNumber, pages));
}

function normalizeWithOffsets(value: string): {
  value: string;
  starts: number[];
  ends: number[];
} {
  let normalized = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (let index = 0; index < value.length;) {
    const point = value.codePointAt(index);
    if (point === undefined) break;
    const character = String.fromCodePoint(point);
    const nextIndex = index + character.length;
    if (character === "\u00ad") {
      index = nextIndex;
      continue;
    }
    for (const unit of character.normalize("NFKC").toLowerCase()) {
      if (/[\p{P}\s]/u.test(unit)) continue;
      normalized += unit;
      starts.push(index);
      ends.push(nextIndex);
    }
    index = nextIndex;
  }
  return { value: normalized, starts, ends };
}
