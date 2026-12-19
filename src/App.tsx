import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AllowedColorName,
  ViewState,
  ModalState,
  Task,
  DayOfWeek,
  CategoryKind,
  Project,
} from './types';
import {
  getTodayInfo,
  getYmdForDayOfWeek,
  getYmdForDayInSameWeek,
  extractExercises,
} from './utils/dateUtils';
import { COLOR_NAME_TO_TINT_CLASS } from './utils/colorThemes';
import { Header } from './components/layout/Header';
import { LoginView } from './components/views/LoginView';
import {
  DashboardView,
  DashboardViewMode,
  WorkspaceTab,
} from './components/views/DashboardView';
import { ModalContainer } from './components/modals/ModalContainer';
import { TrainingForm } from './components/modals/TrainingForm';
import { StudyForm } from './components/modals/StudyForm';
import { OtherForm } from './components/modals/OtherForm';
import { TrainingDetails } from './components/modals/TrainingDetails';
import { StudyDetails } from './components/modals/StudyDetails';
import { OtherDetails } from './components/modals/OtherDetails';
import { NewTaskModal } from './components/modals/NewTaskModal.jsx';
import { TaskChooserModal } from './components/modals/TaskChooserModal';
import { WklyTransition } from './components/layout/WklyTransition';
import { QuickAddTaskPayload } from './components/tasks/TasksPanel';
import { buildScheduledStartIso } from './utils/timelineUtils';
import {
  WorkspaceProvider,
  getCurrentUserIdFromToken,
  useWorkspace,
} from './store/WorkspaceStore';
import { GlobalSearchModal } from './components/search/GlobalSearchModal';
import { TodaySummaryDrawer } from './components/dashboard/TodaySummaryDrawer';
import { CategoryManagerModal } from './components/categories/CategoryManagerModal';
import { buildTodaySummary, isTaskDone } from './utils/workspaceUtils';

function loadViewModeForUser(userId: string): DashboardViewMode {
  try {
    const saved = localStorage.getItem(`wkly_view_mode_${userId}`);
    return saved === 'timeline' ? 'timeline' : 'cards';
  } catch {
    return 'cards';
  }
}

function parseTimeStringToMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const match = timeStr.trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10) || 0;
  const period = match[3] ? match[3].toUpperCase() : null;
  if (period === 'PM' && hours < 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return Math.min(23, Math.max(0, hours)) * 60 + Math.min(59, Math.max(0, minutes));
}

function WklyAppShell() {
  const {
    state,
    showToast,
    setActiveUserId,
    setServerSync,
    loadWorkspace,
    resetWorkspace,
    handleUndo,
    handleRedo,
    createTask,
    updateTask,
    deleteTask,
    createCategory,
    updateCategory,
    deleteCategory,
    createProject,
    updateProject,
    deleteProject,
    reorderProjects,
    addProjectNote,
    updateProjectNote,
    deleteProjectNote,
  } = useWorkspace();

  const { tasks, categories, projects, isLoading, undoStack, redoStack, toast, serverSync, activeUserId } = state;

  const [currentView, setCurrentView] = useState<ViewState>('dashboard');
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('wkly_theme') === 'dark';
  });
  const [activeModal, setActiveModal] = useState<ModalState>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(() => getTodayInfo().dayName);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayInfo().dateStr);
  const [selectedTime, setSelectedTime] = useState<string | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('calendar');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [pendingTaskProjectContext, setPendingTaskProjectContext] = useState<{
    projectId: string;
    color: AllowedColorName;
    categoryId: string | null;
  } | null>(null);
  const [viewMode, setViewMode] = useState<DashboardViewMode>(() =>
    loadViewModeForUser(getCurrentUserIdFromToken())
  );

  // Phase 4 overlays
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isTodaySummaryOpen, setIsTodaySummaryOpen] = useState(false);
  const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);

  // Derive activeTask directly from the single source of truth store
  const activeTask = useMemo(
    () => (activeTaskId ? tasks.find((t) => t.id === activeTaskId) || null : null),
    [activeTaskId, tasks]
  );

  const todayAlertCount = useMemo(() => {
    const todayStr = getTodayInfo().dateStr;
    const summary = buildTodaySummary(tasks, projects, todayStr);
    return summary.overdueTasks.length + summary.upcomingDeadlines7d.length;
  }, [tasks, projects]);

  // Sync Night Mode class with <html> and <body>
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    if (isDarkMode) {
      root.classList.add('dark');
      body.classList.add('dark');
      localStorage.setItem('wkly_theme', 'dark');
    } else {
      root.classList.remove('dark');
      body.classList.remove('dark');
      localStorage.setItem('wkly_theme', 'light');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => !prev);
  };

  useEffect(() => {
    if (currentView !== 'dashboard') return;
    let cancelled = false;
    (async () => {
      const result = await loadWorkspace();
      if (cancelled) return;
      if (result.unauthorized) {
        setIsTransitioning(false);
        setCurrentView('login');
        return;
      }
      if (result.userId) {
        setViewMode(loadViewModeForUser(result.userId));
      }
      setIsTransitioning(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [currentView, loadWorkspace]);

  const handleViewModeChange = useCallback(
    (nextMode: DashboardViewMode) => {
      setViewMode(nextMode);
      try {
        localStorage.setItem(`wkly_view_mode_${activeUserId}`, nextMode);
      } catch {
        // Ignore storage errors
      }
    },
    [activeUserId]
  );

  // Global Keyboard Shortcuts: Ctrl/Cmd+K (Search), Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (currentView !== 'dashboard') return;

      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      if (!isCtrlOrMeta) return;

      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        const inputType = (target as HTMLInputElement).type;
        if (inputType !== 'checkbox' && inputType !== 'radio') {
          return;
        }
      }

      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentView, handleUndo, handleRedo]);

  const handleLogin = () => {
    setIsTransitioning(true);
    setServerSync({
      stage: 'authenticating',
      taskCount: 0,
      durationMs: 0,
    });
    const uid = getCurrentUserIdFromToken();
    setActiveUserId(uid);
    setViewMode(loadViewModeForUser(uid));
    setCurrentView('dashboard');
  };

  const handleReset = () => {
    localStorage.removeItem('token');
    setIsTransitioning(false);
    setCurrentView('login');
    setActiveModal(null);
    setActiveTaskId(null);
    setPendingTaskProjectContext(null);
    setActiveTab('calendar');
    setSelectedProjectId(null);
    setIsSearchOpen(false);
    setIsTodaySummaryOpen(false);
    setIsCategoryManagerOpen(false);
    resetWorkspace();
  };

  const handleSaveTask = async (taskData: Omit<Task, 'id'>): Promise<Task | null> => {
    const preparedTaskData: Omit<Task, 'id'> = { ...taskData };

    if (!activeTask && pendingTaskProjectContext) {
      if (preparedTaskData.projectId === undefined) {
        preparedTaskData.projectId = pendingTaskProjectContext.projectId;
      }
      if (preparedTaskData.categoryId === undefined && pendingTaskProjectContext.categoryId) {
        preparedTaskData.categoryId = pendingTaskProjectContext.categoryId;
      }
      if (!preparedTaskData.color) {
        preparedTaskData.color = pendingTaskProjectContext.color;
        preparedTaskData.colorTint =
          COLOR_NAME_TO_TINT_CLASS[pendingTaskProjectContext.color] || preparedTaskData.colorTint;
      }
    }

    if (
      preparedTaskData.scheduledStart === undefined &&
      !preparedTaskData.fixedData &&
      preparedTaskData.date &&
      preparedTaskData.time
    ) {
      const mins = parseTimeStringToMinutes(preparedTaskData.time);
      const ymd = String(preparedTaskData.date).slice(0, 10);
      if (mins !== null && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
        const iso = buildScheduledStartIso(ymd, mins);
        preparedTaskData.scheduledStart = iso;
        preparedTaskData.date = iso;
      }
    }

    let result: Task | null = null;
    if (activeTask && activeTask.id) {
      if (activeTask.scheduledStart === null && taskData.scheduledStart === undefined) {
        preparedTaskData.scheduledStart = null;
      }
      result = await updateTask(activeTask.id, preparedTaskData, {
        historyLabel: `Edited "${preparedTaskData.title}"`,
      });
    } else {
      result = await createTask(preparedTaskData);
    }

    if (result) {
      setActiveModal(null);
      setActiveTaskId(null);
      setSelectedTime(undefined);
      setPendingTaskProjectContext(null);
    }
    return result;
  };

  const handleQuickAddUnscheduledTask = async (payload: QuickAddTaskPayload) => {
    const today = getTodayInfo();
    await createTask(
      {
        title: payload.title,
        category: payload.category,
        categoryId: payload.categoryId,
        color: payload.color,
        colorTint: payload.colorTint || 'bg-[#FEF08A]',
        emoji: payload.emoji || '',
        projectId: payload.projectId,
        scheduledStart: null,
        day: today.dayName,
        time: '09:00 AM',
        duration: '60 min',
        durationMinutes: 60,
        subtitle: '',
      },
      {
        historyLabel: `Created "${payload.title}"`,
        toastLabel: `Added "${payload.title}" to Tasks (Ctrl+Z to Undo)`,
      }
    );
  };

  const handleScheduleOrMoveTask = async (
    taskId: string,
    patch: Partial<Task>,
    historyLabel: string
  ) => {
    await updateTask(taskId, patch, { historyLabel });
  };

  const handleUpdateTask = async (
    taskId: string,
    updatedFields: Partial<Task>,
    historyLabel?: string
  ) => {
    const syncedFields: Partial<Task> = { ...updatedFields };
    if (Array.isArray(syncedFields.details?.goals) && syncedFields.checklist === undefined) {
      syncedFields.checklist = syncedFields.details.goals.map((g, idx) => ({
        id: String(g.id ?? `chk-${idx}`),
        text: g.text || `Item ${idx + 1}`,
        checked: Boolean(g.checked),
      }));
    }
    await updateTask(taskId, syncedFields, { historyLabel });
  };

  const handleToggleTaskDoneFromSummary = async (task: Task) => {
    const nextDone = !isTaskDone(task);
    await updateTask(
      task.id,
      { completed: nextDone, status: nextDone ? 'done' : 'todo' },
      { historyLabel: nextDone ? `Completed "${task.title}"` : `Reopened "${task.title}"` }
    );
  };

  const handleFinishTask = async (id: string) => {
    const taskToDelete = tasks.find((t) => t.id === id);
    setActiveModal(null);
    setActiveTaskId(null);
    await deleteTask(id, {
      historyLabel: taskToDelete ? `Deleted "${taskToDelete.title}"` : 'Deleted task',
    });
  };

  const handleOpenProject = useCallback((projectId: string) => {
    setSelectedProjectId(projectId);
    setActiveTab('projects');
  }, []);

  const handleOpenStructuredTaskModal = useCallback(
    (project: Project, categoryKind: CategoryKind) => {
      const today = getTodayInfo();
      setSelectedDay(today.dayName);
      setSelectedDate(today.dateStr);
      setSelectedTime(undefined);
      setActiveTaskId(null);
      setPendingTaskProjectContext({
        projectId: project.id,
        color: project.color,
        categoryId: project.categoryId,
      });
      if (categoryKind === 'training') {
        setActiveModal('training-form');
      } else if (categoryKind === 'studying') {
        setActiveModal('study-form');
      } else {
        setActiveModal('other-form');
      }
    },
    []
  );

  const handleTaskClick = (task: Task) => {
    setActiveTaskId(task.id);
    const linkedCategory = task.categoryId
      ? categories.find((c) => c.id === task.categoryId)
      : undefined;
    const drills = extractExercises(task);

    if (
      linkedCategory?.kind === 'training' ||
      task.category === 'TRAINING' ||
      task.category === 'RECOVERY' ||
      drills.length > 0 ||
      /drill/i.test(task.subtitle || '') ||
      /drill/i.test(task.title || '')
    ) {
      setActiveModal('training-details');
    } else if (linkedCategory?.kind === 'studying' || task.category === 'STUDYING') {
      setActiveModal('study-details');
    } else {
      setActiveModal('other-details');
    }
  };

  const handleAddTaskOnDay = (day: DayOfWeek, dateStr?: string) => {
    setSelectedDay(day);
    setSelectedDate(dateStr || getYmdForDayOfWeek(day));
    setSelectedTime(undefined);
    setPendingTaskProjectContext(null);
    setActiveTaskId(null);
    setActiveModal('task-chooser');
  };

  const handleOpenFullBuilderAtSlot = (day: DayOfWeek, dateStr: string, timeStr: string) => {
    setSelectedDay(day);
    setSelectedDate(dateStr);
    setSelectedTime(timeStr);
    setPendingTaskProjectContext(null);
    setActiveTaskId(null);
    setActiveModal('task-chooser');
  };

  const handleOpenModal = (modal: ModalState) => {
    setActiveTaskId(null);
    setSelectedTime(undefined);
    setPendingTaskProjectContext(null);
    const today = getTodayInfo();
    setSelectedDay(today.dayName);
    setSelectedDate(today.dateStr);
    setActiveModal(modal);
  };

  const handleCreateProject = async (payload: any): Promise<Project | null> => {
    return createProject(payload);
  };

  const handleUpdateProject = async (
    projectId: string,
    patch: Partial<Project>
  ): Promise<Project | null> => {
    return updateProject(projectId, patch);
  };

  const handleDeleteProject = async (
    projectId: string,
    mode: 'deleteTasks' | 'unassignTasks'
  ): Promise<void> => {
    await deleteProject(projectId, mode);
  };

  const handleReorderProjects = async (
    items: Array<{ id: string; parentId?: string | null; order: number }>
  ): Promise<void> => {
    await reorderProjects(items);
  };

  void showToast;

  return (
    <>
      {isTransitioning && (
        <WklyTransition
          isDarkMode={isDarkMode}
          syncInfo={serverSync}
          onComplete={() => setIsTransitioning(false)}
        />
      )}

      {currentView === 'login' && (
        <>
          <Header isDarkMode={isDarkMode} onToggleDarkMode={toggleDarkMode} />
          <LoginView onLogin={handleLogin} />
        </>
      )}

      {currentView === 'dashboard' && (
        <DashboardView
          tasks={tasks}
          categories={categories}
          projects={projects}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          selectedProjectId={selectedProjectId}
          onSelectProjectId={setSelectedProjectId}
          onProjectClick={handleOpenProject}
          onCreateProject={handleCreateProject}
          onUpdateProject={handleUpdateProject}
          onDeleteProject={handleDeleteProject}
          onReorderProjects={handleReorderProjects}
          onAddProjectNote={addProjectNote}
          onUpdateProjectNote={updateProjectNote}
          onDeleteProjectNote={deleteProjectNote}
          onOpenStructuredTaskModal={handleOpenStructuredTaskModal}
          viewMode={viewMode}
          onChangeViewMode={handleViewModeChange}
          onOpenModal={handleOpenModal}
          onTaskClick={handleTaskClick}
          onAddTaskDay={handleAddTaskOnDay}
          onOpenFullBuilderAtSlot={handleOpenFullBuilderAtSlot}
          onUpdateTask={handleUpdateTask}
          onQuickCreateScheduledTask={handleSaveTask}
          onScheduleOrMoveTask={handleScheduleOrMoveTask}
          onQuickAddUnscheduledTask={handleQuickAddUnscheduledTask}
          onCreateCategory={createCategory}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenTodaySummary={() => setIsTodaySummaryOpen(true)}
          onOpenCategoryManager={() => setIsCategoryManagerOpen(true)}
          todayAlertCount={todayAlertCount}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          isLoading={isLoading}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
          onLogout={handleReset}
        />
      )}

      {/* Global Search Modal (Ctrl/Cmd+K) */}
      <GlobalSearchModal
        isOpen={isSearchOpen && currentView === 'dashboard'}
        onClose={() => setIsSearchOpen(false)}
        tasks={tasks}
        projects={projects}
        onSelectTask={handleTaskClick}
        onSelectProject={handleOpenProject}
      />

      {/* Today Summary Drawer */}
      <TodaySummaryDrawer
        isOpen={isTodaySummaryOpen && currentView === 'dashboard'}
        onClose={() => setIsTodaySummaryOpen(false)}
        tasks={tasks}
        projects={projects}
        onTaskClick={handleTaskClick}
        onToggleTaskDone={handleToggleTaskDoneFromSummary}
        onOpenProject={handleOpenProject}
      />

      {/* Category Manager Modal */}
      <CategoryManagerModal
        isOpen={isCategoryManagerOpen && currentView === 'dashboard'}
        onClose={() => setIsCategoryManagerOpen(false)}
        categories={categories}
        tasks={tasks}
        onCreateCategory={createCategory}
        onUpdateCategory={updateCategory}
        onDeleteCategory={deleteCategory}
      />

      {/* Floating Toast Notification */}
      {toast && currentView === 'dashboard' && (
        <div
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[80] border-2 rounded-xl px-4 py-2.5 shadow-[4px_4px_0px_#000] flex items-center gap-2.5 font-display text-xs font-bold animate-in slide-in-from-bottom-2 duration-150 whitespace-nowrap ${
            toast.tone === 'error'
              ? 'bg-rose-50 dark:bg-[#2A161D] text-rose-900 dark:text-[#FB7185] border-rose-700 dark:border-[#FB7185]'
              : 'bg-white dark:bg-[#161922] text-slate-900 dark:text-[#F3F4F6] border-black dark:border-[#A855F7]'
          }`}
        >
          <span
            className={`material-symbols-outlined text-[17px] leading-none ${
              toast.tone === 'error'
                ? 'text-rose-600 dark:text-[#FB7185]'
                : 'text-emerald-600 dark:text-[#10B981]'
            }`}
          >
            {toast.tone === 'error' ? 'error' : 'check_circle'}
          </span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Wkly Activity Category Chooser Modal */}
      <TaskChooserModal
        isOpen={activeModal === 'task-chooser'}
        selectedDay={selectedDay}
        selectedDate={selectedDate}
        onSelectDay={(day, newDate) => {
          setSelectedDay(day);
          setSelectedDate(newDate || getYmdForDayInSameWeek(day, selectedDate));
        }}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
          setSelectedTime(undefined);
        }}
        onSelectType={(type) => {
          if (type === 'study') {
            setActiveModal('study-form');
          } else if (type === 'training') {
            setActiveModal('training-form');
          } else if (type === 'other') {
            setActiveModal('other-form');
          } else if (type === 'flexible') {
            setActiveModal('new-task-modal');
          }
        }}
      />

      {/* Wkly Ultra-Minimalist Two-Step Flexible Task Modal */}
      <NewTaskModal
        isOpen={activeModal === 'new-task-modal'}
        defaultDay={selectedDay}
        defaultDate={selectedDate}
        initialTask={activeTask}
        onSave={handleSaveTask}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
          setSelectedTime(undefined);
        }}
      />

      {/* Forms */}
      <ModalContainer
        isOpen={activeModal === 'training-form'}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
          setSelectedTime(undefined);
          setPendingTaskProjectContext(null);
        }}
        title={activeTask ? 'Edit Training Session' : 'New Training Session'}
        badge={
          <span className="px-2.5 py-1 bg-[#FFE4E6] dark:bg-[#2A161D] text-slate-900 dark:text-[#FB7185] border-2 border-black dark:border-[#FB7185] rounded text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px] leading-none">fitness_center</span>
            <span>{activeTask ? 'EDIT TRAINING' : 'NEW TRAINING SESSION'}</span>
          </span>
        }
        subtitle="Training Builder"
      >
        <TrainingForm
          initialTask={activeTask}
          defaultDay={selectedDay}
          defaultDate={selectedDate}
          defaultTime={selectedTime}
          defaultProjectId={!activeTask ? pendingTaskProjectContext?.projectId : undefined}
          defaultColor={!activeTask ? pendingTaskProjectContext?.color : undefined}
          defaultColorTint={
            !activeTask && pendingTaskProjectContext
              ? COLOR_NAME_TO_TINT_CLASS[pendingTaskProjectContext.color]
              : undefined
          }
          defaultCategoryId={!activeTask ? pendingTaskProjectContext?.categoryId : undefined}
          onSave={handleSaveTask}
          onClose={() => {
            setActiveModal(null);
            setActiveTaskId(null);
            setSelectedTime(undefined);
            setPendingTaskProjectContext(null);
          }}
        />
      </ModalContainer>

      <ModalContainer
        isOpen={activeModal === 'study-form'}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
          setSelectedTime(undefined);
          setPendingTaskProjectContext(null);
        }}
        title={activeTask ? 'Edit Study Session' : 'New Study Session'}
        badge={
          <span className="px-2.5 py-1 bg-[#BAE6FD] dark:bg-[#132637] text-slate-900 dark:text-[#38BDF8] border-2 border-black dark:border-[#38BDF8] rounded text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px] leading-none">menu_book</span>
            <span>{activeTask ? 'EDIT STUDY' : 'NEW STUDY SESSION'}</span>
          </span>
        }
        subtitle="Academic Sync"
      >
        <StudyForm
          initialTask={activeTask}
          defaultDay={selectedDay}
          defaultDate={selectedDate}
          defaultTime={selectedTime}
          defaultProjectId={!activeTask ? pendingTaskProjectContext?.projectId : undefined}
          defaultColor={!activeTask ? pendingTaskProjectContext?.color : undefined}
          defaultColorTint={
            !activeTask && pendingTaskProjectContext
              ? COLOR_NAME_TO_TINT_CLASS[pendingTaskProjectContext.color]
              : undefined
          }
          defaultCategoryId={!activeTask ? pendingTaskProjectContext?.categoryId : undefined}
          onSave={handleSaveTask}
          onClose={() => {
            setActiveModal(null);
            setActiveTaskId(null);
            setSelectedTime(undefined);
            setPendingTaskProjectContext(null);
          }}
        />
      </ModalContainer>

      <ModalContainer
        isOpen={activeModal === 'other-form'}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
          setSelectedTime(undefined);
          setPendingTaskProjectContext(null);
        }}
        title={activeTask ? 'Edit Activity' : 'New Activity'}
        badge={
          <span className="px-2.5 py-1 bg-[#FEF08A] dark:bg-[#292312] text-slate-900 dark:text-[#FBBF24] border-2 border-black dark:border-[#FBBF24] rounded text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px] leading-none">settings</span>
            <span>{activeTask ? 'EDIT ACTIVITY' : 'NEW OTHER ACTIVITY'}</span>
          </span>
        }
        subtitle="Life & Logistics"
      >
        <OtherForm
          initialTask={activeTask}
          defaultDay={selectedDay}
          defaultDate={selectedDate}
          defaultTime={selectedTime}
          defaultProjectId={!activeTask ? pendingTaskProjectContext?.projectId : undefined}
          defaultColor={!activeTask ? pendingTaskProjectContext?.color : undefined}
          defaultColorTint={
            !activeTask && pendingTaskProjectContext
              ? COLOR_NAME_TO_TINT_CLASS[pendingTaskProjectContext.color]
              : undefined
          }
          defaultCategoryId={!activeTask ? pendingTaskProjectContext?.categoryId : undefined}
          onSave={handleSaveTask}
          onClose={() => {
            setActiveModal(null);
            setActiveTaskId(null);
            setSelectedTime(undefined);
            setPendingTaskProjectContext(null);
          }}
        />
      </ModalContainer>

      {/* Details Views */}
      <ModalContainer
        isOpen={activeModal === 'training-details'}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
        }}
        title="Training Session Details"
        badge={
          <span className="px-2.5 py-1 bg-[#FFE4E6] dark:bg-[#2A161D] text-slate-900 dark:text-[#FB7185] border-2 border-black dark:border-[#FB7185] rounded text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px] leading-none">fitness_center</span>
            <span>TRAINING SESSION</span>
          </span>
        }
        subtitle={
          <span className="px-2 py-0.5 border border-black dark:border-[#383F50] rounded text-[11px] font-bold bg-white dark:bg-[#10141C] text-slate-900 dark:text-[#F3F4F6] uppercase">
            {activeTask?.subtitle || 'WORKOUT'}
          </span>
        }
      >
        {activeTask && (
          <TrainingDetails
            task={activeTask}
            projects={projects}
            onOpenProject={handleOpenProject}
            onClose={() => {
              setActiveModal(null);
              setActiveTaskId(null);
            }}
            onEdit={() =>
              setActiveModal(
                (activeTask.canvasFields && activeTask.canvasFields.length > 0) ||
                  (activeTask.details?.canvasFields && activeTask.details.canvasFields.length > 0) ||
                  activeTask.fixedData ||
                  activeTask.details?.fixedData ||
                  (activeTask.fields && activeTask.fields.length > 0) ||
                  (activeTask.details?.fields && activeTask.details.fields.length > 0)
                  ? 'new-task-modal'
                  : 'training-form'
              )
            }
            onFinish={() => handleFinishTask(activeTask.id)}
            onUpdateTask={handleUpdateTask}
          />
        )}
      </ModalContainer>

      <ModalContainer
        isOpen={activeModal === 'study-details'}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
        }}
        title="Study Block Details"
        badge={
          <span className="px-2.5 py-1 bg-[#BAE6FD] dark:bg-[#132637] text-slate-900 dark:text-[#38BDF8] border-2 border-black dark:border-[#38BDF8] rounded text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px] leading-none">menu_book</span>
            <span>ACADEMIC STUDY BLOCK</span>
          </span>
        }
        subtitle={
          <span className="px-2 py-0.5 border border-black dark:border-[#10B981] rounded text-[10px] font-bold bg-emerald-100 dark:bg-[#0A291E] text-emerald-900 dark:text-[#10B981] flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-[#10B981]"></span>{' '}
            {activeTask?.subtitle || 'Verified'}
          </span>
        }
      >
        {activeTask && (
          <StudyDetails
            task={activeTask}
            projects={projects}
            onOpenProject={handleOpenProject}
            onClose={() => {
              setActiveModal(null);
              setActiveTaskId(null);
            }}
            onEdit={() =>
              setActiveModal(
                (activeTask.canvasFields && activeTask.canvasFields.length > 0) ||
                  (activeTask.details?.canvasFields && activeTask.details.canvasFields.length > 0) ||
                  activeTask.fixedData ||
                  activeTask.details?.fixedData ||
                  (activeTask.fields && activeTask.fields.length > 0) ||
                  (activeTask.details?.fields && activeTask.details.fields.length > 0)
                  ? 'new-task-modal'
                  : 'study-form'
              )
            }
            onFinish={() => handleFinishTask(activeTask.id)}
            onUpdateTask={handleUpdateTask}
          />
        )}
      </ModalContainer>

      <ModalContainer
        isOpen={activeModal === 'other-details'}
        onClose={() => {
          setActiveModal(null);
          setActiveTaskId(null);
        }}
        title="Activity Details"
        badge={
          <span className="px-2.5 py-1 bg-[#FEF08A] dark:bg-[#292312] text-slate-900 dark:text-[#FBBF24] border-2 border-black dark:border-[#FBBF24] rounded text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px] leading-none">settings</span>
            <span>OTHER ACTIVITY</span>
          </span>
        }
        subtitle={
          <span className="px-2 py-0.5 border border-black dark:border-[#383F50] rounded text-[11px] font-bold bg-white dark:bg-[#10141C] text-slate-900 dark:text-[#F3F4F6] uppercase">
            {activeTask?.details?.tag || activeTask?.subtitle || 'GENERAL'}
          </span>
        }
      >
        {activeTask && (
          <OtherDetails
            task={activeTask}
            projects={projects}
            onOpenProject={handleOpenProject}
            onClose={() => {
              setActiveModal(null);
              setActiveTaskId(null);
            }}
            onEdit={() =>
              setActiveModal(
                (activeTask.canvasFields && activeTask.canvasFields.length > 0) ||
                  (activeTask.details?.canvasFields && activeTask.details.canvasFields.length > 0) ||
                  activeTask.fixedData ||
                  activeTask.details?.fixedData ||
                  (activeTask.fields && activeTask.fields.length > 0) ||
                  (activeTask.details?.fields && activeTask.details.fields.length > 0)
                  ? 'new-task-modal'
                  : 'other-form'
              )
            }
            onFinish={() => handleFinishTask(activeTask.id)}
            onUpdateTask={handleUpdateTask}
          />
        )}
      </ModalContainer>
    </>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <WklyAppShell />
    </WorkspaceProvider>
  );
}
