import { useMemo, useState } from 'react';
import { AllowedColorName, Category, CategoryKind, Task } from '../../types';
import {
  ALLOWED_COLOR_LIST,
  COLOR_NAME_THEMES,
  getCategoryMaterialIcon,
} from '../../utils/colorThemes';
import { ModalContainer } from '../modals/ModalContainer';

interface CategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  tasks: Task[];
  onCreateCategory: (payload: {
    name: string;
    color: AllowedColorName;
    icon: string;
    kind: CategoryKind;
  }) => Promise<Category | null>;
  onUpdateCategory: (
    categoryId: string,
    patch: Partial<Pick<Category, 'name' | 'color' | 'icon' | 'kind'>>
  ) => Promise<Category | null>;
  onDeleteCategory: (categoryId: string, reassignTo?: string) => Promise<boolean>;
}

const COLOR_SWATCH_BG: Record<AllowedColorName, string> = {
  Pink: 'bg-[#FFD1DC]',
  Blue: 'bg-[#BAE6FD]',
  Green: 'bg-[#BBF7D0]',
  Yellow: 'bg-[#FEF08A]',
  Lavender: 'bg-[#E9D5FF]',
  Peach: 'bg-[#FED7AA]',
  Mint: 'bg-[#A7F3D0]',
  Coral: 'bg-[#FECDD3]',
  Lilac: 'bg-[#F5D0FE]',
  'Soft Gray': 'bg-[#E2E8F0]',
};

const ICON_CHOICES = ['dumbbell', 'book-open', 'sparkles', 'target', 'briefcase', 'heart', 'tag'];

export function CategoryManagerModal({
  isOpen,
  onClose,
  categories,
  tasks,
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
}: CategoryManagerModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<AllowedColorName>('Mint');
  const [editKind, setEditKind] = useState<CategoryKind>('other');
  const [editIcon, setEditIcon] = useState('tag');

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState<string>('');

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<AllowedColorName>('Mint');
  const [newKind, setNewKind] = useState<CategoryKind>('other');
  const [newIcon, setNewIcon] = useState('tag');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const taskCountByCat = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of categories) map[c.id] = 0;
    for (const t of tasks) {
      if (t.categoryId && map[t.categoryId] !== undefined) {
        map[t.categoryId] += 1;
      }
    }
    return map;
  }, [categories, tasks]);

  const startEdit = (cat: Category) => {
    setErrorMsg(null);
    setDeletingId(null);
    setEditingId(cat.id);
    setEditName(cat.name);
    setEditColor(cat.color);
    setEditKind(cat.kind);
    setEditIcon(cat.icon || 'tag');
  };

  const handleSaveEdit = async (categoryId: string) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      setErrorMsg('Category name is required.');
      return;
    }
    setBusyId(categoryId);
    setErrorMsg(null);
    try {
      const updated = await onUpdateCategory(categoryId, {
        name: trimmed,
        color: editColor,
        kind: editKind,
        icon: editIcon,
      });
      if (updated) {
        setEditingId(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  const startDelete = (cat: Category) => {
    setErrorMsg(null);
    setEditingId(null);
    setDeletingId(cat.id);
    const firstAlternative = categories.find((c) => c.id !== cat.id);
    setReassignTargetId(firstAlternative?.id || '');
  };

  const handleConfirmDelete = async (cat: Category) => {
    const count = taskCountByCat[cat.id] || 0;
    if (count > 0 && !reassignTargetId) {
      setErrorMsg('Choose a category to reassign existing tasks to.');
      return;
    }
    setBusyId(cat.id);
    setErrorMsg(null);
    try {
      const ok = await onDeleteCategory(cat.id, count > 0 ? reassignTargetId : undefined);
      if (ok) {
        setDeletingId(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setErrorMsg('Enter a category name.');
      return;
    }
    setBusyId('new');
    setErrorMsg(null);
    try {
      await onCreateCategory({
        name: trimmed,
        color: newColor,
        kind: newKind,
        icon: newIcon,
      });
      setNewName('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create category');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModalContainer
      isOpen={isOpen}
      onClose={onClose}
      title="Manage Categories"
      badge={
        <span className="px-2.5 py-1 bg-[#E9D5FF] dark:bg-[#2E1850] text-slate-900 dark:text-[#C084FC] border-2 border-black dark:border-[#C084FC] rounded text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1">
          <span className="material-symbols-outlined text-[15px] leading-none">tune</span>
          <span>MANAGE CATEGORIES</span>
        </span>
      }
      subtitle="Rename, recolor, or reassign"
    >
      <div className="p-5 space-y-5 font-display max-h-[75vh] overflow-y-auto scrollbar-custom">
        {errorMsg && (
          <div className="p-2.5 bg-rose-100 dark:bg-[#2A161D] border-2 border-black dark:border-[#FB7185] rounded-lg text-xs font-bold text-rose-900 dark:text-[#FB7185]">
            {errorMsg}
          </div>
        )}

        <div className="space-y-2.5">
          {categories.map((cat) => {
            const theme = COLOR_NAME_THEMES[cat.color] || COLOR_NAME_THEMES.Yellow;
            const taskCount = taskCountByCat[cat.id] || 0;
            const isEditing = editingId === cat.id;
            const isDeleting = deletingId === cat.id;
            const isBusy = busyId === cat.id;
            const alternatives = categories.filter((c) => c.id !== cat.id);

            return (
              <div
                key={cat.id}
                className="p-3 bg-[#FCF9F8] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[2px_2px_0px_#000] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-md border-2 border-black flex items-center justify-center shrink-0 ${theme.cardClasses}`}
                    >
                      <span className="material-symbols-outlined text-[16px] leading-none text-slate-900 dark:text-[#F3F4F6]">
                        {getCategoryMaterialIcon(cat)}
                      </span>
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                        {cat.name}
                      </div>
                      <div className="text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF] uppercase">
                        {cat.kind} · {taskCount} {taskCount === 1 ? 'task' : 'tasks'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(cat))}
                      className="px-2 py-1 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-md text-[10px] font-black text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 cursor-pointer"
                    >
                      {isEditing ? 'Cancel' : 'Edit'}
                    </button>
                    {categories.length > 1 && (
                      <button
                        type="button"
                        onClick={() => (isDeleting ? setDeletingId(null) : startDelete(cat))}
                        className="px-2 py-1 bg-rose-100 dark:bg-[#2A161D] border-2 border-black dark:border-[#FB7185] rounded-md text-[10px] font-black text-rose-800 dark:text-[#FB7185] hover:bg-rose-200 cursor-pointer"
                      >
                        {isDeleting ? 'Cancel' : 'Delete'}
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="pt-2 border-t border-black/15 dark:border-white/15 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Category name"
                        className="px-2.5 py-1.5 text-xs font-bold rounded-lg neo-input"
                      />
                      <select
                        value={editKind}
                        onChange={(e) => setEditKind(e.target.value as CategoryKind)}
                        className="px-2.5 py-1.5 text-xs font-bold rounded-lg neo-input"
                      >
                        <option value="training">Form: Training</option>
                        <option value="studying">Form: Studying</option>
                        <option value="other">Form: Other</option>
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ALLOWED_COLOR_LIST.map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setEditColor(color)}
                          title={`Default color: ${color}`}
                          className={`w-6 h-6 rounded-md border-2 cursor-pointer transition-transform ${
                            COLOR_SWATCH_BG[color]
                          } ${
                            editColor === color
                              ? 'border-black scale-110 ring-2 ring-[#8B5CF6]'
                              : 'border-black/40'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {ICON_CHOICES.map((icon) => (
                          <button
                            key={icon}
                            type="button"
                            onClick={() => setEditIcon(icon)}
                            className={`px-1.5 py-1 rounded border text-[9px] font-bold cursor-pointer ${
                              editIcon === icon
                                ? 'bg-black text-white border-black dark:bg-[#A855F7] dark:text-[#0B0D11]'
                                : 'bg-white dark:bg-[#161922] border-black/30 dark:border-[#383F50] text-slate-700 dark:text-[#D1D5DB]'
                            }`}
                          >
                            {icon}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSaveEdit(cat.id)}
                        className="px-3 py-1.5 bg-[#8B5CF6] text-white border-2 border-black rounded-lg text-[11px] font-black shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-60"
                      >
                        {isBusy ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </div>
                )}

                {isDeleting && (
                  <div className="pt-2 border-t border-rose-300 dark:border-[#FB7185]/40 space-y-2">
                    {taskCount > 0 ? (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold text-rose-800 dark:text-[#FB7185]">
                          Reassign {taskCount} {taskCount === 1 ? 'task' : 'tasks'} before deleting:
                        </p>
                        <select
                          value={reassignTargetId}
                          onChange={(e) => setReassignTargetId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg neo-input"
                        >
                          {alternatives.map((alt) => (
                            <option key={alt.id} value={alt.id}>
                              {alt.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <p className="text-[11px] font-bold text-slate-700 dark:text-[#D1D5DB]">
                        Delete "{cat.name}"? No tasks currently use it.
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleConfirmDelete(cat)}
                      className="px-3 py-1.5 bg-rose-600 text-white border-2 border-black rounded-lg text-[11px] font-black shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-60"
                    >
                      {isBusy ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add New Category Form */}
        <form
          onSubmit={handleAdd}
          className="p-3.5 bg-white dark:bg-[#161922] border-2 border-dashed border-black dark:border-[#383F50] rounded-xl space-y-3"
        >
          <div className="text-[11px] font-black uppercase tracking-wider text-slate-900 dark:text-[#F3F4F6]">
            + New Category
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Recovery, Research..."
              className="px-2.5 py-1.5 text-xs font-bold rounded-lg neo-input"
            />
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as CategoryKind)}
              className="px-2.5 py-1.5 text-xs font-bold rounded-lg neo-input"
            >
              <option value="other">Form: Other</option>
              <option value="training">Form: Training</option>
              <option value="studying">Form: Studying</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {ALLOWED_COLOR_LIST.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewColor(color)}
                  className={`w-5 h-5 rounded border-2 cursor-pointer ${COLOR_SWATCH_BG[color]} ${
                    newColor === color ? 'border-black scale-110 ring-2 ring-[#8B5CF6]' : 'border-black/40'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={newIcon}
                onChange={(e) => setNewIcon(e.target.value)}
                className="px-2 py-1 text-[11px] font-bold rounded-lg neo-input"
              >
                {ICON_CHOICES.map((icon) => (
                  <option key={icon} value={icon}>
                    {icon}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busyId === 'new'}
                className="px-3 py-1.5 bg-[#34D399] text-[#062E1E] border-2 border-black rounded-lg text-[11px] font-black shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-60"
              >
                Add
              </button>
            </div>
          </div>
        </form>
      </div>
    </ModalContainer>
  );
}
