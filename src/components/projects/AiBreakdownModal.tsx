import React, { useEffect, useState } from 'react';
import { Category, CategoryKind, Project } from '../../types';
import { authenticatedFetch } from '../../utils/api';
import { formatYmd } from '../../utils/dateUtils';
import { ModalContainer } from '../modals/ModalContainer';

export interface EditableAiSubProject {
  include: boolean;
  title: string;
  deadline: string;
}

export interface EditableAiTask {
  include: boolean;
  title: string;
  subProjectIndex: number | null;
  durationMinutes: number;
  categoryKind: CategoryKind;
}

interface AiBreakdownModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  categories: Category[];
  onConfirmApply: (
    subProjects: Array<{ originalIndex: number; title: string; deadline: string | null }>,
    tasks: Array<{
      title: string;
      subProjectIndex: number | null;
      durationMinutes: number;
      categoryKind: CategoryKind;
    }>
  ) => Promise<void> | void;
}

export function AiBreakdownModal({
  isOpen,
  onClose,
  project,
  categories,
  onConfirmApply,
}: AiBreakdownModalProps) {
  const [goal, setGoal] = useState('');
  const [deadline, setDeadline] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [subProjects, setSubProjects] = useState<EditableAiSubProject[] | null>(null);
  const [tasks, setTasks] = useState<EditableAiTask[] | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setGoal(project.description || project.title || '');
    setDeadline(project.deadline || formatYmd(new Date(Date.now() + 14 * 86400000)));
    setError('');
    setWarning('');
    setSubProjects(null);
    setTasks(null);
  }, [isOpen, project]);

  const resolvedCategoryKind: CategoryKind = (() => {
    const cat = categories.find((c) => c.id === project.categoryId);
    return cat?.kind || 'other';
  })();

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = goal.trim();
    if (!trimmed) {
      setError('Please describe your goal before generating a breakdown.');
      return;
    }

    setIsGenerating(true);
    setError('');
    setWarning('');

    try {
      const res = await authenticatedFetch('/api/projects/ai-breakdown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: trimmed,
          deadline: deadline || null,
          projectId: project.id,
          projectTitle: project.title,
          categoryKind: resolvedCategoryKind,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Failed to generate AI breakdown.');
        return;
      }

      const nextSubs: EditableAiSubProject[] = (data.preview?.subProjects || []).map((sp: any) => ({
        include: true,
        title: String(sp.title || ''),
        deadline: sp.deadline || '',
      }));
      const nextTasks: EditableAiTask[] = (data.preview?.tasks || []).map((t: any) => ({
        include: true,
        title: String(t.title || ''),
        subProjectIndex: typeof t.subProjectIndex === 'number' ? t.subProjectIndex : null,
        durationMinutes: Number(t.durationMinutes) || 45,
        categoryKind: t.categoryKind || resolvedCategoryKind,
      }));

      setSubProjects(nextSubs);
      setTasks(nextTasks);
      if (data.warning) {
        setWarning(String(data.warning));
      }
    } catch (err: any) {
      setError(err?.message || 'Network error generating breakdown.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleConfirm = async () => {
    if (!subProjects || !tasks || isApplying) return;
    setIsApplying(true);
    setError('');
    try {
      const selectedSubs = subProjects
        .map((sp, idx) => ({
          originalIndex: idx,
          include: sp.include,
          title: sp.title.trim(),
          deadline: sp.deadline.trim() || null,
        }))
        .filter((sp) => sp.include && sp.title.length > 0)
        .map(({ originalIndex, title, deadline: d }) => ({ originalIndex, title, deadline: d }));

      const includedSubSet = new Set(selectedSubs.map((s) => s.originalIndex));

      const selectedTasks = tasks
        .filter((t) => t.include && t.title.trim().length > 0)
        .map((t) => ({
          title: t.title.trim(),
          subProjectIndex:
            t.subProjectIndex !== null && includedSubSet.has(t.subProjectIndex)
              ? t.subProjectIndex
              : null,
          durationMinutes: Math.max(5, Math.min(480, Math.round(Number(t.durationMinutes) || 45))),
          categoryKind: t.categoryKind,
        }));

      await onConfirmApply(selectedSubs, selectedTasks);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to apply breakdown.');
    } finally {
      setIsApplying(false);
    }
  };

  const selectedCount =
    (subProjects?.filter((s) => s.include && s.title.trim()).length || 0) +
    (tasks?.filter((t) => t.include && t.title.trim()).length || 0);

  return (
    <ModalContainer
      isOpen={isOpen}
      onClose={onClose}
      title="Break down with AI"
      badge={
        <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-[#8B5CF6] text-white border-2 border-black rounded flex items-center gap-1">
          <span className="material-symbols-outlined text-[12px] leading-none">auto_awesome</span>
          <span>AI BREAKDOWN</span>
        </span>
      }
      subtitle={project.title}
    >
      <div className="p-4 sm:p-5 space-y-4 font-display max-h-[82vh] overflow-y-auto">
        {error && (
          <div className="p-2.5 bg-rose-50 dark:bg-[#2A161D] border-2 border-rose-500 rounded-lg text-xs font-bold text-rose-700 dark:text-[#FB7185]">
            {error}
          </div>
        )}

        {!subProjects || !tasks ? (
          <form onSubmit={handleGenerate} className="space-y-3.5">
            <p className="text-xs font-medium text-slate-600 dark:text-[#9CA3AF]">
              Describe your goal and target deadline. You will review and edit every suggested
              sub-project and task before anything is added.
            </p>

            <div>
              <label
                htmlFor="ai-breakdown-goal"
                className="block text-[11px] font-black uppercase tracking-wider mb-1"
              >
                Goal & Context
              </label>
              <textarea
                id="ai-breakdown-goal"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                rows={3}
                maxLength={600}
                required
                placeholder="e.g. Complete 6-week summer speed and conditioning block culminating in a 150m time trial..."
                className="w-full px-3 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-bold outline-none focus:border-[#8B5CF6]"
              />
            </div>

            <div>
              <label
                htmlFor="ai-breakdown-deadline"
                className="block text-[11px] font-black uppercase tracking-wider mb-1"
              >
                Target Deadline
              </label>
              <input
                id="ai-breakdown-deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full px-3 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-mono font-bold outline-none focus:border-[#8B5CF6]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t-2 border-black/10 dark:border-white/10">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-black bg-white dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isGenerating}
                className="px-4 py-2 text-xs font-black uppercase bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-lg shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">
                  auto_awesome
                </span>
                <span>{isGenerating ? 'Generating Preview...' : 'Generate Preview'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {warning && (
              <div className="p-2.5 bg-amber-50 dark:bg-[#292312] border-2 border-amber-500 rounded-lg text-[11px] font-bold text-amber-900 dark:text-amber-300">
                {warning}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-[#D1D5DB]">
                  Proposed Sub-Projects ({subProjects.filter((s) => s.include).length}/
                  {subProjects.length})
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setSubProjects(null);
                    setTasks(null);
                  }}
                  className="text-[11px] font-black text-[#8B5CF6] hover:underline cursor-pointer"
                >
                  Edit Goal
                </button>
              </div>
              <div className="space-y-2">
                {subProjects.map((sp, idx) => (
                  <div
                    key={idx}
                    className={`p-2 rounded-lg border-2 border-black dark:border-[#383F50] flex items-center gap-2 ${
                      sp.include
                        ? 'bg-[#FCF9F8] dark:bg-[#10141C]'
                        : 'bg-slate-100/60 dark:bg-[#161922] opacity-55'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={sp.include}
                      onChange={(e) => {
                        const copy = [...subProjects];
                        copy[idx] = { ...copy[idx], include: e.target.checked };
                        setSubProjects(copy);
                      }}
                      className="w-4 h-4 accent-[#8B5CF6] shrink-0"
                    />
                    <input
                      type="text"
                      value={sp.title}
                      onChange={(e) => {
                        const copy = [...subProjects];
                        copy[idx] = { ...copy[idx], title: e.target.value };
                        setSubProjects(copy);
                      }}
                      className="flex-1 min-w-0 bg-transparent text-xs font-bold outline-none"
                    />
                    <input
                      type="date"
                      value={sp.deadline}
                      onChange={(e) => {
                        const copy = [...subProjects];
                        copy[idx] = { ...copy[idx], deadline: e.target.value };
                        setSubProjects(copy);
                      }}
                      className="px-1.5 py-1 bg-white dark:bg-[#1E232E] border border-black/30 dark:border-[#383F50] rounded text-[10px] font-mono font-bold"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-[#D1D5DB] mb-2">
                Proposed Tasks ({tasks.filter((t) => t.include).length}/{tasks.length})
              </h4>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {tasks.map((t, idx) => (
                  <div
                    key={idx}
                    className={`p-2 rounded-lg border-2 border-black dark:border-[#383F50] space-y-1.5 ${
                      t.include
                        ? 'bg-white dark:bg-[#10141C]'
                        : 'bg-slate-100/60 dark:bg-[#161922] opacity-55'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={t.include}
                        onChange={(e) => {
                          const copy = [...tasks];
                          copy[idx] = { ...copy[idx], include: e.target.checked };
                          setTasks(copy);
                        }}
                        className="w-4 h-4 accent-[#8B5CF6] shrink-0"
                      />
                      <input
                        type="text"
                        value={t.title}
                        onChange={(e) => {
                          const copy = [...tasks];
                          copy[idx] = { ...copy[idx], title: e.target.value };
                          setTasks(copy);
                        }}
                        className="flex-1 min-w-0 bg-transparent text-xs font-bold outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-6">
                      <select
                        value={t.subProjectIndex === null ? '' : String(t.subProjectIndex)}
                        onChange={(e) => {
                          const val = e.target.value === '' ? null : Number(e.target.value);
                          const copy = [...tasks];
                          copy[idx] = { ...copy[idx], subProjectIndex: val };
                          setTasks(copy);
                        }}
                        className="px-2 py-0.5 text-[10px] font-bold bg-[#F6F3F2] dark:bg-[#1E232E] border border-black/40 dark:border-[#383F50] rounded"
                      >
                        <option value="">Root Project</option>
                        {subProjects.map((sp, spIdx) => (
                          <option key={spIdx} value={String(spIdx)}>
                            {sp.title || `Sub-project ${spIdx + 1}`}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1 text-[10px] font-mono font-bold">
                        <input
                          type="number"
                          min={5}
                          max={480}
                          value={t.durationMinutes}
                          onChange={(e) => {
                            const copy = [...tasks];
                            copy[idx] = {
                              ...copy[idx],
                              durationMinutes: parseInt(e.target.value, 10) || 30,
                            };
                            setTasks(copy);
                          }}
                          className="w-14 px-1.5 py-0.5 bg-[#F6F3F2] dark:bg-[#1E232E] border border-black/40 dark:border-[#383F50] rounded"
                        />
                        <span>min</span>
                      </div>
                      <span className="px-1.5 py-0.5 text-[9px] font-black uppercase bg-slate-200 dark:bg-[#2A3346] rounded border border-black/20">
                        {t.categoryKind}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t-2 border-black/10 dark:border-white/10">
              <span className="text-[11px] font-bold text-slate-500 dark:text-[#9CA3AF]">
                {selectedCount} items selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-black bg-white dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={isApplying || selectedCount === 0}
                  className="px-4 py-2 text-xs font-black uppercase bg-[#34D399] hover:bg-emerald-400 text-[#062E1E] border-2 border-black rounded-lg shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[15px] leading-none">check</span>
                  <span>{isApplying ? 'Creating...' : 'Confirm & Create Selected'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ModalContainer>
  );
}
