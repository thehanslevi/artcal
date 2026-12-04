import { GoogleGenerativeAI, SchemaType } from "@google/generative-ai";

// Provider-agnostic LLM extraction with a no-pay bias.
//
// Free tiers, in preference order:
//   1. Groq (GROQ_API_KEY) — OpenAI-compatible, thousands of req/day free
//      (signup was blocked for this account in Nov 2026).
//   2. Cerebras (CEREBRAS_API_KEY) — OpenAI-compatible, generous free tier.
//   3. Any OpenAI-compatible endpoint (OPENAI_COMPAT_BASE_URL + _API_KEY) —
//      e.g. OpenRouter free models, Together.
//   4. Gemini (GOOGLE_API_KEY) — the one that works as of 2026-11-30. Free
//      quota is per model per day, so the chain walks several current models
//      and a 429 on one moves to the next. (GitHub Models was tried the same
//      day: its endpoints answer 200 "OK" with no completion — retired.)
//
// On a 429/quota error we advance through the model list; once every model
// is exhausted the run stops calling out (isQuotaExhausted() → true).

interface ModelSpec {
  provider: "groq" | "cerebras" | "openai-compat" | "gemini";
  model: string;
}

function buildModelChain(): ModelSpec[] {
  const chain: ModelSpec[] = [];
  if (process.env.GROQ_API_KEY) {
    chain.push(
      { provider: "groq", model: "llama-3.3-70b-versatile" },
      { provider: "groq", model: "llama-3.1-8b-instant" },
    );
  }
  if (process.env.CEREBRAS_API_KEY) {
    // Prefer strong, confirmed-available models; discovery is the fallback.
    // (Auto-discovery once landed on gemma-4-31b, which barely extracts.)
    chain.push(
      { provider: "cerebras", model: process.env.CEREBRAS_MODEL ?? "gpt-oss-120b" },
      { provider: "cerebras", model: "llama-3.3-70b" },
    );
  }
  if (process.env.OPENAI_COMPAT_API_KEY && process.env.OPENAI_COMPAT_BASE_URL) {
    const m = process.env.OPENAI_COMPAT_MODEL ?? "gpt-4o-mini";
    chain.push({ provider: "openai-compat", model: m });
  }
  if (process.env.GOOGLE_API_KEY) {
    chain.push(
      // Models this key listed for generateContent on 2026-11-30 (2.0-flash
      // is retired: 404). Lite models first: cheapest, and enough for reading
      // a listing. GEMINI_MODELS (comma-separated) overrides the list.
      ...(process.env.GEMINI_MODELS ??
        "gemini-flash-lite-latest,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite,gemini-2.5-flash,gemini-3.5-flash")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean)
        .map((model) => ({ provider: "gemini" as const, model })),
    );
  }
  return chain;
}

const CHAIN = buildModelChain();
let idx = 0;

export function hasLlm(): boolean {
  return CHAIN.length > 0;
}

export function isQuotaExhausted(): boolean {
  return idx >= CHAIN.length;
}

export function activeProvider(): string {
  return CHAIN[idx]?.provider ?? "none";
}

// Gemini-only structured-output schema; other providers use json_object mode
// and rely on the prompt to describe the shape.
const GEMINI_SCHEMA = {
  type: SchemaType.OBJECT,
  properties: {
    events: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          day: { type: SchemaType.STRING },
          date: { type: SchemaType.STRING },
          event: { type: SchemaType.STRING },
          where: { type: SchemaType.STRING },
          cost: { type: SchemaType.STRING },
          category: { type: SchemaType.STRING },
          flag: { type: SchemaType.STRING, nullable: true },
          mode: { type: SchemaType.STRING },
          start: { type: SchemaType.STRING, nullable: true },
          end: { type: SchemaType.STRING, nullable: true },
          note: { type: SchemaType.STRING, nullable: true },
          url: { type: SchemaType.STRING },
        },
        required: [
          "day", "date", "event", "where", "cost", "category", "mode", "url",
        ],
      },
    },
  },
  required: ["events"],
};

/**
 * What a call expects back. Omit for the event scan's `{"events": [...]}`.
 * `envelope` describes the object to hosted providers; Gemini gets free-form
 * JSON for these calls, so a caller must validate the result regardless.
 */
export interface LlmShape {
  envelope: string;
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  shape?: LlmShape,
): Promise<string> {
  const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY!);
  const m = genAI.getGenerativeModel({
    model,
    systemInstruction: systemPrompt,
    generationConfig: {
      responseMimeType: "application/json",
      ...(shape ? {} : { responseSchema: GEMINI_SCHEMA }),
      temperature: 0,
    },
  });
  const res = await m.generateContent(userPrompt);
  return res.response.text();
}

// Model catalogs vary by provider and account, so a hard-coded id can 404.
// On the first such miss we ask /models what this key can actually use and
// cache the pick per endpoint.
const resolvedModel: Record<string, string> = {};

async function discoverModel(
  baseUrl: string,
  apiKey: string,
): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { id?: string }[] };
    const ids = (json.data ?? [])
      .map((m) => m.id)
      .filter((id): id is string => !!id && !/embed|whisper|tts/i.test(id));
    // Prefer strong instruct models; explicitly rank small ones (gemma-4-31b)
    // last — it barely extracts. Larger/known-good first.
    return (
      ids.find((id) => /gpt-oss/i.test(id)) ??
      ids.find((id) => /llama.*(70b|3\.3)/i.test(id)) ??
      ids.find((id) => /(qwen).*(235b|32b)/i.test(id)) ??
      ids.find((id) => /(glm|zai)/i.test(id)) ??
      ids.find((id) => /llama|qwen/i.test(id)) ??
      ids.find((id) => !/gemma/i.test(id)) ??
      ids[0] ??
      null
    );
  } catch {
    return null;
  }
}

async function postChat(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  shape?: LlmShape,
): Promise<string> {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            systemPrompt +
            `\n\nReturn a JSON object of the form ${shape?.envelope ?? '{"events": [ ... ]}'}.`,
        },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status} ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return json.choices?.[0]?.message?.content ?? "";
}

function isModelNotFound(msg: string): boolean {
  const m = msg.toLowerCase();
  return (
    (msg.includes("404") || m.includes("not_found")) &&
    (m.includes("model") || m.includes("does not exist"))
  );
}

async function callOpenAiCompat(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  baseUrl: string,
  apiKey: string,
  shape?: LlmShape,
): Promise<string> {
  const pick = resolvedModel[baseUrl] ?? model;
  try {
    return await postChat(baseUrl, apiKey, pick, systemPrompt, userPrompt, shape);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!isModelNotFound(msg) || resolvedModel[baseUrl]) throw err;
    // Configured model is unavailable — discover a valid one and retry once.
    const discovered = await discoverModel(baseUrl, apiKey);
    if (!discovered) throw err;
    resolvedModel[baseUrl] = discovered;
    console.warn(`   discovered usable model: ${discovered}`);
    return await postChat(baseUrl, apiKey, discovered, systemPrompt, userPrompt, shape);
  }
}

const TRANSIENT_WAITS_MS = [20000];

/** A server-side hiccup that clears on its own, as opposed to quota or a retired model. */
function isTransient(msg: string): boolean {
  return /\[(500|502|503|504)\b|^(500|502|503|504)\b|high demand|overloaded|try again later|ECONNRESET|socket hang up|fetch failed/i.test(msg);
}

function isQuotaError(msg: string): boolean {
  const m = msg.toLowerCase();
  return (
    msg.includes("429") ||
    m.includes("quota") ||
    m.includes("rate limit") ||
    m.includes("rate_limit") ||
    m.includes("too many requests")
  );
}

function dispatch(
  spec: ModelSpec,
  systemPrompt: string,
  userPrompt: string,
  shape?: LlmShape,
): Promise<string> {
  if (spec.provider === "gemini") {
    return callGemini(systemPrompt, userPrompt, spec.model, shape);
  }
  const [base, key] =
    spec.provider === "groq"
      ? ["https://api.groq.com/openai/v1", process.env.GROQ_API_KEY!]
      : spec.provider === "cerebras"
        ? ["https://api.cerebras.ai/v1", process.env.CEREBRAS_API_KEY!]
        : [process.env.OPENAI_COMPAT_BASE_URL!, process.env.OPENAI_COMPAT_API_KEY!];
  return callOpenAiCompat(systemPrompt, userPrompt, spec.model, base, key, shape);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// A per-minute cap (tokens OR requests) needs a full rolling-window wait to
// clear; generic server congestion clears faster.
const PER_MINUTE_BACKOFF_MS = 60000;
const CONGESTION_BACKOFF_MS = 12000;
// Pace calls so we don't burst over the per-minute caps in the first place.
const MIN_CALL_GAP_MS = 6000;
const MAX_CONSECUTIVE_RATE_FAILS = 8;
let consecutiveRateFails = 0;
let lastCallAt = 0;

// Both tokens-per-minute and requests-per-minute are rolling-window limits.
function isPerMinuteLimit(msg: string): boolean {
  return /per minute|per_minute|too_many_tokens|too_many_requests/i.test(msg);
}

async function paced(
  spec: ModelSpec,
  sys: string,
  user: string,
  shape?: LlmShape,
): Promise<string> {
  const wait = MIN_CALL_GAP_MS - (Date.now() - lastCallAt);
  if (wait > 0) await sleep(wait);
  try {
    return await dispatch(spec, sys, user, shape);
  } finally {
    lastCallAt = Date.now();
  }
}

/** Returns raw JSON text, or null when no provider can serve this call. */
export async function callLlm(
  systemPrompt: string,
  userPrompt: string,
  shape?: LlmShape,
): Promise<string | null> {
  while (idx < CHAIN.length) {
    const spec = CHAIN[idx]!;
    try {
      const out = await paced(spec, systemPrompt, userPrompt, shape);
      consecutiveRateFails = 0;
      return out;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);

      // "High demand" (503) and other server hiccups pass. Try the other
      // models for this one call first (each has its own capacity), then
      // wait and retry this one — but keep every model in the chain.
      // Treating a 503 as "out of quota" dropped every Gemini model in turn
      // and skipped 20 venues in one run; waiting 15s+45s on each busy call
      // first ran the Dec 4 2026 scan past its hour.
      if (isTransient(msg)) {
        console.warn(`   ${spec.provider}:${spec.model} busy (${msg.slice(0, 160)})`);
        for (const other of CHAIN.slice(idx + 1)) {
          try {
            console.warn(`   trying ${other.provider}:${other.model} for this one`);
            const out = await paced(other, systemPrompt, userPrompt, shape);
            consecutiveRateFails = 0;
            return out;
          } catch {
            /* next */
          }
        }
        for (const wait of TRANSIENT_WAITS_MS) {
          console.warn(`   every model busy; retrying ${spec.provider}:${spec.model} in ${wait / 1000}s`);
          await sleep(wait);
          try {
            const out = await paced(spec, systemPrompt, userPrompt, shape);
            consecutiveRateFails = 0;
            return out;
          } catch (again) {
            if (!isTransient(again instanceof Error ? again.message : String(again))) break;
          }
        }
        return null; // skip this page; every model stays in the chain
      }

      // This one page or newsletter is bigger than the model takes in one
      // request. Skip it; the provider is fine for everything else.
      if (/\b413\b|tokens_limit_reached|request body too large|too many tokens in request/i.test(msg)) {
        console.warn(`   ${spec.provider}:${spec.model} input too large — skipping this one (${msg.slice(0, 160)})`);
        return null;
      }

      // No access (bad key, unpaid plan: Cerebras answered 402 for weeks) or
      // the day's quota is spent: waiting won't help, so move on now instead
      // of backing off and retrying.
      if (/^(401|402|403)\b/.test(msg) || /per 86400s|per day|daily/i.test(msg)) {
        console.warn(
          `   ${spec.provider}:${spec.model} unavailable for this run (${msg.slice(0, 240)})` +
            (idx + 1 < CHAIN.length ? ` — trying ${CHAIN[idx + 1]!.provider}:${CHAIN[idx + 1]!.model}` : ""),
        );
        idx += 1;
        continue;
      }

      // Rate limit on a hosted (non-Gemini) provider is temporary. Wait long
      // enough for the window to clear (a full minute for a TPM cap), retry
      // the same provider once, then skip this venue but keep the provider.
      if (isQuotaError(msg) && spec.provider !== "gemini") {
        consecutiveRateFails += 1;
        if (consecutiveRateFails >= MAX_CONSECUTIVE_RATE_FAILS) {
          console.warn(`   ${spec.provider} rate-limited repeatedly — dropping it for this run`);
          idx += 1;
          continue;
        }
        const backoff = isPerMinuteLimit(msg)
          ? PER_MINUTE_BACKOFF_MS
          : CONGESTION_BACKOFF_MS;
        console.warn(`   rate-limited on ${spec.provider} (${msg.slice(0, 120)}); backing off ${backoff / 1000}s`);
        await sleep(backoff);
        try {
          const out = await paced(spec, systemPrompt, userPrompt, shape);
          consecutiveRateFails = 0;
          return out;
        } catch {
          return null; // skip this venue; provider stays in the chain
        }
      }

      // Gemini quota is a hard daily cap; other errors are model/network —
      // either way, advance to the next model in the chain.
      if (idx + 1 < CHAIN.length) {
        console.warn(
          `   ${spec.provider}:${spec.model} unavailable (${msg.slice(0, 240)}) — trying ${CHAIN[idx + 1]!.provider}:${CHAIN[idx + 1]!.model}`,
        );
      } else {
        console.warn(`   all LLM providers exhausted — LLM disabled for rest of run`);
      }
      idx += 1;
    }
  }
  return null;
}
