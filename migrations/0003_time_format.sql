-- Times are shown the way the user writes them: 14:35 or 2:35 PM.
ALTER TABLE users ADD COLUMN clock_hours INTEGER NOT NULL DEFAULT 24 CHECK (clock_hours IN (12, 24));

-- After /timezone the next time the user writes is the current one, not a send time.
ALTER TABLE users ADD COLUMN is_changing_time_zone INTEGER NOT NULL DEFAULT 0
  CHECK (is_changing_time_zone IN (0, 1));
