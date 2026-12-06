CREATE TABLE session (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data BLOB NOT NULL
);

CREATE TABLE snapshots (
  path TEXT PRIMARY KEY,
  data BLOB NOT NULL,
  saved_at INTEGER NOT NULL
);
