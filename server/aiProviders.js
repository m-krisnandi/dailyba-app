/**
 * Shared helpers for the optional OpenAI-compatible fallback provider.
 * Mirrors the kanarau setup: AI_FALLBACK_BASE_URL / AI_FALLBACK_API_KEY / AI_FALLBACK_MODEL.
 */

const DEFAULT_FALLBACK_BASE_URL = 'https://router.ariaseta.com/v1';
const DEFAULT_FALLBACK_MODEL = 'deepseek-v4.1-flash-1017';

function getFallbackConfig() {
  const baseUrl = (process.env.AI_FALLBACK_BASE_URL || DEFAULT_FALLBACK_BASE_URL).trim().replace(/\/+$/, '');
  const apiKey = (process.env.AI_FALLBACK_API_KEY || '').trim();
  const model = (process.env.AI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL).trim();
  return { baseUrl, apiKey, model, enabled: Boolean(baseUrl && apiKey && model) };
}

/**
 * Sends an OpenAI-style chat completion to the fallback provider and returns the raw answer.
 * `messages` content may be a string or an array of OpenAI content parts (text + image_url).
 */
async function callFallbackChat({ messages, temperature = 0.1, maxTokens = 1200, timeoutMs = 15000 }) {
  const { baseUrl, apiKey, model, enabled } = getFallbackConfig();
  if (!enabled) throw new Error('AI fallback is not configured');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' }
      })
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`AI fallback HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text || !String(text).trim()) {
      throw new Error('AI fallback returned an empty answer');
    }
    return { text: String(text), model };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Parses model output that may be wrapped in markdown fences or extra prose.
 */
function parseJsonLoose(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string') throw new Error('AI returned no JSON');

  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('AI returned malformed JSON');
  }
}

/**
 * Accepts "35.520", "1,234,567", 35520 or "Rp 35.520" and returns a number.
 */
function coerceAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value === null || value === undefined) return 0;
  if (typeof value !== 'string') {
    const direct = Number(value);
    return Number.isFinite(direct) ? direct : 0;
  }

  const s = value.trim().replace(/[^\d.,-]/g, '');
  if (!s) return 0;

  if (/^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
    return Number(s.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) {
    return Number(s.replace(/[.,]/g, '')) || 0;
  }
  return Number(s.replace(/,/g, '')) || 0;
}

module.exports = {
  getFallbackConfig,
  callFallbackChat,
  parseJsonLoose,
  coerceAmount,
  DEFAULT_FALLBACK_BASE_URL,
  DEFAULT_FALLBACK_MODEL
};
