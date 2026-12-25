-- The owner has a place outside the limit of users and never loses it.
ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1));

CREATE TABLE images (
  pixabay_id INTEGER PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('photo', 'illustration')),
  page_url TEXT NOT NULL,
  author TEXT NOT NULL,
  photo_file_id TEXT, -- the copy Telegram keeps, known after the first send
  shuffle REAL NOT NULL -- random, to pick an image without reading the whole table
);

CREATE INDEX images_type_shuffle ON images (type, shuffle);

CREATE TABLE seen_images (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  pixabay_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, pixabay_id)
) WITHOUT ROWID;

-- Searches that fill the pool, one page of results each.
CREATE TABLE searches (
  query TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('photo', 'illustration')),
  page INTEGER NOT NULL,
  next_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (query, type, page)
) WITHOUT ROWID;

CREATE INDEX searches_next_at ON searches (next_at, page);

WITH
  scenes (query) AS (
    VALUES
      ('family cooking'),
      ('family dinner'),
      ('man repairing bicycle'),
      ('mechanic garage'),
      ('street market'),
      ('friends playing cards'),
      ('walking dog'),
      ('children beach'),
      ('children playground'),
      ('train station'),
      ('airport travelers'),
      ('coffee shop'),
      ('people office'),
      ('classroom teacher'),
      ('library reading'),
      ('picnic family'),
      ('birthday party'),
      ('camping friends'),
      ('farmer animals'),
      ('grandmother grandchild'),
      ('winter city street'),
      ('rain umbrella street'),
      ('cat funny'),
      ('robot city'),
      ('street musician'),
      ('people dancing'),
      ('restaurant waiter'),
      ('supermarket shopping'),
      ('construction workers'),
      ('gardening couple'),
      ('fishing boat people'),
      ('hikers mountain'),
      ('children football'),
      ('children snow'),
      ('doctor patient'),
      ('hairdresser salon'),
      ('museum visitors'),
      ('zoo family'),
      ('bus passengers'),
      ('artist painting')
  ),
  types (type) AS (VALUES ('photo'), ('illustration')),
  pages (page) AS (VALUES (1), (2), (3))
INSERT INTO searches (query, type, page)
SELECT query, type, page FROM scenes CROSS JOIN types CROSS JOIN pages;
