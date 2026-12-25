import { config } from '../config.js';

type Provider = 'gemini' | 'groq' | 'openrouter';
const PRESETS: Record<Provider, { baseUrl: string; model: string; extra?: Record<string, unknown> }> = {
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.1-flash-lite' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b', extra: { reasoning_effort: 'low' } },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/free' },
};

const order = (Object.keys(PRESETS) as Provider[])
  .filter((p) => config.llm.keys[p])
  .sort((a, b) => Number(b === config.llm.provider) - Number(a === config.llm.provider));

const coolingUntil = new Map<Provider, number>();

export const llmEnabled = () => order.length > 0;
export const llmName = () => order[0] ?? 'none';

/** One chat completion, trying each configured provider. Returns null instead of throwing. */
export async function complete(system: string, user: string, opts: { maxTokens?: number; timeoutMs?: number } = {}): Promise<string | null> {
  for (const p of order) {
    if ((coolingUntil.get(p) ?? 0) > Date.now()) continue;
    const preset = PRESETS[p];
    const primary = p === order[0];
    try {
      const res = await fetch(`${(primary && config.llm.baseUrl) || preset.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.llm.keys[p]}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: (primary && config.llm.model) || preset.model,
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          max_tokens: opts.maxTokens ?? 700,
          temperature: 0.6,
          ...preset.extra,
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
      });
      if (!res.ok) {
        const wait = Number(res.headers.get('retry-after')) || (res.status === 429 ? 30 : 60);
        coolingUntil.set(p, Date.now() + wait * 1000);
        console.warn(`[llm] ${p} returned ${res.status}; pausing ${wait}s`);
        continue;
      }
      const body: any = await res.json();
      const text = body?.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    } catch (e) {
      console.warn(`[llm] ${p} failed: ${(e as Error).message}`);
    }
  }
  return null;
}

export function parseJson<T>(text: string | null): T | null {
  const match = text?.match(/[\[{][\s\S]*[\]}]/);
  if (!match) return null;
  try { return JSON.parse(match[0]) as T; } catch { return null; }
}

/** True when every digit sequence in `text` also appears in `source`. */
export function numbersGrounded(text: string, source: string): boolean {
  const allowed = new Set(source.match(/\d+(\.\d+)?/g) ?? []);
  return (text.match(/\d+(\.\d+)?/g) ?? []).every((n) => allowed.has(n));
}
