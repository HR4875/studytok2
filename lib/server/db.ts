// Neon Serverless Postgres client for StudyTok 1-Page Shorts caching.
// Install: npm install @neondatabase/serverless
// Env: DATABASE_URL (automatically injected when linking Neon in Vercel Storage)

import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export const PROMPT_VERSION = "v2-ssul-1p";

export interface PageShortRecord {
  page: number;
  skip: boolean;
  skipReason?: string;
  shorts: unknown[];
}

export interface CachedPageRow {
  page_num: number;
  payload: PageShortRecord;
  model: string;
  usd_cost: string;
}

let sqlClient: NeonQueryFunction<false, false> | null = null;

export function dbEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function getSql(): NeonQueryFunction<false, false> | null {
  if (!process.env.DATABASE_URL) return null;
  if (!sqlClient) {
    sqlClient = neon(process.env.DATABASE_URL);
  }
  return sqlClient;
}

/** Ensures table exists on cold start (safe no-op if already created). */
let schemaReady: Promise<void> | null = null;
export async function ensureSchema(): Promise<void> {
  const sql = getSql();
  if (!sql) return;
  if (!schemaReady) {
    schemaReady = (async () => {
      await sql`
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
        )
      `;
    })().catch((err) => {
      schemaReady = null;
      console.warn("[db] ensureSchema failed:", err);
    });
  }
  return schemaReady;
}

/** Fetch cached 1-page shorts for a list of page numbers. */
export async function getCachedPages(
  pdfHash: string,
  pageNums: number[],
  promptVer = PROMPT_VERSION
): Promise<Map<number, PageShortRecord>> {
  const map = new Map<number, PageShortRecord>();
  const sql = getSql();
  if (!sql || !pageNums.length) return map;

  try {
    await ensureSchema();
    const rows = (await sql`
      SELECT page_num, payload
      FROM page_shorts
      WHERE pdf_hash = ${pdfHash}
        AND prompt_ver = ${promptVer}
        AND page_num = ANY(${pageNums}::int[])
    `) as CachedPageRow[];

    for (const row of rows) {
      if (row.payload && typeof row.page_num === "number") {
        map.set(row.page_num, row.payload);
      }
    }
  } catch (err) {
    // Graceful degradation: if DB hiccups, fall back to live generation
    console.warn("[db] getCachedPages error:", err);
  }
  return map;
}

/** Upsert newly generated per-page shorts into Neon. */
export async function upsertPageShorts(params: {
  pdfHash: string;
  pdfTitle: string;
  model: string;
  pages: PageShortRecord[];
  totalInputTok: number;
  totalOutputTok: number;
  totalThoughtTok: number;
  totalUsd: number;
  promptVer?: string;
}): Promise<void> {
  const sql = getSql();
  if (!sql || !params.pages.length) return;

  const ver = params.promptVer ?? PROMPT_VERSION;
  const n = params.pages.length;
  const perIn = Math.round(params.totalInputTok / n);
  const perOut = Math.round(params.totalOutputTok / n);
  const perThought = Math.round(params.totalThoughtTok / n);
  const perUsd = Number((params.totalUsd / n).toFixed(6));

  try {
    await ensureSchema();
    await Promise.all(
      params.pages.map((p) =>
        sql`
          INSERT INTO page_shorts (
            pdf_hash, page_num, pdf_title, model, prompt_ver,
            payload, input_tok, output_tok, thought_tok, usd_cost, updated_at
          ) VALUES (
            ${params.pdfHash}, ${p.page}, ${params.pdfTitle}, ${params.model}, ${ver},
            ${JSON.stringify(p)}::jsonb, ${perIn}, ${perOut}, ${perThought}, ${perUsd}, NOW()
          )
          ON CONFLICT (pdf_hash, page_num, prompt_ver)
          DO UPDATE SET
            pdf_title   = EXCLUDED.pdf_title,
            model       = EXCLUDED.model,
            payload     = EXCLUDED.payload,
            input_tok   = EXCLUDED.input_tok,
            output_tok  = EXCLUDED.output_tok,
            thought_tok = EXCLUDED.thought_tok,
            usd_cost    = EXCLUDED.usd_cost,
            updated_at  = NOW()
        `
      )
    );
  } catch (err) {
    console.warn("[db] upsertPageShorts error:", err);
  }
}

/** Returns cumulative cost & cached page count for a PDF (useful for demo HUD). */
export async function getPdfCostSummary(pdfHash: string, promptVer = PROMPT_VERSION): Promise<{
  cachedPages: number;
  totalUsd: number;
}> {
  const sql = getSql();
  if (!sql) return { cachedPages: 0, totalUsd: 0 };
  try {
    await ensureSchema();
    const rows = (await sql`
      SELECT COUNT(*)::int AS cnt, COALESCE(SUM(usd_cost), 0)::float AS usd
      FROM page_shorts
      WHERE pdf_hash = ${pdfHash} AND prompt_ver = ${promptVer}
    `) as { cnt: number; usd: number }[];
    return {
      cachedPages: rows[0]?.cnt ?? 0,
      totalUsd: Number((rows[0]?.usd ?? 0).toFixed(4)),
    };
  } catch {
    return { cachedPages: 0, totalUsd: 0 };
  }
}
