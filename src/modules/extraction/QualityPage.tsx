import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, LoaderCircle, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import PaginationBar from "../../components/PaginationBar";
import type { PaperRecord, QualityCriterion, QualityScoreCriterion } from "../../db/schema";
import { preScoreQuality } from "../../lib/llm";
import {
  loadExtractionWorkspace,
  qualityRubricSignature,
  saveAiQualitySuggestions,
  saveHumanQualityAssessment,
  saveRubric,
  type ExtractionWorkspace,
} from "./extractionStorage";

interface QualityPageProps {
  projectId: string;
}

interface CriterionDraft {
  score: string;
  note: string;
}

const qualityOptions = [
  { value: "0", label: "0 · No" },
  { value: "0.5", label: "0.5 · Partial" },
  { value: "1", label: "1 · Yes" },
];

export default function QualityPage({ projectId }: QualityPageProps) {
  const [workspace, setWorkspace] = useState<ExtractionWorkspace | null>(null);
  const [criteriaDraft, setCriteriaDraft] = useState<QualityCriterion[]>([]);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, CriterionDraft>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [paperQuery, setPaperQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const reload = useCallback(async () => {
    const next = await loadExtractionWorkspace(projectId);
    setWorkspace(next);
    setCriteriaDraft(next.rubric.criteria);
  }, [projectId]);

  useEffect(() => {
    void reload().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "Could not load the Kitchenham rubric.");
    });
    const handleImport = () => {
      void reload().catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not reload the quality rubric after backup import.");
      });
    };
    window.addEventListener("openlitreview:backup-imported", handleImport);
    return () => window.removeEventListener("openlitreview:backup-imported", handleImport);
  }, [reload]);

  async function saveCriteria() {
    setBusy((current) => ({ ...current, rubric: true }));
    setError("");
    setNotice("");
    try {
      const rubric = await saveRubric(projectId, criteriaDraft);
      setWorkspace((current) => current ? { ...current, rubric } : current);
      setCriteriaDraft(rubric.criteria);
      setNotice("Kitchenham criteria saved in IndexedDB.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save the quality rubric.");
    } finally {
      setBusy((current) => ({ ...current, rubric: false }));
    }
  }

  function addCriterion() {
    if (criteriaDraft.length >= 7) return;
    setCriteriaDraft((current) => [...current, { id: crypto.randomUUID(), question: "" }]);
  }

  async function runAiScoring(paper: PaperRecord) {
    const criteria = workspace?.rubric.criteria ?? [];
    if (criteria.length < 5 || criteria.length > 7) {
      setError("Save a rubric with 5 to 7 criteria before AI pre-scoring.");
      return;
    }
    setBusy((current) => ({ ...current, [paper.id]: true }));
    setError("");
    setNotice("");
    try {
      const suggestions = await preScoreQuality(
        paper.title,
        paper.authors ?? [],
        paper.year,
        paper.abstract ?? "",
        paper.pages ?? [],
        criteria.map((criterion) => ({ criterionId: criterion.id, question: criterion.question })),
      );
      const score = await saveAiQualitySuggestions(projectId, paper, criteria, suggestions);
      setWorkspace((current) => current
        ? { ...current, scores: [...current.scores.filter((item) => item.id !== score.id), score] }
        : current);
      setNotice(`AI quality suggestions saved for ${paper.title}. Review or override every score, then confirm it yourself.`);
    } catch (scoreError) {
      setError(scoreError instanceof Error ? scoreError.message : "AI quality pre-scoring failed.");
    } finally {
      setBusy((current) => ({ ...current, [paper.id]: false }));
    }
  }

  function getScore(paper: PaperRecord) {
    return workspace?.scores.find((score) => score.paperId === paper.id);
  }

  function getCriterionScore(paper: PaperRecord, criterion: QualityCriterion): QualityScoreCriterion | undefined {
    return (getScore(paper)?.criteria ?? []).find((item) => item.criterionId === criterion.id && item.question === criterion.question);
  }

  function getDraft(paper: PaperRecord, criterion: QualityCriterion): CriterionDraft {
    const current = getCriterionScore(paper, criterion);
    const key = `${paper.id}:${criterion.id}`;
    return scoreDrafts[key] ?? {
      score: current?.score === null || current?.score === undefined ? "" : String(current.score),
      note: current?.note ?? "",
    };
  }

  function updateScoreDraft(paper: PaperRecord, criterion: QualityCriterion, patch: Partial<CriterionDraft>) {
    const key = `${paper.id}:${criterion.id}`;
    const existing = getDraft(paper, criterion);
    setScoreDrafts((current) => ({ ...current, [key]: { ...existing, ...patch } }));
  }

  function applyAiDraft(paper: PaperRecord) {
    const score = getScore(paper);
    if (
      !score
      || score.rubricSignature !== qualityRubricSignature(workspace?.rubric.criteria ?? [])
      || (score.criteria ?? []).some((item) => item.aiScore === null || item.aiScore === undefined)
    ) {
      setError("Run AI pre-scoring for every current criterion before applying suggestions.");
      return;
    }
    setScoreDrafts((current) => {
      const next = { ...current };
      for (const criterion of workspace?.rubric.criteria ?? []) {
        const item = (score.criteria ?? []).find((entry) => entry.criterionId === criterion.id);
        if (item?.aiScore !== null && item?.aiScore !== undefined) {
          const key = `${paper.id}:${criterion.id}`;
          next[key] = { ...getDraft(paper, criterion), score: String(item.aiScore) };
        }
      }
      return next;
    });
    setNotice("AI scores copied into an editable draft. Nothing is final until you confirm the human assessment.");
  }

  async function confirmAssessment(paper: PaperRecord) {
    setBusy((current) => ({ ...current, [`confirm:${paper.id}`]: true }));
    setError("");
    setNotice("");
    try {
      const criteria: QualityScoreCriterion[] = (workspace?.rubric.criteria ?? []).map((criterion) => {
        const current = getCriterionScore(paper, criterion);
        const draft = getDraft(paper, criterion);
        return {
          criterionId: criterion.id,
          question: criterion.question,
          score: draft.score === "" ? null : Number(draft.score),
          note: draft.note,
          aiScore: current?.aiScore ?? null,
          aiJustification: current?.aiJustification ?? "",
        };
      });
      const record = await saveHumanQualityAssessment(projectId, paper, criteria);
      setWorkspace((current) => current
        ? { ...current, scores: [...current.scores.filter((item) => item.id !== record.id), record] }
        : current);
      setScoreDrafts((current) => {
        const next = { ...current };
        for (const criterion of workspace?.rubric.criteria ?? []) delete next[`${paper.id}:${criterion.id}`];
        return next;
      });
      setNotice(`Human quality assessment confirmed for ${paper.title}.`);
      window.dispatchEvent(new CustomEvent("openlitreview:progress-changed"));
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : "Could not confirm this quality assessment.");
    } finally {
      setBusy((current) => ({ ...current, [`confirm:${paper.id}`]: false }));
    }
  }

  return (
    <div>
      <div className="mb-6">
        <div className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-600">
          <span className="mr-2 rounded-md bg-indigo-100 px-2 py-1">06</span>
          Kitchenham appraisal
        </div>
        <h1 className="text-[26px] font-bold tracking-tight text-slate-900">Quality Assessment</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-500">
          Configure five to seven criteria. AI scores are suggestions only; each paper requires an explicit human-confirmed assessment.
        </p>
      </div>

      {(error || notice) && (
        <div className={`mb-4 rounded-xl px-4 py-3 text-xs ${error ? "border border-rose-200 bg-rose-50 text-rose-700" : "border border-emerald-200 bg-emerald-50 text-emerald-700"}`} role={error ? "alert" : "status"}>
          {error || notice}
        </div>
      )}

      <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-800">Configured Kitchenham criteria</h2>
            <p className="mt-1 text-[11px] text-slate-500">Yes = 1 · Partial = 0.5 · No = 0. Rubrics are saved per review project.</p>
          </div>
          <div className="flex gap-2">
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40" disabled={workspace === null || criteriaDraft.length >= 7} onClick={addCriterion} type="button">
              <Plus size={13} /> Add criterion
            </button>
            <button className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled={workspace === null || busy.rubric} onClick={() => void saveCriteria()} type="button">
              {busy.rubric ? <LoaderCircle className="animate-spin" size={13} /> : <Save size={13} />} Save rubric
            </button>
          </div>
        </div>
        <div className="mt-4 space-y-2">
          {criteriaDraft.map((criterion, index) => (
            <div className="flex items-center gap-2" key={criterion.id}>
              <span className="w-6 text-center text-[10px] font-bold text-slate-400">{index + 1}</span>
              <input
                aria-label={`Quality criterion ${index + 1}`}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                onChange={(event) => setCriteriaDraft((current) => current.map((item) => item.id === criterion.id ? { ...item, question: event.target.value } : item))}
                value={criterion.question}
              />
              <button
                aria-label={`Remove quality criterion ${index + 1}`}
                className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                disabled={workspace === null || criteriaDraft.length <= 5}
                onClick={() => setCriteriaDraft((current) => current.filter((item) => item.id !== criterion.id))}
                type="button"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
        {(criteriaDraft.length < 5 || criteriaDraft.length > 7) && (
          <p className="mt-2 text-xs font-medium text-rose-700">A valid rubric must have 5 to 7 criteria.</p>
        )}
      </section>

      {workspace === null ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          <LoaderCircle className="mx-auto mb-2 animate-spin" size={18} /> Loading quality records…
        </div>
      ) : workspace.papers.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <AlertCircle className="mx-auto text-amber-600" size={23} />
          <h2 className="mt-3 text-lg font-bold text-slate-800">No eligible studies yet</h2>
          <p className="mt-1 text-sm text-slate-500">Quality appraisal is available after human Include decisions at both screening stages.</p>
        </div>
      ) : (() => {
        const confirmedCount = workspace.papers.filter((p) => Boolean(getScore(p)?.humanConfirmedAt)).length;
        const q = paperQuery.trim().toLowerCase();
        const filteredPapers = q
          ? workspace.papers.filter((paper) => (
              paper.title.toLowerCase().includes(q)
              || (paper.authors ?? []).some((a) => a.toLowerCase().includes(q))
              || String(paper.year ?? "").includes(q)
            ))
          : workspace.papers;
        const totalPages = Math.max(1, Math.ceil(filteredPapers.length / pageSize));
        const safePage = Math.min(page, totalPages);
        const visiblePapers = filteredPapers.slice((safePage - 1) * pageSize, safePage * pageSize);

        return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <input
              aria-label="Search papers for quality appraisal"
              className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:bg-white"
              onChange={(event) => { setPaperQuery(event.target.value); setPage(1); }}
              placeholder="Search studies by title, author, or year…"
              type="search"
              value={paperQuery}
            />
            <span className="tabular-nums rounded-full bg-indigo-50 px-3 py-1.5 text-[11px] font-bold text-indigo-700">
              {confirmedCount} / {workspace.papers.length} confirmed
            </span>
          </div>

          <PaginationBar
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            page={safePage}
            pageSize={pageSize}
            totalItems={filteredPapers.length}
          />

          {visiblePapers.map((paper) => {
            const score = getScore(paper);
            const currentRubricSignature = qualityRubricSignature(workspace.rubric.criteria);
            const sameRubric = score?.rubricSignature === currentRubricSignature;
            const draftChanged = (workspace.rubric.criteria).some((criterion) => {
              const draft = scoreDrafts[`${paper.id}:${criterion.id}`];
              if (!draft) return false;
              const saved = getCriterionScore(paper, criterion);
              return draft.score !== (saved?.score === null || saved?.score === undefined ? "" : String(saved.score))
                || draft.note !== (saved?.note ?? "");
            });
            const confirmed = Boolean(score?.humanConfirmedAt && sameRubric && !draftChanged);
            const scoredValues = workspace.rubric.criteria.map((criterion) => getDraft(paper, criterion).score);
            const allScored = scoredValues.every((value) => value === "0" || value === "0.5" || value === "1");
            const runningTotal = scoredValues.reduce((sum, value) => sum + (value === "" ? 0 : Number(value)), 0);
            return (
              <article className="rounded-2xl border border-slate-200 bg-white p-5" key={paper.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{paper.title}</h2>
                    <p className="mt-1 text-xs text-slate-500">{(paper.authors ?? []).join(", ") || "Author not recorded"}{paper.year ? ` · ${paper.year}` : ""}</p>
                    <p className="tabular-nums mt-1 text-[11px] font-semibold text-indigo-700">
                      Running score: {runningTotal.toFixed(1)} / {workspace.rubric.criteria.length.toFixed(1)}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${confirmed ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
                    {confirmed ? "HUMAN CONFIRMED" : "HUMAN CONFIRMATION REQUIRED"}
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 disabled:opacity-50" disabled={Boolean(busy[paper.id])} onClick={() => void runAiScoring(paper)} type="button">
                    {busy[paper.id] ? <LoaderCircle className="animate-spin" size={14} /> : <Sparkles size={14} />} AI pre-score
                  </button>
                  <button
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40"
                    disabled={!score || !(score.criteria ?? []).length || (score.criteria ?? []).some((item) => item.aiScore === null || item.aiScore === undefined)}
                    onClick={() => applyAiDraft(paper)}
                    title={!score || !(score.criteria ?? []).length ? "Run AI pre-score first to generate draft scores" : "Copy AI suggested scores into the editable pills"}
                    type="button"
                  >
                    Use AI scores as editable draft
                  </button>
                </div>
                <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100">
                  {workspace.rubric.criteria.map((criterion) => {
                    const suggestion = getCriterionScore(paper, criterion);
                    const draft = getDraft(paper, criterion);
                    return (
                      <section className="grid gap-3 p-4 md:grid-cols-[1fr_240px]" key={criterion.id}>
                        <div>
                          <h3 className="text-xs font-semibold leading-relaxed text-slate-800">{criterion.question}</h3>
                          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                            <span className="font-semibold text-indigo-700">AI suggestion: </span>
                            {suggestion?.aiScore === null || suggestion?.aiScore === undefined
                              ? "Not scored"
                              : `${scoreLabel(suggestion.aiScore)}${suggestion.aiJustification ? ` — ${suggestion.aiJustification}` : ""}`}
                          </p>
                          <label className="mt-2 block">
                            <span className="sr-only">Human rationale for {criterion.question}</span>
                            <input
                              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[11px]"
                              onChange={(event) => updateScoreDraft(paper, criterion, { note: event.target.value })}
                              placeholder="Human rationale or evidence note (optional)"
                              value={draft.note}
                            />
                          </label>
                        </div>
                        <div>
                          <span className="mb-1.5 block text-[10px] font-semibold text-slate-500">Human score · required</span>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label={criterion.question}>
                            {qualityOptions.map((option) => {
                              const selected = draft.score === option.value;
                              const activeStyle = option.value === "1"
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : option.value === "0.5"
                                  ? "border-amber-500 bg-amber-500 text-white"
                                  : "border-rose-600 bg-rose-600 text-white";
                              return (
                                <button
                                  aria-pressed={selected}
                                  className={`rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                    selected ? activeStyle : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                  }`}
                                  key={option.value}
                                  onClick={() => updateScoreDraft(paper, criterion, { score: option.value })}
                                  type="button"
                                >
                                  {option.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </section>
                    );
                  })}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-500">
                    {allScored ? "Ready to save. Confirming records your human assessment for this paper." : `Select a score for all ${workspace.rubric.criteria.length} criteria to enable confirmation.`}
                  </p>
                  <button
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={Boolean(busy[`confirm:${paper.id}`]) || !allScored}
                    onClick={() => void confirmAssessment(paper)}
                    title={!allScored ? `Select a score for all ${workspace.rubric.criteria.length} criteria first` : "Confirm and save human quality assessment"}
                    type="button"
                  >
                    {busy[`confirm:${paper.id}`] ? <LoaderCircle className="animate-spin" size={14} /> : <Check size={14} />} Confirm human assessment
                  </button>
                </div>
              </article>
            );
          })}
          {filteredPapers.length > pageSize && (
            <PaginationBar
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              page={safePage}
              pageSize={pageSize}
              totalItems={filteredPapers.length}
            />
          )}
        </div>
        );
      })()}
    </div>
  );
}

function scoreLabel(score: number): string {
  if (score === 1) return "Yes · 1";
  if (score === 0.5) return "Partial · 0.5";
  return "No · 0";
}
