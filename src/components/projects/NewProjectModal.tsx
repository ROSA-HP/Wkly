import React, { useEffect, useState } from 'react';
import { AllowedColorName, Category, Project, ProjectStatus } from '../../types';
import { ALLOWED_COLOR_LIST, COLOR_NAME_THEMES } from '../../utils/colorThemes';
import { formatYmd } from '../../utils/dateUtils';
import { PROJECT_ICON_OPTIONS } from '../../utils/projectUtils';
import { ModalContainer } from '../modals/ModalContainer';

export interface CreateProjectPayload {
  title: string;
  description: string;
  categoryId: string | null;
  color: AllowedColorName;
  icon: string;
  status: ProjectStatus;
  startDate: string | null;
  deadline: string | null;
  parentId: string | null;
}

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  parentProject?: Project | null;
  onCreateProject: (payload: CreateProjectPayload) => Promise<void> | void;
}

export function NewProjectModal({
  isOpen,
  onClose,
  categories,
  parentProject = null,
  onCreateProject,
}: NewProjectModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [color, setColor] = useState<AllowedColorName>('Lavender');
  const [hasCustomColor, setHasCustomColor] = useState(false);
  const [icon, setIcon] = useState<string>('folder');
  const [status, setStatus] = useState<ProjectStatus>('active');
  const [startDate, setStartDate] = useState<string>(() => formatYmd(new Date()));
  const [deadline, setDeadline] = useState<string>('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTitle('');
    setDescription('');
    setStatus('active');
    setStartDate(formatYmd(new Date()));
    setDeadline(parentProject?.deadline || '');
    setError('');
    setHasCustomColor(false);

    if (parentProject) {
      setCategoryId(parentProject.categoryId || categories[0]?.id || '');
      setColor(parentProject.color || 'Lavender');
      setIcon(parentProject.icon || 'folder');
    } else {
      const defaultCat = categories[0];
      setCategoryId(defaultCat?.id || '');
      setColor(defaultCat?.color || 'Lavender');
      setIcon(
        defaultCat?.kind === 'training'
          ? 'fitness_center'
          : defaultCat?.kind === 'studying'
          ? 'school'
          : 'folder'
      );
    }
  }, [isOpen, parentProject, categories]);

  const handleCategoryChange = (nextCatId: string) => {
    setCategoryId(nextCatId);
    if (!hasCustomColor && !parentProject) {
      const cat = categories.find((c) => c.id === nextCatId);
      if (cat?.color) setColor(cat.color);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Project title is required.');
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      await onCreateProject({
        title: trimmed,
        description: description.trim(),
        categoryId: categoryId || null,
        color,
        icon,
        status,
        startDate: startDate || null,
        deadline: deadline || null,
        parentId: parentProject ? parentProject.id : null,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create project.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalContainer
      isOpen={isOpen}
      onClose={onClose}
      title={parentProject ? 'New Sub-Project' : 'New Project'}
      badge={
        <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-[#8B5CF6] text-white border-2 border-black rounded">
          {parentProject ? 'SUB-PROJECT' : 'NEW PROJECT'}
        </span>
      }
      subtitle={parentProject ? `Inside "${parentProject.title}"` : 'Track milestones, tasks & deadlines'}
    >
      <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-3.5 font-display max-h-[82vh] overflow-y-auto">
        {error && (
          <div className="p-2.5 bg-rose-50 dark:bg-[#2A161D] border-2 border-rose-500 rounded-lg text-xs font-bold text-rose-700 dark:text-[#FB7185]">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="new-project-title"
            className="block text-[11px] font-black uppercase tracking-wider mb-1"
          >
            Title
          </label>
          <input
            id="new-project-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={parentProject ? 'e.g. Week 1 Basics' : 'e.g. Summer Training'}
            required
            maxLength={200}
            className="w-full px-3 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-bold outline-none focus:border-[#8B5CF6]"
          />
        </div>

        <div>
          <label
            htmlFor="new-project-desc"
            className="block text-[11px] font-black uppercase tracking-wider mb-1"
          >
            Description
          </label>
          <textarea
            id="new-project-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="Key goal, scope, or milestone overview..."
            className="w-full px-3 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-medium outline-none focus:border-[#8B5CF6]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="new-project-category"
              className="block text-[11px] font-black uppercase tracking-wider mb-1"
            >
              Category
            </label>
            <select
              id="new-project-category"
              value={categoryId}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="w-full px-2.5 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-bold outline-none focus:border-[#8B5CF6]"
            >
              <option value="">Uncategorized</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="new-project-status"
              className="block text-[11px] font-black uppercase tracking-wider mb-1"
            >
              Status
            </label>
            <select
              id="new-project-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
              className="w-full px-2.5 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-bold outline-none focus:border-[#8B5CF6]"
            >
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="new-project-start"
              className="block text-[11px] font-black uppercase tracking-wider mb-1"
            >
              Start Date
            </label>
            <input
              id="new-project-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-2.5 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-mono font-bold outline-none focus:border-[#8B5CF6]"
            />
          </div>

          <div>
            <label
              htmlFor="new-project-deadline"
              className="block text-[11px] font-black uppercase tracking-wider mb-1"
            >
              Deadline
            </label>
            <input
              id="new-project-deadline"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="w-full px-2.5 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-mono font-bold outline-none focus:border-[#8B5CF6]"
            />
          </div>
        </div>

        <div>
          <span className="block text-[11px] font-black uppercase tracking-wider mb-1.5">
            Project Color
          </span>
          <div className="flex flex-wrap gap-2">
            {ALLOWED_COLOR_LIST.map((col) => {
              const theme = COLOR_NAME_THEMES[col];
              const selected = color === col;
              return (
                <button
                  key={col}
                  type="button"
                  onClick={() => {
                    setColor(col);
                    setHasCustomColor(true);
                  }}
                  title={col}
                  aria-label={`Select color ${col}`}
                  className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                    theme.swatchBg
                  } ${
                    selected
                      ? 'border-black dark:border-white scale-115 ring-2 ring-[#8B5CF6]'
                      : 'border-black/50 hover:scale-105'
                  }`}
                />
              );
            })}
          </div>
        </div>

        <div>
          <span className="block text-[11px] font-black uppercase tracking-wider mb-1.5">
            Icon
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {PROJECT_ICON_OPTIONS.map((opt) => {
              const selected = icon === opt.icon || icon === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIcon(opt.icon)}
                  className={`px-2 py-1.5 rounded-lg border-2 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[#8B5CF6] text-white border-black shadow-[1.5px_1.5px_0px_#000]'
                      : 'bg-[#FCF9F8] dark:bg-[#10141C] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-100 dark:hover:bg-[#1E232E]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px] leading-none">
                    {opt.icon}
                  </span>
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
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
            disabled={isSaving}
            className="px-4 py-2 text-xs font-black uppercase bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-lg shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-50"
          >
            {isSaving ? 'Creating...' : parentProject ? 'Add Sub-Project' : 'Create Project'}
          </button>
        </div>
      </form>
    </ModalContainer>
  );
}
