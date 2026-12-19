import React, { useEffect, useMemo, useState } from 'react';
import {
  AllowedColorName,
  Category,
  CategoryKind,
  Project,
  ProjectRollup,
  ProjectStatus,
  ProjectTreeNode,
  Task,
} from '../../types';
import {
  ALLOWED_COLOR_LIST,
  COLOR_NAME_THEMES,
  COLOR_NAME_TO_TINT_CLASS,
  getCategoryMaterialIcon,
} from '../../utils/colorThemes';
import { formatYmd } from '../../utils/dateUtils';
import {
  buildOrderedProjectTree,
  getDeadlineCountdown,
  getProjectMaterialIcon,
  getProjectNodeDepth,
  PROJECT_ICON_OPTIONS,
} from '../../utils/projectUtils';
import { formatMinutesLabel } from '../../utils/timelineUtils';
import { AiBreakdownModal } from './AiBreakdownModal';
import { CreateProjectPayload, NewProjectModal } from './NewProjectModal';
import { ProjectProgressRing } from './ProjectProgressRing';
import { ScheduleTaskModal } from './ScheduleTaskModal';

interface ProjectDetailViewProps {
  rootProject: Project;
  initialSelectedProjectId?: string | null;
  allProjects: Project[];
  rollups: Record<string, ProjectRollup>;
  tasks: Task[];
  categories: Category[];
  onBack: () => void;
  onUpdateProject: (projectId: string, patch: Partial<Project>) => Promise<Project | null>;
  onCreateProject: (payload: CreateProjectPayload) => Promise<Project | null>;
  onDeleteProject: (projectId: string, mode: 'deleteTasks' | 'unassignTasks') => Promise<void>;
  onReorderProjects: (
    items: Array<{ id: string; parentId?: string | null; order: number }>
  ) => Promise<void>;
  onAddNote: (projectId: string, text: string) => Promise<void>;
  onUpdateNote: (projectId: string, noteId: string, text: string) => Promise<void>;
  onDeleteNote: (projectId: string, noteId: string) => Promise<void>;
  onCreateTask: (payload: Omit<Task, 'id'>) => Promise<Task | null>;
  onUpdateTask: (taskId: string, patch: Partial<Task>, historyLabel?: string) => Promise<void>;
  onTaskClick: (task: Task) => void;
  onOpenStructuredTaskModal: (project: Project, categoryKind: CategoryKind) => void;
}

const STATUS_BADGE: Record<ProjectStatus, string> = {
  active: 'bg-emerald-200 text-emerald-950 dark:bg-[#0A291E] dark:text-[#34D399]',
  paused: 'bg-amber-200 text-amber-950 dark:bg-[#292312] dark:text-[#FBBF24]',
  completed: 'bg-sky-200 text-sky-950 dark:bg-[#132637] dark:text-[#38BDF8]',
  archived: 'bg-slate-200 text-slate-800 dark:bg-[#1E232E] dark:text-[#9CA3AF]',
};

function formatScheduledBadge(scheduledStart: string): string {
  const d = new Date(scheduledStart);
  if (isNaN(d.getTime())) return scheduledStart;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = monthNames[d.getUTCMonth()] || '';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return `${mon} ${day} · ${formatMinutesLabel(mins, '12h')}`;
}

function formatNoteTimestamp(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function ProjectDetailView({
  rootProject,
  initialSelectedProjectId,
  allProjects,
  rollups,
  tasks,
  categories,
  onBack,
  onUpdateProject,
  onCreateProject,
  onDeleteProject,
  onReorderProjects,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onCreateTask,
  onUpdateTask,
  onTaskClick,
  onOpenStructuredTaskModal,
}: ProjectDetailViewProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    initialSelectedProjectId || rootProject.id
  );
  const [includeSubTasks, setIncludeSubTasks] = useState<boolean>(true);
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<Set<string>>(new Set());

  // Editable header state (tracks whichever node or root is currently edited; header edits the root project)
  const [titleInput, setTitleInput] = useState(rootProject.title);
  const [descInput, setDescInput] = useState(rootProject.description || '');
  const [isSavingHeader, setIsSavingHeader] = useState(false);

  // Tree inline rename & drag state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [draggedSubId, setDraggedSubId] = useState<string | null>(null);
  const [dragOverSubId, setDragOverSubId] = useState<string | null>(null);

  // Modals & delete confirm
  const [newSubParent, setNewSubParent] = useState<Project | null>(null);
  const [isNewSubOpen, setIsNewSubOpen] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [schedulingTask, setSchedulingTask] = useState<Task | null>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  // Quick-add task
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [quickTaskDue, setQuickTaskDue] = useState('');
  const [isCreatingTask, setIsCreatingTask] = useState(false);

  // Notes state
  const [newNoteText, setNewNoteText] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  useEffect(() => {
    setTitleInput(rootProject.title);
    setDescInput(rootProject.description || '');
  }, [rootProject.id, rootProject.title, rootProject.description]);

  useEffect(() => {
    if (initialSelectedProjectId && allProjects.some((p) => p.id === initialSelectedProjectId)) {
      setSelectedNodeId(initialSelectedProjectId);
    } else if (!allProjects.some((p) => p.id === selectedNodeId)) {
      setSelectedNodeId(rootProject.id);
    }
  }, [initialSelectedProjectId, rootProject.id, allProjects]);

  const orderedTree = useMemo(() => buildOrderedProjectTree(allProjects), [allProjects]);
  const rootTreeNode = useMemo(
    () => orderedTree.find((n) => n.id === rootProject.id) || { ...rootProject, children: [] },
    [orderedTree, rootProject]
  );

  const selectedNode = useMemo(
    () => allProjects.find((p) => p.id === selectedNodeId) || rootProject,
    [allProjects, selectedNodeId, rootProject]
  );

  // Descendant IDs of selectedNode
  const selectedScopeIds = useMemo(() => {
    const ids = new Set<string>([selectedNode.id]);
    if (includeSubTasks) {
      const queue = [selectedNode.id];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const p of allProjects) {
          if (p.parentId === cur && !ids.has(p.id)) {
            ids.add(p.id);
            queue.push(p.id);
          }
        }
      }
    }
    return ids;
  }, [selectedNode.id, includeSubTasks, allProjects]);

  const scopedTasks = useMemo(() => {
    return tasks
      .filter((t) => t.projectId && selectedScopeIds.has(t.projectId))
      .slice()
      .sort((a, b) => {
        const aDone = a.status === 'done' || a.completed ? 1 : 0;
        const bDone = b.status === 'done' || b.completed ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        if (a.scheduledStart && !b.scheduledStart) return -1;
        if (!a.scheduledStart && b.scheduledStart) return 1;
        return a.title.localeCompare(b.title);
      });
  }, [tasks, selectedScopeIds]);

  const unscheduledTasks = useMemo(
    () => scopedTasks.filter((t) => !t.scheduledStart),
    [scopedTasks]
  );
  const scheduledTasks = useMemo(
    () => scopedTasks.filter((t) => Boolean(t.scheduledStart)),
    [scopedTasks]
  );

  const rootRollup: ProjectRollup = rollups[rootProject.id] || {
    projectId: rootProject.id,
    totalTasks: 0,
    doneTasks: 0,
    inProgressTasks: 0,
    todoTasks: 0,
    progress: 0,
    descendantCount: 0,
    nextDeadline: rootProject.deadline,
  };

  const rootTheme = COLOR_NAME_THEMES[rootProject.color] || COLOR_NAME_THEMES.Lavender;
  const deadlineInfo = getDeadlineCountdown(rootProject.deadline, formatYmd(new Date()));
  const rootCat = categories.find((c) => c.id === rootProject.categoryId) || null;
  const selectedCat =
    categories.find((c) => c.id === selectedNode.categoryId) || rootCat || categories[0] || null;

  const commitHeaderTitle = async () => {
    const trimmed = titleInput.trim();
    if (!trimmed || trimmed === rootProject.title) {
      setTitleInput(rootProject.title);
      return;
    }
    setIsSavingHeader(true);
    try {
      await onUpdateProject(rootProject.id, { title: trimmed });
    } finally {
      setIsSavingHeader(false);
    }
  };

  const commitHeaderDesc = async () => {
    const trimmed = descInput.trim();
    if (trimmed === (rootProject.description || '')) return;
    setIsSavingHeader(true);
    try {
      await onUpdateProject(rootProject.id, { description: trimmed });
    } finally {
      setIsSavingHeader(false);
    }
  };

  const toggleCollapse = (nodeId: string) => {
    setCollapsedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const handleSiblingShift = async (node: ProjectTreeNode, siblings: ProjectTreeNode[], dir: -1 | 1) => {
    const idx = siblings.findIndex((s) => s.id === node.id);
    const targetIdx = idx + dir;
    if (idx === -1 || targetIdx < 0 || targetIdx >= siblings.length) return;
    const reordered = [...siblings];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    const items = reordered.map((s, order) => ({
      id: s.id,
      parentId: s.parentId,
      order,
    }));
    await onReorderProjects(items);
  };

  const handleDropOnSibling = async (targetNode: ProjectTreeNode, siblings: ProjectTreeNode[]) => {
    if (!draggedSubId || draggedSubId === targetNode.id) {
      setDraggedSubId(null);
      setDragOverSubId(null);
      return;
    }
    const draggedNode = allProjects.find((p) => p.id === draggedSubId);
    if (!draggedNode) return;

    // Reorder within same parent siblings, or reparent under targetNode's parent
    const targetParentId = targetNode.parentId ?? null;
    const nextSiblings = siblings.filter((s) => s.id !== draggedSubId);
    const insertIdx = nextSiblings.findIndex((s) => s.id === targetNode.id);
    nextSiblings.splice(insertIdx >= 0 ? insertIdx : nextSiblings.length, 0, {
      ...draggedNode,
      children: [],
    });

    const items = nextSiblings.map((s, order) => ({
      id: s.id,
      parentId: targetParentId,
      order,
    }));
    setDraggedSubId(null);
    setDragOverSubId(null);
    await onReorderProjects(items);
  };

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTaskTitle.trim();
    if (!title || isCreatingTask) return;
    setIsCreatingTask(true);
    try {
      const targetColor: AllowedColorName = selectedNode.color || rootProject.color || 'Lavender';
      const legacyCat =
        selectedCat?.kind === 'training'
          ? 'TRAINING'
          : selectedCat?.kind === 'studying'
          ? 'STUDYING'
          : 'OTHER';

      await onCreateTask({
        title,
        category: legacyCat,
        categoryId: selectedCat ? selectedCat.id : null,
        projectId: selectedNode.id,
        color: targetColor,
        colorTint: COLOR_NAME_TO_TINT_CLASS[targetColor] || 'bg-[#E9D5FF]',
        day: 'Monday',
        scheduledStart: null,
        time: '09:00 AM',
        duration: '45 min',
        durationMinutes: 45,
        dueDate: quickTaskDue || selectedNode.deadline || null,
        status: 'todo',
        completed: false,
        priority: 'medium',
        subtitle: selectedNode.title,
        checklist: [],
        notes: '',
      });
      setQuickTaskTitle('');
      setQuickTaskDue('');
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleApplyAiBreakdown = async (
    subProjects: Array<{ originalIndex: number; title: string; deadline: string | null }>,
    proposedTasks: Array<{
      title: string;
      subProjectIndex: number | null;
      durationMinutes: number;
      categoryKind: CategoryKind;
    }>
  ) => {
    const indexToCreatedProject = new Map<number, Project>();
    const existingChildrenCount = allProjects.filter((p) => p.parentId === selectedNode.id).length;

    // Respect depth <= 3: if selectedNode is already at depth 3, attach sub-projects under its parent or root
    const selectedDepth = getProjectNodeDepth(selectedNode.id, allProjects);
    const subParent = selectedDepth >= 3 ? rootProject : selectedNode;

    for (let i = 0; i < subProjects.length; i++) {
      const sp = subProjects[i];
      const created = await onCreateProject({
        title: sp.title,
        description: '',
        categoryId: subParent.categoryId || null,
        color: subParent.color || rootProject.color,
        icon: subParent.icon || 'folder',
        status: 'active',
        startDate: formatYmd(new Date()),
        deadline: sp.deadline,
        parentId: subParent.id,
      });
      if (created) {
        indexToCreatedProject.set(sp.originalIndex, created);
      }
      // keep order sequential cleanly
      void existingChildrenCount;
    }

    for (const pt of proposedTasks) {
      const targetProject =
        pt.subProjectIndex !== null
          ? indexToCreatedProject.get(pt.subProjectIndex) || selectedNode
          : selectedNode;
      const matchingCat =
        categories.find((c) => c.kind === pt.categoryKind) || selectedCat || categories[0] || null;
      const legacyCat =
        pt.categoryKind === 'training'
          ? 'TRAINING'
          : pt.categoryKind === 'studying'
          ? 'STUDYING'
          : 'OTHER';
      const targetColor = targetProject.color || rootProject.color || 'Lavender';

      await onCreateTask({
        title: pt.title,
        category: legacyCat,
        categoryId: matchingCat ? matchingCat.id : null,
        projectId: targetProject.id,
        color: targetColor,
        colorTint: COLOR_NAME_TO_TINT_CLASS[targetColor] || 'bg-[#E9D5FF]',
        day: 'Monday',
        scheduledStart: null,
        time: '09:00 AM',
        duration: `${pt.durationMinutes} min`,
        durationMinutes: pt.durationMinutes,
        dueDate: targetProject.deadline || rootProject.deadline || null,
        status: 'todo',
        completed: false,
        priority: 'medium',
        subtitle: targetProject.title,
        checklist: [],
        notes: '',
      });
    }
  };

  const handleAddNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newNoteText.trim();
    if (!text || isSavingNote) return;
    setIsSavingNote(true);
    try {
      await onAddNote(selectedNode.id, text);
      setNewNoteText('');
    } finally {
      setIsSavingNote(false);
    }
  };

  const renderTreeNode = (
    node: ProjectTreeNode,
    siblings: ProjectTreeNode[],
    idx: number,
    depth: number
  ) => {
    const hasChildren = node.children && node.children.length > 0;
    const isCollapsed = collapsedNodeIds.has(node.id);
    const isSelected = selectedNode.id === node.id;
    const nodeRollup = rollups[node.id];
    const pct = nodeRollup ? Math.round(nodeRollup.progress * 100) : 0;
    const nodeDeadline = node.deadline ? getDeadlineCountdown(node.deadline) : null;
    const isRenaming = renamingId === node.id;
    const canAddChild = depth < 3;

    return (
      <div key={node.id} className="space-y-1">
        <div
          draggable={node.id !== rootProject.id}
          onDragStart={(e) => {
            if (node.id === rootProject.id) return;
            setDraggedSubId(node.id);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            if (node.id === rootProject.id || !draggedSubId || draggedSubId === node.id) return;
            e.preventDefault();
            setDragOverSubId(node.id);
          }}
          onDragLeave={() => {
            if (dragOverSubId === node.id) setDragOverSubId(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (node.id !== rootProject.id) {
              handleDropOnSibling(node, siblings);
            }
          }}
          onDragEnd={() => {
            setDraggedSubId(null);
            setDragOverSubId(null);
          }}
          className={`group rounded-lg border-2 p-2 transition-all ${
            isSelected
              ? 'bg-[#EDE9FE] dark:bg-[#2E1850] border-black dark:border-[#A855F7] shadow-[2px_2px_0px_#000]'
              : dragOverSubId === node.id
              ? 'bg-amber-50 dark:bg-[#292312] border-dashed border-[#8B5CF6]'
              : 'bg-[#FCF9F8] dark:bg-[#10141C] border-black/80 dark:border-[#383F50] hover:bg-white dark:hover:bg-[#1E232E]'
          }`}
        >
          <div className="flex items-center gap-1.5">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleCollapse(node.id)}
                aria-label={isCollapsed ? `Expand ${node.title}` : `Collapse ${node.title}`}
                className="w-5 h-5 rounded flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">
                  {isCollapsed ? 'chevron_right' : 'expand_more'}
                </span>
              </button>
            ) : (
              <span className="w-5 h-5 flex items-center justify-center text-slate-400 shrink-0">
                <span className="material-symbols-outlined text-[13px] leading-none">
                  subdirectory_arrow_right
                </span>
              </span>
            )}

            {isRenaming ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const trimmed = renameValue.trim();
                  if (trimmed && trimmed !== node.title) {
                    await onUpdateProject(node.id, { title: trimmed });
                  }
                  setRenamingId(null);
                }}
                className="flex-1 flex items-center gap-1"
              >
                <input
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                  className="flex-1 min-w-0 px-1.5 py-0.5 bg-white dark:bg-[#161922] border border-black rounded text-xs font-bold outline-none"
                />
                <button
                  type="submit"
                  className="px-1.5 py-0.5 bg-[#34D399] text-[#062E1E] border border-black rounded text-[10px] font-black cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setSelectedNodeId(node.id)}
                className="flex-1 min-w-0 text-left cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                    {node.title}
                  </span>
                  {node.id === rootProject.id && (
                    <span className="px-1 py-0.5 text-[9px] font-black uppercase bg-black text-white dark:bg-[#383F50] rounded">
                      ROOT
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5 text-[10px] font-bold">
                  <span className="font-mono text-slate-600 dark:text-[#9CA3AF]">
                    {nodeRollup ? `${nodeRollup.doneTasks}/${nodeRollup.totalTasks} (${pct}%)` : '0%'}
                  </span>
                  {nodeDeadline && (
                    <span
                      className={
                        nodeDeadline.isOverdue
                          ? 'text-rose-600 dark:text-[#FB7185] font-black'
                          : 'text-slate-500 dark:text-[#9CA3AF]'
                      }
                    >
                      · {nodeDeadline.label}
                    </span>
                  )}
                </div>
              </button>
            )}

            {!isRenaming && (
              <div className="flex items-center gap-0.5 shrink-0">
                {node.id !== rootProject.id && (
                  <>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleSiblingShift(node, siblings, -1)}
                      title="Move up"
                      aria-label={`Move ${node.title} up`}
                      className="w-5 h-5 rounded flex items-center justify-center hover:bg-black/10 disabled:opacity-25 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[13px]">arrow_upward</span>
                    </button>
                    <button
                      type="button"
                      disabled={idx === siblings.length - 1}
                      onClick={() => handleSiblingShift(node, siblings, 1)}
                      title="Move down"
                      aria-label={`Move ${node.title} down`}
                      className="w-5 h-5 rounded flex items-center justify-center hover:bg-black/10 disabled:opacity-25 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[13px]">arrow_downward</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRenamingId(node.id);
                    setRenameValue(node.title);
                  }}
                  title="Rename"
                  aria-label={`Rename ${node.title}`}
                  className="w-5 h-5 rounded flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[13px]">edit</span>
                </button>
                {canAddChild && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewSubParent(node);
                      setIsNewSubOpen(true);
                    }}
                    title="Add sub-project"
                    aria-label={`Add child under ${node.title}`}
                    className="w-5 h-5 rounded flex items-center justify-center bg-white dark:bg-[#161922] border border-black dark:border-[#383F50] hover:bg-[#8B5CF6] hover:text-white cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[13px]">add</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div className="pl-4 border-l-2 border-black/20 dark:border-white/15 ml-2.5 space-y-1">
            {node.children.map((child, childIdx) =>
              renderTreeNode(child, node.children, childIdx, depth + 1)
            )}
          </div>
        )}
      </div>
    );
  };

  const renderTaskRow = (task: Task) => {
    const isDone = task.status === 'done' || task.completed;
    const taskProject = allProjects.find((p) => p.id === task.projectId);
    const taskCat = categories.find((c) => c.id === task.categoryId);

    return (
      <div
        key={task.id}
        className={`p-3 rounded-xl border-2 border-black dark:border-[#383F50] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all ${
          isDone
            ? 'bg-slate-100/80 dark:bg-[#10141C]/70 opacity-75'
            : 'bg-white dark:bg-[#161922] shadow-[2px_2px_0px_#000]'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() =>
              onUpdateTask(
                task.id,
                {
                  status: isDone ? 'todo' : 'done',
                  completed: !isDone,
                },
                isDone ? `Reopened "${task.title}"` : `Completed "${task.title}"`
              )
            }
            aria-label={isDone ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`}
            className={`mt-0.5 w-5 h-5 rounded border-2 border-black flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
              isDone
                ? 'bg-[#34D399] text-[#062E1E]'
                : 'bg-[#FCF9F8] dark:bg-[#10141C] hover:bg-purple-100'
            }`}
          >
            {isDone && <span className="material-symbols-outlined text-[14px] font-black">check</span>}
          </button>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onTaskClick(task)}
              className={`text-left text-xs font-black hover:underline cursor-pointer ${
                isDone
                  ? 'line-through text-slate-500 dark:text-[#9CA3AF]'
                  : 'text-slate-900 dark:text-[#F3F4F6]'
              }`}
            >
              {task.title}
            </button>

            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-bold">
              {taskCat && (
                <span className="px-1.5 py-0.5 rounded border border-black/40 dark:border-[#383F50] bg-[#FCF9F8] dark:bg-[#1E232E] text-slate-700 dark:text-[#D1D5DB] uppercase">
                  {taskCat.name}
                </span>
              )}
              {taskProject && taskProject.id !== selectedNode.id && (
                <span className="px-1.5 py-0.5 rounded bg-purple-100 dark:bg-[#2E1850] text-purple-900 dark:text-[#C084FC] border border-black/30">
                  {taskProject.title}
                </span>
              )}
              {task.dueDate && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-[#292312] text-amber-900 dark:text-[#FBBF24] border border-black/30 font-mono">
                  Due {task.dueDate}
                </span>
              )}
              {task.scheduledStart ? (
                <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-[#0A291E] text-emerald-950 dark:text-[#34D399] border border-black/40 font-mono flex items-center gap-1">
                  <span className="material-symbols-outlined text-[11px] leading-none">
                    event_available
                  </span>
                  <span>{formatScheduledBadge(task.scheduledStart)}</span>
                </span>
              ) : (
                <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#2A3346] text-slate-700 dark:text-[#D1D5DB] border border-black/30">
                  Unscheduled
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
          <button
            type="button"
            onClick={() => setSchedulingTask(task)}
            className={`px-2.5 py-1.5 rounded-lg border-2 border-black text-[11px] font-black shadow-[1.5px_1.5px_0px_#000] flex items-center gap-1 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5 ${
              task.scheduledStart
                ? 'bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100'
                : 'bg-[#8B5CF6] hover:bg-[#7C3AED] text-white'
            }`}
          >
            <span className="material-symbols-outlined text-[14px] leading-none">schedule</span>
            <span>{task.scheduledStart ? 'Reschedule' : 'Schedule'}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5 font-display pb-20 animate-in fade-in">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="px-3 py-1.5 bg-white dark:bg-[#161922] text-slate-900 dark:text-[#F3F4F6] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1E232E]"
        >
          <span className="material-symbols-outlined text-[16px] leading-none">arrow_back</span>
          <span>Back to Projects</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsAiModalOpen(true)}
            className="px-3 py-1.5 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-lg text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px] leading-none text-yellow-300">
              auto_awesome
            </span>
            <span>Break down with AI</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDeleteConfirmOpen((prev) => !prev)}
            className="px-3 py-1.5 bg-white dark:bg-[#161922] text-rose-600 dark:text-[#FB7185] border-2 border-black dark:border-[#FB7185] rounded-lg text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1 cursor-pointer hover:bg-rose-50 dark:hover:bg-[#2A161D]"
          >
            <span className="material-symbols-outlined text-[15px] leading-none">delete</span>
            <span>Delete</span>
          </button>
        </div>
      </div>

      {isDeleteConfirmOpen && (
        <div className="p-3.5 bg-rose-50 dark:bg-[#2A161D] border-2 border-black dark:border-[#FB7185] rounded-xl shadow-[3px_3px_0px_#000] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-rose-950 dark:text-[#FECDD3]">
            Delete <strong className="font-black">{rootProject.title}</strong> and its sub-projects?
            Choose what happens to linked tasks:
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onDeleteProject(rootProject.id, 'unassignTasks')}
              className="px-3 py-1.5 bg-white dark:bg-[#161922] text-slate-900 dark:text-[#F3F4F6] border-2 border-black rounded-lg text-xs font-black cursor-pointer"
            >
              Keep Tasks (Unassign)
            </button>
            <button
              type="button"
              onClick={() => onDeleteProject(rootProject.id, 'deleteTasks')}
              className="px-3 py-1.5 bg-rose-600 text-white border-2 border-black rounded-lg text-xs font-black cursor-pointer"
            >
              Delete Project & Tasks
            </button>
            <button
              type="button"
              onClick={() => setIsDeleteConfirmOpen(false)}
              className="px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Editable Project Header Card */}
      <section className="bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-2xl shadow-[4px_4px_0px_#000] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 flex-1 min-w-0">
            <div
              className={`w-12 h-12 rounded-xl border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#000] ${rootTheme.cardClasses}`}
            >
              <span className="material-symbols-outlined text-[24px] leading-none">
                {getProjectMaterialIcon(rootProject, categories)}
              </span>
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="Project title"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  onBlur={commitHeaderTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-[#F3F4F6] bg-transparent border-b-2 border-transparent focus:border-[#8B5CF6] outline-none w-full"
                />
                {isSavingHeader && (
                  <span className="text-[10px] font-black uppercase text-[#8B5CF6]">Saving...</span>
                )}
              </div>

              <textarea
                aria-label="Project description"
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                onBlur={commitHeaderDesc}
                rows={2}
                placeholder="Add project goals, milestones, or context..."
                className="w-full text-xs font-medium text-slate-600 dark:text-[#D1D5DB] bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black/20 dark:border-[#383F50] focus:border-[#8B5CF6] rounded-lg px-2.5 py-1.5 outline-none resize-y"
              />
            </div>
          </div>

          {/* Rollup Progress Ring + Quick Stats */}
          <div className="flex items-center gap-3.5 px-3.5 py-2.5 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-xl shrink-0">
            <ProjectProgressRing
              progress={rootRollup.progress}
              size={60}
              strokeWidth={6}
              accentHex={rootTheme.accentHex}
            />
            <div className="space-y-0.5 text-xs">
              <div className="font-black text-slate-900 dark:text-[#F3F4F6]">
                {rootRollup.doneTasks}/{rootRollup.totalTasks} tasks done
              </div>
              <div className="text-[11px] font-bold text-slate-500 dark:text-[#9CA3AF]">
                {rootRollup.descendantCount} sub-projects
              </div>
              <div
                className={`text-[11px] font-black ${
                  deadlineInfo.isOverdue
                    ? 'text-rose-600 dark:text-[#FB7185]'
                    : deadlineInfo.isDueSoon
                    ? 'text-amber-700 dark:text-[#FBBF24]'
                    : 'text-slate-700 dark:text-[#D1D5DB]'
                }`}
              >
                {deadlineInfo.label}
              </div>
            </div>
          </div>
        </div>

        {/* Metadata Controls Row: Status, Start Date, DEADLINE, Category, Color, Icon */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 pt-3 border-t-2 border-black/10 dark:border-white/10">
          <div>
            <label
              htmlFor="detail-project-status"
              className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF] mb-1"
            >
              Status
            </label>
            <select
              id="detail-project-status"
              value={rootProject.status}
              onChange={(e) =>
                onUpdateProject(rootProject.id, { status: e.target.value as ProjectStatus })
              }
              className={`w-full px-2.5 py-1.5 border-2 border-black rounded-lg text-xs font-black capitalize cursor-pointer outline-none ${STATUS_BADGE[rootProject.status]}`}
            >
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="detail-project-start"
              className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF] mb-1"
            >
              Start Date
            </label>
            <input
              id="detail-project-start"
              type="date"
              value={rootProject.startDate || ''}
              onChange={(e) =>
                onUpdateProject(rootProject.id, { startDate: e.target.value || null })
              }
              className="w-full px-2.5 py-1.5 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-mono font-bold outline-none focus:border-[#8B5CF6]"
            />
          </div>

          <div>
            <label
              htmlFor="detail-project-deadline"
              className="block text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-[#FB7185] mb-1"
            >
              Deadline
            </label>
            <input
              id="detail-project-deadline"
              type="date"
              value={rootProject.deadline || ''}
              onChange={(e) =>
                onUpdateProject(rootProject.id, { deadline: e.target.value || null })
              }
              className="w-full px-2.5 py-1.5 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-mono font-bold outline-none focus:border-[#8B5CF6]"
            />
          </div>

          <div>
            <label
              htmlFor="detail-project-category"
              className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF] mb-1"
            >
              Category
            </label>
            <select
              id="detail-project-category"
              value={rootProject.categoryId || ''}
              onChange={(e) =>
                onUpdateProject(rootProject.id, { categoryId: e.target.value || null })
              }
              className="w-full px-2.5 py-1.5 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-bold outline-none cursor-pointer"
            >
              <option value="">Uncategorized</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="col-span-2 sm:col-span-4 lg:col-span-1">
            <span className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF] mb-1">
              Color
            </span>
            <div className="grid grid-cols-5 gap-1.5 w-fit pt-0.5">
              {ALLOWED_COLOR_LIST.map((col) => {
                const theme = COLOR_NAME_THEMES[col];
                const selected = rootProject.color === col;
                return (
                  <button
                    key={col}
                    type="button"
                    onClick={() => onUpdateProject(rootProject.id, { color: col })}
                    title={col}
                    aria-label={`Project color ${col}`}
                    className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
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
        </div>

        {/* Icon Quick Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF] mr-1">
            Icon:
          </span>
          {PROJECT_ICON_OPTIONS.map((opt) => {
            const active = rootProject.icon === opt.icon || rootProject.icon === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateProject(rootProject.id, { icon: opt.icon })}
                className={`px-2 py-1 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'bg-[#8B5CF6] text-white border-black'
                    : 'bg-[#FCF9F8] dark:bg-[#10141C] text-slate-700 dark:text-[#D1D5DB] border-black/30 dark:border-[#383F50] hover:bg-slate-100'
                }`}
              >
                <span className="material-symbols-outlined text-[13px] leading-none">
                  {opt.icon}
                </span>
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Two-Column Workspace: Sub-projects Tree + Scoped Tasks & Plain-Text Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Collapsible Sub-projects Tree */}
        <aside className="lg:col-span-4 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-2xl shadow-[4px_4px_0px_#000] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-[#F3F4F6]">
                Structure & Sub-projects
              </h2>
              <p className="text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF]">
                Up to depth 3 · Drag or use arrows to reorder
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setNewSubParent(rootProject);
                setIsNewSubOpen(true);
              }}
              className="px-2.5 py-1 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-lg text-[11px] font-black shadow-[1.5px_1.5px_0px_#000] flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[14px] leading-none">add</span>
              <span>Sub-project</span>
            </button>
          </div>

          <div className="space-y-1.5">{renderTreeNode(rootTreeNode, [rootTreeNode], 0, 1)}</div>
        </aside>

        {/* Right: Tasks + Notes Timeline */}
        <div className="lg:col-span-8 space-y-5">
          {/* Tasks Section */}
          <section className="bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-2xl shadow-[4px_4px_0px_#000] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-[#F3F4F6]">
                    Tasks · {selectedNode.title}
                  </h2>
                  <span className="px-2 py-0.5 text-[10px] font-black bg-[#FCF9F8] dark:bg-[#10141C] border border-black dark:border-[#383F50] rounded">
                    {scopedTasks.length}
                  </span>
                </div>
                {selectedNode.deadline && (
                  <p className="text-[11px] font-bold text-slate-500 dark:text-[#9CA3AF] mt-0.5">
                    Node deadline: <span className="font-mono">{selectedNode.deadline}</span> (
                    {getDeadlineCountdown(selectedNode.deadline).label})
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {allProjects.some((p) => p.parentId === selectedNode.id) && (
                  <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-[#D1D5DB] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeSubTasks}
                      onChange={(e) => setIncludeSubTasks(e.target.checked)}
                      className="accent-[#8B5CF6]"
                    />
                    <span>Include sub-projects</span>
                  </label>
                )}
              </div>
            </div>

            {/* Quick-Add + Structured Add */}
            <form onSubmit={handleQuickAddTask} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={quickTaskTitle}
                onChange={(e) => setQuickTaskTitle(e.target.value)}
                placeholder={`Quick add unscheduled task to ${selectedNode.title}...`}
                className="flex-1 px-3 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-bold outline-none focus:border-[#8B5CF6]"
              />
              <input
                type="date"
                aria-label="Quick task due date"
                value={quickTaskDue}
                onChange={(e) => setQuickTaskDue(e.target.value)}
                className="px-2.5 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-mono font-bold outline-none focus:border-[#8B5CF6]"
              />
              <button
                type="submit"
                disabled={isCreatingTask || !quickTaskTitle.trim()}
                className="px-3.5 py-2 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-lg text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isCreatingTask ? 'Adding...' : 'Quick Add'}
              </button>
            </form>

            {/* Unscheduled Tasks */}
            {unscheduledTasks.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                  <span>Unscheduled Backlog ({unscheduledTasks.length})</span>
                  <span>Click Schedule to place on Calendar</span>
                </div>
                <div className="space-y-2">{unscheduledTasks.map(renderTaskRow)}</div>
              </div>
            )}

            {/* Scheduled Tasks */}
            {scheduledTasks.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-[#34D399]">
                  Scheduled on Calendar ({scheduledTasks.length})
                </div>
                <div className="space-y-2">{scheduledTasks.map(renderTaskRow)}</div>
              </div>
            )}

            {scopedTasks.length === 0 && (
              <div className="p-6 text-center bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-dashed border-black/30 dark:border-[#383F50] rounded-xl text-xs font-bold text-slate-500 dark:text-[#9CA3AF]">
                No tasks in {selectedNode.title} yet. Use Quick Add above or add a detailed Wkly block below.
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                onOpenStructuredTaskModal(selectedNode, selectedCat?.kind || 'other')
              }
              className="w-full py-2.5 border-2 border-dashed border-black/40 dark:border-[#383F50] hover:border-black dark:hover:border-[#A855F7] hover:bg-purple-50/50 dark:hover:bg-[#2E1850]/40 rounded-xl text-xs font-black uppercase tracking-wider text-slate-700 dark:text-[#D1D5DB] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <span className="material-symbols-outlined text-[16px] leading-none">
                {getCategoryMaterialIcon(selectedCat)}
              </span>
              <span>+ Add Detailed Task ({selectedCat?.name || 'Other'})</span>
            </button>
          </section>

          {/* Notes Timeline Section (Plain text with line breaks — NO markdown) */}
          <section className="bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-2xl shadow-[4px_4px_0px_#000] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-[#F3F4F6] flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[17px] leading-none">notes</span>
                <span>Notes Timeline · {selectedNode.title}</span>
              </h2>
              <span className="text-[11px] font-bold text-slate-500 dark:text-[#9CA3AF]">
                {selectedNode.notes.length} {selectedNode.notes.length === 1 ? 'note' : 'notes'}
              </span>
            </div>

            <form onSubmit={handleAddNoteSubmit} className="space-y-2">
              <textarea
                aria-label="Add project note"
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                rows={3}
                maxLength={5000}
                placeholder={`Write a progress note, reflection, or check-in for ${selectedNode.title}...`}
                className="w-full px-3 py-2 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-xl text-xs font-medium outline-none focus:border-[#8B5CF6]"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSavingNote || !newNoteText.trim()}
                  className="px-3.5 py-1.5 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-lg text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-50"
                >
                  {isSavingNote ? 'Posting...' : 'Add Note'}
                </button>
              </div>
            </form>

            {selectedNode.notes.length > 0 ? (
              <div className="space-y-3 pl-3 border-l-2 border-black/20 dark:border-white/15">
                {selectedNode.notes
                  .slice()
                  .reverse()
                  .map((note) => {
                    const isEditing = editingNoteId === note.id;
                    return (
                      <div
                        key={note.id}
                        className="relative p-3 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-xl space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF]">
                          <span className="font-mono">
                            {formatNoteTimestamp(note.createdAt)}
                            {note.updatedAt !== note.createdAt ? ' (edited)' : ''}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(note.id);
                                setEditingNoteText(note.text);
                              }}
                              className="px-1.5 py-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-slate-700 dark:text-[#D1D5DB] cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteNote(selectedNode.id, note.id)}
                              className="px-1.5 py-0.5 rounded hover:bg-rose-100 dark:hover:bg-[#2A161D] text-rose-600 dark:text-[#FB7185] cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2">
                            <textarea
                              value={editingNoteText}
                              onChange={(e) => setEditingNoteText(e.target.value)}
                              rows={3}
                              maxLength={5000}
                              className="w-full px-2.5 py-1.5 bg-white dark:bg-[#161922] border-2 border-black rounded-lg text-xs font-medium outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="px-2.5 py-1 text-[11px] font-bold bg-white dark:bg-[#1E232E] border border-black rounded cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const trimmed = editingNoteText.trim();
                                  if (!trimmed) return;
                                  await onUpdateNote(selectedNode.id, note.id, trimmed);
                                  setEditingNoteId(null);
                                }}
                                className="px-2.5 py-1 text-[11px] font-black bg-[#34D399] text-[#062E1E] border border-black rounded cursor-pointer"
                              >
                                Save Note
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs font-medium text-slate-800 dark:text-[#E5E7EB] whitespace-pre-wrap break-words leading-relaxed">
                            {note.text}
                          </p>
                        )}
                      </div>
                    );
                  })}
              </div>
            ) : (
              <p className="text-xs font-bold text-slate-500 dark:text-[#9CA3AF]">
                No notes yet for {selectedNode.title}.
              </p>
            )}
          </section>
        </div>
      </div>

      <NewProjectModal
        isOpen={isNewSubOpen}
        onClose={() => setIsNewSubOpen(false)}
        categories={categories}
        parentProject={newSubParent}
        onCreateProject={async (payload) => {
          const created = await onCreateProject(payload);
          if (created) {
            setSelectedNodeId(created.id);
          }
        }}
      />

      <AiBreakdownModal
        isOpen={isAiModalOpen}
        onClose={() => setIsAiModalOpen(false)}
        project={selectedNode}
        categories={categories}
        onConfirmApply={handleApplyAiBreakdown}
      />

      <ScheduleTaskModal
        isOpen={Boolean(schedulingTask)}
        onClose={() => setSchedulingTask(null)}
        task={schedulingTask}
        project={
          schedulingTask?.projectId
            ? allProjects.find((p) => p.id === schedulingTask.projectId) || rootProject
            : rootProject
        }
        onSchedule={(taskId, patch, label) => onUpdateTask(taskId, patch, label)}
      />
    </div>
  );
}
