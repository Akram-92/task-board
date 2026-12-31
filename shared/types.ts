import type { JSONContent } from '@tiptap/core';

export type Project = {
  id: string;
  name: string;
};

export type TaskFields = {
  title: string;
  projectId: string | null;
  description: JSONContent | null;
  scheduledOn: string;
};

export type Task = TaskFields & {
  id: string;
  completed: boolean;
};

export type TaskPlacement = 'before' | 'after';

export type BoardData = {
  boardSignIn?: boolean;
  today: string;
  weekStart: string;
  projects: Project[];
  tasks: Task[];
  overdue: Task[];
};

export const MAX_PROJECT_LENGTH = 80;
export const MAX_TITLE_LENGTH = 160;
export const MAX_DESCRIPTION_BYTES = 48 * 1024;
