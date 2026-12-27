import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  Info,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  clearActivityLog,
  getActivityLog,
  subscribeActivityLog,
  type ActivityEntry,
} from "../lib/activityLog";

interface ActivityLogDrawerProps {
  onClose: () => void;
  onOpenSettings?: () => void;
  onOpenGuide?: () => void;
}

const faqs = [
  {
    q: "Why is 'Draft section' failing in Step 08?",
    a: "Add your own free-tier Gemini, Groq/OpenAI-compatible key, or local Ollama URL in Settings. Keys stay in browser localStorage only.",
  },
  {
    q: "Why is Evidence Lock marking a cell unverified?",
    a: "Every claim needs an exact verbatim quote matching the selected PDF page. Check for PDF line-break typos or click 'Manually verify against PDF'.",
  },
  {
    q: "How do I move my review between laptops?",
    a: "Use Data → Export Backup (.json) and Import Backup on the other device, or enable optional Google Drive Cloud Sync in Settings.",
  },
  {
    q: "How does 'Showcase JSON' stay copyright-safe?",
    a: "It strips raw full PDF page text while preserving metadata, DOIs, PRISMA counts, screening logs, verified short verbatim quotes, and quality scores.",
  },
];

export default function ActivityLogDrawer({
  onClose,
  onOpenSettings,
  onOpenGuide,
}: ActivityLogDrawerProps) {
  const [entries, setEntries] = useState<ActivityEntry[]>(getActivityLog);
  const [tab, setTab] = useState<"activity" | "help">("activity");

  useEffect(() => {
    return subscribeActivityLog(() => setEntries(getActivityLog()));
  }, []);

  return (
    <div className="fixed inset-0 z-50">
      <button
        aria-label="Close activity and help drawer"
        className="absolute inset-0 h-full w-full bg-slate-950/35 backdrop-blur-[1px]"
        onClick={onClose}
        type="button"
      />
      <aside
        aria-labelledby="activity-drawer-title"
        aria-modal="true"
        className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl shadow-slate-900/20"
        role="dialog"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">
              Workspace log · Troubleshooting
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-slate-900" id="activity-drawer-title">
              Activity &amp; Help
            </h2>
          </div>
          <button
            aria-label="Close drawer"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-2.5">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
            <button
              className={`rounded-md px-3 py-1.5 transition ${tab === "activity" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              onClick={() => setTab("activity")}
              type="button"
            >
              Activity ({entries.length})
            </button>
            <button
              className={`rounded-md px-3 py-1.5 transition ${tab === "help" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              onClick={() => setTab("help")}
              type="button"
            >
              Help &amp; FAQ
            </button>
          </div>
          {tab === "activity" && entries.length > 0 && (
            <button
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-600"
              onClick={clearActivityLog}
              type="button"
            >
              <Trash2 size={12} /> Clear
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === "activity" ? (
            entries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                No recent events yet. Actions like locking your protocol, importing CSV/PDFs, confirming decisions, exporting backups, or sync alerts will appear here.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {entries.map((entry) => (
                  <li className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3" key={entry.id}>
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 shrink-0">{levelIcon(entry.level)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium leading-relaxed text-slate-800">{entry.message}</p>
                        {entry.hint && (
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{entry.hint}</p>
                        )}
                        <div className="tabular-nums mt-1 text-[10px] text-slate-400">
                          {new Date(entry.timestamp).toLocaleString()}
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className="space-y-3">
              {faqs.map((item) => (
                <article className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5" key={item.q}>
                  <h3 className="flex items-start gap-2 text-xs font-bold text-slate-900">
                    <HelpCircle size={13} className="mt-0.5 shrink-0 text-indigo-500" />
                    <span>{item.q}</span>
                  </h3>
                  <p className="mt-1.5 pl-5 text-[11px] leading-relaxed text-slate-600">{item.a}</p>
                </article>
              ))}
              <div className="flex flex-wrap gap-2 pt-2">
                {onOpenGuide && (
                  <button
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    onClick={() => {
                      onClose();
                      onOpenGuide();
                    }}
                    type="button"
                  >
                    Open 8-Step Guide
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    type="button"
                  >
                    Open AI &amp; Drive Settings
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function levelIcon(level: ActivityEntry["level"]) {
  switch (level) {
    case "success":
      return <CheckCircle2 size={14} className="text-emerald-600" />;
    case "warning":
      return <TriangleAlert size={14} className="text-amber-600" />;
    case "error":
      return <AlertCircle size={14} className="text-rose-600" />;
    default:
      return <Info size={14} className="text-indigo-500" />;
  }
}
