-- Moments are Unix time in seconds. Practice days are local dates, YYYY-MM-DD.

CREATE TABLE users (
  id INTEGER PRIMARY KEY, -- Telegram user ID
  time_zone TEXT, -- IANA name, empty until the user picks one
  is_paused INTEGER NOT NULL DEFAULT 0 CHECK (is_paused IN (0, 1)),
  next_send_at INTEGER, -- empty while there is nothing to send
  last_active_at INTEGER NOT NULL,
  inactivity_warnings INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX users_next_send_at ON users (next_send_at);

CREATE TABLE send_times (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  minute_of_day INTEGER NOT NULL CHECK (minute_of_day BETWEEN 0 AND 1439),
  PRIMARY KEY (user_id, minute_of_day)
) WITHOUT ROWID;

-- An image sent to a user. A swap replaces the image in the same row.
CREATE TABLE prompts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  pixabay_id INTEGER NOT NULL,
  photo_file_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  swaps_used INTEGER NOT NULL DEFAULT 0,
  repeats_prompt_id INTEGER REFERENCES prompts (id) ON DELETE SET NULL, -- time machine
  sent_at INTEGER NOT NULL
);

CREATE INDEX prompts_user_sent_at ON prompts (user_id, sent_at);
CREATE INDEX prompts_repeats_prompt_id ON prompts (repeats_prompt_id);

CREATE TABLE recordings (
  id INTEGER PRIMARY KEY,
  prompt_id INTEGER NOT NULL REFERENCES prompts (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  message_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('video_note', 'voice')),
  file_id TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  practice_day TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, message_id) -- Telegram may deliver the same message twice
);

CREATE INDEX recordings_prompt_id ON recordings (prompt_id);
CREATE INDEX recordings_user_practice_day ON recordings (user_id, practice_day);
