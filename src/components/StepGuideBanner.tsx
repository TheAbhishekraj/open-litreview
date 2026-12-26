import { useEffect, useState } from "react";
import { Lightbulb, X } from "lucide-react";

const STORAGE_PREFIX = "openlitreview.step-tip-dismissed.";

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

export default function StepGuideBanner({ step }: { step: string }) {
  const entry = stepTips[step];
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
      className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-indigo-200/70 bg-gradient-to-r from-indigo-50/75 via-white to-cyan-50/55 px-4 py-2.5 text-xs text-slate-700 shadow-[0_1px_4px_rgba(15,23,42,0.03)] transition-all duration-200"
      role="note"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-indigo-100 text-indigo-600">
          <Lightbulb size={13} />
        </span>
        <p className="truncate sm:whitespace-normal">
          <span className="font-semibold text-slate-900">{entry.tip}</span>{" "}
          <span className="text-slate-500">{entry.next}</span>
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
