CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  CHECK (length(trim(name)) BETWEEN 1 AND 80)
) STRICT;

CREATE TABLE tasks (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id),
  description TEXT,
  scheduled_on TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  CHECK (length(trim(title)) BETWEEN 1 AND 160)
) STRICT;

CREATE INDEX tasks_by_date ON tasks(scheduled_on);
CREATE INDEX open_tasks_by_date ON tasks(scheduled_on) WHERE completed = 0;
