import type { BoardData, Project, Task, TaskFields, TaskPlacement } from '../shared/types';

async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      method,
      signal,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('Could not reach the board. Check your connection and try again.');
  }

  if (response.status === 204) return undefined as T;
  if (response.redirected || response.status === 401) {
    throw new Error('Your sign-in may have expired. Open the board in another tab to sign in, then try again.');
  }
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('The board returned an unexpected response. Please try again.');
  }
  const payload = await response.json();
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload ? payload.error : null;
    throw new Error(typeof message === 'string' ? message : 'Something went wrong. Please try again.');
  }
  return payload as T;
}

export const boardApi = {
  board: (week: string, signal: AbortSignal) => request<BoardData>('/board?weekStart=' + week, 'GET', undefined, signal),
  saveProject: (id: string, name: string) => request<Project>('/projects/' + id, 'PUT', { name }),
  saveTask: (id: string, fields: TaskFields, create: boolean) =>
    request<Task>('/tasks/' + id, create ? 'PUT' : 'PATCH', fields),
  moveTask: (id: string, scheduledOn: string) => request<Task>('/tasks/' + id, 'PATCH', { scheduledOn }),
  placeTask: (task: Task, anchor: Task, placement: TaskPlacement) =>
    request<void>('/tasks/' + task.id, 'PATCH', {
      scheduledOn: task.scheduledOn, destination: anchor.scheduledOn, relativeTo: anchor.id, placement,
    }),
  completeTask: (id: string, completed: boolean) => request<Task>('/tasks/' + id, 'PATCH', { completed }),
  deleteTask: (id: string) => request<void>('/tasks/' + id, 'DELETE'),
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
