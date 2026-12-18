import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AllowedColorName,
  Category,
  CategoryKind,
  Project,
  Task,
  TaskStatus,
} from '../../types';
import {
  ALLOWED_COLOR_LIST,
  COLOR_NAME_THEMES,
  COLOR_NAME_TO_TINT_CLASS,
  getCategoryMaterialIcon,
  getTaskTheme,
} from '../../utils/colorThemes';
import { getTodayInfo } from '../../utils/dateUtils';
import {
  TasksPanelFilters,
  filterUnscheduledTasks,
  getTaskChecklistProgress,
  groupUnscheduledTasks,
  parseQuickAddInput,
  resolveCategoryForTask,
} from '../../utils/timelineUtils';

export interface QuickAddTaskPayload {
  title: string;
  categoryId: string | null;
  category: Task['category'];
  color?: AllowedColorName;
  colorTint?: string;
  emoji?: string;
  projectId: string | null;
  scheduledStart: null;
}

export interface CreateCategoryPayload {
  name: string;
  color: AllowedColorName;
  icon: string;
  kind: CategoryKind;
}

interface TasksPanelProps {
  tasks: Task[];
  categories: Category[];
  projects: Project[];
  isLoading?: boolean;
  errorMessage?: string | null;
  onTaskClick: (task: Task) => void;
  onQuickAddTask: (payload: QuickAddTaskPayload) => Promise<void> | void;
  onCreateCategory?: (payload: CreateCategoryPayload) => Promise<Category | null>;
  onUnscheduleTask?: (taskId: string) => void;
  onQuickScheduleToday?: (task: Task) => void;
  onCollapse?: () => void;
  title?: string;
  className?: string;
}

const QUICK_EMOJIS = ['⚡', '🏋️', '🏃', '📚', '🧪', '📝', '🎯', '🧘', '🥗', '🚀', '⏰', '✅'];

const CATEGORY_ICON_CHOICES = [
  { id: 'dumbbell', icon: 'fitness_center', label: 'Training' },
  { id: 'book-open', icon: 'menu_book', label: 'Study' },
  { id: 'sparkles', icon: 'auto_awesome', label: 'Sparkles' },
  { id: 'briefcase', icon: 'work', label: 'Work' },
  { id: 'calculate', icon: 'calculate', label: 'Math' },
  { id: 'science', icon: 'biotech', label: 'Science' },
  { id: 'spa', icon: 'spa', label: 'Recovery' },
  { id: 'settings', icon: 'settings', label: 'Admin' },
];

export function TasksPanel({
  tasks,
  categories,
  projects,
  isLoading = false,
  errorMessage = null,
  onTaskClick,
  onQuickAddTask,
  onCreateCategory,
  onUnscheduleTask,
  onQuickScheduleToday,
  onCollapse,
  title = 'Tasks',
  className = '',
}: TasksPanelProps) {
  const [showSearch, setShowSearch] = useState(false);
  const [showFilterPopover, setShowFilterPopover] = useState(false);
  const [filters, setFilters] = useState<TasksPanelFilters>({
    search: '',
    categoryId: 'ALL',
    projectId: 'ALL',
    status: 'ALL',
  });

  // Quick-add state
  const [draftTitle, setDraftTitle] = useState('');
  const [selectedEmoji, setSelectedEmoji] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedColor, setSelectedColor] = useState<AllowedColorName | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Bottom popovers (open ABOVE input)
  const [activeBottomPopover, setActiveBottomPopover] = useState<
    null | 'emoji' | 'color' | 'category'
  >(null);

  // Inline "+ New category" state inside Category dropdown
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState<AllowedColorName>('Lavender');
  const [newCatIcon, setNewCatIcon] = useState('sparkles');
  const [newCatKind, setNewCatKind] = useState<CategoryKind>('other');
  const [catError, setCatError] = useState<string | null>(null);
  const [isSavingCat, setIsSavingCat] = useState(false);

  // Drag-over unschedule visual feedback
  const [isDragOverUnschedule, setIsDragOverUnschedule] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showSearch) {
      searchInputRef.current?.focus();
    }
  }, [showSearch]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (bottomBarRef.current && !bottomBarRef.current.contains(target)) {
        setActiveBottomPopover(null);
        setIsCreatingCategory(false);
      }
      if (filterRef.current && !filterRef.current.contains(target)) {
        setShowFilterPopover(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveBottomPopover(null);
        setShowFilterPopover(false);
        setIsCreatingCategory(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const todayYmd = getTodayInfo().dateStr;

  const filteredUnscheduled = useMemo(
    () => filterUnscheduledTasks(tasks, filters),
    [tasks, filters]
  );

  const grouped = useMemo(
    () => groupUnscheduledTasks(filteredUnscheduled, todayYmd),
    [filteredUnscheduled, todayYmd]
  );

  const totalUnscheduledCount = useMemo(
    () => tasks.filter((t) => t.scheduledStart === null).length,
    [tasks]
  );

  const activeFilterCount =
    (filters.categoryId !== 'ALL' ? 1 : 0) +
    (filters.projectId !== 'ALL' ? 1 : 0) +
    (filters.status !== 'ALL' ? 1 : 0);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId]
  );

  const effectiveColor: AllowedColorName =
    selectedColor || selectedCategory?.color || 'Yellow';

  // Detect live #project-name match as user types
  const liveQuickAddMatch = useMemo(
    () => parseQuickAddInput(draftTitle, projects),
    [draftTitle, projects]
  );
  const matchedProject = useMemo(
    () => projects.find((p) => p.id === liveQuickAddMatch.projectId) || null,
    [projects, liveQuickAddMatch.projectId]
  );

  const projectsById = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects]
  );

  const handleSelectCategory = (cat: Category | null) => {
    setSelectedCategoryId(cat ? cat.id : null);
    if (cat) {
      setSelectedColor(cat.color);
    } else {
      setSelectedColor(null);
    }
    setIsCreatingCategory(false);
    setActiveBottomPopover(null);
  };

  const handleQuickAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftTitle.trim();
    if (!trimmed || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const parsed = parseQuickAddInput(trimmed, projects);
      const legacyCategory: Task['category'] =
        selectedCategory?.kind === 'training'
          ? 'TRAINING'
          : selectedCategory?.kind === 'studying'
          ? 'STUDYING'
          : 'OTHER';

      await onQuickAddTask({
        title: parsed.title,
        categoryId: selectedCategory ? selectedCategory.id : null,
        category: legacyCategory,
        color: effectiveColor,
        colorTint: COLOR_NAME_TO_TINT_CLASS[effectiveColor] || 'bg-[#FEF08A]',
        emoji: selectedEmoji,
        projectId: parsed.projectId,
        scheduledStart: null,
      });

      setDraftTitle('');
      setSelectedEmoji('');
      setActiveBottomPopover(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateCategory) return;
    const cleanName = newCatName.trim();
    if (!cleanName) {
      setCatError('Category name is required');
      return;
    }
    setCatError(null);
    setIsSavingCat(true);
    try {
      const created = await onCreateCategory({
        name: cleanName,
        color: newCatColor,
        icon: newCatIcon,
        kind: newCatKind,
      });
      if (created) {
        setSelectedCategoryId(created.id);
        setSelectedColor(created.color);
        setNewCatName('');
        setIsCreatingCategory(false);
        setActiveBottomPopover(null);
      }
    } catch (err: any) {
      setCatError(err?.message || 'Failed to create category');
    } finally {
      setIsSavingCat(false);
    }
  };

  const handlePanelDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('application/x-wkly-task')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setIsDragOverUnschedule(true);
  };

  const handlePanelDrop = (e: React.DragEvent) => {
    setIsDragOverUnschedule(false);
    const raw = e.dataTransfer.getData('application/x-wkly-task');
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      if (data?.source === 'timeline' && data?.taskId && onUnscheduleTask) {
        e.preventDefault();
        onUnscheduleTask(String(data.taskId));
      }
    } catch {
      // Ignore malformed drop payload
    }
  };

  const renderTaskCard = (task: Task) => {
    const theme = getTaskTheme(task);
    const cat = resolveCategoryForTask(task, categories);
    const prog = getTaskChecklistProgress(task);
    const proj = task.projectId ? projectsById[task.projectId] : undefined;

    return (
      <div
        key={task.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData(
            'application/x-wkly-task',
            JSON.stringify({ taskId: task.id, source: 'panel' })
          );
        }}
        onClick={() => onTaskClick(task)}
        data-testid={`unscheduled-task-${task.id}`}
        className={`p-2.5 ${theme.cardClasses} border-2 rounded-lg shadow-[2px_2px_0px_#000] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_#000] transition-all cursor-grab active:cursor-grabbing group`}
      >
        <div className="flex items-center justify-between gap-1.5 mb-1">
          <div className="flex items-center gap-1 min-w-0">
            <span
              className={`px-1.5 py-0.5 border rounded uppercase tracking-wide text-[9px] font-black leading-tight truncate ${theme.badgeClasses}`}
            >
              {cat ? cat.name : task.category}
            </span>
            {task.dueDate && (
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black border ${
                  task.dueDate < todayYmd
                    ? 'bg-rose-100 text-rose-800 border-rose-700 dark:bg-[#2A161D] dark:text-[#FB7185] dark:border-[#FB7185]'
                    : 'bg-white/90 text-slate-700 border-black/40 dark:bg-[#0B0D11] dark:text-[#9CA3AF] dark:border-[#383F50]'
                }`}
              >
                {task.dueDate}
              </span>
            )}
          </div>
          {onQuickScheduleToday && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickScheduleToday(task);
              }}
              title="Schedule on Today (9:00 AM)"
              aria-label={`Schedule ${task.title} onto Today`}
              className="w-6 h-6 rounded border border-black dark:border-[#383F50] bg-white/90 dark:bg-[#0B0D11] text-slate-800 dark:text-[#F3F4F6] hover:bg-[#8B5CF6] hover:text-white flex items-center justify-center opacity-80 group-hover:opacity-100 transition-colors cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[14px] leading-none">
                calendar_add_on
              </span>
            </button>
          )}
        </div>

        <div className="flex items-start gap-1.5 min-w-0">
          {task.emoji && <span className="text-xs leading-tight shrink-0">{task.emoji}</span>}
          <h4
            className={`text-xs font-extrabold leading-snug break-words min-w-0 flex-1 ${
              task.completed
                ? 'line-through text-slate-500 dark:text-[#9CA3AF]'
                : 'text-slate-900 dark:text-[#F3F4F6]'
            }`}
          >
            {task.title}
          </h4>
        </div>

        {(prog.total > 0 || proj) && (
          <div className="flex items-center justify-between gap-2 mt-1.5 pt-1 border-t border-black/15 dark:border-white/15">
            {proj ? (
              <span className="text-[10px] font-bold text-slate-700 dark:text-[#D1D5DB] truncate flex items-center gap-1 min-w-0">
                <span className="material-symbols-outlined text-[12px] leading-none shrink-0">
                  folder
                </span>
                <span className="truncate">{proj.title}</span>
              </span>
            ) : (
              <span />
            )}
            {prog.total > 0 && (
              <span className="px-1.5 py-0.5 bg-white/90 dark:bg-[#0B0D11] border border-black dark:border-[#383F50] rounded text-[9px] font-mono font-black text-slate-900 dark:text-[#F3F4F6] shrink-0">
                {prog.done}/{prog.total}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      onDragOver={handlePanelDragOver}
      onDragLeave={() => setIsDragOverUnschedule(false)}
      onDrop={handlePanelDrop}
      aria-label="Tasks Panel"
      className={`flex flex-col bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[4px_4px_0px_#000] font-display transition-colors min-h-0 ${
        isDragOverUnschedule
          ? 'ring-3 ring-[#8B5CF6] dark:ring-[#A855F7] bg-[#FAF8FF] dark:bg-[#1B172B]'
          : ''
      } ${className}`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-[#F6F3F2] dark:bg-[#1E232E] border-b-2 border-black dark:border-[#383F50] rounded-t-[10px] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-[#F3F4F6] truncate">
            {title}
          </h2>
          <span className="px-1.5 py-0.5 bg-black dark:bg-[#383F50] text-white text-[10px] font-black rounded">
            {totalUnscheduledCount}
          </span>
        </div>

        <div className="flex items-center gap-1.5 relative" ref={filterRef}>
          <button
            type="button"
            onClick={() => setShowSearch((prev) => !prev)}
            title="Search tasks"
            aria-label="Search unscheduled tasks"
            className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center cursor-pointer transition-colors ${
              showSearch || filters.search
                ? 'bg-[#8B5CF6] text-white border-black dark:border-white'
                : 'bg-white dark:bg-[#10141C] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-100 dark:hover:bg-[#2A3346]'
            }`}
          >
            <span className="material-symbols-outlined text-[15px] leading-none">search</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFilterPopover((prev) => !prev)}
            title="Filter tasks"
            aria-label="Filter unscheduled tasks"
            className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center cursor-pointer transition-colors relative ${
              showFilterPopover || activeFilterCount > 0
                ? 'bg-[#FEF08A] dark:bg-[#292312] text-slate-900 dark:text-[#FBBF24] border-black dark:border-[#FBBF24]'
                : 'bg-white dark:bg-[#10141C] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-100 dark:hover:bg-[#2A3346]'
            }`}
          >
            <span className="material-symbols-outlined text-[15px] leading-none">filter_list</span>
            {activeFilterCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-black text-white text-[9px] font-black flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Collapse Tasks Panel"
              aria-label="Collapse Tasks Panel"
              className="w-7 h-7 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#10141C] text-slate-800 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] flex items-center justify-center cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] leading-none">
                right_panel_close
              </span>
            </button>
          )}

          {/* Filter Popover */}
          {showFilterPopover && (
            <div className="absolute right-0 top-9 z-40 w-64 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[4px_4px_0px_#000] p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-black/15 dark:border-white/15">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-[#9CA3AF]">
                  Filter Tasks
                </span>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({
                        ...prev,
                        categoryId: 'ALL',
                        projectId: 'ALL',
                        status: 'ALL',
                      }))
                    }
                    className="text-[10px] font-black text-[#8B5CF6] dark:text-[#C084FC] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Category
                </label>
                <select
                  value={filters.categoryId}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, categoryId: e.target.value }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg neo-input text-xs font-bold cursor-pointer"
                >
                  <option value="ALL">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Project
                </label>
                <select
                  value={filters.projectId}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, projectId: e.target.value }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg neo-input text-xs font-bold cursor-pointer"
                >
                  <option value="ALL">All Projects</option>
                  <option value="NONE">No Project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Status
                </label>
                <select
                  value={filters.status}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      status: e.target.value as TasksPanelFilters['status'],
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg neo-input text-xs font-bold cursor-pointer"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="done">Done</option>
                </select>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Expandable Search Input */}
      {showSearch && (
        <div className="px-3 py-2 border-b-2 border-black dark:border-[#383F50] bg-[#FCF9F8] dark:bg-[#10141C] flex items-center gap-2 shrink-0">
          <span className="material-symbols-outlined text-[16px] text-slate-400">search</span>
          <input
            ref={searchInputRef}
            type="text"
            value={filters.search}
            onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
            placeholder="Search unscheduled tasks..."
            className="flex-1 bg-transparent text-xs font-bold text-slate-900 dark:text-[#F3F4F6] focus:outline-none"
          />
          {filters.search && (
            <button
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, search: '' }))}
              className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              aria-label="Clear search"
            >
              <span className="material-symbols-outlined text-[14px]">close</span>
            </button>
          )}
        </div>
      )}

      {/* Unscheduled Drop Banner */}
      {isDragOverUnschedule && (
        <div className="mx-3 mt-2.5 p-2 rounded-lg border-2 border-dashed border-[#8B5CF6] bg-[#FAF8FF] dark:bg-[#2E1850] text-center text-[11px] font-black text-[#8B5CF6] dark:text-[#C084FC]">
          Drop task here to unschedule
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4 scrollbar-custom min-h-[180px]">
        {errorMessage && (
          <div className="p-2.5 rounded-lg border-2 border-rose-700 bg-rose-50 dark:bg-[#2A161D] text-rose-800 dark:text-[#FB7185] text-xs font-bold">
            {errorMessage}
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2.5 animate-pulse">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-14 rounded-lg border-2 border-black/15 dark:border-[#383F50] bg-slate-100 dark:bg-[#1E232E]"
              />
            ))}
          </div>
        ) : filteredUnscheduled.length === 0 ? (
          <div className="h-full min-h-[150px] flex flex-col items-center justify-center text-center px-4 py-6">
            <div className="w-10 h-10 rounded-xl border-2 border-black dark:border-[#383F50] bg-[#FCF9F8] dark:bg-[#1E232E] shadow-[2px_2px_0px_#000] flex items-center justify-center mb-2.5">
              <span className="material-symbols-outlined text-[20px] text-slate-400 dark:text-[#9CA3AF]">
                inbox
              </span>
            </div>
            <p className="text-xs font-bold text-slate-500 dark:text-[#9CA3AF] leading-relaxed">
              No tasks found. Type in the box below to create one.
            </p>
          </div>
        ) : (
          <>
            {grouped.overdue.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-[#FB7185]">
                    Overdue ({grouped.overdue.length})
                  </span>
                </div>
                <div className="space-y-2">{grouped.overdue.map(renderTaskCard)}</div>
              </div>
            )}

            {grouped.dueSoon.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#8B5CF6] dark:text-[#C084FC]">
                    Due soon ({grouped.dueSoon.length})
                  </span>
                </div>
                <div className="space-y-2">{grouped.dueSoon.map(renderTaskCard)}</div>
              </div>
            )}

            {grouped.noDate.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                    No date ({grouped.noDate.length})
                  </span>
                </div>
                <div className="space-y-2">{grouped.noDate.map(renderTaskCard)}</div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Quick-Add Bar with Popovers Opening ABOVE */}
      <div
        ref={bottomBarRef}
        className="relative p-2.5 bg-[#F6F3F2] dark:bg-[#1E232E] border-t-2 border-black dark:border-[#383F50] rounded-b-[10px] shrink-0"
      >
        {/* Emoji Picker Popover (above input) */}
        {activeBottomPopover === 'emoji' && (
          <div className="absolute left-2.5 right-2.5 bottom-full mb-2 z-50 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[4px_4px_0px_#000] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                Pick Emoji
              </span>
              {selectedEmoji && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmoji('');
                    setActiveBottomPopover(null);
                  }}
                  className="text-[10px] font-black text-rose-600 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setSelectedEmoji(em);
                    setActiveBottomPopover(null);
                  }}
                  className={`h-8 rounded-lg border text-base flex items-center justify-center cursor-pointer transition-transform hover:scale-105 ${
                    selectedEmoji === em
                      ? 'bg-[#E9D5FF] dark:bg-[#2E1850] border-black dark:border-[#A855F7]'
                      : 'bg-[#FCF9F8] dark:bg-[#10141C] border-black/20 dark:border-[#383F50]'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Color Swatch Popover (above input) */}
        {activeBottomPopover === 'color' && (
          <div className="absolute left-2.5 right-2.5 bottom-full mb-2 z-50 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[4px_4px_0px_#000] p-2.5 space-y-2">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
              Task Color
            </div>
            <div className="grid grid-cols-5 gap-2">
              {ALLOWED_COLOR_LIST.map((colorName) => {
                const theme = COLOR_NAME_THEMES[colorName];
                const isSelected = effectiveColor === colorName;
                return (
                  <button
                    key={colorName}
                    type="button"
                    title={colorName}
                    onClick={() => {
                      setSelectedColor(colorName);
                      setActiveBottomPopover(null);
                    }}
                    className={`h-8 rounded-lg border-2 ${theme.swatchBg} border-black flex items-center justify-center cursor-pointer transition-transform hover:scale-105 ${
                      isSelected ? 'ring-2 ring-black dark:ring-white ring-offset-1' : ''
                    }`}
                  >
                    {isSelected && (
                      <span className="material-symbols-outlined text-[14px] text-black font-black">
                        check
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Category Dropdown Popover (above input, scrollable, with No category + Categories + New category) */}
        {activeBottomPopover === 'category' && (
          <div className="absolute left-2.5 right-2.5 bottom-full mb-2 z-50 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[4px_4px_0px_#000] overflow-hidden">
            {!isCreatingCategory ? (
              <>
                <div className="max-h-56 overflow-y-auto p-1.5 space-y-1 scrollbar-custom">
                  {/* No category */}
                  <button
                    type="button"
                    onClick={() => handleSelectCategory(null)}
                    className={`w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      selectedCategoryId === null
                        ? 'bg-[#E9D5FF] dark:bg-[#2E1850] text-slate-900 dark:text-[#F3F4F6] border border-black dark:border-[#A855F7]'
                        : 'text-slate-800 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#1E232E]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-md bg-slate-100 dark:bg-[#10141C] border border-black/40 dark:border-[#383F50] flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-[14px] text-slate-500">
                          block
                        </span>
                      </span>
                      <span className="truncate">No category</span>
                    </span>
                    {selectedCategoryId === null && (
                      <span className="material-symbols-outlined text-[16px] text-black dark:text-[#C084FC]">
                        check
                      </span>
                    )}
                  </button>

                  {categories.map((cat) => {
                    const theme = COLOR_NAME_THEMES[cat.color] || COLOR_NAME_THEMES.Yellow;
                    const isSelected = selectedCategoryId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleSelectCategory(cat)}
                        className={`w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#E9D5FF] dark:bg-[#2E1850] text-slate-900 dark:text-[#F3F4F6] border border-black dark:border-[#A855F7]'
                            : 'text-slate-800 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#1E232E]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-md ${theme.swatchBg} border border-black flex items-center justify-center shrink-0`}
                          >
                            <span className="material-symbols-outlined text-[14px] text-black leading-none">
                              {getCategoryMaterialIcon(cat)}
                            </span>
                          </span>
                          <span className="truncate">{cat.name}</span>
                        </span>
                        {isSelected && (
                          <span className="material-symbols-outlined text-[16px] text-black dark:text-[#C084FC]">
                            check
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {onCreateCategory && (
                  <div className="p-1.5 border-t-2 border-black dark:border-[#383F50] bg-[#FCF9F8] dark:bg-[#1E232E]">
                    <button
                      type="button"
                      onClick={() => setIsCreatingCategory(true)}
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs font-black text-[#8B5CF6] dark:text-[#C084FC] hover:bg-white dark:hover:bg-[#161922] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[15px] leading-none">add</span>
                      <span>New category</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <form onSubmit={handleCreateCategorySubmit} className="p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-[#9CA3AF]">
                    New Category
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingCategory(false);
                      setCatError(null);
                    }}
                    className="text-[10px] font-black text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Back
                  </button>
                </div>

                {catError && (
                  <div className="text-[11px] font-bold text-rose-600 dark:text-[#FB7185]">
                    {catError}
                  </div>
                )}

                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Category name (e.g. Mechanics)"
                  className="w-full px-2.5 py-1.5 rounded-lg neo-input text-xs font-bold"
                  autoFocus
                />

                <div>
                  <span className="block text-[10px] font-black uppercase text-slate-500 dark:text-[#9CA3AF] mb-1">
                    Detail Form Type
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['training', 'studying', 'other'] as CategoryKind[]).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => setNewCatKind(kind)}
                        className={`py-1 rounded border text-[10px] font-black uppercase cursor-pointer ${
                          newCatKind === kind
                            ? 'bg-[#8B5CF6] text-white border-black'
                            : 'bg-white dark:bg-[#10141C] text-slate-700 dark:text-[#D1D5DB] border-black/40 dark:border-[#383F50]'
                        }`}
                      >
                        {kind}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {ALLOWED_COLOR_LIST.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewCatColor(c)}
                      title={c}
                      className={`w-5 h-5 rounded-full border border-black ${
                        COLOR_NAME_THEMES[c].swatchBg
                      } cursor-pointer ${
                        newCatColor === c ? 'ring-2 ring-black dark:ring-white' : ''
                      }`}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {CATEGORY_ICON_CHOICES.map((ic) => (
                    <button
                      key={ic.id}
                      type="button"
                      onClick={() => setNewCatIcon(ic.id)}
                      title={ic.label}
                      className={`w-6 h-6 rounded border flex items-center justify-center cursor-pointer ${
                        newCatIcon === ic.id
                          ? 'bg-black text-white border-black dark:bg-[#A855F7]'
                          : 'bg-[#FCF9F8] dark:bg-[#10141C] text-slate-700 dark:text-[#D1D5DB] border-black/30 dark:border-[#383F50]'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[13px] leading-none">
                        {ic.icon}
                      </span>
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={isSavingCat}
                  className="w-full py-1.5 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white rounded-lg border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-60"
                >
                  {isSavingCat ? 'Creating...' : 'Create Category'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Active #project badge or category preview */}
        {(matchedProject || selectedEmoji || selectedCategory) && (
          <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
            {selectedEmoji && (
              <span className="px-1.5 py-0.5 rounded bg-white dark:bg-[#10141C] border border-black dark:border-[#383F50] text-[10px] font-bold">
                {selectedEmoji}
              </span>
            )}
            {selectedCategory && (
              <span
                className={`px-1.5 py-0.5 rounded border border-black text-[10px] font-black flex items-center gap-1 text-black ${
                  COLOR_NAME_THEMES[selectedCategory.color]?.swatchBg || 'bg-slate-100'
                }`}
              >
                <span className="material-symbols-outlined text-[11px] leading-none">
                  {getCategoryMaterialIcon(selectedCategory)}
                </span>
                <span>{selectedCategory.name}</span>
              </span>
            )}
            {matchedProject && (
              <span className="px-1.5 py-0.5 rounded bg-[#E9D5FF] dark:bg-[#2E1850] border border-black dark:border-[#A855F7] text-[10px] font-black text-slate-900 dark:text-[#F3F4F6] flex items-center gap-1">
                <span className="material-symbols-outlined text-[11px] leading-none">folder</span>
                <span>#{matchedProject.title}</span>
              </span>
            )}
          </div>
        )}

        <form onSubmit={handleQuickAddSubmit} className="space-y-1.5">
          <div className="flex items-center gap-1.5 bg-white dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg px-2.5 py-1.5 shadow-[2px_2px_0px_#000] focus-within:border-[#8B5CF6] dark:focus-within:border-[#A855F7]">
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Write your task here"
              aria-label="Write your task here"
              className="flex-1 min-w-0 bg-transparent text-xs font-bold text-slate-900 dark:text-[#F3F4F6] placeholder:text-slate-400 focus:outline-none"
            />
            {draftTitle.trim() && (
              <button
                type="submit"
                disabled={isSubmitting}
                title="Add task"
                aria-label="Add task"
                className="px-2 py-0.5 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white rounded border border-black text-[10px] font-black uppercase cursor-pointer shrink-0"
              >
                Add
              </button>
            )}
          </div>

          {/* 3 Kindr-style bottom buttons: Emoji, Color, Category */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setActiveBottomPopover((prev) => (prev === 'emoji' ? null : 'emoji'))
                }
                title="Add emoji"
                aria-label="Pick emoji"
                className={`h-7 px-2 rounded-lg border-2 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  activeBottomPopover === 'emoji' || selectedEmoji
                    ? 'bg-[#E9D5FF] dark:bg-[#2E1850] border-black dark:border-[#A855F7] text-slate-900 dark:text-[#F3F4F6]'
                    : 'bg-white dark:bg-[#10141C] border-black dark:border-[#383F50] text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-100'
                }`}
              >
                {selectedEmoji ? (
                  <span>{selectedEmoji}</span>
                ) : (
                  <span className="material-symbols-outlined text-[15px] leading-none">
                    sentiment_satisfied
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveBottomPopover((prev) => (prev === 'color' ? null : 'color'))
                }
                title="Pick task color"
                aria-label="Pick task color"
                className={`h-7 px-2 rounded-lg border-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  activeBottomPopover === 'color'
                    ? 'bg-slate-100 dark:bg-[#2A3346] border-black dark:border-white'
                    : 'bg-white dark:bg-[#10141C] border-black dark:border-[#383F50] hover:bg-slate-100'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded-full border border-black ${
                    COLOR_NAME_THEMES[effectiveColor]?.swatchBg || 'bg-[#FEF08A]'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsCreatingCategory(false);
                  setActiveBottomPopover((prev) => (prev === 'category' ? null : 'category'));
                }}
                title="Select category"
                aria-label="Select category"
                className={`h-7 px-2 rounded-lg border-2 text-[11px] font-black flex items-center gap-1 cursor-pointer transition-colors max-w-[140px] ${
                  activeBottomPopover === 'category' || selectedCategory
                    ? 'bg-white dark:bg-[#10141C] border-black dark:border-[#A855F7] text-slate-900 dark:text-[#F3F4F6]'
                    : 'bg-white dark:bg-[#10141C] border-black dark:border-[#383F50] text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-100'
                }`}
              >
                <span className="material-symbols-outlined text-[14px] leading-none shrink-0">
                  {selectedCategory ? getCategoryMaterialIcon(selectedCategory) : 'sell'}
                </span>
                <span className="truncate">
                  {selectedCategory ? selectedCategory.name : 'No category'}
                </span>
              </button>
            </div>

            <span className="text-[9.5px] font-bold text-slate-400 dark:text-[#64748B] hidden sm:inline">
              #project · Enter
            </span>
          </div>
        </form>
      </div>
    </aside>
  );
}
