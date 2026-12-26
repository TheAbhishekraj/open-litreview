import type { ProtocolRecord } from "../../db/schema";
import { normalizeDoi, titleSimilarity } from "./normalization";
import type { AcademicSearchResults, IntakeCandidate } from "./types";

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  authorships?: Array<{ author?: { display_name?: string } }>;
  best_oa_location?: { pdf_url?: string | null } | null;
  primary_location?: { pdf_url?: string | null; source?: { display_name?: string | null } | null } | null;
  locations?: Array<{ pdf_url?: string | null; source?: { display_name?: string | null } | null }>;
  is_retracted?: boolean;
}

interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string; name?: string }>;
  published?: { "date-parts"?: number[][] };
  "published-print"?: { "date-parts"?: number[][] };
  "published-online"?: { "date-parts"?: number[][] };
  abstract?: string;
  link?: Array<{ URL?: string; "content-type"?: string }>;
  "container-title"?: string[];
  "update-to"?: Array<{ type?: string }>;
  relation?: Record<string, unknown>;
}

const OPENALEX_API = "https://api.openalex.org";
const CROSSREF_API = "https://api.crossref.org";
const MAX_RESULTS = 25;

export function buildProtocolSearchTerms(protocol: ProtocolRecord): string {
  const concepts = [
    protocol.picoc.population,
    protocol.picoc.intervention,
    protocol.picoc.comparison,
    protocol.picoc.outcome,
    protocol.picoc.context,
  ].map((item) => item.trim()).filter(Boolean);
  return concepts.length ? concepts.join(" ") : protocol.problemStatement.trim();
}

export async function searchAcademicSources(
  query: string,
  protocol: ProtocolRecord,
): Promise<AcademicSearchResults> {
  const [openAlexResult, crossrefResult] = await Promise.allSettled([
    searchOpenAlex(query, protocol.startYear, protocol.endYear),
    searchCrossref(query, protocol.startYear, protocol.endYear),
  ]);
  return {
    openAlex: openAlexResult.status === "fulfilled" ? openAlexResult.value : [],
    crossref: crossrefResult.status === "fulfilled" ? crossrefResult.value : [],
    openAlexError: openAlexResult.status === "rejected" ? toErrorMessage(openAlexResult.reason) : null,
    crossrefError: crossrefResult.status === "rejected" ? toErrorMessage(crossrefResult.reason) : null,
  };
}

async function searchOpenAlex(query: string, startYear: number | null, endYear: number | null): Promise<IntakeCandidate[]> {
  const url = new URL(`${OPENALEX_API}/works`);
  url.searchParams.set("search", query);
  url.searchParams.set("per-page", String(MAX_RESULTS));
  url.searchParams.set("select", "id,doi,title,publication_year,abstract_inverted_index,authorships,best_oa_location,primary_location,locations,is_retracted");
  const filters = createOpenAlexYearFilters(startYear, endYear);
  if (filters.length) url.searchParams.set("filter", filters.join(","));

  const payload = await fetchJson(url);
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new Error("OpenAlex returned an unexpected search response.");
  }
  return payload.results.filter(isRecord).map((work) => fromOpenAlex(work as OpenAlexWork));
}

async function searchCrossref(query: string, startYear: number | null, endYear: number | null): Promise<IntakeCandidate[]> {
  const url = new URL(`${CROSSREF_API}/works`);
  url.searchParams.set("query.bibliographic", query);
  url.searchParams.set("rows", String(MAX_RESULTS));
  url.searchParams.set("select", "DOI,title,author,published,published-print,published-online,abstract,link,container-title,update-to,relation");
  const filters: string[] = [];
  if (startYear !== null) filters.push(`from-pub-date:${startYear}`);
  if (endYear !== null) filters.push(`until-pub-date:${endYear}`);
  if (filters.length) url.searchParams.set("filter", filters.join(","));

  const payload = await fetchJson(url);
  if (!isRecord(payload) || !isRecord(payload.message) || !Array.isArray(payload.message.items)) {
    throw new Error("Crossref returned an unexpected search response.");
  }
  return payload.message.items.filter(isRecord).map((work) => fromCrossref(work as CrossrefWork));
}

export async function fetchSnowballCandidates(
  openAlexId: string | null,
  doi: string | null,
  title: string,
): Promise<{
  backward: IntakeCandidate[];
  forward: IntakeCandidate[];
  seedOpenAlexId: string;
}> {
  const workId = await resolveOpenAlexId(openAlexId, doi, title);

  const seed = await fetchJson(`${OPENALEX_API}/works/${encodeURIComponent(workId)}?select=referenced_works`);
  if (!isRecord(seed) || !Array.isArray(seed.referenced_works)) {
    throw new Error("OpenAlex returned an unexpected citation response.");
  }

  const referencedIds = seed.referenced_works
    .filter((id): id is string => typeof id === "string")
    .map((id) => id.replace(/^https?:\/\/openalex\.org\//, ""))
    .slice(0, MAX_RESULTS);
  const [backward, forward] = await Promise.all([
    referencedIds.length ? fetchOpenAlexByIds(referencedIds) : Promise.resolve([]),
    fetchOpenAlexWorksByFilter(`cites:${workId}`),
  ]);
  return { backward, forward, seedOpenAlexId: workId };
}

export async function enrichWithCrossref(candidate: IntakeCandidate): Promise<IntakeCandidate> {
  const doi = normalizeDoi(candidate.doi);
  const url = doi
    ? `${CROSSREF_API}/works/${encodeURIComponent(doi)}`
    : createCrossrefTitleUrl(candidate.title);
  const payload = await fetchJson(url);
  if (!isRecord(payload) || !isRecord(payload.message)) {
    throw new Error("Crossref returned an unexpected metadata response.");
  }
  const message = payload.message;
  const work = Array.isArray(message.items)
    ? message.items.find(isRecord)
    : message;
  if (!work) return candidate;
  const enriched = fromCrossref(work as CrossrefWork);
  if (!doi && titleSimilarity(candidate.title, enriched.title) <= 0.92) return candidate;
  return {
    ...candidate,
    title: candidate.title || enriched.title,
    authors: candidate.authors.length ? candidate.authors : enriched.authors,
    year: candidate.year ?? enriched.year,
    doi: candidate.doi ?? enriched.doi,
    abstract: candidate.abstract || enriched.abstract,
    venue: candidate.venue || enriched.venue,
    ...(candidate.isRetracted || enriched.isRetracted ? { isRetracted: true } : {}),
  };
}

async function fetchOpenAlexByIds(ids: string[]): Promise<IntakeCandidate[]> {
  return fetchOpenAlexWorksByFilter(`openalex_id:${ids.join("|")}`);
}

async function fetchOpenAlexWorksByFilter(filter: string): Promise<IntakeCandidate[]> {
  const url = new URL(`${OPENALEX_API}/works`);
  url.searchParams.set("filter", filter);
  url.searchParams.set("per-page", String(MAX_RESULTS));
  url.searchParams.set("select", "id,doi,title,publication_year,abstract_inverted_index,authorships,best_oa_location,primary_location,locations,is_retracted");
  const payload = await fetchJson(url);
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new Error("OpenAlex returned an unexpected citation response.");
  }
  return payload.results.filter(isRecord).map((work) => fromOpenAlex(work as OpenAlexWork));
}

async function resolveOpenAlexId(openAlexId: string | null, doi: string | null, title: string): Promise<string> {
  const existingId = openAlexId?.replace(/^https?:\/\/openalex\.org\//, "").trim();
  if (existingId && /^W\d+$/i.test(existingId)) return existingId;

  const normalizedDoi = normalizeDoi(doi);
  if (normalizedDoi) {
    const url = new URL(`${OPENALEX_API}/works`);
    url.searchParams.set("filter", `doi:https://doi.org/${normalizedDoi}`);
    url.searchParams.set("per-page", "1");
    url.searchParams.set("select", "id,doi");
    const payload = await fetchJson(url);
    const work = firstOpenAlexWork(payload);
    if (work?.id && normalizeDoi(work.doi) === normalizedDoi) {
      return work.id.replace(/^https?:\/\/openalex\.org\//, "");
    }
  }

  if (title.trim()) {
    const url = new URL(`${OPENALEX_API}/works`);
    url.searchParams.set("search", title);
    url.searchParams.set("per-page", "5");
    url.searchParams.set("select", "id,title");
    const payload = await fetchJson(url);
    if (isRecord(payload) && Array.isArray(payload.results)) {
      const match = payload.results
        .filter(isRecord)
        .find((work) => typeof work.id === "string" && typeof work.title === "string" && titleSimilarity(title, work.title) > 0.92);
      if (match && typeof match.id === "string") {
        return match.id.replace(/^https?:\/\/openalex\.org\//, "");
      }
    }
  }

  throw new Error("OpenAlex could not match this paper by DOI or title, so citations could not be fetched.");
}

function firstOpenAlexWork(payload: unknown): { id?: string; doi?: string | null } | null {
  if (!isRecord(payload) || !Array.isArray(payload.results)) return null;
  const work = payload.results.find(isRecord);
  if (!work) return null;
  return {
    id: typeof work.id === "string" ? work.id : undefined,
    doi: typeof work.doi === "string" ? work.doi : null,
  };
}

function createCrossrefTitleUrl(title: string): string {
  const url = new URL(`${CROSSREF_API}/works`);
  url.searchParams.set("query.title", title);
  url.searchParams.set("rows", "1");
  return url.toString();
}

function createOpenAlexYearFilters(startYear: number | null, endYear: number | null): string[] {
  const filters: string[] = [];
  if (startYear !== null) filters.push(`from_publication_date:${startYear}-01-01`);
  if (endYear !== null) filters.push(`to_publication_date:${endYear}-12-31`);
  return filters;
}

function fromOpenAlex(work: OpenAlexWork): IntakeCandidate {
  const id = work.id?.replace(/^https?:\/\/openalex\.org\//, "") ?? null;
  const authors = (work.authorships ?? [])
    .map((authorship) => authorship.author?.display_name)
    .filter((name): name is string => Boolean(name));
  const pdfUrl = work.best_oa_location?.pdf_url
    ?? work.primary_location?.pdf_url
    ?? work.locations?.find((location) => location.pdf_url)?.pdf_url
    ?? null;
  return {
    title: work.title?.trim() || "Untitled work",
    authors,
    year: typeof work.publication_year === "number" ? work.publication_year : null,
    doi: work.doi ?? null,
    abstract: reconstructAbstract(work.abstract_inverted_index),
    sourceDb: "OpenAlex",
    openAlexId: id,
    openAccessPdfUrl: pdfUrl,
    ...(work.is_retracted === true ? { isRetracted: true } : {}),
    ...(work.primary_location?.source?.display_name ? { venue: work.primary_location.source.display_name } : {}),
  };
}

function fromCrossref(work: CrossrefWork): IntakeCandidate {
  const dateParts = work.published?.["date-parts"]
    ?? work["published-print"]?.["date-parts"]
    ?? work["published-online"]?.["date-parts"];
  const year = dateParts?.[0]?.[0];
  const authors = (work.author ?? [])
    .map((author) => author.name ?? [author.given, author.family].filter(Boolean).join(" "))
    .filter(Boolean);
  const abstract = work.abstract?.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() ?? "";
  const pdfUrl = work.link?.find((link) => link["content-type"] === "application/pdf")?.URL ?? null;
  return {
    title: work.title?.[0]?.trim() || "Untitled work",
    authors,
    year: typeof year === "number" ? year : null,
    doi: work.DOI ?? null,
    abstract,
    sourceDb: "Crossref",
    openAccessPdfUrl: pdfUrl,
    ...(isCrossrefRetraction(work) ? { isRetracted: true } : {}),
    ...(work["container-title"]?.[0] ? { venue: work["container-title"][0] } : {}),
  };
}

function isCrossrefRetraction(work: CrossrefWork): boolean {
  if (work["update-to"]?.some((update) => /retraction/i.test(update.type ?? ""))) return true;
  const retractedBy = work.relation?.["is-retracted-by"];
  return Array.isArray(retractedBy) ? retractedBy.length > 0 : isRecord(retractedBy);
}

function reconstructAbstract(index: Record<string, number[]> | null | undefined): string {
  if (!index) return "";
  const words: string[] = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) words[position] = word;
  }
  return words.join(" ");
}

async function fetchJson(url: URL | string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("Could not reach the academic search service. Check your connection and try again.");
  }
  if (!response.ok) {
    throw new Error(`Academic search request failed (${response.status}).`);
  }
  try {
    return await response.json() as unknown;
  } catch {
    throw new Error("The academic search service returned invalid JSON.");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Academic search failed.";
}
