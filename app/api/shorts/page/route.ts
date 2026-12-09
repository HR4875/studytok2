// POST /api/shorts/page
// 1-Page Slicing + 5-Page Mini-Batch + Neon Postgres Cache + Gemini 4 Hydrogen
// Request:  { pdfHash: string, title?: string, forceRefresh?: boolean,
//             pages: Array<{ page: number, text: string, image?: { type: string, data: string } }> }
// Response: { pages: PageShortRecord[], cacheHits: number[], cacheMisses: number[],
//             model: string, usage: GeminiUsage | null, pdfSummary: { cachedPages, totalUsd } }

import { z } from "zod";
import { AiError } from "@/lib/server/errors";
import { callGemini, geminiEnabled, geminiPlanModel, type GeminiUsage } from "@/lib/server/gemini";
import {
  getCachedPages,
  getPdfCostSummary,
  upsertPageShorts,
  type PageShortRecord,
} from "@/lib/server/db";
import {
  buildPageShortsUserPrompt,
  PAGE_SHORTS_SYSTEM_PROMPT,
} from "@/lib/server/pageShortsPrompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const ImageSchema = z.object({
  type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  data: z.string().min(10).max(4_000_000),
});

const PageInputSchema = z.object({
  page: z.number().int().min(1).max(2000),
  text: z.string().max(12_000).default(""),
  image: ImageSchema.optional(),
});

const RequestSchema = z.object({
  pdfHash: z.string().min(8).max(128),
  title: z.string().max(200).optional().default(""),
  forceRefresh: z.boolean().optional().default(false),
  pages: z.array(PageInputSchema).min(1).max(5),
});

function parseJsonSafe(raw: string): { pages?: PageShortRecord[] } {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed) as { pages?: PageShortRecord[] };
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as { pages?: PageShortRecord[] };
    }
    throw new AiError("AI가 올바른 JSON을 돌려주지 못했어요", "UPSTREAM", 502);
  }
}

export async function POST(req: Request) {
  let parsed: z.infer<typeof RequestSchema>;
  try {
    const json = await req.json();
    parsed = RequestSchema.parse(json);
  } catch (err) {
    return Response.json(
      { code: "bad_request", message: "요청 형식이 잘못됐어요", detail: String(err) },
      { status: 400 }
    );
  }

  const { pdfHash, title, forceRefresh, pages } = parsed;
  const requestedNums = pages.map((p) => p.page);

  // 1) Check Neon DB cache first ($0, <50ms)
  const cachedMap = forceRefresh ? new Map<number, PageShortRecord>() : await getCachedPages(pdfHash, requestedNums);
  const cacheHits: number[] = [];
  const missingInputs: z.infer<typeof PageInputSchema>[] = [];

  for (const p of pages) {
    if (cachedMap.has(p.page)) {
      cacheHits.push(p.page);
    } else {
      missingInputs.push(p);
    }
  }

  const model = geminiPlanModel();
  let usage: GeminiUsage | null = null;
  const generatedMap = new Map<number, PageShortRecord>();

  // 2) Generate only uncached pages via Gemini 4 Hydrogen
  if (missingInputs.length > 0) {
    if (!geminiEnabled()) {
      return Response.json(
        { code: "not_granted", message: "GEMINI_API_KEY가 Vercel 환경변수에 설정되지 않았어요" },
        { status: 503 }
      );
    }

    // Cap images per batch to 3 to keep cost & payload strictly bounded
    const images: { type: string; data: string }[] = [];
    const promptPages = missingInputs.map((p) => {
      let hasImage = false;
      if (p.image && images.length < 3) {
        images.push(p.image);
        hasImage = true;
      }
      return { page: p.page, text: p.text, hasImage };
    });

    try {
      const userPrompt = buildPageShortsUserPrompt(title, promptPages);
      const res = await callGemini({
        model,
        system: PAGE_SHORTS_SYSTEM_PROMPT,
        user: userPrompt,
        images,
        maxTokens: Math.min(14000, missingInputs.length * 2400 + 2000),
        deadlineMs: 110_000,
        jsonMode: true,
        signal: req.signal,
      });

      usage = res.usage;
      const obj = parseJsonSafe(res.text);
      const outPages = Array.isArray(obj.pages) ? obj.pages : [];

      for (const item of outPages) {
        if (item && typeof item.page === "number") {
          generatedMap.set(item.page, {
            page: item.page,
            skip: Boolean(item.skip),
            skipReason: item.skipReason || "",
            shorts: Array.isArray(item.shorts) ? item.shorts : [],
          });
        }
      }

      // Guarantee every requested page has an entry (never silently drop a page)
      for (const p of missingInputs) {
        if (!generatedMap.has(p.page)) {
          generatedMap.set(p.page, {
            page: p.page,
            skip: true,
            skipReason: "내용 없음",
            shorts: [],
          });
        }
      }

      // 3) Save newly generated pages to Neon DB
      await upsertPageShorts({
        pdfHash,
        pdfTitle: title,
        model,
        pages: Array.from(generatedMap.values()),
        totalInputTok: usage.input,
        totalOutputTok: usage.output,
        totalThoughtTok: usage.thoughts,
        totalUsd: usage.usd,
      });
    } catch (e) {
      const err = e instanceof AiError ? e : null;
      console.error("[api/shorts/page]", e);
      return Response.json(
        { code: err?.code ?? "UPSTREAM", message: err?.message ?? "쇼츠 생성 중 오류가 났어요" },
        { status: err?.status ?? 502 }
      );
    }
  }

  // 4) Merge in exact page order
  const finalPages: PageShortRecord[] = requestedNums
    .map((n) => cachedMap.get(n) ?? generatedMap.get(n))
    .filter((x): x is PageShortRecord => Boolean(x));

  const pdfSummary = await getPdfCostSummary(pdfHash);

  return Response.json(
    {
      pages: finalPages,
      cacheHits,
      cacheMisses: missingInputs.map((p) => p.page),
      model,
      usage,
      pdfSummary,
    },
    { headers: { "cache-control": "no-store" } }
  );
}
