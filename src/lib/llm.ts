import type { Picoc, RefinedProtocol } from "../types/protocol";

export type LlmProvider = "gemini" | "groq" | "ollama";

export interface LlmSettings {
  provider: LlmProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
}

const SETTINGS_KEY = "openlitreview.ai-settings.v1";
const defaults: LlmSettings = {
  provider: "gemini",
  apiKey: "",
  model: "gemini-2.5-flash",
  baseUrl: "",
};

export function getLlmSettings(): LlmSettings {
  const stored = localStorage.getItem(SETTINGS_KEY);
  if (!stored) return { ...defaults };

  try {
    const value: unknown = JSON.parse(stored);
    if (!isRecord(value)) return { ...defaults };
    return {
      provider: isProvider(value.provider) ? value.provider : defaults.provider,
      apiKey: typeof value.apiKey === "string" ? value.apiKey : "",
      model: typeof value.model === "string" && value.model.trim() ? value.model : defaults.model,
      baseUrl: typeof value.baseUrl === "string" ? value.baseUrl : "",
    };
  } catch {
    return { ...defaults };
  }
}

export function saveLlmSettings(settings: LlmSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function refineProtocol(
  problemStatement: string,
  settings: LlmSettings = getLlmSettings(),
): Promise<RefinedProtocol> {
  if (!problemStatement.trim()) throw new Error("Enter a problem statement before asking the assistant.");
  if (settings.provider !== "ollama" && !settings.apiKey.trim()) {
    throw new Error("Add your API key in AI settings to use this provider.");
  }
  if (!settings.model.trim()) throw new Error("Choose a model in AI settings.");

  const prompt = createPrompt(problemStatement);
  let lastError: Error = new Error("The AI response could not be validated.");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const responseText = await requestCompletion(prompt, settings);
      return parseRefinedProtocol(responseText);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("The AI request failed.");
      if (!isRetryable(error) || attempt === 2) break;
      await delay(500 * 2 ** attempt);
    }
  }
  throw lastError;
}

function createPrompt(problemStatement: string): string {
  return [
    "You are an assistant helping a researcher draft (not approve) a systematic literature review protocol.",
    "Return exactly one valid JSON object with these keys and types:",
    '{"problemStatement":"string","picoc":{"population":"string","intervention":"string","comparison":"string","outcome":"string","context":"string"},"researchQuestions":["string"],"searchStrings":["string"],"inclusionCriteria":["string"],"exclusionCriteria":["string"],"startYear":number|null,"endYear":number|null,"rationale":"string"}.',
    "Use practical database-ready Boolean search strings, neutral research questions, and explicit criteria.",
    "Do not invent a date range; use null for unknown years. Return plain JSON only, with no markdown.",
    `Problem statement: ${problemStatement.trim()}`,
  ].join("\n");
}

async function requestCompletion(prompt: string, settings: LlmSettings): Promise<string> {
  if (settings.provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;
    const response = await fetchWithRetryHandling(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });
    const payload: unknown = await response.json();
    if (!isRecord(payload) || !Array.isArray(payload.candidates)) {
      throw new Error("Gemini returned an unexpected response.");
    }
    const candidate = payload.candidates[0];
    if (!isRecord(candidate) || !isRecord(candidate.content) || !Array.isArray(candidate.content.parts)) {
      throw new Error("Gemini did not return a response.");
    }
    const part = candidate.content.parts.find(
      (item: unknown) => isRecord(item) && typeof item.text === "string",
    );
    if (!isRecord(part) || typeof part.text !== "string") {
      throw new Error("Gemini did not return JSON text.");
    }
    return part.text;
  }

  const baseUrl = settings.provider === "ollama"
    ? settings.baseUrl.trim() || "http://localhost:11434"
    : settings.baseUrl.trim() || "https://api.groq.com/openai/v1";
  const endpoint = baseUrl.replace(/\/+$/, "").endsWith("/chat/completions")
    ? baseUrl.replace(/\/+$/, "")
    : `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (settings.provider === "groq") headers.Authorization = `Bearer ${settings.apiKey}`;
  const response = await fetchWithRetryHandling(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: settings.model,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      stream: false,
    }),
  });
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.choices)) {
    throw new Error("The model returned an unexpected response.");
  }
  const choice = payload.choices[0];
  if (!isRecord(choice) || !isRecord(choice.message) || typeof choice.message.content !== "string") {
    throw new Error("The model did not return a response.");
  }
  return choice.message.content;
}

async function fetchWithRetryHandling(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      const error = new Error(`AI request failed (${response.status}).`);
      Object.assign(error, { retryable });
      throw error;
    }
    return response;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      const timeoutError = new Error("The AI request timed out.");
      Object.assign(timeoutError, { retryable: true });
      throw timeoutError;
    }
    if (error instanceof TypeError) Object.assign(error, { retryable: true });
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

function parseRefinedProtocol(text: string): RefinedProtocol {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const error = new Error("The AI response was not valid JSON. Try again.");
    Object.assign(error, { retryable: true });
    throw error;
  }
  if (
    !isRecord(parsed)
    || typeof parsed.problemStatement !== "string"
    || !isPicoc(parsed.picoc)
    || !isStringArray(parsed.researchQuestions)
    || !isStringArray(parsed.searchStrings)
    || !isStringArray(parsed.inclusionCriteria)
    || !isStringArray(parsed.exclusionCriteria)
    || !isYearOrNull(parsed.startYear)
    || !isYearOrNull(parsed.endYear)
    || (parsed.rationale !== undefined && typeof parsed.rationale !== "string")
  ) {
    const error = new Error("The AI response did not match the expected protocol structure. Try again.");
    Object.assign(error, { retryable: true });
    throw error;
  }
  return {
    problemStatement: parsed.problemStatement,
    picoc: parsed.picoc,
    researchQuestions: parsed.researchQuestions,
    searchStrings: parsed.searchStrings,
    inclusionCriteria: parsed.inclusionCriteria,
    exclusionCriteria: parsed.exclusionCriteria,
    startYear: parsed.startYear,
    endYear: parsed.endYear,
    ...(typeof parsed.rationale === "string" ? { rationale: parsed.rationale } : {}),
  };
}

function isProvider(value: unknown): value is LlmProvider {
  return value === "gemini" || value === "groq" || value === "ollama";
}

function isPicoc(value: unknown): value is Picoc {
  return isRecord(value)
    && typeof value.population === "string"
    && typeof value.intervention === "string"
    && typeof value.comparison === "string"
    && typeof value.outcome === "string"
    && typeof value.context === "string";
}

function isYearOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 1900 && value <= 2100);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isRetryable(error: unknown): boolean {
  return error instanceof Error && "retryable" in error && error.retryable === true;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
