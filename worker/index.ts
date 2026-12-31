import { branding } from '../shared/branding';
import { getSchema } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { addDays, isCalendarDate, mondayOf, calendarToday } from '../shared/dates';
import { descriptionExtensions, isWebLink } from '../shared/rich-text';
import { MAX_DESCRIPTION_BYTES, MAX_PROJECT_LENGTH, MAX_TITLE_LENGTH } from '../shared/types';
import type { BoardData, Project, Task, TaskFields } from '../shared/types';
import { canAccess, isLocalDev } from './access';
import { authRedirect, boardAuth, hasBoardSession, isAuthPath } from './board-auth';

type TaskRow = Omit<Task, 'description' | 'completed'> & {
  description: string | null;
  completed: number;
};

const taskColumns = 'id, title, project_id AS projectId, description, scheduled_on AS scheduledOn, completed';
const taskOrder = 'sort_order = 0, sort_order, completed, rowid';
const descriptionSchema = getSchema(descriptionExtensions);
const encoder = new TextEncoder();

function nextTaskPosition(date: string): string {
  return `COALESCE((SELECT MAX(other.sort_order) FROM tasks other WHERE other.scheduled_on = ${date}), 0) + 1`;
}

class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function problem(status: number, message: string): never {
  throw new ApiError(status, message);
}

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

function taskFromRow(row: TaskRow): Task {
  return {
    ...row,
    description: row.description === null ? null : JSON.parse(row.description) as JSONContent,
    completed: row.completed === 1,
  };
}

async function getBoard(db: D1Database, url: URL): Promise<BoardData> {
  const today = calendarToday();
  const currentWeek = mondayOf(today);
  const weekStart = url.searchParams.get('weekStart') ?? currentWeek;
  if (!isCalendarDate(weekStart) || mondayOf(weekStart) !== weekStart) {
    problem(400, 'Choose a Monday to view a week.');
  }

  const projectsQuery = db.prepare('SELECT id, name FROM projects ORDER BY name COLLATE NOCASE');
  const tasksQuery = db.prepare(
    'SELECT ' + taskColumns + ' FROM tasks WHERE scheduled_on BETWEEN ? AND ? ORDER BY scheduled_on, ' + taskOrder,
  ).bind(weekStart, addDays(weekStart, 6));
  const overdueQuery = db.prepare(
    'SELECT ' + taskColumns + ' FROM tasks WHERE completed = 0 AND scheduled_on < ? ORDER BY scheduled_on, ' + taskOrder,
  ).bind(today);

  const current = weekStart === currentWeek;
  const [projects, tasks, overdue] = await db.batch<Project | TaskRow>(
    current ? [projectsQuery, tasksQuery, overdueQuery] : [projectsQuery, tasksQuery],
  );

  return {
    today,
    weekStart,
    projects: projects.results as Project[],
    tasks: (tasks.results as TaskRow[])
      .filter((task) => !current || task.completed === 1 || task.scheduledOn >= today)
      .map(taskFromRow),
    overdue: ((overdue?.results ?? []) as TaskRow[]).map(taskFromRow),
  };
}

async function readObject(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get('Content-Type')?.split(';')[0].trim();
  if (type !== 'application/json') problem(415, 'Send JSON to save changes.');

  const reader = request.body?.getReader();
  if (!reader) problem(400, 'The request is empty.');
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 64 * 1024) {
        await reader.cancel();
        problem(413, 'That description is too long.');
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    problem(400, 'The request is not valid JSON.');
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) problem(400, 'Expected an object.');
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, limit: number, message: string): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) problem(400, message);
  return value.trim();
}

function normalizeDescription(value: unknown): JSONContent | null {
  if (value === null) return null;
  const serialized = JSON.stringify(value);
  if (!serialized || encoder.encode(serialized).byteLength > MAX_DESCRIPTION_BYTES) {
    problem(400, 'Shorten the description before saving.');
  }

  try {
    const doc = descriptionSchema.nodeFromJSON(value);
    if (doc.type !== descriptionSchema.topNodeType) throw new Error('Expected a document');
    doc.check();
    doc.descendants((node) => {
      for (const mark of node.marks) {
        if (mark.type.name === 'link' && !isWebLink(mark.attrs.href)) throw new Error('Invalid link');
      }
    });
    return doc.toJSON() as JSONContent;
  } catch {
    problem(400, 'The description has unsupported formatting or an invalid link.');
  }
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

async function readTaskFields(
  db: D1Database,
  body: Record<string, unknown>,
): Promise<TaskFields> {
  const { projectId, scheduledOn, description } = body;
  const title = requiredText(body.title, MAX_TITLE_LENGTH, 'Enter a task title of 160 characters or fewer.');
  if (!isCalendarDate(scheduledOn)) problem(400, 'Choose a valid date.');
  if (projectId !== null && (!validId(projectId) || !await db.prepare(
    'SELECT id FROM projects WHERE id = ?',
  ).bind(projectId).first())) {
    problem(400, 'Choose an existing project or leave the task unassigned.');
  }

  return { title, projectId, description: normalizeDescription(description), scheduledOn };
}

async function saveProject(db: D1Database, id: string, request: Request): Promise<Project> {
  const body = await readObject(request);
  const name = requiredText(body.name, MAX_PROJECT_LENGTH, 'Enter a project name of 80 characters or fewer.');
  try {
    await db.prepare('INSERT INTO projects (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name')
      .bind(id, name).run();
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed: projects.name')) {
      problem(409, 'A project with that name already exists.');
    }
    throw error;
  }
  return { id, name };
}

async function saveTask(
  db: D1Database,
  id: string,
  body: Record<string, unknown>,
  create: boolean,
): Promise<Task> {
  const task = await readTaskFields(db, body);
  const description = task.description === null ? null : JSON.stringify(task.description);
  const values = [task.title, task.projectId, description, task.scheduledOn, id];
  const appendPosition = nextTaskPosition('?4');
  const position = `CASE WHEN scheduled_on = ?4 THEN sort_order ELSE ${appendPosition} END`;
  const query = create
    ? `INSERT INTO tasks (title, project_id, description, scheduled_on, id, sort_order)
       VALUES (?1, ?2, ?3, ?4, ?5, ${appendPosition})
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, project_id = excluded.project_id,
       description = excluded.description, scheduled_on = excluded.scheduled_on, sort_order = ${position}`
    : `UPDATE tasks SET title = ?1, project_id = ?2, description = ?3, scheduled_on = ?4,
       sort_order = ${position} WHERE id = ?5`;
  const row = await db.prepare(query + ' RETURNING ' + taskColumns).bind(...values).first<TaskRow>();
  if (!row) problem(404, 'This task no longer exists.');
  return taskFromRow(row);
}

async function placeTask(db: D1Database, id: string, body: Record<string, unknown>): Promise<Response> {
  const { relativeTo, placement, scheduledOn, destination = scheduledOn } = body;
  if (!validId(relativeTo) || relativeTo === id || !isCalendarDate(scheduledOn) ||
      !isCalendarDate(destination) || (placement !== 'before' && placement !== 'after')) {
    problem(400, 'Choose another task and a valid date.');
  }

  // Include hidden tasks in the destination. A retry can find the moved task already there.
  const result = await db.prepare(`
    WITH ranked AS MATERIALIZED (
      SELECT id, scheduled_on, ROW_NUMBER() OVER (ORDER BY ${taskOrder}) AS position
      FROM tasks WHERE scheduled_on = ?4 OR (id = ?1 AND scheduled_on = ?3)
    ), reordered AS MATERIALIZED (
      SELECT task.id, ROW_NUMBER() OVER (ORDER BY CASE
        WHEN task.id = ?1 THEN anchor.position * 2 + ?5 ELSE task.position * 2 END
      ) AS position
      FROM ranked task, ranked anchor
      WHERE anchor.id = ?2 AND anchor.scheduled_on = ?4 AND EXISTS (SELECT 1 FROM ranked WHERE id = ?1)
    )
    UPDATE tasks SET scheduled_on = ?4, sort_order = reordered.position
    FROM reordered WHERE tasks.id = reordered.id
  `).bind(id, relativeTo, scheduledOn, destination, placement === 'before' ? -1 : 1).run();
  if (!result.meta.changes) problem(409, 'The tasks have moved or been deleted.');
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

async function patchTask(db: D1Database, id: string, request: Request): Promise<Response> {
  const body = await readObject(request);
  if ('relativeTo' in body) return placeTask(db, id, body);
  if ('title' in body) return json(await saveTask(db, id, body, false));
  let row: TaskRow | null;
  if (Object.keys(body).length === 1 && isCalendarDate(body.scheduledOn)) {
    row = await db.prepare(`UPDATE tasks SET scheduled_on = ?1, sort_order = CASE
      WHEN scheduled_on = ?1 THEN sort_order
      ELSE ${nextTaskPosition('?1')}
      END WHERE id = ?2 RETURNING ${taskColumns}`)
      .bind(body.scheduledOn, id).first<TaskRow>();
  } else if (Object.keys(body).length === 1 && typeof body.completed === 'boolean') {
    row = await db.prepare(`UPDATE tasks SET completed = ?1, sort_order = CASE
      WHEN ?1 = 1 AND completed = 0 THEN ${nextTaskPosition('tasks.scheduled_on')}
      ELSE sort_order
      END WHERE id = ?2 RETURNING ${taskColumns}`)
      .bind(Number(body.completed), id).first<TaskRow>();
  } else {
    problem(400, 'Choose a valid date or completion state.');
  }

  if (!row) problem(404, 'This task no longer exists.');
  return json(taskFromRow(row));
}

async function api(request: Request, url: URL, db: D1Database, boardSignIn: boolean): Promise<Response> {
  if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) {
    problem(403, 'Open the board to save changes.');
  }

  if (url.pathname === '/api/board' && request.method === 'GET') {
    return json({ ...await getBoard(db, url), boardSignIn });
  }

  const match = /^\/api\/(projects|tasks)\/([^/]+)$/.exec(url.pathname);
  if (!match || !validId(match[2])) problem(404, 'This address was not found.');
  const [, collection, id] = match;

  if (collection === 'projects' && request.method === 'PUT') return json(await saveProject(db, id, request));
  if (collection === 'tasks' && request.method === 'PUT') return json(await saveTask(db, id, await readObject(request), true));
  if (collection === 'tasks' && request.method === 'PATCH') return patchTask(db, id, request);
  if (collection === 'tasks' && request.method === 'DELETE') {
    await db.prepare('DELETE FROM tasks WHERE id = ?').bind(id).run();
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }

  problem(405, 'This action is not supported.');
}

async function serveAsset(request: Request, env: Env): Promise<Response> {
  const asset = await env.ASSETS.fetch(request);
  const response = new Response(asset.body, asset);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', env.AUTH_MODE === 'board' ? 'same-origin' : 'no-referrer');
  if (import.meta.env.PROD) {
    response.headers.set('Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; " +
      "base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  }
  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    const boardSignIn = env.AUTH_MODE === 'board' && !isLocalDev(url);
    try {
      if (boardSignIn) {
        if (url.origin !== env.BOARD_ORIGIN) {
          if (url.protocol === 'http:' && url.hostname === new URL(env.BOARD_ORIGIN).hostname) {
            return authRedirect(env.BOARD_ORIGIN + url.pathname);
          }
          problem(404, 'This address was not found.');
        }
        if (isAuthPath(url.pathname)) return await boardAuth(request, url, env);
        if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === branding.logoPath) {
          return await serveAsset(request, env);
        }
      }

      const allowed = boardSignIn ? await hasBoardSession(request, env) : await canAccess(request, url, env);
      if (!allowed) {
        if (isApi) return json({ error: 'Sign in to open your board.' }, 401);
        if (boardSignIn) return authRedirect('/login');
        return new Response('Sign in to open your board.', { status: 401, headers: { 'Cache-Control': 'no-store' } });
      }

      if (!isApi) return await serveAsset(request, env);
      return await api(request, url, env.DB, boardSignIn);
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status);
      console.error('Board request failed', { method: request.method });
      return json({ error: 'The board could not handle that request. Please try again.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
