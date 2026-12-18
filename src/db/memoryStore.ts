import { AllowedColorName, CategoryKind, ChecklistItem, ProjectNote, ProjectStatus, TaskPriority, TaskStatus } from '../types.js';

export interface FallbackTask {
  id: string;
  userId: string;
  title: string;
  taskName?: string;
  category: string;
  color?: string;
  date?: string;
  fields?: Array<{ key: string; value: string | number }>;
  fixedData?: {
    taskName: string;
    day: string;
    startingTime: string;
    durationMinutes: number;
    color: string;
  };
  canvasFields?: Array<{
    id?: string;
    label: string;
    value: any;
    type: string;
    layoutSize: string;
    unit?: string;
    subtitle?: string;
  }>;
  day: string;
  time?: string;
  duration?: string;
  colorTint?: string;
  subtitle?: string;
  completed?: boolean;
  exercises?: any[];
  goals?: any[];
  details?: Record<string, any>;
  // Additive Phase 1 fields
  scheduledStart?: string | null;
  durationMinutes?: number;
  dueDate?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  checklist?: ChecklistItem[];
  notes?: string;
  projectId?: string | null;
  categoryId?: string | null;
  emoji?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FallbackCategory {
  id: string;
  userId: string;
  name: string;
  color: AllowedColorName;
  icon: string;
  kind: CategoryKind;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface FallbackProject {
  id: string;
  userId: string;
  title: string;
  description: string;
  categoryId: string | null;
  color: AllowedColorName;
  icon: string;
  status: ProjectStatus;
  startDate: string | null;
  deadline: string | null;
  parentId: string | null;
  order: number;
  notes: ProjectNote[];
  createdAt: string;
  updatedAt: string;
}

export const fallbackTasks: FallbackTask[] = [];
export const fallbackCategories: FallbackCategory[] = [];
export const fallbackProjects: FallbackProject[] = [];
