// Google Gemini API (REST, SSE streaming & JSON mode) for StudyTok v2.
// Includes automatic retry + model fallback on 503 (high demand) / 429 (rate limit).
import { AiError } from "@/lib/server/errors";

export interface GeminiUsage {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  usd: number;
  thoughts: number;
}

const PRICE: Record<string, [number, number]> = {
  "gemini-4-hydrogen": [1.5, 7.5],
  "gemini-4-neon": [3, 15],
  "gemini-4-carbon": [4, 20],
  "gemini-3.8-flash": [0.75, 3.75],
  "gemini-3.5-flash-lite": [0.3, 2.5],
};

export const geminiEnabled = () => Boolean(process.env.GEMINI_API_KEY);
export const geminiPlanModel = () =>
  process.env.GEMINI_MODEL || process.env.GEMINI_PLAN_MODEL || "gemini-4-hydrogen";

export interface GeminiCall {
  model: string;
  system?: string;
  user: string;
  images?: { type: string; data: string }[];
  maxTokens: number;
  deadlineMs: number;
  jsonMode?: boolean;
  signal?: AbortSignal;
  onText?: (seen: string) => void;
}

async function callSingleModel(
  c: GeminiCall,
  model: string,
  key: string
): Promise<{ text: string; usage: GeminiUsage; model: string; truncated: boolean }> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, c.deadlineMs);
  const onAbort = () => ctrl.abort();
  c.signal?.addEventListener("abort", onAbort);

  const parts: unknown[] = [
    ...(c.images || []).map((im) => ({ inline_data: { mime_type: im.type, data: im.data } })),
    { text: c.user },
  ];

  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: c.maxTokens,
    thinkingConfig: { thinkingLevel: "LOW" },
  };
  if (c.jsonMode) {
    generationConfig.responseMimeType = "application/json";
  }

  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts }],
    generationConfig,
  };
  if (c.system && c.system.trim()) {
    body.systemInstruction = { parts: [{ text: c.system }] };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse`;

  let seen = "";
  let finish = "";
  let um: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    cachedContentTokenCount?: number;
  } = {};

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) {
      const msg = await res.text().catch(() => "");
      const code =
        res.status === 429 || res.status === 503
          ? "BUSY"
          : res.status === 400 && /too long|token/i.test(msg)
            ? "TOO_BIG"
            : res.status === 401 || res.status === 403
              ? "BAD_KEY"
              : "UPSTREAM";
      throw new AiError(`Gemini 오류 (${res.status}): ${msg.slice(0, 140)}`, code, res.status);
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        let ev: {
          candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
          usageMetadata?: typeof um;
          promptFeedback?: { blockReason?: string };
        };
        try {
          ev = JSON.parse(line.slice(5).trim());
        } catch {
          continue;
        }
        if (ev.promptFeedback?.blockReason) {
          throw new AiError("이 내용으로는 만들 수 없다는 응답을 받았어요", "REFUSED", 422);
        }
        const cand = ev.candidates?.[0];
        for (const p of cand?.content?.parts ?? []) {
          if (p.thought || typeof p.text !== "string") continue;
          seen += p.text;
          c.onText?.(seen);
        }
        if (cand?.finishReason) finish = cand.finishReason;
        if (ev.usageMetadata) um = ev.usageMetadata;
      }
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (timedOut) throw new AiError("AI 응답이 너무 오래 걸렸어요", "TIMEOUT", 504);
    if (c.signal?.aborted) throw new AiError("취소했어요", "CANCELLED", 499);
    throw new AiError("Gemini 서버에 연결하지 못했어요", "NETWORK", 502);
  } finally {
    clearTimeout(timer);
    c.signal?.removeEventListener("abort", onAbort);
  }

  if (finish === "SAFETY" || finish === "PROHIBITED_CONTENT") {
    throw new AiError("이 내용으로는 만들 수 없다는 응답을 받았어요", "REFUSED", 422);
  }

  const pr = PRICE[model] ?? PRICE["gemini-4-hydrogen"];
  const input = um.promptTokenCount ?? 0;
  const cacheRead = um.cachedContentTokenCount ?? 0;
  const thoughts = um.thoughtsTokenCount ?? 0;
  const output = (um.candidatesTokenCount ?? 0) + thoughts;
  const billableInput = Math.max(0, input - cacheRead) + cacheRead * 0.25;
  const usd = (billableInput * pr[0] + output * pr[1]) / 1_000_000;

  return {
    text: seen,
    usage: { calls: 1, input, output, cacheRead, cacheWrite: 0, thoughts, usd },
    model,
    truncated: finish === "MAX_TOKENS",
  };
}

export async function callGemini(
  c: GeminiCall
): Promise<{ text: string; usage: GeminiUsage; model: string; truncated: boolean }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiError("GEMINI_API_KEY가 설정되지 않았어요", "NO_KEY", 503);

  // Automatic fallback chain if primary model hits 503/429 spike
  const fallbacks = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-4-neon"];
  const candidates = [c.model, ...fallbacks.filter((m) => m !== c.model)];

  let lastErr: unknown = null;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      return await callSingleModel(c, model, key);
    } catch (e) {
      lastErr = e;
      const err = e instanceof AiError ? e : null;
      const retryable = err && (err.code === "BUSY" || err.status === 503 || err.status === 429);
      if (!retryable || c.signal?.aborted) throw e;
      console.warn(`[gemini] ${model} 일시 혼잡(${err.status}), 다음 모델로 자동 전환`);
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastErr;
}