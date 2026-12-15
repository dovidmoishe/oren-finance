CREATE TABLE bench_arena_frames (
  season text NOT NULL,
  session_ms bigint NOT NULL,
  frame jsonb NOT NULL,
  PRIMARY KEY (season, session_ms)
);
