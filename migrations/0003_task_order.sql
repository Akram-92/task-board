ALTER TABLE tasks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

WITH positions AS MATERIALIZED (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY scheduled_on ORDER BY completed, rowid) AS position
  FROM tasks
)
UPDATE tasks
SET sort_order = positions.position
FROM positions
WHERE tasks.id = positions.id;
