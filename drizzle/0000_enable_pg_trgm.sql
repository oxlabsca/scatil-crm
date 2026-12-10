-- Must run before the schema migration: the gin_trgm_ops indexes it creates
-- do not exist as an operator class until this extension is installed.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
