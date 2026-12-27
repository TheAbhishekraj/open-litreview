import { useState } from "react";
import {
  BarChart3,
  ClipboardList,
  Cloud,
  Download,
  FileCheck2,
  FileSearch,
  FlaskConical,
  KeyRound,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  PencilLine,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { logActivity } from "../lib/activityLog";
import { downloadUserGuideDocx } from "../lib/exportUserGuide";

const guideStages = [
  {
    num: "01",
    title: "Protocol",
    icon: FlaskConical,
    detail: "Define your PICOC framework, research questions, search strings, and inclusion/exclusion rules. Lock the protocol before intake.",
    accepts: "Optional BYOK AI draft assistant",
  },
  {
    num: "02",
    title: "Paper intake",
    icon: FileSearch,
    detail: "Search OpenAlex and Crossref directly in the browser, or import citation exports. Duplicates are merged automatically.",
    accepts: "CSV, BibTeX (.bib), RIS (.ris)",
  },
  {
    num: "03",
    title: "Screening",
    icon: ClipboardList,
    detail: "Stage A title & abstract review with standardized PRISMA exclusion reasons. Human confirmation is always required.",
    accepts: "Abstract metadata + advisory AI pre-screen",
  },
  {
    num: "04",
    title: "Full-text",
    icon: FileCheck2,
    detail: "Stage B eligibility review. Drag & drop PDFs with any original filename to auto-match by DOI or title locally.",
    accepts: "Bulk PDFs or optional Google Drive Picker",
  },
  {
    num: "05",
    title: "Extraction",
    icon: Layers3,
    detail: "Capture structured claims paired with verbatim PDF quotes and exact page numbers verified locally by Evidence Lock.",
    accepts: "Local extracted PDF page text",
  },
  {
    num: "06",
    title: "Quality appraisal",
    icon: ShieldCheck,
    detail: "Score included studies against a 5–7 item Kitchenham rubric (Yes = 1, Partial = 0.5, No = 0) with human sign-off.",
    accepts: "Human-confirmed scores + optional AI notes",
  },
  {
    num: "07",
    title: "Analytics",
    icon: BarChart3,
    detail: "Inspect deterministic PRISMA 2020 flow counts, YoY growth, source yield, quality heatmap, gap map, TF-IDF network, and κ.",
    accepts: "Exports SVG, PNG, CSV, XLSX, LaTeX",
  },
  {
    num: "08",
    title: "Drafting",
    icon: PencilLine,
    detail: "Generate grounded manuscript sections citing only verified evidence rows and computed tables, with live citation checks.",
    accepts: "Exports Markdown, LaTeX + BibTeX, DOCX, XLSX",
  },
] as const;

interface UserGuideModalProps {
  onClose: () => void;
  onLoadDemo: () => void;
  onNavigate?: (stepId: string) => void;
  demoLoading?: boolean;
}

export default function UserGuideModal({
  onClose,
  onLoadDemo,
  demoLoading = false,
}: UserGuideModalProps) {
  const [downloadingManual, setDownloadingManual] = useState(false);

  async function handleDownloadManual() {
    setDownloadingManual(true);
    try {
      await downloadUserGuideDocx();
      logActivity("success", "Downloaded OpenLitReview User Manual (.docx).");
    } catch (error) {
      logActivity("error", `Could not generate User Manual (.docx): ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setDownloadingManual(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="user-guide-title"
        aria-modal="true"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl shadow-slate-900/20"
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50/70 via-white to-cyan-50/60 px-6 py-5 sm:px-7">
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-600">
              Quick start manual · 8-stage workflow
            </div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl" id="user-guide-title">
              How to Use OpenLitReview
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
              A 100% client-side workspace for PRISMA 2020 systematic literature reviews. Your papers, notes, and PDFs stay inside your browser IndexedDB.
            </p>
          </div>
          <button
            aria-label="Close guide"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white hover:text-slate-700"
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 sm:px-7">
          <div className="grid gap-3 sm:grid-cols-2">
            {guideStages.map((stage) => {
              const Icon = stage.icon;
              return (
                <article
                  className="group rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 transition-all duration-200 hover:border-indigo-200 hover:bg-white hover:shadow-sm"
                  key={stage.num}
                >
                  <div className="flex items-start gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-indigo-600 to-cyan-600 text-white shadow-sm">
                      <Icon size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-[10px] font-bold text-indigo-500">{stage.num}</span>
                        <h3 className="text-xs font-bold text-slate-900">{stage.title}</h3>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{stage.detail}</p>
                      <div className="mt-2 inline-flex items-center rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200/70">
                        {stage.accepts}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                <LockKeyhole size={13} /> Evidence Lock
              </div>
              <p className="text-[11px] leading-relaxed text-emerald-900/80">
                Every extracted claim must link to a verbatim PDF quote and page number. Unmatched cells are blocked from analytics and drafting to prevent AI hallucinations.
              </p>
            </div>

            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-indigo-800">
                <KeyRound size={13} /> Zero-cost BYOK AI
              </div>
              <p className="text-[11px] leading-relaxed text-indigo-900/80">
                Connect your own Gemini free tier, Groq/OpenAI-compatible key, or local Ollama instance. Keys are stored only in browser <code>localStorage</code>.
              </p>
            </div>

            <div className="rounded-xl border border-sky-200/80 bg-sky-50/60 p-3.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-sky-800">
                <Cloud size={13} /> Optional Drive Sync
              </div>
              <p className="text-[11px] leading-relaxed text-sky-900/80">
                Sign in with Google only if you want Drive backups or direct PDF picking. Uses minimal <code>drive.file</code> scope with in-memory tokens only.
              </p>
            </div>
          </div>

          <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
            <strong>Sharing tip:</strong> Use <strong>Data → Showcase JSON</strong> to export a copyright-safe reference bundle (strips raw PDF page text while keeping DOIs, PRISMA counts, verified short quotes, and quality scores). Load it anytime via <strong>Data → Load SLR Reference (.json)</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-6 py-4 sm:px-7">
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all duration-200 hover:brightness-105 disabled:opacity-50"
              disabled={demoLoading}
              onClick={() => {
                onLoadDemo();
                onClose();
              }}
              type="button"
            >
              <Sparkles size={14} />
              {demoLoading ? "Loading demo…" : "Launch 5-Paper Demo"}
            </button>
            <button
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
              disabled={downloadingManual}
              onClick={() => void handleDownloadManual()}
              type="button"
            >
              {downloadingManual ? <LoaderCircle size={14} className="animate-spin" /> : <Download size={14} />}
              {downloadingManual ? "Generating…" : "Download User Manual (.docx)"}
            </button>
          </div>
          <button
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            onClick={onClose}
            type="button"
          >
            Got it
          </button>
        </div>
      </section>
    </div>
  );
}
