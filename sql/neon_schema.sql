-- StudyTok Neon Postgres Schema (1-Page Shorts Cache)
-- Run once in Neon SQL Editor (or via psql $DATABASE_URL -f sql/neon_schema.sql)

CREATE TABLE IF NOT EXISTS page_shorts (
  pdf_hash    TEXT        NOT NULL,
  page_num    INTEGER     NOT NULL,
  pdf_title   TEXT        NOT NULL DEFAULT '',
  model       TEXT        NOT NULL DEFAULT 'gemini-4-hydrogen',
  prompt_ver  TEXT        NOT NULL DEFAULT 'v2-ssul-1p',
  payload     JSONB       NOT NULL,
  input_tok   INTEGER     NOT NULL DEFAULT 0,
  output_tok  INTEGER     NOT NULL DEFAULT 0,
  thought_tok INTEGER     NOT NULL DEFAULT 0,
  usd_cost    NUMERIC(10, 6) NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (pdf_hash, page_num, prompt_ver)
);

CREATE INDEX IF NOT EXISTS idx_page_shorts_pdf
  ON page_shorts (pdf_hash, prompt_ver, page_num);
