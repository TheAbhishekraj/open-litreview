import type { IntakeCandidate } from "./types";

export function parseBibTeX(text: string): IntakeCandidate[] {
  const candidates: IntakeCandidate[] = [];
  const entryStart = /@([a-z]+)\s*([{(])/gi;
  let match: RegExpExecArray | null;

  while ((match = entryStart.exec(text)) !== null) {
    const type = match[1].toLowerCase();
    if (type === "comment" || type === "preamble" || type === "string") continue;
    const opening = match[2];
    const closing = opening === "{" ? "}" : ")";
    const bodyStart = entryStart.lastIndex;
    const closingIndex = findBibEntryEnd(text, bodyStart, opening, closing);
    if (closingIndex < 0) break;

    const body = text.slice(bodyStart, closingIndex);
    const commaIndex = body.indexOf(",");
    if (commaIndex < 0) {
      entryStart.lastIndex = closingIndex + 1;
      continue;
    }
    const key = body.slice(0, commaIndex).trim();
    const fields = parseBibFields(body.slice(commaIndex + 1));
    const candidate = createCandidate({
      title: cleanBibValue(fields.title),
      authors: parseBibAuthors(fields.author ?? fields.editor),
      year: parseYear(fields.year),
      doi: cleanBibValue(fields.doi),
      abstract: cleanBibValue(fields.abstract),
      venue: cleanBibValue(fields.journal ?? fields.booktitle ?? fields.publisher),
      sourceDb: "BibTeX import",
      bibtexKey: key || null,
    });
    if (candidate) candidates.push(candidate);
    entryStart.lastIndex = closingIndex + 1;
  }
  return candidates;
}

export function parseRis(text: string): IntakeCandidate[] {
  const candidates: IntakeCandidate[] = [];
  let record: Map<string, string[]> | null = null;
  let lastTag: string | null = null;

  const finishRecord = () => {
    if (!record) return;
    const get = (...tags: string[]) => tags.flatMap((tag) => record?.get(tag) ?? []).join(" ");
    const title = get("TI", "T1", "CT");
    const candidate = createCandidate({
      title,
      authors: [...(record.get("AU") ?? []), ...(record.get("A1") ?? [])],
      year: parseYear(get("PY", "Y1", "DA")),
      doi: get("DO") || null,
      abstract: get("AB", "N2"),
      venue: get("JO", "JF", "T2"),
      sourceDb: "RIS import",
      bibtexKey: get("ID") || null,
    });
    if (candidate) candidates.push(candidate);
    record = null;
    lastTag = null;
  };

  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const tagMatch = line.match(/^([A-Z0-9]{2})\s{0,2}-\s?(.*)$/);
    if (!tagMatch) {
      if (lastTag && record && line.trim()) {
        const values = record.get(lastTag);
        if (values?.length) values[values.length - 1] += ` ${line.trim()}`;
      }
      continue;
    }
    const [, tag, value] = tagMatch;
    if (tag === "TY") record = new Map();
    if (!record) continue;
    if (tag === "ER") {
      finishRecord();
      continue;
    }
    const values = record.get(tag) ?? [];
    values.push(value.trim());
    record.set(tag, values);
    lastTag = tag;
  }
  finishRecord();
  return candidates;
}

export function parseCsv(text: string, filename: string): IntakeCandidate[] {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizeHeader);
  const sourceDb = detectCsvSource(filename, headers);
  const indexOf = (...names: string[]) => headers.findIndex((header) => names.includes(header));
  const titleIndex = indexOf("title", "document title", "article title", "ti");
  if (titleIndex < 0) throw new Error("This CSV does not contain a recognized title column.");

  const authorIndex = indexOf("authors", "author full names", "author(s)", "author names", "au");
  const yearIndex = indexOf("year", "publication year", "cover date", "py", "published");
  const doiIndex = indexOf("doi", "digital object identifier");
  const abstractIndex = indexOf("abstract", "description", "ab");
  const venueIndex = indexOf("journal", "journal name", "source title", "publication title", "booktitle", "conference");

  return rows.slice(1).flatMap((row) => {
    const candidate = createCandidate({
      title: row[titleIndex] ?? "",
      authors: parseCsvAuthors(row[authorIndex] ?? ""),
      year: parseYear(row[yearIndex] ?? ""),
      doi: row[doiIndex] || null,
      abstract: row[abstractIndex] ?? "",
      venue: venueIndex >= 0 ? row[venueIndex] ?? "" : "",
      sourceDb,
      bibtexKey: null,
    });
    return candidate ? [candidate] : [];
  });
}

function createCandidate(input: {
  title: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  abstract: string;
  venue?: string;
  sourceDb: string;
  bibtexKey: string | null;
}): IntakeCandidate | null {
  const title = input.title.replace(/\s+/g, " ").trim();
  if (!title) return null;
  return {
    ...input,
    title,
    authors: input.authors.map((author) => author.trim()).filter(Boolean),
    abstract: input.abstract.replace(/\s+/g, " ").trim(),
    ...(input.venue?.trim() ? { venue: input.venue.replace(/\s+/g, " ").trim() } : {}),
  };
}

function findBibEntryEnd(text: string, start: number, opening: string, closing: string): number {
  let depth = 1;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (character === opening) depth += 1;
    if (character === closing) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function parseBibFields(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let index = 0;
  while (index < text.length) {
    while (index < text.length && /[\s,]/.test(text[index])) index += 1;
    const fieldStart = index;
    while (index < text.length && /[a-z0-9_-]/i.test(text[index])) index += 1;
    const fieldName = text.slice(fieldStart, index).toLowerCase();
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (!fieldName || text[index] !== "=") {
      index += 1;
      continue;
    }
    index += 1;
    while (index < text.length && /\s/.test(text[index])) index += 1;
    const start = index;
    if (text[index] === "{") {
      let depth = 0;
      let escaped = false;
      do {
        const character = text[index];
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === "{") depth += 1;
        else if (character === "}") depth -= 1;
        index += 1;
      } while (index < text.length && depth > 0);
      fields[fieldName] = text.slice(start + 1, Math.max(start + 1, index - 1));
    } else if (text[index] === '"') {
      index += 1;
      let escaped = false;
      while (index < text.length) {
        const character = text[index++];
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') break;
      }
      fields[fieldName] = text.slice(start + 1, index - 1);
    } else {
      while (index < text.length && text[index] !== ",") index += 1;
      fields[fieldName] = text.slice(start, index).trim();
    }
  }
  return fields;
}

function cleanBibValue(value: string | undefined): string {
  return (value ?? "")
    .replace(/\\[a-zA-Z]+\s*/g, "")
    .replace(/[{}]/g, "")
    .replace(/\\([%&_#$])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function parseBibAuthors(value: string | undefined): string[] {
  return (value ?? "").split(/\s+and\s+/i).map(cleanBibValue).filter(Boolean);
}

function parseCsvRows(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const firstLine = input.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = countUnquoted(firstLine, ";") > countUnquoted(firstLine, ",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && character === delimiter) {
      row.push(field);
      field = "";
    } else if (!quoted && character === "\n") {
      row.push(field.replace(/\r$/, ""));
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  row.push(field.replace(/\r$/, ""));
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

function countUnquoted(value: string, target: string): number {
  let quoted = false;
  let count = 0;
  for (const character of value) {
    if (character === '"') quoted = !quoted;
    else if (!quoted && character === target) count += 1;
  }
  return count;
}

function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[_\s]+/g, " ");
}

function detectCsvSource(filename: string, headers: string[]): string {
  const label = `${filename} ${headers.join(" ")}`.toLowerCase();
  if (label.includes("scopus")) return "Scopus CSV";
  if (label.includes("web of science") || label.includes("wos")) return "Web of Science CSV";
  if (label.includes("ieee")) return "IEEE Xplore CSV";
  if (label.includes("zotero")) return "Zotero CSV";
  return "CSV import";
}

function parseCsvAuthors(value: string): string[] {
  return value.split(/\s*;\s*|\s+\band\b\s+/i).map((author) => author.trim()).filter(Boolean);
}

function parseYear(value: unknown): number | null {
  const match = String(value ?? "").match(/\b(19\d{2}|20\d{2}|2100)\b/);
  return match ? Number(match[0]) : null;
}
