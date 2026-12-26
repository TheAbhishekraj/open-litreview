import type { PaperRecord } from "../../db/schema";
import type { IntakeCandidate } from "./types";

export function normalizeDoi(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
    .replace(/^doi:\s*/, "")
    .replace(/[.,;]+$/, "");
}

export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function titleSimilarity(left: string, right: string): number {
  const first = normalizeTitle(left);
  const second = normalizeTitle(right);
  if (!first || !second) return 0;
  if (first === second) return 1;

  const matchDistance = Math.max(Math.floor(Math.max(first.length, second.length) / 2) - 1, 0);
  const firstMatches = new Array<boolean>(first.length).fill(false);
  const secondMatches = new Array<boolean>(second.length).fill(false);
  let matches = 0;

  for (let index = 0; index < first.length; index += 1) {
    const start = Math.max(0, index - matchDistance);
    const end = Math.min(index + matchDistance + 1, second.length);
    for (let otherIndex = start; otherIndex < end; otherIndex += 1) {
      if (secondMatches[otherIndex] || first[index] !== second[otherIndex]) continue;
      firstMatches[index] = true;
      secondMatches[otherIndex] = true;
      matches += 1;
      break;
    }
  }

  if (!matches) return 0;
  let transpositions = 0;
  let secondMatchIndex = 0;
  for (let index = 0; index < first.length; index += 1) {
    if (!firstMatches[index]) continue;
    while (!secondMatches[secondMatchIndex]) secondMatchIndex += 1;
    if (first[index] !== second[secondMatchIndex]) transpositions += 1;
    secondMatchIndex += 1;
  }

  const matching = matches;
  const jaro = (
    matching / first.length
    + matching / second.length
    + (matching - transpositions / 2) / matching
  ) / 3;
  let prefix = 0;
  while (prefix < Math.min(first.length, second.length, 4) && first[prefix] === second[prefix]) {
    prefix += 1;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

export function findDuplicate(
  candidate: IntakeCandidate,
  existing: PaperRecord[],
): PaperRecord | undefined {
  const doi = normalizeDoi(candidate.doi);
  if (doi) {
    const doiMatch = existing.find((paper) => normalizeDoi(paper.doi) === doi);
    if (doiMatch) return doiMatch;
  }
  return existing.find((paper) => titleSimilarity(candidate.title, paper.title) > 0.92);
}

export function findPdfMatch(
  candidate: IntakeCandidate,
  existing: PaperRecord[],
): PaperRecord | undefined {
  const doi = normalizeDoi(candidate.doi);
  if (doi) {
    const doiMatches = existing.filter((paper) => normalizeDoi(paper.doi) === doi);
    if (doiMatches.length) {
      return doiMatches.find((paper) => !paper.pages?.length) ?? doiMatches[0];
    }
  }

  const titleMatches = existing
    .map((paper) => ({ paper, similarity: titleSimilarity(candidate.title, paper.title) }))
    .filter((item) => item.similarity > 0.85)
    .sort((left, right) => right.similarity - left.similarity);
  return titleMatches.find((item) => !item.paper.pages?.length)?.paper
    ?? titleMatches[0]?.paper;
}
