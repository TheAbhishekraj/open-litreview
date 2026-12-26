import { useEffect, useRef, useState, type ChangeEvent, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  ClipboardList,
  Cloud,
  CloudOff,
  Copy,
  FileCheck2,
  FileSearch,
  FlaskConical,
  FolderOpen,
  Layers3,
  LockKeyhole,
  LoaderCircle,
  Menu,
  PencilLine,
  Quote,
  RefreshCw,
  Settings2,
  Sparkles,
  ShieldCheck,
  X,
} from "lucide-react";
import { db, type BackupData, type BackupTable, type PaperRecord } from "../db/schema";
import { exportShowcaseBundle } from "../lib/demoProject";
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getDriveStatus,
  getGoogleDriveSettings,
  listBackupsFromDrive,
  restoreBackupFromDrive,
  saveBackupToDrive,
  saveGoogleDriveSettings,
  subscribeDriveStatus,
  type DriveFileSummary,
  type DriveStatus,
  type GoogleDriveSettings,
} from "../lib/googleDriveSync";
import { getLlmSettings, saveLlmSettings, type LlmProvider, type LlmSettings } from "../lib/llm";

const workflowSteps = [
  { id: "protocol", label: "Protocol", detail: "PICOC & PRISMA-P", icon: FlaskConical },
  { id: "search", label: "Paper intake", detail: "Search & deduplicate", icon: FileSearch },
  { id: "screening", label: "Screening", detail: "Stage A · Title & abstract", icon: ClipboardList },
  { id: "full-text", label: "Full-text", detail: "Stage B · Eligibility", icon: FileCheck2 },
  { id: "extraction", label: "Extraction", detail: "Evidence lock", icon: Layers3 },
  { id: "quality", label: "Quality appraisal", detail: "Kitchenham rubric", icon: ShieldCheck },
  { id: "analytics", label: "Analytics", detail: "PRISMA, charts & tables", icon: BarChart3 },
  { id: "drafting", label: "Drafting", detail: "Grounded text & exports", icon: PencilLine },
];

const providerDefaults: Record<LlmProvider, Pick<LlmSettings, "model" | "baseUrl">> = {
  gemini: { model: "gemini-2.5-flash", baseUrl: "" },
  groq: { model: "llama-3.3-70b-versatile", baseUrl: "https://api.groq.com/openai/v1" },
  ollama: { model: "llama3.2", baseUrl: "http://localhost:11434" },
};

interface LayoutProps {
  activeStep: string;
  projectId: string | null;
  projectName: string;
  isDemo: boolean;
  isShowcaseReference?: boolean;
  demoLoading: boolean;
  demoError: string;
  onNavigate: (step: string) => void;
  onLoadDemo: () => void;
  onLoadReference: (rawJson: string) => void;
  onReturnFromDemo: () => void;
  onDismissDemoError: () => void;
  children: ReactNode;
}

const GITHUB_REPO_URL = "https://github.com/TheAbhishekraj/open-litreview";

const CITATION_BIBTEX = `@software{raj2026openlitreview,
  author = {Raj, Abhishek},
  title = {OpenLitReview},
  year = {2026},
  month = {12},
  version = {1.0.0},
  url = {https://theabhishekraj.github.io/open-litreview/},
  repository = {https://github.com/TheAbhishekraj/open-litreview},
  license = {MIT}
}`;

const CITATION_APA = "Raj, A. (2026). OpenLitReview (Version 1.0.0) [Computer software]. https://github.com/TheAbhishekraj/open-litreview";

export default function Layout({
  activeStep,
  projectId,
  projectName,
  isDemo,
  isShowcaseReference = false,
  demoLoading,
  demoError,
  onNavigate,
  onLoadDemo,
  onLoadReference,
  onReturnFromDemo,
  onDismissDemoError,
  children,
}: LayoutProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [citeOpen, setCiteOpen] = useState(false);
  const [settings, setSettings] = useState(getLlmSettings);
  const [driveSettings, setDriveSettings] = useState<GoogleDriveSettings>(getGoogleDriveSettings);
  const [driveStatus, setDriveStatus] = useState<DriveStatus>(getDriveStatus);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [driveBackupsModalOpen, setDriveBackupsModalOpen] = useState(false);
  const [driveBackups, setDriveBackups] = useState<DriveFileSummary[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const referenceInput = useRef<HTMLInputElement>(null);
  const cloudMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncStatus = () => setDriveStatus(getDriveStatus());
    return subscribeDriveStatus(syncStatus);
  }, []);

  useEffect(() => {
    if (!cloudOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (cloudMenuRef.current && !cloudMenuRef.current.contains(event.target as Node)) {
        setCloudOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [cloudOpen]);

  async function exportBackup() {
    setBackupMessage("");
    setBackupError("");
    try {
      const data: BackupData = {
        projects: await db.projects.toArray(),
        protocols: await db.protocols.toArray(),
        papers: await db.papers.toArray(),
        intakeLogs: await db.intakeLogs.toArray(),
        screeningLogs: await db.screeningLogs.toArray(),
        extractions: await db.extractions.toArray(),
        extractionColumns: await db.extractionColumns.toArray(),
        qualityRubrics: await db.qualityRubrics.toArray(),
        qualityScores: await db.qualityScores.toArray(),
      };
      const backup = {
        format: "openlitreview-backup",
        version: 3,
        exportedAt: new Date().toISOString(),
        data,
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `openlitreview-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setBackupMessage("Backup exported.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not export the backup.");
    }
  }

  async function handleExportShowcase() {
    if (!projectId) return;
    setBackupMessage("");
    setBackupError("");
    try {
      const bundle = await exportShowcaseBundle(projectId);
      const safeName = (bundle.data.project.name || "slr-showcase")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48) || "slr-showcase";
      const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `openlitreview-showcase-${safeName}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setBackupMessage("Copyright-safe Showcase Demo (.json) exported with full PDF page text stripped.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not export the showcase demo.");
    }
  }

  async function handleLoadReferenceFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBackupMessage("");
    setBackupError("");
    try {
      const text = await file.text();
      onLoadReference(text);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not read the selected reference file.");
    } finally {
      event.target.value = "";
    }
  }

  async function applyBackupPayload(parsed: unknown, successMessage: string) {
    if (!isBackup(parsed)) throw new Error("This file is not a valid OpenLitReview backup.");
    await db.transaction(
      "rw",
      [
        db.projects,
        db.protocols,
        db.papers,
        db.intakeLogs,
        db.screeningLogs,
        db.extractions,
        db.extractionColumns,
        db.qualityRubrics,
        db.qualityScores,
      ],
      async () => {
        for (const table of backupTables) {
          const rows = parsed.data[table] ?? [];
          if (table === "papers") {
            await db.papers.bulkPut(rows.map(normalizeImportedPaper));
          } else {
            await db.table(table).bulkPut(rows);
          }
        }
      },
    );
    setBackupMessage(successMessage);
    window.dispatchEvent(new CustomEvent("openlitreview:backup-imported"));
  }

  async function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBackupMessage("");
    setBackupError("");
    try {
      const parsed: unknown = JSON.parse(await file.text());
      await applyBackupPayload(parsed, "Backup imported. Existing records with matching IDs were updated.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not import this backup.");
    } finally {
      event.target.value = "";
    }
  }

  async function handleSaveToDrive() {
    if (!projectId) return;
    setCloudOpen(false);
    setCloudBusy(true);
    setBackupMessage("");
    setBackupError("");
    try {
      const saved = await saveBackupToDrive(projectId);
      setBackupMessage(`Saved backup to Google Drive: OpenLitReview/${saved.name}`);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not save backup to Google Drive.");
    } finally {
      setCloudBusy(false);
    }
  }

  async function handleOpenDriveRestore() {
    setCloudOpen(false);
    setCloudBusy(true);
    setBackupMessage("");
    setBackupError("");
    try {
      const files = await listBackupsFromDrive();
      setDriveBackups(files);
      setDriveBackupsModalOpen(true);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not list backups from Google Drive.");
    } finally {
      setCloudBusy(false);
    }
  }

  async function handleRestoreDriveBackup(file: DriveFileSummary) {
    setCloudBusy(true);
    setBackupMessage("");
    setBackupError("");
    try {
      const parsed = await restoreBackupFromDrive(file.id);
      await applyBackupPayload(parsed, `Restored "${file.name}" from Google Drive. Existing records with matching IDs were updated.`);
      setDriveBackupsModalOpen(false);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not restore backup from Google Drive.");
    } finally {
      setCloudBusy(false);
    }
  }

  function openSettings() {
    setSettings(getLlmSettings());
    setDriveSettings(getGoogleDriveSettings());
    setDriveStatus(getDriveStatus());
    setSettingsOpen(true);
  }

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      saveLlmSettings(settings);
      saveGoogleDriveSettings(driveSettings);
      setSettingsOpen(false);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Could not save settings.");
    }
  }

  return (
    <div className="min-h-screen bg-[#f7f8fc] text-slate-800">
      <aside className={`fixed inset-y-0 left-0 z-30 flex w-[264px] flex-col overflow-y-auto border-r border-slate-200/80 bg-white transition-transform md:translate-x-0 ${menuOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"}`}>
        <div className="flex h-[76px] items-center gap-3 border-b border-slate-100 px-6">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-200">
            <BookOpen size={21} strokeWidth={2.2} />
          </div>
          <div>
            <div className="text-[15px] font-bold tracking-tight text-slate-900">OpenLitReview</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Research workspace</div>
          </div>
          <button aria-label="Close menu" className="ml-auto rounded-lg p-1 text-slate-400 md:hidden" onClick={() => setMenuOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <div className="px-5 pb-3 pt-6">
          <div className="mb-3 px-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Review workflow</div>
          <nav aria-label="Review workflow" className="space-y-1">
            {workflowSteps.map((step, index) => {
              const active = step.id === activeStep;
              const Icon = step.icon;
              return (
                <button
                  aria-current={active ? "step" : undefined}
                  className={`group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition ${active ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"}`}
                  key={step.id}
                  onClick={() => {
                    onNavigate(step.id);
                    setMenuOpen(false);
                  }}
                >
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${active ? "bg-white text-indigo-600 shadow-sm" : "bg-slate-100 text-slate-400 group-hover:text-slate-600"}`}>
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold">{step.label}</span>
                    <span className={`mt-0.5 block text-[10px] ${active ? "text-indigo-500" : "text-slate-400"}`}>{step.detail}</span>
                  </span>
                  <span className={`text-[10px] font-semibold ${active ? "text-indigo-400" : "text-slate-300"}`}>0{index + 1}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto p-5">
          <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 to-violet-50 p-4">
            <div className="mb-2 flex items-center gap-2 text-indigo-700">
              <LockKeyhole size={15} />
              <span className="text-xs font-bold">Private by design</span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Your review stays on this device. AI is optional and uses your own provider key.
            </p>
          </div>
          <button className="mt-4 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-slate-500 hover:bg-slate-50 hover:text-slate-800" onClick={openSettings}>
            <Settings2 size={17} />
            <span className="flex-1 text-xs font-semibold">Settings</span>
            <ChevronDown size={14} className="-rotate-90 text-slate-300" />
          </button>
          <button
            className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-slate-500 hover:bg-indigo-50 hover:text-indigo-700"
            onClick={() => setCiteOpen(true)}
            type="button"
          >
            <Quote size={16} />
            <span className="flex-1 text-xs font-semibold">Cite OpenLitReview</span>
          </button>
          <div className="mt-3 border-t border-slate-100 px-2 pt-3 text-[10px] leading-relaxed text-slate-400">
            <div>
              Created by{" "}
              <a
                className="font-semibold text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-indigo-600"
                href={GITHUB_REPO_URL}
                rel="noreferrer"
                target="_blank"
              >
                Abhishek Raj
              </a>
              {" · Open Source (MIT)"}
            </div>
          </div>
        </div>
      </aside>

      {menuOpen && <button aria-label="Close menu overlay" className="fixed inset-0 z-20 bg-slate-900/20 md:hidden" onClick={() => setMenuOpen(false)} />}

      <div className="min-h-screen md:pl-[264px]">
        <header className="sticky top-0 z-10 flex h-[76px] items-center justify-between border-b border-slate-200/70 bg-white/90 px-4 backdrop-blur-xl sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button aria-label="Open menu" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 md:hidden" onClick={() => setMenuOpen(true)}>
              <Menu size={19} />
            </button>
            <div className="min-w-0">
              <div className="text-[10px] font-medium uppercase tracking-[0.13em] text-slate-400">Active review</div>
              <div className="truncate text-sm font-semibold text-slate-700">{projectName}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              aria-label={demoLoading ? "Loading demo review" : isDemo ? "Return to my review" : "Load 5-Paper Demo"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-700 shadow-sm transition hover:bg-indigo-100 disabled:opacity-50"
              disabled={demoLoading}
              onClick={isDemo ? onReturnFromDemo : onLoadDemo}
              type="button"
            >
              {demoLoading ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Sparkles size={14} />}
              <span className="hidden sm:inline">{demoLoading ? "Loading demo…" : isDemo ? "Return to my review" : "Load 5-Paper Demo"}</span>
            </button>
            <button
              aria-label="Load SLR Reference (.json)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
              disabled={demoLoading}
              onClick={() => referenceInput.current?.click()}
              title="Load a copyright-safe SLR showcase bundle (.json) as an isolated reference project"
              type="button"
            >
              <FolderOpen size={14} />
              <span className="hidden xl:inline">Load SLR Reference (.json)</span>
              <span className="hidden sm:inline xl:hidden">Load Ref</span>
            </button>
            <button
              aria-label="Cite OpenLitReview"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              onClick={() => setCiteOpen(true)}
              type="button"
            >
              <Quote size={14} />
              <span className="hidden lg:inline">Cite</span>
            </button>
            <div className="relative" ref={cloudMenuRef}>
              <button
                aria-expanded={driveStatus.connected ? cloudOpen : undefined}
                aria-label="Cloud Sync"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[11px] font-semibold shadow-sm transition disabled:opacity-50 ${
                  driveStatus.connected
                    ? "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                }`}
                disabled={cloudBusy}
                onClick={() => {
                  if (driveStatus.connected) {
                    setCloudOpen((open) => !open);
                  } else {
                    setBackupMessage("Optional: add a Google OAuth 2.0 Web Client ID in Settings to enable Drive Cloud Sync. Local IndexedDB works without sign-in.");
                    openSettings();
                  }
                }}
                title={driveStatus.connected ? "Google Drive Cloud Sync" : "Optional: configure Google Drive Cloud Sync in Settings"}
                type="button"
              >
                {cloudBusy ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : driveStatus.connected ? (
                  <Cloud size={14} />
                ) : (
                  <CloudOff size={14} />
                )}
                <span className="hidden lg:inline">Cloud Sync</span>
                {driveStatus.connected && <ChevronDown size={12} />}
              </button>
              {driveStatus.connected && cloudOpen && (
                <div className="absolute right-0 z-40 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10">
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-600">
                    Google Drive connected
                  </div>
                  <button
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    disabled={!projectId || cloudBusy}
                    onClick={() => void handleSaveToDrive()}
                    type="button"
                  >
                    <Cloud size={14} className="text-sky-600" />
                    Save backup to Drive
                  </button>
                  <button
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    disabled={cloudBusy}
                    onClick={() => void handleOpenDriveRestore()}
                    type="button"
                  >
                    <RefreshCw size={14} className="text-indigo-600" />
                    Restore backup from Drive
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50"
                    onClick={() => {
                      disconnectGoogleDrive();
                      setCloudOpen(false);
                      setBackupMessage("Disconnected from Google Drive. Your local IndexedDB review is unchanged.");
                    }}
                    type="button"
                  >
                    <CloudOff size={14} />
                    Disconnect
                  </button>
                </div>
              )}
            </div>
            <button className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50" onClick={() => importInput.current?.click()} title="Import a full OpenLitReview backup (.json)">
              <ArrowUpFromLine size={14} />
              <span className="hidden md:inline">Import</span>
            </button>
            <button
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-700 shadow-sm transition hover:bg-emerald-100 disabled:opacity-50"
              disabled={!projectId}
              onClick={() => void handleExportShowcase()}
              title="Export copyright-safe showcase bundle (strips raw full PDF page text)"
              type="button"
            >
              <ArrowDownToLine size={14} />
              <span className="hidden 2xl:inline">Export Showcase Demo (.json)</span>
              <span className="hidden md:inline 2xl:hidden">Showcase JSON</span>
            </button>
            <button className="flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white shadow-sm transition hover:bg-slate-700" onClick={exportBackup}>
              <ArrowDownToLine size={14} />
              <span className="hidden sm:inline">Export backup</span>
              <span className="sm:hidden">Export</span>
            </button>
            <input accept="application/json,.json" className="hidden" onChange={importBackup} ref={importInput} type="file" />
            <input accept="application/json,.json" className="hidden" onChange={handleLoadReferenceFile} ref={referenceInput} type="file" />
          </div>
        </header>

        {(backupMessage || backupError || demoError) && (
          <div className={`mx-4 mt-4 flex items-center justify-between rounded-lg px-4 py-2.5 text-xs sm:mx-8 ${backupError || demoError ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`} role={backupError || demoError ? "alert" : "status"}>
            {backupError || demoError || backupMessage}
            <button aria-label="Dismiss message" className="ml-3 opacity-60 hover:opacity-100" onClick={() => { setBackupError(""); setBackupMessage(""); onDismissDemoError(); }}>
              <X size={14} />
            </button>
          </div>
        )}

        {isDemo && (
          <div className="mx-4 mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-950 sm:mx-8" role="status">
            {isShowcaseReference ? (
              <>
                <strong>SLR REFERENCE PROJECT — read-only showcase bundle.</strong> Raw full PDF page text has been stripped for copyright-safe sharing; metadata, DOIs, PRISMA counts, screening logs, verified short verbatim quotes, page numbers, and quality scores are preserved. This isolated project does not overwrite your active review.
              </>
            ) : (
              <>
                <strong>DEMO PROJECT — illustrative only.</strong> Paper excerpts are short page-one samples with human-verified extraction cells, paired AI-vs-Human screening logs, PRISMA exclusions, and confirmed quality scores so every chart populates organically. This separate project does not change your review.
              </>
            )}
          </div>
        )}
        <main className="mx-auto w-full max-w-[1200px] px-4 pb-10 pt-7 sm:px-8 sm:pt-9">{children}</main>
        <footer className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 px-4 py-6 text-xs text-slate-500 sm:px-8">
          <div>
            Created by{" "}
            <a
              className="font-semibold text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-indigo-600"
              href={GITHUB_REPO_URL}
              rel="noreferrer"
              target="_blank"
            >
              Abhishek Raj
            </a>
            {" · Open Source (MIT)"}
          </div>
          <div className="flex items-center gap-3">
            <a
              className="hover:text-indigo-600 hover:underline"
              href={GITHUB_REPO_URL}
              rel="noreferrer"
              target="_blank"
            >
              GitHub
            </a>
            <button
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              onClick={() => setCiteOpen(true)}
              type="button"
            >
              <Quote size={12} /> Cite OpenLitReview
            </button>
          </div>
        </footer>
      </div>

      {settingsOpen && (
        <SettingsModal
          driveSettings={driveSettings}
          driveStatus={driveStatus}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettings}
          setDriveSettings={setDriveSettings}
          settings={settings}
          setSettings={setSettings}
        />
      )}
      {citeOpen && <CiteModal onClose={() => setCiteOpen(false)} />}
      {driveBackupsModalOpen && (
        <DriveBackupsModal
          busy={cloudBusy}
          files={driveBackups}
          onClose={() => setDriveBackupsModalOpen(false)}
          onRestore={(file) => void handleRestoreDriveBackup(file)}
        />
      )}
    </div>
  );
}

function CiteModal({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState<"bibtex" | "apa" | null>(null);

  async function copyText(kind: "bibtex" | "apa", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        aria-labelledby="cite-title"
        aria-modal="true"
        className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/20 sm:p-7"
        role="dialog"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">Software citation · v1.0.0</div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900" id="cite-title">Cite OpenLitReview</h2>
            <p className="mt-1 text-xs text-slate-500">
              Matches <code>CITATION.cff</code>. Created by Abhishek Raj · Open Source (MIT).
            </p>
          </div>
          <button aria-label="Close citation dialog" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-600">BibTeX</span>
              <button
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
                onClick={() => void copyText("bibtex", CITATION_BIBTEX)}
                type="button"
              >
                {copied === "bibtex" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                {copied === "bibtex" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-800">{CITATION_BIBTEX}</pre>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-600">APA (7th ed.)</span>
              <button
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
                onClick={() => void copyText("apa", CITATION_APA)}
                type="button"
              >
                {copied === "apa" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                {copied === "apa" ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-800">{CITATION_APA}</p>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700" onClick={onClose} type="button">
            Done
          </button>
        </div>
      </section>
    </div>
  );
}

function DriveBackupsModal({
  busy,
  files,
  onClose,
  onRestore,
}: {
  busy: boolean;
  files: DriveFileSummary[];
  onClose: () => void;
  onRestore: (file: DriveFileSummary) => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        aria-labelledby="drive-backups-title"
        aria-modal="true"
        className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/20"
        role="dialog"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-sky-600">Google Drive · OpenLitReview</div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900" id="drive-backups-title">Restore backup from Drive</h2>
            <p className="mt-1 text-xs text-slate-500">Select a saved backup JSON to merge into your local IndexedDB workspace.</p>
          </div>
          <button aria-label="Close backups dialog" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>
        {files.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            No OpenLitReview backups were found in your Google Drive yet.
          </div>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {files.map((file) => (
              <li className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3" key={file.id}>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-800">{file.name}</div>
                  {file.modifiedTime && (
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      Updated {new Date(file.modifiedTime).toLocaleString()}
                    </div>
                  )}
                </div>
                <button
                  className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  disabled={busy}
                  onClick={() => onRestore(file)}
                  type="button"
                >
                  {busy ? "Restoring…" : "Restore"}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-5 flex justify-end">
          <button className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50" onClick={onClose} type="button">
            Close
          </button>
        </div>
      </section>
    </div>
  );
}

function SettingsModal({
  driveSettings,
  driveStatus,
  onClose,
  onSave,
  setDriveSettings,
  settings,
  setSettings,
}: {
  driveSettings: GoogleDriveSettings;
  driveStatus: DriveStatus;
  onClose: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  setDriveSettings: Dispatch<SetStateAction<GoogleDriveSettings>>;
  settings: LlmSettings;
  setSettings: Dispatch<SetStateAction<LlmSettings>>;
}) {
  const isOllama = settings.provider === "ollama";
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveFeedback, setDriveFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  async function handleConnectDrive() {
    setDriveConnecting(true);
    setDriveFeedback(null);
    try {
      saveGoogleDriveSettings(driveSettings);
      await connectGoogleDrive();
      setDriveFeedback({ tone: "ok", text: "Connected to Google Drive (access token kept in memory only)." });
    } catch (error) {
      setDriveFeedback({
        tone: "err",
        text: error instanceof Error ? error.message : "Could not connect to Google Drive.",
      });
    } finally {
      setDriveConnecting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section aria-labelledby="settings-title" aria-modal="true" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/20 sm:p-7" role="dialog">
        <div className="mb-6 flex items-start justify-between">
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">Bring your own key</div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900" id="settings-title">Workspace settings</h2>
            <p className="mt-1 text-xs text-slate-500">Keys are stored in this browser only, never in your review database or backup.</p>
          </div>
          <button aria-label="Close settings" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" onClick={onClose} type="button"><X size={18} /></button>
        </div>
        <form className="space-y-4" onSubmit={onSave}>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Provider</span>
            <select
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm"
              onChange={(event) => {
                const provider = event.target.value as LlmProvider;
                setSettings((current) => ({ ...current, provider, ...providerDefaults[provider] }));
              }}
              value={settings.provider}
            >
              <option value="gemini">Google Gemini (free tier)</option>
              <option value="groq">Groq / OpenAI-compatible</option>
              <option value="ollama">Ollama (local)</option>
            </select>
          </label>
          {!isOllama && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">API key</span>
              <input
                autoComplete="off"
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                onChange={(event) => setSettings((current) => ({ ...current, apiKey: event.target.value }))}
                placeholder="Paste your provider key"
                type="password"
                value={settings.apiKey}
              />
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Model</span>
            <input className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm" onChange={(event) => setSettings((current) => ({ ...current, model: event.target.value }))} required value={settings.model} />
          </label>
          {settings.provider !== "gemini" && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">API base URL</span>
              <input className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm" onChange={(event) => setSettings((current) => ({ ...current, baseUrl: event.target.value }))} required value={settings.baseUrl} />
              {isOllama && <span className="mt-1.5 block text-[11px] text-slate-400">Ollama must allow browser requests from this app’s origin.</span>}
            </label>
          )}

          <div className="border-t border-slate-200 pt-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-sky-600">Cloud Sync (Google Drive — Optional)</div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  100% optional. Uses scope <code>drive.file</code> and keeps the OAuth token in memory only.
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${driveStatus.connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                {driveStatus.connected ? "Connected" : "Not connected"}
              </span>
            </div>

            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Google OAuth 2.0 Web Client ID</span>
                <input
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  onChange={(event) => setDriveSettings((current) => ({ ...current, clientId: event.target.value }))}
                  placeholder="1234567890-abc.apps.googleusercontent.com"
                  type="text"
                  value={driveSettings.clientId}
                />
                <span className="mt-1 block text-[10px] text-slate-400">
                  Saved in localStorage. Falls back to <code>VITE_GOOGLE_CLIENT_ID</code> if left blank.
                </span>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Google Picker API Key (optional)</span>
                <input
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  onChange={(event) => setDriveSettings((current) => ({ ...current, apiKey: event.target.value }))}
                  placeholder="AIza... (optional for native Google Picker)"
                  type="password"
                  value={driveSettings.apiKey}
                />
                <span className="mt-1 block text-[10px] text-slate-400">
                  Falls back to <code>VITE_GOOGLE_API_KEY</code>. Without it, a built-in Drive PDF selector is used.
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {driveStatus.connected ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    onClick={() => {
                      disconnectGoogleDrive();
                      setDriveFeedback({ tone: "ok", text: "Disconnected from Google Drive." });
                    }}
                    type="button"
                  >
                    <CloudOff size={14} /> Disconnect
                  </button>
                ) : (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                    disabled={driveConnecting}
                    onClick={() => void handleConnectDrive()}
                    type="button"
                  >
                    {driveConnecting ? <LoaderCircle size={14} className="animate-spin" /> : <Cloud size={14} />}
                    {driveConnecting ? "Connecting…" : "Connect Google Drive"}
                  </button>
                )}
              </div>

              {driveFeedback && (
                <p className={`rounded-lg px-3 py-2 text-[11px] ${driveFeedback.tone === "err" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
                  {driveFeedback.text}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <button className="rounded-lg px-4 py-2.5 text-xs font-semibold text-slate-500 hover:bg-slate-100" onClick={onClose} type="button">Cancel</button>
            <button className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700" type="submit">
              <Check size={14} /> Save settings
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

const backupTables: readonly BackupTable[] = [
  "projects",
  "protocols",
  "papers",
  "intakeLogs",
  "screeningLogs",
  "extractions",
  "extractionColumns",
  "qualityRubrics",
  "qualityScores",
];

function isBackup(value: unknown): value is { version: 1 | 2 | 3; data: BackupData } {
  if (!isRecord(value) || value.format !== "openlitreview-backup" || (value.version !== 1 && value.version !== 2 && value.version !== 3)) {
    return false;
  }
  const version = value.version;
  const data = value.data;
  if (!isRecord(data)) return false;
  return backupTables.every((table) => {
    const rows: unknown = data[table];
    if (
      rows === undefined
      && (
        (table === "intakeLogs" && version === 1)
        || ((table === "extractionColumns" || table === "qualityRubrics") && version < 3)
      )
    ) {
      return true;
    }
    return Array.isArray(rows) && rows.every((row) => isRecord(row) && typeof row.id === "string");
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPdfPage(value: unknown): value is { page: number; text: string } {
  return isRecord(value) && typeof value.page === "number" && typeof value.text === "string";
}

function normalizeImportedPaper(value: unknown): PaperRecord {
  if (
    !isRecord(value)
    || typeof value.id !== "string"
    || typeof value.projectId !== "string"
    || typeof value.title !== "string"
  ) {
    throw new Error("The backup contains a paper record without a valid ID, project, or title.");
  }
  const sourceDb = typeof value.sourceDb === "string"
    ? value.sourceDb
    : typeof value.source === "string" ? value.source : "Imported backup";
  const pages = value.pages;
  if (
    pages !== undefined
    && (!Array.isArray(pages) || !pages.every(isPdfPage))
  ) {
    throw new Error(`Paper "${value.title}" has invalid page text in the backup.`);
  }
  const sourceDbs = Array.isArray(value.sourceDbs)
    ? [...new Set(value.sourceDbs.filter((source): source is string => typeof source === "string" && source.trim().length > 0))]
    : [];
  if (!sourceDbs.length) sourceDbs.push(sourceDb);
  return {
    id: value.id,
    projectId: value.projectId,
    title: value.title,
    authors: Array.isArray(value.authors) ? value.authors.filter((author): author is string => typeof author === "string") : [],
    year: typeof value.year === "number" ? value.year : null,
    doi: typeof value.doi === "string" ? value.doi : null,
    bibtexKey: typeof value.bibtexKey === "string" ? value.bibtexKey : null,
    abstract: typeof value.abstract === "string" ? value.abstract : "",
    source: typeof value.source === "string" ? value.source : sourceDb,
    sourceDb,
    sourceDbs,
    pdfFilename: typeof value.pdfFilename === "string" ? value.pdfFilename : null,
    ...(Array.isArray(pages) ? { pages: pages.filter(isPdfPage) } : {}),
    ...(typeof value.openAlexId === "string" ? { openAlexId: value.openAlexId } : {}),
    ...(typeof value.openAccessPdfUrl === "string" ? { openAccessPdfUrl: value.openAccessPdfUrl } : {}),
    ...(typeof value.isRetracted === "boolean" ? { isRetracted: value.isRetracted } : {}),
    ...(typeof value.venue === "string" ? { venue: value.venue } : {}),
    importedAt: typeof value.importedAt === "string" ? value.importedAt : new Date().toISOString(),
  };
}
