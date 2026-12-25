-- VIP users have places of their own and keep them however long they are away.
ALTER TABLE users ADD COLUMN is_vip INTEGER NOT NULL DEFAULT 0 CHECK (is_vip IN (0, 1));

-- Links that make someone a VIP user. A link is deleted once it has been used.
CREATE TABLE invites (
  code TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
) WITHOUT ROWID;
