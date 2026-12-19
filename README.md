# Wkly

Wkly is a full-stack planning workspace connecting quick tasks, a weekly schedule (Week Cards and Kindr-style Timeline), and multi-month Projects with nested sub-projects, deadlines, and plain-text notes.

## Features

- **Week Cards View (Default)**: 7-day neo-brutalist column grid with today highlight, pastel per-task colors, bordered category tags, structured drill/study/canvas fields, deadline flag markers, live block/hour totals, and clickable project breadcrumbs (`Project > Sub-project`).
- **Kindr-Style Timeline View**: Horizontal day-by-time schedule with overlapping task lanes, live "now" indicator, zoom (`-` / `Fit` / `+`), drag-to-move, right-edge resize, slot quick-create (15-min snap), settings popover (week start, 12h/24h, visible hours, weekends), and a collapsible **Tasks Panel** for unscheduled items.
- **Projects & Sub-Projects**: Root project cards with progress rings, deadline countdowns, status/category filters, collapsible sub-project tree (max depth 3, drag-reorder, rename, nest), quick-add & ClockTimePicker scheduling, plain-text notes timeline, calendar deadline flags, and **Break down with AI** (Gemini preview-only flow respecting per-user token quotas).
- **Single Source of Truth & Undo/Redo**: Shared React Context + `useReducer` store (`src/store/WorkspaceStore.tsx`) keeps tasks, categories, and projects synchronized across Calendar, Tasks Panel, and Projects with optimistic updates, rollback on error, toast notifications, and `Ctrl+Z` / `Ctrl+Y` undo/redo.
- **Global Search & Today Summary**: Press `Ctrl+K` / `Cmd+K` (or click the search button) to search tasks, projects, and notes. Open the **Today Summary** drawer for today's scheduled tasks, overdue tasks, and upcoming 7-day deadlines.
- **Category Manager**: Create, rename, recolor, and delete categories with required task/project reassignment.
- **Dark Mode & Mobile Layout**: Persistent light/dark theme toggle and responsive mobile/tablet views.

## Data Model

- **User**: `email`, hashed `password` (`select: false`), `role`, AI token quota counters.
- **Category**: `userId`, `name`, `color` (default color for new tasks), `icon`, `kind` (`training` | `studying` | `other`), `order`.
- **Project**: `userId`, `title`, `description`, `categoryId`, `color`, `icon`, `status` (`active` | `paused` | `completed` | `archived`), `startDate`, `deadline` (`YYYY-MM-DD`), `parentId` (nullable, max depth 3), `order`, `notes` (embedded plain-text notes with timestamps, max 5000 chars each).
- **Task**: Legacy structured fields (`day`, `date`, `time`, `duration`, `subtitle`, `exercises`, `goals`, `details`, `fields`, `canvasFields`, `fixedData`, `color`, `colorTint`) plus additive scheduling/linking fields (`scheduledStart`, `durationMinutes`, `dueDate`, `status`, `completed`, `priority`, `checklist`, `notes`, `projectId`, `categoryId`).

All resources are strictly scoped to the authenticated `userId`.

## Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable | Description |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string (defaults to `mongodb://localhost:27017/wkly`). Falls back to in-memory store if unreachable in local dev. |
| `JWT_SECRET` | Secret used to sign/verify JWT auth tokens. |
| `GEMINI_API_KEY` | Server-side Gemini API key used by `/api/tasks/parse-ai` and `/api/projects/ai-breakdown`. |
| `DAILY_AI_REQUEST_LIMIT` | Per-user daily AI request cap. |
| `DAILY_TOKEN_LIMIT` | Per-user daily AI token budget. |
| `MAX_TOKENS_PER_REQUEST` | Max tokens allowed per single AI request. |
| `DEMO_USER_INITIAL_KEY` | Optional password used when seeding the dev demo account (`POST /api/users/demo-session` is disabled when `NODE_ENV=production`). |

## Scripts

- `npm run dev` — Start Express + Vite dev server on port 3000.
- `npm run build` — Build frontend bundle for production.
- `npm run start` — Start production Express server (`node server.ts`).
- `npm run lint` — TypeScript typecheck (`tsc --noEmit`).
- `npm run test:security` — Run the full security & API integrity test suite (SAST, headers, CORS, BOLA/IDOR, mass assignment, prompt injection, token quotas, rate limits, JWT, category/project rules, and prod demo-session guard).
- `npx tsx --test src/utils/*.test.ts src/services/*.test.ts` — Run pure unit tests.

## Security Notes

- `POST /api/users/demo-session` is disabled (`404`) when `NODE_ENV === "production"`.
- No hard-coded demo login credentials exist in client code (`src/utils/api.ts`, `LoginView.tsx`).
- Every protected endpoint enforces JWT auth and per-user ownership checks (BOLA prevention) across tasks, categories, projects, and notes.
