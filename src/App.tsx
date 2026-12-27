import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  ClipboardCheck,
  FileText,
  FileSearch,
  Info,
  LoaderCircle,
  LockKeyhole,
  Plus,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import ErrorBoundary from "./components/ErrorBoundary";
import Layout from "./components/Layout";
import { db, ensureDefaultProject, type ProjectRecord, type ProtocolRecord } from "./db/schema";
import { logActivity } from "./lib/activityLog";
import { loadDemoProject, loadShowcaseReference } from "./lib/demoProject";
import { refineProtocol } from "./lib/llm";
import { emptyProtocolDraft, type ProtocolDraft } from "./types/protocol";

const IntakePage = lazy(() => import("./modules/intake/IntakePage"));
const ScreeningPage = lazy(() => import("./modules/screening/ScreeningPage"));
const ExtractionPage = lazy(() => import("./modules/extraction/ExtractionPage"));
const QualityPage = lazy(() => import("./modules/extraction/QualityPage"));
const AnalyticsPage = lazy(() => import("./modules/analytics/AnalyticsPage"));
const DraftingPage = lazy(() => import("./modules/drafting/DraftingPage"));

const picocLabels = [
  { key: "population", label: "Population", prompt: "Who or what is being studied?", color: "bg-sky-500" },
  { key: "intervention", label: "Intervention", prompt: "Which intervention, exposure, or approach?", color: "bg-violet-500" },
  { key: "comparison", label: "Comparison", prompt: "Compared with what? Use N/A if not applicable.", color: "bg-amber-500" },
  { key: "outcome", label: "Outcome", prompt: "Which outcomes or effects matter?", color: "bg-emerald-500" },
  { key: "context", label: "Context", prompt: "In which setting or circumstances?", color: "bg-rose-400" },
] as const;

export default function App() {
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolRecord | null>(null);
  const [protocolId, setProtocolId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProtocolDraft>(emptyProtocolDraft);
  const [lockedAt, setLockedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rationale, setRationale] = useState("");
  const [activeStep, setActiveStep] = useState("protocol");
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);

  const loadProject = useCallback(async () => {
    setLoading(true);
    try {
      const activeProject = await ensureDefaultProject();
      const protocols = await db.protocols.where("projectId").equals(activeProject.id).toArray();
      protocols.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
      const latest: ProtocolRecord | undefined = protocols[0];
      setProject(activeProject);
      setDemoError("");
      setActiveProtocol(latest ?? null);
      if (latest) {
        setProtocolId(latest.id);
        setLockedAt(latest.lockedAt);
        setDraft({
          problemStatement: latest.problemStatement,
          picoc: latest.picoc,
          researchQuestions: latest.researchQuestions,
          searchStrings: latest.searchStrings,
          inclusionCriteria: latest.inclusionCriteria,
          exclusionCriteria: latest.exclusionCriteria,
          startYear: latest.startYear,
          endYear: latest.endYear,
        });
      } else {
        setProtocolId(null);
        setLockedAt(null);
        setDraft(emptyProtocolDraft());
      }
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load this review from IndexedDB.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProject();
    const handleImport = () => { void loadProject(); };
    window.addEventListener("openlitreview:backup-imported", handleImport);
    return () => window.removeEventListener("openlitreview:backup-imported", handleImport);
  }, [loadProject]);

  const lockRequirements = useMemo(() => getLockRequirements(draft), [draft]);

  function updateDraft<K extends keyof ProtocolDraft>(key: K, value: ProtocolDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setNotice("");
    setError("");
  }

  async function askAssistant() {
    setAiLoading(true);
    setError("");
    setNotice("");
    try {
      const refined = await refineProtocol(draft.problemStatement);
      setDraft({
        problemStatement: refined.problemStatement,
        picoc: refined.picoc,
        researchQuestions: refined.researchQuestions.length ? refined.researchQuestions : [""],
        searchStrings: refined.searchStrings.length ? refined.searchStrings : [""],
        inclusionCriteria: refined.inclusionCriteria.length ? refined.inclusionCriteria : [""],
        exclusionCriteria: refined.exclusionCriteria.length ? refined.exclusionCriteria : [""],
        startYear: refined.startYear,
        endYear: refined.endYear,
      });
      setRationale(refined.rationale ?? "");
      setNotice("AI draft ready. Review and edit every field before saving or locking.");
    } catch (assistantError) {
      setError(assistantError instanceof Error ? assistantError.message : "The AI assistant could not complete this request.");
    } finally {
      setAiLoading(false);
    }
  }

  async function persistProtocol(lock: boolean) {
    setError("");
    setNotice("");
    if (!project) return;
    if (lockedAt) {
      setError("This protocol is locked. Create a new project to draft a different protocol.");
      return;
    }
    if (lock && lockRequirements.length) {
      setError(`Complete these fields before locking: ${lockRequirements.join(", ")}.`);
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const existing = protocolId ? await db.protocols.get(protocolId) : undefined;
      const record: ProtocolRecord = {
        ...draft,
        researchQuestions: nonEmpty(draft.researchQuestions),
        searchStrings: nonEmpty(draft.searchStrings),
        inclusionCriteria: nonEmpty(draft.inclusionCriteria),
        exclusionCriteria: nonEmpty(draft.exclusionCriteria),
        id: protocolId ?? crypto.randomUUID(),
        projectId: project.id,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        lockedAt: lock ? now : null,
      };
      await db.transaction("rw", db.protocols, db.projects, async () => {
        await db.protocols.put(record);
        await db.projects.update(project.id, { updatedAt: now });
      });
      setProject((current) => current ? { ...current, updatedAt: now } : current);
      setProtocolId(record.id);
      setLockedAt(record.lockedAt);
      setActiveProtocol(record);
      setNotice(lock ? "Protocol locked and saved to this device." : "Draft saved to this device.");
      if (lock) logActivity("success", "Protocol locked and saved locally.");
      window.dispatchEvent(new CustomEvent("openlitreview:progress-changed"));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save the protocol to IndexedDB.");
    } finally {
      setSaving(false);
    }
  }

  function navigate(step: string) {
    setActiveStep(step);
  }

  async function loadDemo() {
    setDemoLoading(true);
    setDemoError("");
    setError("");
    setNotice("");
    try {
      const demo = await loadDemoProject();
      setProject(demo.project);
      setActiveProtocol(demo.protocol);
      setProtocolId(demo.protocol.id);
      setLockedAt(demo.protocol.lockedAt);
      setDraft({
        problemStatement: demo.protocol.problemStatement,
        picoc: demo.protocol.picoc,
        researchQuestions: demo.protocol.researchQuestions,
        searchStrings: demo.protocol.searchStrings,
        inclusionCriteria: demo.protocol.inclusionCriteria,
        exclusionCriteria: demo.protocol.exclusionCriteria,
        startYear: demo.protocol.startYear,
        endYear: demo.protocol.endYear,
      });
      setActiveStep("analytics");
    } catch (loadError) {
      setDemoError(loadError instanceof Error ? loadError.message : "Could not load the demo review.");
    } finally {
      setDemoLoading(false);
    }
  }

  function returnFromDemo() {
    setActiveStep("protocol");
    void loadProject();
  }

  async function loadReference(rawJson: string) {
    setDemoLoading(true);
    setDemoError("");
    setError("");
    setNotice("");
    try {
      const refProject = await loadShowcaseReference(rawJson);
      setProject(refProject.project);
      setActiveProtocol(refProject.protocol);
      if (refProject.protocol) {
        setProtocolId(refProject.protocol.id);
        setLockedAt(refProject.protocol.lockedAt);
        setDraft({
          problemStatement: refProject.protocol.problemStatement,
          picoc: refProject.protocol.picoc,
          researchQuestions: refProject.protocol.researchQuestions,
          searchStrings: refProject.protocol.searchStrings,
          inclusionCriteria: refProject.protocol.inclusionCriteria,
          exclusionCriteria: refProject.protocol.exclusionCriteria,
          startYear: refProject.protocol.startYear,
          endYear: refProject.protocol.endYear,
        });
      } else {
        setProtocolId(null);
        setLockedAt(null);
        setDraft(emptyProtocolDraft());
      }
      setActiveStep("analytics");
    } catch (loadError) {
      setDemoError(loadError instanceof Error ? loadError.message : "Could not load the SLR reference bundle.");
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <Layout
      activeStep={activeStep}
      demoError={demoError}
      demoLoading={demoLoading}
      guideOpen={guideOpen}
      isDemo={project?.isDemo === true}
      isProtocolLocked={Boolean(lockedAt)}
      isShowcaseReference={project?.isShowcaseReference === true}
      onDismissDemoError={() => setDemoError("")}
      onGuideOpenChange={setGuideOpen}
      onLoadDemo={() => void loadDemo()}
      onLoadReference={(rawJson) => void loadReference(rawJson)}
      onNavigate={navigate}
      onReturnFromDemo={returnFromDemo}
      projectId={project?.id ?? null}
      projectName={project?.name ?? "Loading review…"}
    >
      <ErrorBoundary resetKey={`${activeStep}:${project?.id ?? ""}`}>
      {activeStep === "protocol" ? (
        <ProtocolPage
          aiLoading={aiLoading}
          draft={draft}
          error={error}
          lockedAt={lockedAt}
          lockRequirements={lockRequirements}
          loading={loading}
          notice={notice}
          rationale={rationale}
          saving={saving}
          onAskAssistant={askAssistant}
          onDraftChange={updateDraft}
          onOpenGuide={() => setGuideOpen(true)}
          onPersist={persistProtocol}
        />
      ) : activeStep === "search" ? (
        project ? (
          <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading paper intake…</div>}>
            <IntakePage projectId={project.id} protocol={activeProtocol?.lockedAt ? activeProtocol : null} />
          </Suspense>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading your review…</div>
        )
      ) : activeStep === "screening" || activeStep === "full-text" ? (
        project ? (
          <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading screening queue…</div>}>
            <ScreeningPage
              onNavigate={navigate}
              projectId={project.id}
              protocol={activeProtocol?.lockedAt ? activeProtocol : null}
              stage={activeStep === "screening" ? "title-abstract" : "full-text"}
            />
          </Suspense>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading your review…</div>
        )
      ) : activeStep === "extraction" ? (
        project ? (
          <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading evidence extraction…</div>}>
            <ExtractionPage projectId={project.id} />
          </Suspense>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading your review…</div>
        )
      ) : activeStep === "quality" ? (
        project ? (
          <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading quality appraisal…</div>}>
            <QualityPage projectId={project.id} />
          </Suspense>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading your review…</div>
        )
      ) : activeStep === "analytics" ? (
        project ? (
          <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading organic analytics…</div>}>
            <AnalyticsPage projectId={project.id} protocol={activeProtocol} />
          </Suspense>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading your review…</div>
        )
      ) : activeStep === "drafting" ? (
        project ? (
          <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading grounded drafting…</div>}>
            <DraftingPage projectId={project.id} protocol={activeProtocol} />
          </Suspense>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading your review…</div>
        )
      ) : (
        <ComingSoonPage step={activeStep} onReturn={() => setActiveStep("protocol")} />
      )}
      </ErrorBoundary>
    </Layout>
  );
}

function ProtocolPage({
  aiLoading,
  draft,
  error,
  lockedAt,
  lockRequirements,
  loading,
  notice,
  rationale,
  saving,
  onAskAssistant,
  onDraftChange,
  onOpenGuide,
  onPersist,
}: {
  aiLoading: boolean;
  draft: ProtocolDraft;
  error: string;
  lockedAt: string | null;
  lockRequirements: string[];
  loading: boolean;
  notice: string;
  rationale: string;
  saving: boolean;
  onAskAssistant: () => void;
  onDraftChange: <K extends keyof ProtocolDraft>(key: K, value: ProtocolDraft[K]) => void;
  onOpenGuide: () => void;
  onPersist: (lock: boolean) => Promise<void>;
}) {
  const readOnly = Boolean(lockedAt);
  return (
    <div>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-indigo-100">01</span>
            Study design
            <span className="text-slate-300">/</span>
            PRISMA-P
          </div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900 sm:text-[32px]">Protocol — PICOC &amp; PRISMA-P</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-500">
            Define your review question and eligibility rules before searching. A clear protocol makes every later decision traceable.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <button
              className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
              onClick={onOpenGuide}
              type="button"
            >
              New here? Open 8-Step Guide
            </button>
          )}
          <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-semibold text-slate-500 shadow-sm">
            {readOnly ? <LockKeyhole size={13} className="text-emerald-600" /> : <CircleHelp size={13} className="text-indigo-500" />}
            {readOnly ? "Protocol locked" : "Draft · not yet locked"}
          </div>
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <ProgressCard icon={<FileText size={16} />} label="Protocol status" value={readOnly ? "Locked" : "In progress"} sub={lockedAt ? `Since ${new Date(lockedAt).toLocaleDateString()}` : "Save a draft at any time"} accent={readOnly ? "emerald" : "indigo"} />
        <ProgressCard icon={<ClipboardCheck size={16} />} label="Review framework" value="PICOC" sub="Population · Intervention · Comparison · Outcome · Context" accent="blue" />
        <ProgressCard icon={<CheckCircle2 size={16} />} label="Researcher approval" value="Required" sub="AI suggestions remain editable drafts" accent="amber" />
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          <LoaderCircle className="mx-auto mb-2 animate-spin" size={20} /> Loading your local review…
        </div>
      ) : (
        <>
          {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700" role="alert">{error}</div>}
          {notice && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700" role="status">{notice}</div>}

          <section className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
            <SectionHeading number="01" title="Problem statement" hint="Start with the gap, uncertainty, or challenge your review will address." />
            <textarea
              className="mt-5 min-h-28 w-full resize-y rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm leading-relaxed text-slate-700 placeholder:text-slate-400 disabled:bg-slate-100"
              disabled={readOnly}
              onChange={(event) => onDraftChange("problemStatement", event.target.value)}
              placeholder="e.g. Despite growing use of AI in higher education, evidence about its effect on student learning outcomes is fragmented across disciplines…"
              value={draft.problemStatement}
            />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5 sm:px-4">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white text-indigo-600 shadow-sm"><Sparkles size={15} /></span>
                <div>
                  <div className="text-xs font-bold text-slate-700">Protocol drafting assistant</div>
                  <p className="mt-0.5 max-w-lg text-[11px] leading-relaxed text-slate-500">Generate a first-pass PICOC, questions, searches, and criteria. Verify and approve every suggestion yourself.</p>
                </div>
              </div>
              <button className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50" disabled={readOnly || aiLoading || !draft.problemStatement.trim()} onClick={onAskAssistant}>
                {aiLoading ? <LoaderCircle className="animate-spin" size={14} /> : <WandSparkles size={14} />}
                {aiLoading ? "Drafting…" : "Refine with AI"}
              </button>
            </div>
            {rationale && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500"><span className="font-semibold text-slate-600">AI rationale: </span>{rationale}</p>}
          </section>

          <section className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
            <SectionHeading number="02" title="PICOC framework" hint="Use specific, searchable concepts. State when a comparison is not applicable." />
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {picocLabels.map((item, index) => (
                <label className={index === picocLabels.length - 1 ? "sm:col-span-2" : ""} key={item.key}>
                  <span className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <span className={`h-2 w-2 rounded-full ${item.color}`} />
                    {item.label}
                  </span>
                  <input
                    className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700 placeholder:text-slate-400 disabled:bg-slate-100"
                    disabled={readOnly}
                    onChange={(event) => onDraftChange("picoc", { ...draft.picoc, [item.key]: event.target.value })}
                    placeholder={item.prompt}
                    value={draft.picoc[item.key]}
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
            <SectionHeading number="03" title="Research questions" hint="Keep each question answerable from the evidence you plan to collect." />
            <StringList
              disabled={readOnly}
              items={draft.researchQuestions}
              onChange={(items) => onDraftChange("researchQuestions", items)}
              placeholder="e.g. What learning outcomes are associated with AI-assisted tutoring?"
              addLabel="Add research question"
            />
          </section>

          <section className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-7">
            <SectionHeading number="04" title="Search strategy" hint="Draft database-ready Boolean strings; adapt syntax for each selected source." />
            <StringList
              disabled={readOnly}
              items={draft.searchStrings}
              onChange={(items) => onDraftChange("searchStrings", items)}
              placeholder={'("artificial intelligence" OR "generative AI") AND ("higher education" OR universit*)'}
              addLabel="Add search string"
              multiline
            />
            <div className="mt-5 grid gap-5 border-t border-slate-100 pt-5 sm:grid-cols-2">
              <CriteriaList
                disabled={readOnly}
                items={draft.inclusionCriteria}
                onChange={(items) => onDraftChange("inclusionCriteria", items)}
                title="Inclusion criteria"
                placeholder="e.g. Peer-reviewed empirical studies in English"
                tone="emerald"
              />
              <CriteriaList
                disabled={readOnly}
                items={draft.exclusionCriteria}
                onChange={(items) => onDraftChange("exclusionCriteria", items)}
                title="Exclusion criteria"
                placeholder="e.g. Editorials, protocols, or studies outside the target context"
                tone="rose"
              />
            </div>
            <div className="mt-5 border-t border-slate-100 pt-5">
              <div className="mb-2 text-xs font-semibold text-slate-700">Publication date range</div>
              <div className="flex flex-wrap items-center gap-3">
                <YearInput disabled={readOnly} label="From" value={draft.startYear} onChange={(value) => onDraftChange("startYear", value)} />
                <span className="text-xs text-slate-400">to</span>
                <YearInput disabled={readOnly} label="To" value={draft.endYear} onChange={(value) => onDraftChange("endYear", value)} />
                <span className="text-[10px] text-slate-400">Inclusive publication years</span>
              </div>
            </div>
          </section>

          <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5">
            <Info className="mt-0.5 shrink-0 text-amber-600" size={16} />
            <p className="text-[11px] leading-relaxed text-amber-900/80">
              <span className="font-bold">Human approval gate.</span> AI output is an unverified draft, not a research decision. Check the PICOC, search syntax, and eligibility rules with your review team before locking; a locked protocol is read-only.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:px-6">
            <div className="text-[11px] leading-relaxed text-slate-500">
              {lockedAt ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700"><CheckCircle2 size={14} /> Locked {new Date(lockedAt).toLocaleString()}</span>
              ) : lockRequirements.length ? (
                <span>Complete {lockRequirements.length} required {lockRequirements.length === 1 ? "field" : "fields"} to lock this protocol.</span>
              ) : (
                <span>Ready for researcher approval. Your protocol is stored locally.</span>
              )}
            </div>
            <div className="flex gap-2">
              <button className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50" disabled={readOnly || saving || loading} onClick={() => void onPersist(false)}>
                {saving ? "Saving…" : "Save draft"}
              </button>
              <button className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45" disabled={readOnly || saving || loading || lockRequirements.length > 0} onClick={() => void onPersist(true)}>
                <LockKeyhole size={14} /> Lock protocol
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ProgressCard({ icon, label, value, sub, accent }: { icon: ReactNode; label: string; value: string; sub: string; accent: "indigo" | "blue" | "amber" | "emerald" }) {
  const colors = {
    indigo: "bg-indigo-50 text-indigo-600",
    blue: "bg-sky-50 text-sky-600",
    amber: "bg-amber-50 text-amber-600",
    emerald: "bg-emerald-50 text-emerald-600",
  };
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)] sm:p-5">
      <div className="flex items-start gap-3">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${colors[accent]}`}>{icon}</span>
        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-slate-400">{label}</div>
          <div className="mt-1 text-sm font-bold text-slate-800">{value}</div>
          <div className="mt-1 text-[10px] leading-relaxed text-slate-400">{sub}</div>
        </div>
      </div>
    </div>
  );
}

function SectionHeading({ number, title, hint }: { number: string; title: string; hint: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-[10px] font-bold text-slate-500">{number}</span>
      <div>
        <h2 className="text-sm font-bold text-slate-800">{title}</h2>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{hint}</p>
      </div>
    </div>
  );
}

function StringList({
  disabled,
  items,
  onChange,
  placeholder,
  addLabel,
  multiline = false,
}: {
  disabled: boolean;
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
  addLabel: string;
  multiline?: boolean;
}) {
  return (
    <div className="mt-4 space-y-2.5">
      {items.map((item, index) => (
        <div className="flex items-start gap-2" key={index}>
          <span className="mt-3.5 grid h-5 w-5 shrink-0 place-items-center rounded-md bg-slate-100 text-[9px] font-bold text-slate-500">{index + 1}</span>
          {multiline ? (
            <textarea className="min-h-20 flex-1 resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs leading-relaxed text-slate-700 placeholder:text-slate-400 disabled:bg-slate-100" disabled={disabled} onChange={(event) => onChange(items.map((current, itemIndex) => itemIndex === index ? event.target.value : current))} placeholder={placeholder} value={item} />
          ) : (
            <input className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 placeholder:text-slate-400 disabled:bg-slate-100" disabled={disabled} onChange={(event) => onChange(items.map((current, itemIndex) => itemIndex === index ? event.target.value : current))} placeholder={placeholder} value={item} />
          )}
        </div>
      ))}
      {!disabled && <button className="ml-7 inline-flex items-center gap-1.5 rounded-md py-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800" onClick={() => onChange([...items, ""])}><Plus size={13} /> {addLabel}</button>}
    </div>
  );
}

function CriteriaList({
  disabled,
  items,
  onChange,
  title,
  placeholder,
  tone,
}: {
  disabled: boolean;
  items: string[];
  onChange: (items: string[]) => void;
  title: string;
  placeholder: string;
  tone: "emerald" | "rose";
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700">
        <span className={`h-2 w-2 rounded-full ${tone === "emerald" ? "bg-emerald-500" : "bg-rose-400"}`} />
        {title}
      </div>
      <StringList disabled={disabled} items={items} onChange={onChange} placeholder={placeholder} addLabel={`Add ${title.toLowerCase().replace(" criteria", " criterion")}`} />
    </div>
  );
}

function YearInput({ disabled, label, value, onChange }: { disabled: boolean; label: string; value: number | null; onChange: (value: number | null) => void }) {
  return (
    <label className="flex items-center gap-2 text-[11px] text-slate-500">
      {label}
      <input
        className="w-24 rounded-lg border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-100"
        disabled={disabled}
        max="2100"
        min="1900"
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
        placeholder="YYYY"
        type="number"
        value={value ?? ""}
      />
    </label>
  );
}

function ComingSoonPage({ step, onReturn }: { step: string; onReturn: () => void }) {
  const labels: Record<string, { title: string; description: string; icon: typeof FileSearch }> = {
    search: { title: "Search strategy", description: "Record sources and run reproducible searches against your locked protocol.", icon: FileText },
    screening: { title: "Title & abstract screening", description: "Screen citations with transparent, human-approved inclusion decisions.", icon: CircleHelp },
    "full-text": { title: "Full-text eligibility", description: "Record full-text decisions and reasons for exclusion.", icon: FileText },
    extraction: { title: "Evidence extraction", description: "Capture findings with a verified quotation and PDF page for every claim.", icon: ClipboardCheck },
    quality: { title: "Quality appraisal", description: "Assess included studies using an explicit Kitchenham checklist.", icon: CheckCircle2 },
  };
  const page = labels[step] ?? labels.search;
  const Icon = page.icon;
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="max-w-md text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><Icon size={24} /></span>
        <div className="mt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">Planned workflow step</div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{page.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">{page.description}</p>
        <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-medium text-slate-500"><Info size={12} /> Coming in a later phase</div>
        <button className="mx-auto mt-6 flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700" onClick={onReturn}>Return to protocol <ArrowRight size={14} /></button>
      </div>
    </div>
  );
}

function getLockRequirements(draft: ProtocolDraft): string[] {
  const missing: string[] = [];
  if (!draft.problemStatement.trim()) missing.push("problem statement");
  for (const item of picocLabels) {
    if (!draft.picoc[item.key].trim()) missing.push(item.label);
  }
  if (!nonEmpty(draft.researchQuestions).length) missing.push("at least one research question");
  if (!nonEmpty(draft.searchStrings).length) missing.push("at least one search string");
  if (!nonEmpty(draft.inclusionCriteria).length) missing.push("at least one inclusion criterion");
  if (!nonEmpty(draft.exclusionCriteria).length) missing.push("at least one exclusion criterion");
  if (draft.startYear === null || draft.endYear === null) {
    missing.push("publication date range");
  } else if (
    !Number.isInteger(draft.startYear)
    || !Number.isInteger(draft.endYear)
    || draft.startYear < 1900
    || draft.endYear > 2100
    || draft.startYear > draft.endYear
  ) {
    missing.push("a valid publication date range");
  }
  return missing;
}

function nonEmpty(items: string[]): string[] {
  return items.map((item) => item.trim()).filter(Boolean);
}
