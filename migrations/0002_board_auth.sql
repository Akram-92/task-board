CREATE TABLE login_challenges (
  token_hash TEXT PRIMARY KEY NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts_left INTEGER NOT NULL CHECK (attempts_left BETWEEN 0 AND 5),
  accepted_session TEXT
) STRICT;

CREATE TABLE login_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE login_delivery_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  next_send_at INTEGER NOT NULL,
  hour_bucket INTEGER NOT NULL,
  hour_count INTEGER NOT NULL,
  day_bucket INTEGER NOT NULL,
  day_count INTEGER NOT NULL
) STRICT;

INSERT INTO login_delivery_budget VALUES (1, 0, -1, 0, -1, 0);
