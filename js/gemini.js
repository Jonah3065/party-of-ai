/** One Gemini call per round. The key stays in localStorage and is sent only to Google. */

export const DEFAULT_MODEL = "gemini-3.8-flash";
export const MODEL_CHOICES = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];

const BACKOFF_MS = [2000, 5000, 12000, 30000];

export function friendlyAiError(error) {
  const message = String(error?.message || error || "The request failed.");
  if (error?.name === "AbortError") return "Stopped.";
  if (/offline|network|failed to fetch/i.test(message)) {
    return "You appear to be offline. The table needs a connection for the players to answer. Your notes stay on this device.";
  }
  if (/api key|API_KEY_INVALID|permission|unauth/i.test(message)) {
    return "Google rejected that API key. Check it in Settings, then try Test key.";
  }
  if (/not found|404|model/i.test(message) && /model|not found/i.test(message)) {
    return `That model name was not found. Try ${MODEL_CHOICES.join(" or ")}.`;
  }
  if (error?.rateLimit) return message;
  return message.replace(/key=[^&\s]+/gi, "key=…");
}

export function isRateLimit(status, body) {
  if (status === 429) return true;
  const text = `${status} ${JSON.stringify(body || {})}`.toLowerCase();
  return text.includes("resource_exhausted") || text.includes("rate limit") || text.includes("too many requests") || text.includes("quota");
}

export async function generateJson({
  apiKey,
  model = DEFAULT_MODEL,
  system,
  prompt,
  schema,
  temperature = 0.9,
  maxOutputTokens = 2048,
  signal,
  onRetry,
}) {
  if (!apiKey) {
    const error = new Error("Add a free Gemini API key in Settings first.");
    error.code = "no-key";
    throw error;
  }
  let lastError = null;
  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
    try {
      return await callCompatible({ apiKey, model, system, prompt, schema, temperature, maxOutputTokens, signal });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      lastError = error;
      if (!error.rateLimit || attempt === BACKOFF_MS.length) throw error;
      const wait = BACKOFF_MS[attempt];
      onRetry?.({ attempt: attempt + 1, wait, max: BACKOFF_MS.length });
      await waitMs(wait, signal);
    }
  }
  throw lastError || new Error("The request failed.");
}

async function callCompatible(options) {
  try {
    return await callOnce({ ...options, useSchema: true, useThinking: true });
  } catch (error) {
    if (error.name === "AbortError" || error.rateLimit || (!error.schemaRejected && !error.thinkingRejected)) throw error;
    try {
      return await callOnce({
        ...options,
        useSchema: !error.schemaRejected,
        useThinking: !error.thinkingRejected,
      });
    } catch (second) {
      if (second.schemaRejected || second.thinkingRejected) {
        return callOnce({ ...options, useSchema: false, useThinking: false });
      }
      throw second;
    }
  }
}

async function callOnce({ apiKey, model, system, prompt, schema, temperature, maxOutputTokens, signal, useSchema, useThinking }) {
  const generationConfig = {
    temperature,
    maxOutputTokens,
    responseMimeType: "application/json",
  };
  if (useSchema && schema) generationConfig.responseSchema = schema;
  if (useThinking) generationConfig.thinkingConfig = { thinkingLevel: "low" };
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig,
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  let response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    const wrapped = new Error(error.message || "Network error");
    wrapped.cause = error;
    throw wrapped;
  }
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    const message = data?.error?.message || `Gemini returned ${response.status}.`;
    const error = new Error(message);
    error.status = response.status;
    error.rateLimit = isRateLimit(response.status, data);
    if (response.status === 400 && useSchema && /schema|response_schema|unknown field|invalid/i.test(message)) error.schemaRejected = true;
    if (response.status === 400 && useThinking && /thinking/i.test(message)) error.thinkingRejected = true;
    throw error;
  }
  const blocked = data?.promptFeedback?.blockReason;
  if (blocked) {
    const error = new Error("The model declined that message. Try rephrasing the scene.");
    error.blocked = true;
    throw error;
  }
  const raw = extractText(data);
  if (!raw) {
    const reason = data?.candidates?.[0]?.finishReason;
    throw new Error(reason === "SAFETY" ? "The model declined that message. Try rephrasing the scene." : "The model returned an empty reply.");
  }
  try {
    return parseJson(raw);
  } catch {
    const error = new Error("The model did not return valid JSON.");
    error.raw = raw;
    throw error;
  }
}

export async function testApiKey(apiKey, model) {
  const data = await generateJson({
    apiKey,
    model: model || DEFAULT_MODEL,
    system: "Reply with JSON only.",
    prompt: "Confirm the connection.",
    schema: {
      type: "OBJECT",
      properties: { ok: { type: "BOOLEAN" } },
      required: ["ok"],
    },
    temperature: 0,
    maxOutputTokens: 64,
  });
  if (!data || data.ok !== true) throw new Error("The key worked, but the test reply was unexpected.");
  return true;
}

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.filter((part) => part && !part.thought && part.text).map((part) => part.text).join("");
}

function parseJson(raw) {
  const trimmed = String(raw).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("invalid json");
  }
}

function waitMs(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (!signal) return;
    const onAbort = () => {
      clearTimeout(timer);
      const error = new Error("Stopped.");
      error.name = "AbortError";
      reject(error);
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}
