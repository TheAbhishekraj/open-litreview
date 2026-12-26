import { db, type BackupData } from "../db/schema";

const DRIVE_SETTINGS_KEY = "openlitreview.google-drive-settings.v1";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE_FOLDER_NAME = "OpenLitReview";
const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const GAPI_SCRIPT_URL = "https://apis.google.com/js/api.js";

export interface GoogleDriveSettings {
  clientId: string;
  apiKey: string;
}

export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
}

export interface DriveStatus {
  connected: boolean;
  configured: boolean;
  hasPickerKey: boolean;
  expiresAt: number | null;
}

// Access token is intentionally kept in memory only (never persisted to localStorage or IndexedDB).
let memoryAccessToken: string | null = null;
let memoryTokenExpiresAt: number | null = null;
const statusListeners = new Set<() => void>();

let gisLoadPromise: Promise<void> | null = null;
let gapiLoadPromise: Promise<void> | null = null;

function notifyStatusListeners() {
  for (const listener of statusListeners) {
    listener();
  }
}

export function subscribeDriveStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function getGoogleDriveSettings(): GoogleDriveSettings {
  const stored = localStorage.getItem(DRIVE_SETTINGS_KEY);
  if (!stored) return { clientId: "", apiKey: "" };
  try {
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null) {
      return { clientId: "", apiKey: "" };
    }
    const record = parsed as Record<string, unknown>;
    return {
      clientId: typeof record.clientId === "string" ? record.clientId.trim() : "",
      apiKey: typeof record.apiKey === "string" ? record.apiKey.trim() : "",
    };
  } catch {
    return { clientId: "", apiKey: "" };
  }
}

export function saveGoogleDriveSettings(settings: GoogleDriveSettings): void {
  const normalized: GoogleDriveSettings = {
    clientId: settings.clientId.trim(),
    apiKey: settings.apiKey.trim(),
  };
  localStorage.setItem(DRIVE_SETTINGS_KEY, JSON.stringify(normalized));
  notifyStatusListeners();
}

export function getEffectiveGoogleDriveConfig(): GoogleDriveSettings {
  const saved = getGoogleDriveSettings();
  const envClientId = typeof import.meta.env.VITE_GOOGLE_CLIENT_ID === "string"
    ? import.meta.env.VITE_GOOGLE_CLIENT_ID.trim()
    : "";
  const envApiKey = typeof import.meta.env.VITE_GOOGLE_API_KEY === "string"
    ? import.meta.env.VITE_GOOGLE_API_KEY.trim()
    : "";
  return {
    clientId: saved.clientId || envClientId,
    apiKey: saved.apiKey || envApiKey,
  };
}

export function isDriveConnected(): boolean {
  if (!memoryAccessToken) return false;
  if (memoryTokenExpiresAt !== null && Date.now() >= memoryTokenExpiresAt) {
    memoryAccessToken = null;
    memoryTokenExpiresAt = null;
    return false;
  }
  return true;
}

export function getDriveStatus(): DriveStatus {
  const config = getEffectiveGoogleDriveConfig();
  return {
    connected: isDriveConnected(),
    configured: Boolean(config.clientId),
    hasPickerKey: Boolean(config.apiKey),
    expiresAt: memoryTokenExpiresAt,
  };
}

export async function connectGoogleDrive(): Promise<void> {
  const { clientId } = getEffectiveGoogleDriveConfig();
  if (!clientId) {
    throw new Error("Add a Google OAuth 2.0 Web Client ID in Settings before connecting Google Drive.");
  }
  await loadScriptOnce(GIS_SCRIPT_URL, () => gisLoadPromise, (p) => { gisLoadPromise = p; });

  const oauth2 = getGoogleAccounts()?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error("Google Identity Services could not be initialized in this browser.");
  }

  await new Promise<void>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || "Google Drive sign-in was cancelled."));
          return;
        }
        memoryAccessToken = response.access_token;
        const expiresInSec = Number(response.expires_in) || 3500;
        memoryTokenExpiresAt = Date.now() + Math.max(60, expiresInSec - 30) * 1000;
        notifyStatusListeners();
        resolve();
      },
      error_callback: (err) => {
        reject(new Error(err?.message || "Google Drive authorization popup failed or was closed."));
      },
    });
    tokenClient.requestAccessToken({ prompt: "consent" });
  });
}

export function disconnectGoogleDrive(): void {
  const token = memoryAccessToken;
  memoryAccessToken = null;
  memoryTokenExpiresAt = null;
  if (token) {
    const googleAccounts = getGoogleAccounts();
    try {
      googleAccounts?.oauth2?.revoke?.(token, () => undefined);
    } catch {
      // Best-effort revoke; in-memory token is already cleared.
    }
  }
  notifyStatusListeners();
}

export async function saveBackupToDrive(projectId: string): Promise<DriveFileSummary> {
  const token = requireAccessToken();
  const project = await db.projects.get(projectId);
  if (!project) {
    throw new Error("The active review project could not be found in IndexedDB.");
  }

  const slug = (project.name || "review")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "review";
  const fileName = `openlitreview-backup-${slug}.json`;

  const data: BackupData = {
    projects: [project],
    protocols: await db.protocols.where("projectId").equals(projectId).toArray(),
    papers: await db.papers.where("projectId").equals(projectId).toArray(),
    intakeLogs: await db.intakeLogs.where("projectId").equals(projectId).toArray(),
    screeningLogs: await db.screeningLogs.where("projectId").equals(projectId).toArray(),
    extractions: await db.extractions.where("projectId").equals(projectId).toArray(),
    extractionColumns: await db.extractionColumns.where("projectId").equals(projectId).toArray(),
    qualityRubrics: await db.qualityRubrics.where("projectId").equals(projectId).toArray(),
    qualityScores: await db.qualityScores.where("projectId").equals(projectId).toArray(),
  };

  const backupPayload = JSON.stringify({
    format: "openlitreview-backup",
    version: 3,
    exportedAt: new Date().toISOString(),
    data,
  }, null, 2);

  const folderId = await ensureOpenLitReviewFolder(token);
  const existingFile = await findBackupFile(token, folderId, fileName);

  const boundary = `openlitreview-${crypto.randomUUID()}`;
  const metadata = existingFile
    ? { name: fileName, mimeType: "application/json" }
    : { name: fileName, mimeType: "application/json", parents: [folderId] };

  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    backupPayload,
    `--${boundary}--`,
  ].join("\r\n");

  const url = existingFile
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFile.id)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size";

  const response = await driveFetch(url, token, {
    method: existingFile ? "PATCH" : "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });

  return (await response.json()) as DriveFileSummary;
}

export async function listBackupsFromDrive(): Promise<DriveFileSummary[]> {
  const token = requireAccessToken();
  const query = "mimeType='application/json' and trashed=false and name contains 'openlitreview-backup-'";
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&orderBy=modifiedTime desc&pageSize=30&fields=files(id,name,mimeType,modifiedTime,size)`;
  const response = await driveFetch(url, token);
  const payload = (await response.json()) as { files?: DriveFileSummary[] };
  return Array.isArray(payload.files) ? payload.files : [];
}

export async function restoreBackupFromDrive(fileId: string): Promise<unknown> {
  const token = requireAccessToken();
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const response = await driveFetch(url, token);
  return response.json();
}

export async function listDrivePdfs(): Promise<DriveFileSummary[]> {
  const token = requireAccessToken();
  const query = "mimeType='application/pdf' and trashed=false";
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&orderBy=modifiedTime desc&pageSize=50&fields=files(id,name,mimeType,modifiedTime,size)`;
  const response = await driveFetch(url, token);
  const payload = (await response.json()) as { files?: DriveFileSummary[] };
  return Array.isArray(payload.files) ? payload.files : [];
}

export async function pickPdfsFromDriveWithPicker(): Promise<DriveFileSummary[]> {
  const token = requireAccessToken();
  const { apiKey } = getEffectiveGoogleDriveConfig();
  if (!apiKey) {
    throw new Error("Google Picker API Key is not configured.");
  }

  await loadScriptOnce(GAPI_SCRIPT_URL, () => gapiLoadPromise, (p) => { gapiLoadPromise = p; });
  const win = window as unknown as GoogleGlobals;
  if (!win.gapi?.load) {
    throw new Error("Google Picker API could not be loaded.");
  }

  await new Promise<void>((resolve, reject) => {
    win.gapi!.load("picker", {
      callback: () => resolve(),
      onerror: () => reject(new Error("Could not initialize the Google Drive Picker.")),
    });
  });

  const pickerApi = win.google?.picker;
  if (!pickerApi) {
    throw new Error("Google Picker API is unavailable in this browser.");
  }

  return new Promise<DriveFileSummary[]>((resolve) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS);
    view.setMimeTypes("application/pdf");
    view.setIncludeFolders(true);

    const picker = new pickerApi.PickerBuilder()
      .addView(view)
      .enableFeature(pickerApi.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token)
      .setDeveloperKey(apiKey)
      .setCallback((data: PickerCallbackData) => {
        if (data.action === pickerApi.Action.PICKED) {
          const docs = Array.isArray(data.docs) ? data.docs : [];
          resolve(docs.map((doc) => ({
            id: doc.id,
            name: doc.name || `${doc.id}.pdf`,
            mimeType: doc.mimeType || "application/pdf",
          })));
        } else if (data.action === pickerApi.Action.CANCEL) {
          resolve([]);
        }
      })
      .build();

    picker.setVisible(true);
  });
}

export async function downloadDrivePdfAsFile(fileId: string, fileName: string): Promise<File> {
  const token = requireAccessToken();
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const response = await driveFetch(url, token);
  const buffer = await response.arrayBuffer();
  const safeName = fileName.toLowerCase().endsWith(".pdf") ? fileName : `${fileName}.pdf`;
  return new File([buffer], safeName, { type: "application/pdf" });
}

async function ensureOpenLitReviewFolder(token: string): Promise<string> {
  const query = `mimeType='application/vnd.google-apps.folder' and name='${DRIVE_FOLDER_NAME}' and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&pageSize=1&fields=files(id,name)`;
  const searchResponse = await driveFetch(searchUrl, token);
  const found = (await searchResponse.json()) as { files?: Array<{ id: string }> };
  if (found.files?.[0]?.id) {
    return found.files[0].id;
  }

  const createResponse = await driveFetch("https://www.googleapis.com/drive/v3/files?fields=id,name", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  const created = (await createResponse.json()) as { id?: string };
  if (!created.id) {
    throw new Error("Could not create the OpenLitReview folder in Google Drive.");
  }
  return created.id;
}

async function findBackupFile(
  token: string,
  folderId: string,
  fileName: string,
): Promise<{ id: string } | null> {
  const escapedName = fileName.replace(/'/g, "\\'");
  const query = `'${folderId}' in parents and name='${escapedName}' and trashed=false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&pageSize=1&fields=files(id,name)`;
  const response = await driveFetch(url, token);
  const payload = (await response.json()) as { files?: Array<{ id: string }> };
  return payload.files?.[0] ?? null;
}

async function driveFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    memoryAccessToken = null;
    memoryTokenExpiresAt = null;
    notifyStatusListeners();
    throw new Error("Your Google Drive session expired. Please reconnect in Settings.");
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Google Drive request failed (${response.status})${detail ? `: ${detail.slice(0, 140)}` : "."}`);
  }
  return response;
}

function requireAccessToken(): string {
  if (!isDriveConnected() || !memoryAccessToken) {
    throw new Error("Connect Google Drive in Settings first.");
  }
  return memoryAccessToken;
}

function loadScriptOnce(
  src: string,
  getPromise: () => Promise<void> | null,
  setPromise: (value: Promise<void>) => void,
): Promise<void> {
  const existing = getPromise();
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Could not load required Google script (${src}).`));
    document.head.appendChild(script);
  });
  setPromise(promise);
  return promise;
}

function getGoogleAccounts(): GoogleAccounts | undefined {
  return (window as unknown as GoogleGlobals).google?.accounts;
}

interface GoogleGlobals {
  google?: {
    accounts?: GoogleAccounts;
    picker?: {
      ViewId: { DOCS: string };
      Feature: { MULTISELECT_ENABLED: string };
      Action: { PICKED: string; CANCEL: string };
      DocsView: new (viewId: string) => {
        setMimeTypes: (mimeTypes: string) => void;
        setIncludeFolders: (include: boolean) => void;
      };
      PickerBuilder: new () => PickerBuilderChain;
    };
  };
  gapi?: {
    load: (name: string, options: { callback: () => void; onerror: () => void }) => void;
  };
}

interface PickerBuilderChain {
  addView: (view: unknown) => PickerBuilderChain;
  enableFeature: (feature: string) => PickerBuilderChain;
  setOAuthToken: (token: string) => PickerBuilderChain;
  setDeveloperKey: (key: string) => PickerBuilderChain;
  setCallback: (cb: (data: PickerCallbackData) => void) => PickerBuilderChain;
  build: () => { setVisible: (visible: boolean) => void };
}

interface PickerCallbackData {
  action: string;
  docs?: Array<{ id: string; name?: string; mimeType?: string }>;
}

interface GoogleAccounts {
  oauth2?: {
    initTokenClient: (config: {
      client_id: string;
      scope: string;
      callback: (response: { access_token?: string; expires_in?: number; error?: string; error_description?: string }) => void;
      error_callback?: (error: { message?: string }) => void;
    }) => {
      requestAccessToken: (options?: { prompt?: string }) => void;
    };
    revoke?: (token: string, done: () => void) => void;
  };
}
