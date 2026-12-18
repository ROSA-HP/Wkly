import { useState, useEffect, useCallback, useRef } from 'react';
import {
  ViewState,
  ModalState,
  Task,
  DayOfWeek,
  Category,
  Project,
} from './types';
import {
  getTodayInfo,
  getYmdForDayOfWeek,
  getYmdForDayInSameWeek,
  getDayNameFromDateStr,
  extractExercises,
} from './utils/dateUtils';
import { authenticatedFetch } from './utils/api';
import { Header } from './components/layout/Header';
import { LoginView } from './components/views/LoginView';
import {
  DashboardView,
  DashboardViewMode,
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
import { WklyTransition, ServerSyncInfo } from './components/layout/WklyTransition';
import {
  CreateCategoryPayload,
  QuickAddTaskPayload,
} from './components/tasks/TasksPanel';
import { buildScheduledStartIso } from './utils/timelineUtils';

interface HistoryCommand {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

function getCurrentUserIdFromToken(): string {
  try {
    const token = localStorage.getItem('token');
    if (!token) return 'demo-athlete-1';
    const parts = token.split('.');
    if (parts.length < 2) return 'demo-athlete-1';
    const payloadJson = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(payloadJson);
    return String(payload?.userId || payload?.id || payload?.sub || 'demo-athlete-1');
  } catch {
    return 'demo-athlete-1';
  }
}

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

export default function App() {
  const [currentView, setCurrentView] = useState<ViewState>('dashboard');
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('wkly_theme') === 'dark';
  });
  const [activeModal, setActiveModal] = useState<ModalState>(null);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(() => getTodayInfo().dayName);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayInfo().dateStr);
  const [selectedTime, setSelectedTime] = useState<string | undefined>(undefined);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeUserId, setActiveUserId] = useState<string>(() => getCurrentUserIdFromToken());
  const [viewMode, setViewMode] = useState<DashboardViewMode>(() =>
    loadViewModeForUser(getCurrentUserIdFromToken())
  );
  const [isLoading, setIsLoading] = useState(false);
  const [serverSync, setServerSync] = useState<ServerSyncInfo>({
    stage: 'connecting',
    taskCount: 0,
    durationMs: 0,
  });

  // Undo / Redo Stacks & Toast Notification
  const [undoStack, setUndoStack] = useState<HistoryCommand[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryCommand[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimeoutRef.current) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  }, []);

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
    if (currentView === 'dashboard') {
      fetchDashboardData();
    }
  }, [currentView]);

  const fetchDashboardData = async () => {
    setIsLoading(true);
    const startTime = performance.now();
    setServerSync((prev) => ({ ...prev, stage: 'fetching' }));
    try {
      const [tasksRes, catsRes, projectsRes, meRes] = await Promise.all([
        authenticatedFetch('/api/tasks'),
        authenticatedFetch('/api/categories'),
        authenticatedFetch('/api/projects'),
        authenticatedFetch('/api/users/me'),
      ]);

      if (!tasksRes.ok) {
        throw new Error(`Failed to fetch tasks: ${tasksRes.status}`);
      }

      const [tasksData, catsData, projectsData, meData] = await Promise.all([
        tasksRes.json(),
        catsRes.ok ? catsRes.json() : Promise.resolve([]),
        projectsRes.ok ? projectsRes.json() : Promise.resolve([]),
        meRes.ok ? meRes.json() : Promise.resolve(null),
      ]);

      const resolvedUserId =
        String(meData?.user?.id || meData?.user?._id || '') || getCurrentUserIdFromToken();
      if (resolvedUserId && resolvedUserId !== activeUserId) {
        setActiveUserId(resolvedUserId);
        setViewMode(loadViewModeForUser(resolvedUserId));
      }

      const elapsed = Math.round(performance.now() - startTime);
      setTasks(Array.isArray(tasksData) ? tasksData : []);
      setCategories(Array.isArray(catsData) ? catsData : []);
      setProjects(Array.isArray(projectsData) ? projectsData : []);
      setServerSync({
        stage: 'ready',
        taskCount: Array.isArray(tasksData) ? tasksData.length : 0,
        durationMs: elapsed,
      });
    } catch (err) {
      console.warn('Session synchronization in progress:', err);
      const elapsed = Math.round(performance.now() - startTime);
      setServerSync({
        stage: 'ready',
        taskCount: tasks.length,
        durationMs: elapsed,
      });
    } finally {
      setIsLoading(false);
      setIsTransitioning(false);
    }
  };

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

  const pushHistory = useCallback((cmd: HistoryCommand) => {
    setUndoStack((prev) => [...prev, cmd]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const lastCmd = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    try {
      await lastCmd.undo();
      setRedoStack((prev) => [...prev, lastCmd]);
      showToast(`Undid: ${lastCmd.label}`);
    } catch (err) {
      console.error('Undo failed:', err);
    }
  }, [undoStack, showToast]);

  const handleRedo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const nextCmd = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    try {
      await nextCmd.redo();
      setUndoStack((prev) => [...prev, nextCmd]);
      showToast(`Redid: ${nextCmd.label}`);
    } catch (err) {
      console.error('Redo failed:', err);
    }
  }, [redoStack, showToast]);

  // Global Keyboard Shortcuts: Ctrl+Z (Undo) and Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (currentView !== 'dashboard') return;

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

      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      if (!isCtrlOrMeta) return;

      const key = e.key.toLowerCase();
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
    setActiveTask(null);
    setTasks([]);
    setCategories([]);
    setProjects([]);
    setUndoStack([]);
    setRedoStack([]);
  };

  // Handles both creating a new task or updating an existing one in the database
  const handleSaveTask = async (taskData: Omit<Task, 'id'>) => {
    try {
      const preparedTaskData: Omit<Task, 'id'> = { ...taskData };

      // Ensure scheduledStart matches date + time when created/edited via TrainingForm/StudyForm/OtherForm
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

      if (activeTask && activeTask.id) {
        const taskId = activeTask.id;
        const previousSnapshot: Task = JSON.parse(JSON.stringify(activeTask));

        // Preserve unscheduled status if editing an unscheduled task unless explicitly rescheduled
        if (previousSnapshot.scheduledStart === null && taskData.scheduledStart === undefined) {
          preparedTaskData.scheduledStart = null;
        }

        const res = await authenticatedFetch(`/api/tasks/${taskId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(preparedTaskData),
        });
        const updatedTask: Task = await res.json();
        setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...updatedTask } : t)));

        pushHistory({
          label: `Edited "${preparedTaskData.title}"`,
          undo: async () => {
            const { id: _id, ...restoreData } = previousSnapshot;
            const r = await authenticatedFetch(`/api/tasks/${taskId}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(restoreData),
            });
            const restored = await r.json();
            setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...restored } : t)));
          },
          redo: async () => {
            const r = await authenticatedFetch(`/api/tasks/${taskId}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(preparedTaskData),
            });
            const reapplied = await r.json();
            setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...reapplied } : t)));
          },
        });
        showToast(`Updated "${preparedTaskData.title}" (Ctrl+Z to Undo)`);
      } else {
        const res = await authenticatedFetch('/api/tasks', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(preparedTaskData),
        });
        const savedTask: Task = await res.json();
        let currentCreatedId = savedTask.id;
        setTasks((prev) => [...prev, savedTask]);

        pushHistory({
          label: `Added "${preparedTaskData.title}"`,
          undo: async () => {
            await authenticatedFetch(`/api/tasks/${currentCreatedId}`, {
              method: 'DELETE',
            });
            setTasks((prev) => prev.filter((t) => t.id !== currentCreatedId));
          },
          redo: async () => {
            const r = await authenticatedFetch('/api/tasks', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(preparedTaskData),
            });
            const recreated: Task = await r.json();
            currentCreatedId = recreated.id;
            setTasks((prev) => [...prev, recreated]);
          },
        });
        showToast(`Scheduled "${preparedTaskData.title}" (Ctrl+Z to Undo)`);
      }
      setActiveModal(null);
      setActiveTask(null);
      setSelectedTime(undefined);
    } catch (err) {
      console.error('Failed to save task:', err);
    }
  };

  const handleQuickAddUnscheduledTask = async (payload: QuickAddTaskPayload) => {
    try {
      const today = getTodayInfo();
      const bodyPayload: Omit<Task, 'id'> = {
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
      };

      const res = await authenticatedFetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      if (!res.ok) throw new Error(`Failed to quick-add task: ${res.status}`);
      const savedTask: Task = await res.json();
      let currentCreatedId = savedTask.id;
      setTasks((prev) => [...prev, savedTask]);

      pushHistory({
        label: `Created "${savedTask.title}"`,
        undo: async () => {
          await authenticatedFetch(`/api/tasks/${currentCreatedId}`, { method: 'DELETE' });
          setTasks((prev) => prev.filter((t) => t.id !== currentCreatedId));
        },
        redo: async () => {
          const r = await authenticatedFetch('/api/tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyPayload),
          });
          const recreated: Task = await r.json();
          currentCreatedId = recreated.id;
          setTasks((prev) => [...prev, recreated]);
        },
      });
      showToast(`Added "${savedTask.title}" to Tasks (Ctrl+Z to Undo)`);
    } catch (err) {
      console.error('Failed to quick-add task:', err);
    }
  };

  const handleScheduleOrMoveTask = async (
    taskId: string,
    patch: Partial<Task>,
    historyLabel: string
  ) => {
    const existing = tasks.find((t) => t.id === taskId);
    if (!existing) return;

    const previousSnapshot: Task = JSON.parse(JSON.stringify(existing));

    // Optimistic update
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
    if (activeTask && activeTask.id === taskId) {
      setActiveTask((prev) => (prev ? { ...prev, ...patch } : null));
    }

    try {
      const res = await authenticatedFetch(`/api/tasks/${taskId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(`Failed to update task schedule: ${res.status}`);
      const updated: Task = await res.json();
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...updated } : t)));

      pushHistory({
        label: historyLabel,
        undo: async () => {
          const restorePayload: Partial<Task> = {
            scheduledStart: previousSnapshot.scheduledStart ?? null,
            durationMinutes: previousSnapshot.durationMinutes,
            duration: previousSnapshot.duration,
            day: previousSnapshot.day,
            date: previousSnapshot.date,
            time: previousSnapshot.time,
          };
          setTasks((prev) =>
            prev.map((t) => (t.id === taskId ? { ...t, ...restorePayload } : t))
          );
          const r = await authenticatedFetch(`/api/tasks/${taskId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(restorePayload),
          });
          if (r.ok) {
            const restored: Task = await r.json();
            setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...restored } : t)));
          }
        },
        redo: async () => {
          setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
          const r = await authenticatedFetch(`/api/tasks/${taskId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          });
          if (r.ok) {
            const reapplied: Task = await r.json();
            setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...reapplied } : t)));
          }
        },
      });
      showToast(`${historyLabel} (Ctrl+Z to Undo)`);
    } catch (err) {
      console.error('Failed to schedule/move task:', err);
      // Rollback optimistic update on failure
      setTasks((prev) => prev.map((t) => (t.id === taskId ? previousSnapshot : t)));
    }
  };

  const handleCreateCategory = async (
    payload: CreateCategoryPayload
  ): Promise<Category | null> => {
    const res = await authenticatedFetch('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Failed to create category');
    }
    const created: Category = data;
    setCategories((prev) => [...prev, created]);
    showToast(`Created category "${created.name}"`);
    return created;
  };

  // Real-time checklist toggle update to MongoDB with Undo/Redo support
  const handleUpdateTask = async (taskId: string, updatedFields: Partial<Task>) => {
    try {
      const existingTask = tasks.find((t) => t.id === taskId);
      const syncedFields: Partial<Task> = { ...updatedFields };

      // Keep top-level checklist synced with details.goals when toggled in StudyDetails/OtherDetails
      if (Array.isArray(syncedFields.details?.goals) && syncedFields.checklist === undefined) {
        syncedFields.checklist = syncedFields.details.goals.map((g, idx) => ({
          id: String(g.id ?? `chk-${idx}`),
          text: g.text || `Item ${idx + 1}`,
          checked: Boolean(g.checked),
        }));
      }

      const prevSnapshot: Partial<Task> = existingTask
        ? {
            details: existingTask.details
              ? JSON.parse(JSON.stringify(existingTask.details))
              : undefined,
            exercises: existingTask.exercises
              ? JSON.parse(JSON.stringify(existingTask.exercises))
              : undefined,
            checklist: existingTask.checklist
              ? JSON.parse(JSON.stringify(existingTask.checklist))
              : undefined,
            completed: existingTask.completed,
            status: existingTask.status,
          }
        : {};

      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...syncedFields } : t)));
      if (activeTask && activeTask.id === taskId) {
        setActiveTask((prev) => (prev ? { ...prev, ...syncedFields } : null));
      }

      const res = await authenticatedFetch(`/api/tasks/${taskId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(syncedFields),
      });
      if (res.ok) {
        const saved: Task = await res.json();
        setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...saved } : t)));
        if (activeTask && activeTask.id === taskId) {
          setActiveTask((prev) => (prev ? { ...prev, ...saved } : null));
        }
      }

      if (existingTask) {
        pushHistory({
          label: `Updated "${existingTask.title}"`,
          undo: async () => {
            setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...prevSnapshot } : t)));
            setActiveTask((prev) =>
              prev && prev.id === taskId ? { ...prev, ...prevSnapshot } : prev
            );
            await authenticatedFetch(`/api/tasks/${taskId}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(prevSnapshot),
            });
          },
          redo: async () => {
            setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...syncedFields } : t)));
            setActiveTask((prev) =>
              prev && prev.id === taskId ? { ...prev, ...syncedFields } : prev
            );
            await authenticatedFetch(`/api/tasks/${taskId}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(syncedFields),
            });
          },
        });
      }
    } catch (err) {
      console.error('Failed to update task checklist:', err);
    }
  };

  const handleTaskClick = (task: Task) => {
    setActiveTask(task);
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
    setActiveTask(null);
    setActiveModal('task-chooser');
  };

  const handleOpenFullBuilderAtSlot = (day: DayOfWeek, dateStr: string, timeStr: string) => {
    setSelectedDay(day);
    setSelectedDate(dateStr);
    setSelectedTime(timeStr);
    setActiveTask(null);
    setActiveModal('task-chooser');
  };

  const handleOpenModal = (modal: ModalState) => {
    setActiveTask(null);
    setSelectedTime(undefined);
    const today = getTodayInfo();
    setSelectedDay(today.dayName);
    setSelectedDate(today.dateStr);
    setActiveModal(modal);
  };

  const handleFinishTask = async (id: string) => {
    try {
      const taskToDelete = tasks.find((t) => t.id === id);

      await authenticatedFetch(`/api/tasks/${id}`, {
        method: 'DELETE',
      });
      setTasks((prev) => prev.filter((task) => task.id !== id));
      setActiveModal(null);
      setActiveTask(null);

      if (taskToDelete) {
        let currentRestoredId = taskToDelete.id;
        const { id: _oldId, ...taskPayload } = taskToDelete;

        pushHistory({
          label: `Finished "${taskToDelete.title}"`,
          undo: async () => {
            const r = await authenticatedFetch('/api/tasks', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(taskPayload),
            });
            const restoredTask: Task = await r.json();
            currentRestoredId = restoredTask.id;
            setTasks((prev) => [...prev, restoredTask]);
          },
          redo: async () => {
            await authenticatedFetch(`/api/tasks/${currentRestoredId}`, {
              method: 'DELETE',
            });
            setTasks((prev) => prev.filter((t) => t.id !== currentRestoredId));
          },
        });
        showToast(`Finished "${taskToDelete.title}" (Ctrl+Z to Undo)`);
      }
    } catch (err) {
      console.error('Failed to finish task:', err);
    }
  };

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
          <Header
            isDarkMode={isDarkMode}
            onToggleDarkMode={toggleDarkMode}
          />
          <LoginView onLogin={handleLogin} />
        </>
      )}

      {currentView === 'dashboard' && (
        <DashboardView
          tasks={tasks}
          categories={categories}
          projects={projects}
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
          onCreateCategory={handleCreateCategory}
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

      {/* Floating Toast Notification */}
      {toastMessage && currentView === 'dashboard' && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 bg-white dark:bg-[#161922] text-slate-900 dark:text-[#F3F4F6] border-2 border-black dark:border-[#A855F7] rounded-xl px-4 py-2.5 shadow-[4px_4px_0px_#000] flex items-center gap-2.5 font-display text-xs font-bold animate-in slide-in-from-bottom-2 duration-150 whitespace-nowrap">
          <span className="material-symbols-outlined text-[17px] text-emerald-600 dark:text-[#10B981] leading-none">
            check_circle
          </span>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Wkly Activity Category Chooser Modal with Transition */}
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
          setActiveTask(null);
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
          setActiveTask(null);
          setSelectedTime(undefined);
        }}
      />

      {/* Forms */}
      <ModalContainer
        isOpen={activeModal === 'training-form'}
        onClose={() => {
          setActiveModal(null);
          setActiveTask(null);
          setSelectedTime(undefined);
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
          onSave={handleSaveTask}
          onClose={() => {
            setActiveModal(null);
            setActiveTask(null);
            setSelectedTime(undefined);
          }}
        />
      </ModalContainer>

      <ModalContainer
        isOpen={activeModal === 'study-form'}
        onClose={() => {
          setActiveModal(null);
          setActiveTask(null);
          setSelectedTime(undefined);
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
          onSave={handleSaveTask}
          onClose={() => {
            setActiveModal(null);
            setActiveTask(null);
            setSelectedTime(undefined);
          }}
        />
      </ModalContainer>

      <ModalContainer
        isOpen={activeModal === 'other-form'}
        onClose={() => {
          setActiveModal(null);
          setActiveTask(null);
          setSelectedTime(undefined);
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
          onSave={handleSaveTask}
          onClose={() => {
            setActiveModal(null);
            setActiveTask(null);
            setSelectedTime(undefined);
          }}
        />
      </ModalContainer>

      {/* Real Details Views */}
      <ModalContainer
        isOpen={activeModal === 'training-details'}
        onClose={() => {
          setActiveModal(null);
          setActiveTask(null);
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
            onClose={() => {
              setActiveModal(null);
              setActiveTask(null);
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
          setActiveTask(null);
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
            onClose={() => {
              setActiveModal(null);
              setActiveTask(null);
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
          setActiveTask(null);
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
            onClose={() => {
              setActiveModal(null);
              setActiveTask(null);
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
