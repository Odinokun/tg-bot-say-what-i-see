-- Nothing reads these dates, and the bot keeps only the data it needs.
ALTER TABLE users DROP COLUMN created_at;
ALTER TABLE recordings DROP COLUMN created_at;
