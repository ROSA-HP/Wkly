import React, { createContext, useCallback, useContext, useReducer, useRef } from 'react';
import { Category, Project, Task } from '../types';
import { authenticatedFetch } from '../utils/api';
import {
  syncProjectsForCategoryDelete,
  syncTasksForCategoryDelete,
  syncTasksForProjectDelete,
} from '../utils/workspaceUtils';
import { ServerSyncInfo } from '../components/layout/WklyTransition';

export type ToastTone = 'success' | 'error';

export interface ToastState {
  message: string;
  tone: ToastTone;
}

export interface HistoryCommand {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export interface WorkspaceState {
  tasks: Task[];
  categories: Category[];
  projects: Project[];
  isLoading: boolean;
  undoStack: HistoryCommand[];
  redoStack: HistoryCommand[];
  toast: ToastState | null;
  serverSync: ServerSyncInfo;
  activeUserId: string;
}

type WorkspaceAction =
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_SYNC'; payload: ServerSyncInfo }
  | { type: 'SET_USER_ID'; payload: string }
  | {
      type: 'SET_ALL';
      payload: { tasks: Task[]; categories: Category[]; projects: Project[]; userId?: string };
    }
  | { type: 'SET_TASKS'; payload: Task[] }
  | { type: 'UPSERT_TASK'; payload: Task }
  | { type: 'PATCH_TASK'; payload: { id: string; patch: Partial<Task> } }
  | { type: 'REMOVE_TASK'; payload: string }
  | { type: 'SET_CATEGORIES'; payload: Category[] }
  | { type: 'UPSERT_CATEGORY'; payload: Category }
  | { type: 'REMOVE_CATEGORY'; payload: { id: string; reassignTo: Category | null } }
  | { type: 'SET_PROJECTS'; payload: Project[] }
  | { type: 'UPSERT_PROJECT'; payload: Project }
  | { type: 'PATCH_PROJECT'; payload: { id: string; patch: Partial<Project> } }
  | {
      type: 'REMOVE_PROJECTS';
      payload: { ids: Set<string>; mode: 'deleteTasks' | 'unassignTasks' };
    }
  | { type: 'PUSH_HISTORY'; payload: HistoryCommand }
  | { type: 'SET_HISTORY'; payload: { undoStack: HistoryCommand[]; redoStack: HistoryCommand[] } }
  | { type: 'SET_TOAST'; payload: ToastState | null }
  | { type: 'RESET' };

export function getCurrentUserIdFromToken(): string {
  try {
    const token = localStorage.getItem('token');
    if (!token) return 'guest';
    const parts = token.split('.');
    if (parts.length < 2) return 'guest';
    const payloadJson = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(payloadJson);
    return String(payload?.userId || payload?.id || payload?.sub || 'guest');
  } catch {
    return 'guest';
  }
}

const initialState: WorkspaceState = {
  tasks: [],
  categories: [],
  projects: [],
  isLoading: false,
  undoStack: [],
  redoStack: [],
  toast: null,
  serverSync: {
    stage: 'connecting',
    taskCount: 0,
    durationMs: 0,
  },
  activeUserId: getCurrentUserIdFromToken(),
};

function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'SET_LOADING':
      return { ...state, isLoading: action.payload };
    case 'SET_SYNC':
      return { ...state, serverSync: action.payload };
    case 'SET_USER_ID':
      return { ...state, activeUserId: action.payload };
    case 'SET_ALL':
      return {
        ...state,
        tasks: action.payload.tasks,
        categories: action.payload.categories,
        projects: action.payload.projects,
        activeUserId: action.payload.userId ?? state.activeUserId,
      };
    case 'SET_TASKS':
      return { ...state, tasks: action.payload };
    case 'UPSERT_TASK': {
      const exists = state.tasks.some((t) => t.id === action.payload.id);
      return {
        ...state,
        tasks: exists
          ? state.tasks.map((t) => (t.id === action.payload.id ? { ...t, ...action.payload } : t))
          : [...state.tasks, action.payload],
      };
    }
    case 'PATCH_TASK':
      return {
        ...state,
        tasks: state.tasks.map((t) =>
          t.id === action.payload.id ? { ...t, ...action.payload.patch } : t
        ),
      };
    case 'REMOVE_TASK':
      return {
        ...state,
        tasks: state.tasks.filter((t) => t.id !== action.payload),
      };
    case 'SET_CATEGORIES':
      return { ...state, categories: action.payload };
    case 'UPSERT_CATEGORY': {
      const exists = state.categories.some((c) => c.id === action.payload.id);
      return {
        ...state,
        categories: exists
          ? state.categories.map((c) =>
              c.id === action.payload.id ? { ...c, ...action.payload } : c
            )
          : [...state.categories, action.payload],
      };
    }
    case 'REMOVE_CATEGORY': {
      const nextCategories = state.categories.filter((c) => c.id !== action.payload.id);
      const nextTasks = syncTasksForCategoryDelete(
        state.tasks,
        action.payload.id,
        action.payload.reassignTo
      );
      const nextProjects = syncProjectsForCategoryDelete(
        state.projects,
        action.payload.id,
        action.payload.reassignTo?.id || null
      );
      return {
        ...state,
        categories: nextCategories,
        tasks: nextTasks,
        projects: nextProjects,
      };
    }
    case 'SET_PROJECTS':
      return { ...state, projects: action.payload };
    case 'UPSERT_PROJECT': {
      const exists = state.projects.some((p) => p.id === action.payload.id);
      return {
        ...state,
        projects: exists
          ? state.projects.map((p) =>
              p.id === action.payload.id ? { ...p, ...action.payload } : p
            )
          : [...state.projects, action.payload],
      };
    }
    case 'PATCH_PROJECT':
      return {
        ...state,
        projects: state.projects.map((p) =>
          p.id === action.payload.id ? { ...p, ...action.payload.patch } : p
        ),
      };
    case 'REMOVE_PROJECTS':
      return {
        ...state,
        projects: state.projects.filter((p) => !action.payload.ids.has(p.id)),
        tasks: syncTasksForProjectDelete(state.tasks, action.payload.ids, action.payload.mode),
      };
    case 'PUSH_HISTORY':
      return {
        ...state,
        undoStack: [...state.undoStack, action.payload],
        redoStack: [],
      };
    case 'SET_HISTORY':
      return {
        ...state,
        undoStack: action.payload.undoStack,
        redoStack: action.payload.redoStack,
      };
    case 'SET_TOAST':
      return { ...state, toast: action.payload };
    case 'RESET':
      return {
        ...initialState,
        activeUserId: 'guest',
      };
    default:
      return state;
  }
}

export interface WorkspaceContextValue {
  state: WorkspaceState;
  showToast: (message: string, tone?: ToastTone) => void;
  dismissToast: () => void;
  setActiveUserId: (userId: string) => void;
  setServerSync: (info: ServerSyncInfo) => void;
  loadWorkspace: () => Promise<{ ok: boolean; unauthorized?: boolean; userId?: string }>;
  resetWorkspace: () => void;
  pushHistory: (cmd: HistoryCommand) => void;
  handleUndo: () => Promise<void>;
  handleRedo: () => Promise<void>;
  // Task actions (optimistic with rollback)
  createTask: (
    payload: Omit<Task, 'id'>,
    options?: { toastLabel?: string; historyLabel?: string }
  ) => Promise<Task | null>;
  updateTask: (
    taskId: string,
    patch: Partial<Task>,
    options?: { historyLabel?: string; silent?: boolean }
  ) => Promise<Task | null>;
  deleteTask: (
    taskId: string,
    options?: { historyLabel?: string }
  ) => Promise<boolean>;
  // Category actions (optimistic with rollback)
  createCategory: (payload: {
    name: string;
    color: Category['color'];
    icon: string;
    kind: Category['kind'];
  }) => Promise<Category | null>;
  updateCategory: (
    categoryId: string,
    patch: Partial<Pick<Category, 'name' | 'color' | 'icon' | 'kind' | 'order'>>
  ) => Promise<Category | null>;
  deleteCategory: (categoryId: string, reassignTo?: string) => Promise<boolean>;
  // Project actions (optimistic with rollback)
  createProject: (payload: Record<string, any>) => Promise<Project | null>;
  updateProject: (projectId: string, patch: Partial<Project>) => Promise<Project | null>;
  deleteProject: (projectId: string, mode: 'deleteTasks' | 'unassignTasks') => Promise<boolean>;
  reorderProjects: (
    items: Array<{ id: string; parentId?: string | null; order: number }>
  ) => Promise<boolean>;
  addProjectNote: (projectId: string, text: string) => Promise<void>;
  updateProjectNote: (projectId: string, noteId: string, text: string) => Promise<void>;
  deleteProjectNote: (projectId: string, noteId: string) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(workspaceReducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    dispatch({ type: 'SET_TOAST', payload: { message, tone } });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      dispatch({ type: 'SET_TOAST', payload: null });
    }, 4000);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    dispatch({ type: 'SET_TOAST', payload: null });
  }, []);

  const setActiveUserId = useCallback((userId: string) => {
    dispatch({ type: 'SET_USER_ID', payload: userId });
  }, []);

  const setServerSync = useCallback((info: ServerSyncInfo) => {
    dispatch({ type: 'SET_SYNC', payload: info });
  }, []);

  const resetWorkspace = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  const pushHistory = useCallback((cmd: HistoryCommand) => {
    dispatch({ type: 'PUSH_HISTORY', payload: cmd });
  }, []);

  const handleUndo = useCallback(async () => {
    const currentUndo = stateRef.current.undoStack;
    if (currentUndo.length === 0) return;
    const lastCmd = currentUndo[currentUndo.length - 1];
    dispatch({
      type: 'SET_HISTORY',
      payload: {
        undoStack: currentUndo.slice(0, -1),
        redoStack: [...stateRef.current.redoStack, lastCmd],
      },
    });
    try {
      await lastCmd.undo();
      showToast(`Undid: ${lastCmd.label}`);
    } catch (err) {
      console.error('Undo failed:', err);
      showToast('Undo failed — please refresh', 'error');
    }
  }, [showToast]);

  const handleRedo = useCallback(async () => {
    const currentRedo = stateRef.current.redoStack;
    if (currentRedo.length === 0) return;
    const nextCmd = currentRedo[currentRedo.length - 1];
    dispatch({
      type: 'SET_HISTORY',
      payload: {
        undoStack: [...stateRef.current.undoStack, nextCmd],
        redoStack: currentRedo.slice(0, -1),
      },
    });
    try {
      await nextCmd.redo();
      showToast(`Redid: ${nextCmd.label}`);
    } catch (err) {
      console.error('Redo failed:', err);
      showToast('Redo failed — please refresh', 'error');
    }
  }, [showToast]);

  const loadWorkspace = useCallback(async (): Promise<{
    ok: boolean;
    unauthorized?: boolean;
    userId?: string;
  }> => {
    dispatch({ type: 'SET_LOADING', payload: true });
    const startTime = performance.now();
    dispatch({
      type: 'SET_SYNC',
      payload: { ...stateRef.current.serverSync, stage: 'fetching' },
    });

    try {
      const [tasksRes, catsRes, projectsRes, meRes] = await Promise.all([
        authenticatedFetch('/api/tasks'),
        authenticatedFetch('/api/categories'),
        authenticatedFetch('/api/projects'),
        authenticatedFetch('/api/users/me'),
      ]);

      if (tasksRes.status === 401) {
        const elapsed = Math.round(performance.now() - startTime);
        dispatch({
          type: 'SET_SYNC',
          payload: { stage: 'ready', taskCount: 0, durationMs: elapsed },
        });
        return { ok: false, unauthorized: true };
      }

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
      const tasks = Array.isArray(tasksData) ? tasksData : [];
      const categories = Array.isArray(catsData) ? catsData : [];
      const projects = Array.isArray(projectsData) ? projectsData : [];

      dispatch({
        type: 'SET_ALL',
        payload: { tasks, categories, projects, userId: resolvedUserId },
      });

      const elapsed = Math.round(performance.now() - startTime);
      dispatch({
        type: 'SET_SYNC',
        payload: { stage: 'ready', taskCount: tasks.length, durationMs: elapsed },
      });
      return { ok: true, userId: resolvedUserId };
    } catch (err) {
      console.warn('Session synchronization failed:', err);
      const elapsed = Math.round(performance.now() - startTime);
      dispatch({
        type: 'SET_SYNC',
        payload: {
          stage: 'ready',
          taskCount: stateRef.current.tasks.length,
          durationMs: elapsed,
        },
      });
      showToast('Could not sync workspace data', 'error');
      return { ok: false };
    } finally {
      dispatch({ type: 'SET_LOADING', payload: false });
    }
  }, [showToast]);

  const createTask = useCallback(
    async (
      payload: Omit<Task, 'id'>,
      options?: { toastLabel?: string; historyLabel?: string }
    ): Promise<Task | null> => {
      try {
        const res = await authenticatedFetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to create task');
        }
        const savedTask: Task = data;
        let currentCreatedId = savedTask.id;
        dispatch({ type: 'UPSERT_TASK', payload: savedTask });

        const historyLabel = options?.historyLabel || `Added "${savedTask.title}"`;
        pushHistory({
          label: historyLabel,
          undo: async () => {
            await authenticatedFetch(`/api/tasks/${currentCreatedId}`, { method: 'DELETE' });
            dispatch({ type: 'REMOVE_TASK', payload: currentCreatedId });
          },
          redo: async () => {
            const r = await authenticatedFetch('/api/tasks', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            if (!r.ok) throw new Error('Failed to redo task creation');
            const recreated: Task = await r.json();
            currentCreatedId = recreated.id;
            dispatch({ type: 'UPSERT_TASK', payload: recreated });
          },
        });

        showToast(
          options?.toastLabel ||
            (savedTask.scheduledStart
              ? `Scheduled "${savedTask.title}" (Ctrl+Z to Undo)`
              : `Added "${savedTask.title}" (Ctrl+Z to Undo)`)
        );
        return savedTask;
      } catch (err) {
        console.error('Failed to create task:', err);
        showToast(err instanceof Error ? err.message : 'Failed to create task', 'error');
        return null;
      }
    },
    [pushHistory, showToast]
  );

  const updateTask = useCallback(
    async (
      taskId: string,
      patch: Partial<Task>,
      options?: { historyLabel?: string; silent?: boolean }
    ): Promise<Task | null> => {
      const existing = stateRef.current.tasks.find((t) => t.id === taskId);
      const previousSnapshot: Task | null = existing
        ? JSON.parse(JSON.stringify(existing))
        : null;

      // Optimistic update
      if (existing) {
        dispatch({ type: 'PATCH_TASK', payload: { id: taskId, patch } });
      }

      try {
        const res = await authenticatedFetch(`/api/tasks/${taskId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to update task');
        }
        const saved: Task = data;
        dispatch({ type: 'UPSERT_TASK', payload: saved });

        if (previousSnapshot) {
          const { id: _id, ...restoreFields } = previousSnapshot;
          const label = options?.historyLabel || `Updated "${previousSnapshot.title}"`;
          pushHistory({
            label,
            undo: async () => {
              dispatch({ type: 'UPSERT_TASK', payload: previousSnapshot });
              const r = await authenticatedFetch(`/api/tasks/${taskId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(restoreFields),
              });
              if (!r.ok) {
                throw new Error('Failed to undo task update');
              }
              const restored: Task = await r.json();
              dispatch({ type: 'UPSERT_TASK', payload: restored });
            },
            redo: async () => {
              dispatch({ type: 'PATCH_TASK', payload: { id: taskId, patch } });
              const r = await authenticatedFetch(`/api/tasks/${taskId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch),
              });
              if (!r.ok) {
                throw new Error('Failed to redo task update');
              }
              const reapplied: Task = await r.json();
              dispatch({ type: 'UPSERT_TASK', payload: reapplied });
            },
          });

          if (!options?.silent && options?.historyLabel) {
            showToast(`${options.historyLabel} (Ctrl+Z to Undo)`);
          }
        }
        return saved;
      } catch (err) {
        console.error('Failed to update task:', err);
        if (previousSnapshot) {
          dispatch({ type: 'UPSERT_TASK', payload: previousSnapshot });
        }
        showToast(
          err instanceof Error ? `${err.message} — reverted` : 'Update failed — reverted',
          'error'
        );
        return null;
      }
    },
    [pushHistory, showToast]
  );

  const deleteTask = useCallback(
    async (taskId: string, options?: { historyLabel?: string }): Promise<boolean> => {
      const existing = stateRef.current.tasks.find((t) => t.id === taskId);
      const snapshot: Task | null = existing ? JSON.parse(JSON.stringify(existing)) : null;

      // Optimistic removal
      dispatch({ type: 'REMOVE_TASK', payload: taskId });

      try {
        const res = await authenticatedFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data?.error || 'Failed to delete task');
        }

        if (snapshot) {
          let currentRestoredId = snapshot.id;
          const { id: _oldId, ...restorePayload } = snapshot;
          const label = options?.historyLabel || `Deleted "${snapshot.title}"`;
          pushHistory({
            label,
            undo: async () => {
              const r = await authenticatedFetch('/api/tasks', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(restorePayload),
              });
              if (!r.ok) throw new Error('Failed to restore task');
              const restored: Task = await r.json();
              currentRestoredId = restored.id;
              dispatch({ type: 'UPSERT_TASK', payload: restored });
            },
            redo: async () => {
              await authenticatedFetch(`/api/tasks/${currentRestoredId}`, { method: 'DELETE' });
              dispatch({ type: 'REMOVE_TASK', payload: currentRestoredId });
            },
          });
          showToast(`${label} (Ctrl+Z to Undo)`);
        }
        return true;
      } catch (err) {
        console.error('Failed to delete task:', err);
        if (snapshot) {
          dispatch({ type: 'UPSERT_TASK', payload: snapshot });
        }
        showToast(
          err instanceof Error ? `${err.message} — reverted` : 'Delete failed — reverted',
          'error'
        );
        return false;
      }
    },
    [pushHistory, showToast]
  );

  const createCategory = useCallback(
    async (payload: {
      name: string;
      color: Category['color'];
      icon: string;
      kind: Category['kind'];
    }): Promise<Category | null> => {
      const res = await authenticatedFetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error || 'Failed to create category', 'error');
        throw new Error(data?.error || 'Failed to create category');
      }
      const created: Category = data;
      dispatch({ type: 'UPSERT_CATEGORY', payload: created });
      showToast(`Created category "${created.name}"`);
      return created;
    },
    [showToast]
  );

  const updateCategory = useCallback(
    async (
      categoryId: string,
      patch: Partial<Pick<Category, 'name' | 'color' | 'icon' | 'kind' | 'order'>>
    ): Promise<Category | null> => {
      const prevCategory = stateRef.current.categories.find((c) => c.id === categoryId);
      if (prevCategory) {
        dispatch({ type: 'UPSERT_CATEGORY', payload: { ...prevCategory, ...patch } });
      }
      try {
        const res = await authenticatedFetch(`/api/categories/${categoryId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to update category');
        }
        const updated: Category = data;
        dispatch({ type: 'UPSERT_CATEGORY', payload: updated });
        showToast(`Updated category "${updated.name}"`);
        return updated;
      } catch (err) {
        if (prevCategory) {
          dispatch({ type: 'UPSERT_CATEGORY', payload: prevCategory });
        }
        showToast(
          err instanceof Error ? `${err.message} — reverted` : 'Failed to update category',
          'error'
        );
        return null;
      }
    },
    [showToast]
  );

  const deleteCategory = useCallback(
    async (categoryId: string, reassignTo?: string): Promise<boolean> => {
      const prevCategories = stateRef.current.categories;
      const prevTasks = stateRef.current.tasks;
      const prevProjects = stateRef.current.projects;
      const targetCat = reassignTo
        ? prevCategories.find((c) => c.id === reassignTo) || null
        : null;

      dispatch({
        type: 'REMOVE_CATEGORY',
        payload: { id: categoryId, reassignTo: targetCat },
      });

      try {
        const query = reassignTo ? `?reassignTo=${encodeURIComponent(reassignTo)}` : '';
        const res = await authenticatedFetch(`/api/categories/${categoryId}${query}`, {
          method: 'DELETE',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to delete category');
        }
        showToast(
          targetCat
            ? `Category deleted · items reassigned to "${targetCat.name}"`
            : 'Category deleted'
        );
        return true;
      } catch (err) {
        dispatch({
          type: 'SET_ALL',
          payload: {
            categories: prevCategories,
            tasks: prevTasks,
            projects: prevProjects,
          },
        });
        showToast(
          err instanceof Error ? err.message : 'Failed to delete category',
          'error'
        );
        return false;
      }
    },
    [showToast]
  );

  const createProject = useCallback(
    async (payload: Record<string, any>): Promise<Project | null> => {
      try {
        const res = await authenticatedFetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to create project');
        }
        const created: Project = data.project || data;
        dispatch({ type: 'UPSERT_PROJECT', payload: created });
        showToast(`Created project "${created.title}"`);
        return created;
      } catch (err) {
        console.error('Failed to create project:', err);
        showToast(err instanceof Error ? err.message : 'Failed to create project', 'error');
        return null;
      }
    },
    [showToast]
  );

  const updateProject = useCallback(
    async (projectId: string, patch: Partial<Project>): Promise<Project | null> => {
      const prevProject = stateRef.current.projects.find((p) => p.id === projectId);
      if (prevProject) {
        dispatch({ type: 'PATCH_PROJECT', payload: { id: projectId, patch } });
      }
      try {
        const res = await authenticatedFetch(`/api/projects/${projectId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to update project');
        }
        const updated: Project = data.project || data;
        dispatch({ type: 'UPSERT_PROJECT', payload: updated });
        return updated;
      } catch (err) {
        if (prevProject) {
          dispatch({ type: 'UPSERT_PROJECT', payload: prevProject });
        }
        showToast(
          err instanceof Error ? `${err.message} — reverted` : 'Failed to update project',
          'error'
        );
        return null;
      }
    },
    [showToast]
  );

  const deleteProject = useCallback(
    async (projectId: string, mode: 'deleteTasks' | 'unassignTasks'): Promise<boolean> => {
      const prevProjects = stateRef.current.projects;
      const prevTasks = stateRef.current.tasks;

      // Compute descendant IDs optimistically
      const ids = new Set<string>([projectId]);
      const queue = [projectId];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const p of prevProjects) {
          if (p.parentId === cur && !ids.has(p.id)) {
            ids.add(p.id);
            queue.push(p.id);
          }
        }
      }

      dispatch({ type: 'REMOVE_PROJECTS', payload: { ids, mode } });

      try {
        const res = await authenticatedFetch(`/api/projects/${projectId}?mode=${mode}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to delete project');
        }
        const serverIds = new Set<string>(
          Array.isArray(data?.deletedProjectIds) ? data.deletedProjectIds : Array.from(ids)
        );
        if (serverIds.size !== ids.size) {
          dispatch({
            type: 'SET_ALL',
            payload: {
              categories: stateRef.current.categories,
              projects: prevProjects.filter((p) => !serverIds.has(p.id)),
              tasks: syncTasksForProjectDelete(prevTasks, serverIds, mode),
            },
          });
        }
        showToast('Project deleted');
        return true;
      } catch (err) {
        dispatch({
          type: 'SET_ALL',
          payload: {
            categories: stateRef.current.categories,
            projects: prevProjects,
            tasks: prevTasks,
          },
        });
        showToast(
          err instanceof Error ? `${err.message} — reverted` : 'Failed to delete project',
          'error'
        );
        return false;
      }
    },
    [showToast]
  );

  const reorderProjects = useCallback(
    async (
      items: Array<{ id: string; parentId?: string | null; order: number }>
    ): Promise<boolean> => {
      const prevProjects = stateRef.current.projects;
      try {
        const res = await authenticatedFetch('/api/projects/reorder', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to reorder sub-projects');
        }
        if (Array.isArray(data?.flat)) {
          dispatch({ type: 'SET_PROJECTS', payload: data.flat });
        }
        return true;
      } catch (err) {
        dispatch({ type: 'SET_PROJECTS', payload: prevProjects });
        showToast(
          err instanceof Error ? err.message : 'Failed to reorder sub-projects',
          'error'
        );
        return false;
      }
    },
    [showToast]
  );

  const addProjectNote = useCallback(
    async (projectId: string, text: string): Promise<void> => {
      const res = await authenticatedFetch(`/api/projects/${projectId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error || 'Failed to add note', 'error');
        throw new Error(data?.error || 'Failed to add note');
      }
      const updated: Project = data.project || data;
      dispatch({ type: 'UPSERT_PROJECT', payload: updated });
      showToast('Added note');
    },
    [showToast]
  );

  const updateProjectNote = useCallback(
    async (projectId: string, noteId: string, text: string): Promise<void> => {
      const prevProject = stateRef.current.projects.find((p) => p.id === projectId);
      if (prevProject) {
        dispatch({
          type: 'PATCH_PROJECT',
          payload: {
            id: projectId,
            patch: {
              notes: (prevProject.notes || []).map((n) =>
                n.id === noteId ? { ...n, text } : n
              ),
            },
          },
        });
      }
      try {
        const res = await authenticatedFetch(`/api/projects/${projectId}/notes/${noteId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to update note');
        }
        const updated: Project = data.project || data;
        dispatch({ type: 'UPSERT_PROJECT', payload: updated });
        showToast('Updated note');
      } catch (err) {
        if (prevProject) {
          dispatch({ type: 'UPSERT_PROJECT', payload: prevProject });
        }
        showToast(err instanceof Error ? err.message : 'Failed to update note', 'error');
        throw err;
      }
    },
    [showToast]
  );

  const deleteProjectNote = useCallback(
    async (projectId: string, noteId: string): Promise<void> => {
      const prevProject = stateRef.current.projects.find((p) => p.id === projectId);
      if (prevProject) {
        dispatch({
          type: 'PATCH_PROJECT',
          payload: {
            id: projectId,
            patch: {
              notes: (prevProject.notes || []).filter((n) => n.id !== noteId),
            },
          },
        });
      }
      try {
        const res = await authenticatedFetch(`/api/projects/${projectId}/notes/${noteId}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to delete note');
        }
        const updated: Project = data.project || data;
        dispatch({ type: 'UPSERT_PROJECT', payload: updated });
        showToast('Deleted note');
      } catch (err) {
        if (prevProject) {
          dispatch({ type: 'UPSERT_PROJECT', payload: prevProject });
        }
        showToast(err instanceof Error ? err.message : 'Failed to delete note', 'error');
        throw err;
      }
    },
    [showToast]
  );

  return (
    <WorkspaceContext.Provider
      value={{
        state,
        showToast,
        dismissToast,
        setActiveUserId,
        setServerSync,
        loadWorkspace,
        resetWorkspace,
        pushHistory,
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
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside a WorkspaceProvider');
  }
  return ctx;
}
