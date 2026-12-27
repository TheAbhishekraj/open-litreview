import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Lightbulb, X } from "lucide-react";

const STORAGE_PREFIX = "openlitreview.step-tip-dismissed.";

const stepOrder: Array<{ id: string; num: string; label: string }> = [
  { id: "protocol", num: "01", label: "Protocol" },
  { id: "search", num: "02", label: "Paper intake" },
  { id: "screening", num: "03", label: "Screening" },
  { id: "full-text", num: "04", label: "Full-text" },
  { id: "extraction", num: "05", label: "Extraction" },
  { id: "quality", num: "06", label: "Quality appraisal" },
  { id: "analytics", num: "07", label: "Analytics" },
  { id: "drafting", num: "08", label: "Drafting" },
];

const stepTips: Record<string, { tip: string; next: string }> = {
  protocol: {
    tip: "Fill in your problem statement, PICOC fields, search strings, and criteria, then lock the protocol.",
    next: "Unlocks Paper intake & screening.",
  },
  search: {
    tip: "Search OpenAlex/Crossref or import CSV, BibTeX, or RIS files—duplicates are merged automatically.",
    next: "Feeds Stage A screening.",
  },
  screening: {
    tip: "Review titles & abstracts and confirm Include/Exclude decisions with PRISMA exclusion reasons.",
    next: "Included papers move to Stage B.",
  },
  "full-text": {
    tip: "Drag & drop PDFs (any filename) or pick from Google Drive to auto-match by DOI/title before deciding.",
    next: "Included papers unlock Extraction & Quality.",
  },
  extraction: {
    tip: "Every claim needs a verbatim PDF quote and page number verified by Evidence Lock.",
    next: "Verified rows populate Analytics & Drafting.",
  },
  quality: {
    tip: "Score each included paper across your Kitchenham criteria and click Confirm human assessment.",
    next: "Lights up the Quality heatmap in Analytics.",
  },
  analytics: {
    tip: "All PRISMA counts, charts, κ, and tables update deterministically from verified IndexedDB records.",
    next: "Export SVG/PNG/CSV/XLSX/LaTeX or draft in Step 08.",
  },
  drafting: {
    tip: "Select verified evidence rows and computed tables to draft grounded text with live citation checks.",
    next: "Export Markdown, LaTeX + BibTeX, DOCX, or XLSX.",
  },
};

export default function StepGuideBanner({
  step,
  isProtocolLocked = false,
}: {
  step: string;
  isProtocolLocked?: boolean;
}) {
  const lockedProtocolTip = step === "protocol" && isProtocolLocked;
  const entry = lockedProtocolTip
    ? {
      tip: "Protocol is locked and read-only.",
      next: "Your criteria are active—continue to Step 02 (Paper intake) to search or import studies.",
    }
    : stepTips[step];
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(`${STORAGE_PREFIX}${step}`) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(`${STORAGE_PREFIX}${step}`) === "1");
    } catch {
      setDismissed(false);
    }
  }, [step]);

  if (!entry || dismissed) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${step}`, "1");
    } catch {
      // Ignore storage quota errors.
    }
  }

  return (
    <div
      className={`mb-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs shadow-[0_1px_4px_rgba(15,23,42,0.03)] transition-all duration-200 ${
        lockedProtocolTip
          ? "border-emerald-200/80 bg-gradient-to-r from-emerald-50/80 via-white to-teal-50/50 text-emerald-950"
          : "border-indigo-200/70 bg-gradient-to-r from-indigo-50/75 via-white to-cyan-50/55 text-slate-700"
      }`}
      role="note"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${
          lockedProtocolTip ? "bg-emerald-100 text-emerald-700" : "bg-indigo-100 text-indigo-600"
        }`}>
          {lockedProtocolTip ? <CheckCircle2 size={13} /> : <Lightbulb size={13} />}
        </span>
        <p className="truncate sm:whitespace-normal">
          <span className="font-semibold text-slate-900">{entry.tip}</span>{" "}
          <span className={lockedProtocolTip ? "text-emerald-800/80" : "text-slate-500"}>{entry.next}</span>
        </p>
      </div>
      <button
        aria-label="Dismiss step tip"
        className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
        onClick={dismiss}
        type="button"
      >
        <X size={13} />
      </button>
    </div>
  );
}

export function StepFooterNav({
  activeStep,
  onNavigate,
}: {
  activeStep: string;
  onNavigate: (step: string) => void;
}) {
  const index = stepOrder.findIndex((item) => item.id === activeStep);
  if (index < 0 || index >= stepOrder.length - 1) return null;
  const next = stepOrder[index + 1];
  const prev = index > 0 ? stepOrder[index - 1] : null;

  return (
    <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3.5 shadow-sm sm:px-5">
      {prev ? (
        <button
          className="text-xs font-semibold text-slate-500 transition-colors hover:text-slate-800"
          onClick={() => onNavigate(prev.id)}
          type="button"
        >
          ← Back to Step {prev.num} · {prev.label}
        </button>
      ) : (
        <span className="text-[11px] text-slate-400">Step 01 of 08</span>
      )}
      <button
        className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all duration-200 hover:brightness-105"
        onClick={() => onNavigate(next.id)}
        type="button"
      >
        Continue to Step {next.num} · {next.label}
        <ArrowRight size={14} />
      </button>
    </div>
  );
}
