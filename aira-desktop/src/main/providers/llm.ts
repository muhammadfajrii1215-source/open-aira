import type { LLMProviderId, LLMSettings, VaultKeyName } from '../../shared/types';
import type { KeyVault } from '../security/vault';
import { llmContextCache } from './llmCache';

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  imageBase64?: string;
}

export interface SystemPromptParts {
  staticPrefix: string;
  dynamicContext: string;
}

export interface ProviderPreset {
  id: LLMProviderId;
  label: string;
  requiresApiKey: boolean;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  keyVaultName?: VaultKeyName;
  getKeyUrl?: string;
  description: string;
}

export const LLM_PRESETS: Record<LLMProviderId, ProviderPreset> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    requiresApiKey: true,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-2.0-flash'],
    keyVaultName: 'gemini',
    getKeyUrl: 'https://aistudio.google.com/apikey',
    description: 'Cepat, mendukung Vision + Gemini TTS (Round-Robin Multi-Key).',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (Lokal)',
    requiresApiKey: false,
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    suggestedModels: ['qwen2.5:7b', 'llama3.2:3b', 'gemma3:4b', 'mistral'],
    description: '100% gratis & offline di perangkatmu sendiri.',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    keyVaultName: 'groq',
    getKeyUrl: 'https://console.groq.com/keys',
    description: 'Inferensi super cepat dengan Free Tier.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    requiresApiKey: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    suggestedModels: ['openrouter/free', 'google/gemini-2.5-flash', 'anthropic/claude-3.5-haiku'],
    keyVaultName: 'openrouter',
    getKeyUrl: 'https://openrouter.ai/keys',
    description: 'Satu API key untuk puluhan model AI.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o'],
    keyVaultName: 'openai',
    getKeyUrl: 'https://platform.openai.com/api-keys',
    description: 'GPT-4o mini cepat dan mendukung Vision.',
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    requiresApiKey: false,
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    suggestedModels: [],
    keyVaultName: 'custom',
    description: 'LM Studio, vLLM, DeepSeek, atau endpoint OpenAI-compatible lain.',
  },
};

function extractHttpStatus(err: unknown): number | undefined {
  const msg = err instanceof Error ? err.message : String(err);
  const m = msg.match(/\bHTTP\s+(\d{3})\b/i);
  if (m) return Number(m[1]);
  if (/RESOURCE_EXHAUSTED|quota/i.test(msg)) return 429;
  return undefined;
}

function isRetryableKeyError(err: unknown): boolean {
  const code = extractHttpStatus(err);
  if (code && [401, 403, 429, 500, 502, 503, 504].includes(code)) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /RESOURCE_EXHAUSTED|quota|timeout|abort|ECONNRESET|ETIMEDOUT/i.test(msg);
}

/**
 * Normalisasi Base URL untuk provider OpenAI-compatible (Ollama/LM Studio/Custom).
 * Mis. `http://127.0.0.1:11434` otomatis dinormalisasi menjadi `http://127.0.0.1:11434/v1`.
 */
export function normalizeOpenAIBaseUrl(provider: LLMProviderId, rawBaseUrl: string): string {
  const fallback = LLM_PRESETS[provider]?.defaultBaseUrl ?? 'http://127.0.0.1:11434/v1';
  let url = (rawBaseUrl || fallback).trim().replace(/\/+$/, '');
  if ((provider === 'ollama' || provider === 'custom') && !/\/v\d+$/i.test(url)) {
    url = `${url}/v1`;
  }
  return url;
}

/**
 * Auto-detect daftar model yang sudah terinstall di Ollama / LM Studio / server lokal.
 */
export async function listLocalModels(
  provider: 'ollama' | 'custom',
  rawBaseUrl: string
): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const normalized = normalizeOpenAIBaseUrl(provider, rawBaseUrl);
  const origin = normalized.replace(/\/v\d+$/i, '');
  const urls =
    provider === 'ollama'
      ? [`${origin}/api/tags`, `${normalized}/models`]
      : [`${normalized}/models`, `${origin}/api/tags`];

  let lastErr = 'Tidak dapat terhubung ke server AI lokal.';
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) {
        lastErr = `HTTP ${resp.status} dari ${url}`;
        continue;
      }
      const data = (await resp.json()) as {
        models?: Array<{ name?: string; model?: string }>;
        data?: Array<{ id?: string }>;
      };
      const names = new Set<string>();
      for (const m of data.models ?? []) {
        if (m.name) names.add(m.name);
        else if (m.model) names.add(m.model);
      }
      for (const m of data.data ?? []) {
        if (m.id) names.add(m.id);
      }
      return { ok: true, models: Array.from(names) };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, models: [], error: lastErr };
}

/**
 * Streaming LLM dengan Sticky-Key (menjaga Prompt Cache tetap hangat!) dan
 * Failover otomatis antar key pada 1 provider.
 */
export async function* streamLLMChatWithPool(
  settings: LLMSettings,
  keys: Array<{ id: string; key: string }>,
  vault: KeyVault,
  messages: ProviderMessage[],
  signal: AbortSignal,
  promptParts?: SystemPromptParts
): AsyncGenerator<string> {
  const preset = LLM_PRESETS[settings.provider];
  const candidates = keys.length > 0 ? keys : preset.requiresApiKey ? [] : [{ id: 'local', key: '' }];
  if (candidates.length === 0) {
    throw new Error(`API key ${preset.label} belum diatur di Settings.`);
  }

  let lastErr: Error | null = null;
  const maxAttempts = Math.min(candidates.length, 5);

  for (let i = 0; i < maxAttempts; i++) {
    const entry = candidates[i];
    if (signal.aborted) return;
    let yielded = false;
    try {
      const gen =
        settings.provider === 'gemini'
          ? streamGemini(settings, entry, messages, signal, promptParts)
          : streamOpenAICompatible(settings, entry.key, messages, signal);

      for await (const chunk of gen) {
        yielded = true;
        yield chunk;
      }
      return;
    } catch (err) {
      if (signal.aborted) return;
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (yielded) throw lastErr; // Jangan ulang jika teks sudah mulai dikirim ke UI
      if (entry.id !== 'local' && isRetryableKeyError(lastErr)) {
        vault.markKeyError(entry.id, extractHttpStatus(lastErr));
      }
    }
  }

  if (lastErr) throw lastErr;
}

/**
 * Cross-Provider Failover Pool (Gemini -> Groq -> OpenAI -> OpenRouter -> Ollama):
 * Mencoba provider utama beserta seluruh key sehatnya dulu, lalu otomatis pindah
 * ke provider cadangan di `settings.fallbackChain` bila seluruh key utama habis/gagal.
 */
export async function* streamLLMChatWithFailover(
  settings: LLMSettings,
  vault: KeyVault,
  messages: ProviderMessage[],
  signal: AbortSignal,
  promptParts?: SystemPromptParts
): AsyncGenerator<{ chunk: string; providerUsed: LLMProviderId }> {
  const targets: LLMSettings[] = [settings];
  for (const slot of settings.fallbackChain ?? []) {
    if (!slot.enabled) continue;
    if (slot.provider === settings.provider && slot.model === settings.model) continue;
    const preset = LLM_PRESETS[slot.provider];
    targets.push({
      provider: slot.provider,
      model: slot.model || preset.defaultModel,
      baseUrl: slot.baseUrl || preset.defaultBaseUrl,
      temperature: settings.temperature,
      enableContextCache: settings.enableContextCache,
    });
  }

  let lastErr: Error | null = null;
  for (const target of targets) {
    if (signal.aborted) return;
    const preset = LLM_PRESETS[target.provider];
    const keys = preset.keyVaultName ? vault.getOrderedKeys(preset.keyVaultName) : [];
    if (preset.requiresApiKey && keys.length === 0) continue;

    let yielded = false;
    try {
      for await (const chunk of streamLLMChatWithPool(target, keys, vault, messages, signal, promptParts)) {
        yielded = true;
        yield { chunk, providerUsed: target.provider };
      }
      return;
    } catch (err) {
      if (signal.aborted) return;
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (yielded) throw lastErr;
    }
  }

  if (lastErr) throw lastErr;
  throw new Error('Tidak ada provider AI aktif dengan API key valid. Periksa Pengaturan → AI & Providers.');
}

export async function completeLLMOnceWithPool(
  settings: LLMSettings,
  keys: Array<{ id: string; key: string }>,
  vault: KeyVault,
  messages: ProviderMessage[],
  signal?: AbortSignal
): Promise<string> {
  let out = '';
  const controller = new AbortController();
  const sig = signal ?? controller.signal;
  for await (const chunk of streamLLMChatWithPool(settings, keys, vault, messages, sig)) {
    out += chunk;
  }
  return out.trim();
}

export async function testLLMConnection(
  settings: LLMSettings,
  keys: Array<{ id: string; key: string }>,
  vault: KeyVault
): Promise<{ ok: boolean; error?: string; latencyMs?: number }> {
  const started = Date.now();
  const isLocal = settings.provider === 'ollama' || settings.provider === 'custom';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), isLocal ? 35_000 : 15_000);
  try {
    const preset = LLM_PRESETS[settings.provider];
    if (preset.requiresApiKey && keys.length === 0) {
      return { ok: false, error: `API key ${preset.label} belum diisi.` };
    }
    const text = await completeLLMOnceWithPool(
      { ...settings, temperature: 0 },
      keys,
      vault,
      [{ role: 'user', content: 'Balas hanya dengan kata: OK' }],
      controller.signal
    );
    if (!text) return { ok: false, error: 'Respons kosong dari provider.' };
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg.slice(0, 240) };
  } finally {
    clearTimeout(timer);
  }
}

async function* streamGemini(
  settings: LLMSettings,
  keyEntry: { id: string; key: string },
  messages: ProviderMessage[],
  signal: AbortSignal,
  promptParts?: SystemPromptParts
): AsyncGenerator<string> {
  const key = keyEntry.key.trim();
  if (!key) throw new Error('API key Gemini belum diatur di Settings.');
  const model = settings.model || LLM_PRESETS.gemini.defaultModel;
  const base = (settings.baseUrl || LLM_PRESETS.gemini.defaultBaseUrl).replace(/\/+$/, '');
  const url = `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;

  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const parts: Array<Record<string, unknown>> = [{ text: m.content }];
      if (m.imageBase64) {
        const match = m.imageBase64.match(/^data:(image\/[\w.+-]+);base64,/i);
        const mimeType = match ? match[1] : 'image/jpeg';
        const cleanB64 = match ? m.imageBase64.slice(match[0].length) : m.imageBase64;
        parts.push({ inline_data: { mime_type: mimeType, data: cleanB64 } });
      }
      return { role: m.role === 'assistant' ? 'model' : 'user', parts };
    });

  const generationConfig: Record<string, unknown> = {
    temperature: settings.temperature ?? 0.8,
    maxOutputTokens: 900,
  };
  // Zero/Minimal thinking latency agar TTFT super cepat!
  if (model.includes('2.5')) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  } else if (model.includes('3.5') || model.includes('3.8')) {
    generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig,
    safetySettings: [
      { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
    ],
  };

  // Explicit Context Cache (opsional, auto-skip jika key tidak mendukung) + Implicit Prefix Split
  if (promptParts?.staticPrefix) {
    let cachedContent: string | null = null;
    if (settings.enableContextCache !== false && keyEntry.id !== 'local') {
      cachedContent = await llmContextCache.ensureGeminiCache({
        baseUrl: base,
        apiKey: key,
        keyId: keyEntry.id,
        model,
        staticPrefix: promptParts.staticPrefix,
        signal,
      });
    }
    if (cachedContent) {
      body.cachedContent = cachedContent;
      if (promptParts.dynamicContext.trim()) {
        body.systemInstruction = { parts: [{ text: promptParts.dynamicContext }] };
      }
    } else {
      // Implicit Prompt Caching: pisah staticPart & dynamicPart agar prefix 100% identik antar turn
      const sysParts: Array<{ text: string }> = [{ text: promptParts.staticPrefix }];
      if (promptParts.dynamicContext.trim()) sysParts.push({ text: promptParts.dynamicContext });
      body.systemInstruction = { parts: sysParts };
    }
  } else {
    const systemParts = messages
      .filter((m) => m.role === 'system')
      .map((m) => ({ text: m.content }));
    if (systemParts.length > 0) {
      body.systemInstruction = { parts: systemParts };
    }
  }

  const reqController = new AbortController();
  const ttftTimer = setTimeout(() => reqController.abort(), 12_000);
  const combinedSignal = AbortSignal.any([signal, reqController.signal]);

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: combinedSignal,
    });
  } finally {
    clearTimeout(ttftTimer);
  }

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Gemini HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  if (!resp.body) throw new Error('Stream Gemini kosong.');

  for await (const dataLine of readSseLines(resp.body)) {
    if (dataLine === '[DONE]') break;
    try {
      const parsed = JSON.parse(dataLine) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      };
      const parts = parsed.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.thought) continue;
        if (part.text) yield part.text;
      }
    } catch {
      /* lewati chunk parsial */
    }
  }
}

async function* streamOpenAICompatible(
  settings: LLMSettings,
  apiKey: string,
  messages: ProviderMessage[],
  signal: AbortSignal
): AsyncGenerator<string> {
  const preset = LLM_PRESETS[settings.provider];
  const base = normalizeOpenAIBaseUrl(settings.provider, settings.baseUrl);
  const model = settings.model || preset.defaultModel;
  const isLocal = settings.provider === 'ollama' || settings.provider === 'custom';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;

  const buildApiMessages = (includeImages: boolean) =>
    messages.map((m) => {
      if (includeImages && m.imageBase64 && m.role === 'user') {
        const dataUrl = m.imageBase64.startsWith('data:')
          ? m.imageBase64
          : `data:image/jpeg;base64,${m.imageBase64}`;
        return {
          role: m.role,
          content: [
            { type: 'text', text: m.content },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        };
      }
      return { role: m.role, content: m.content };
    });

  const hasImage = messages.some((m) => Boolean(m.imageBase64));

  const callEndpoint = async (includeImages: boolean): Promise<Response> => {
    const reqController = new AbortController();
    const timer = setTimeout(() => reqController.abort(), isLocal ? 35_000 : 12_000);
    try {
      return await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: buildApiMessages(includeImages),
          temperature: settings.temperature ?? 0.8,
          max_tokens: 900,
          stream: true,
        }),
        signal: AbortSignal.any([signal, reqController.signal]),
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let resp = await callEndpoint(hasImage);
  // Graceful fallback bila model lokal (Ollama/LM Studio) tidak mendukung Vision
  if (!resp.ok && hasImage && isLocal && (resp.status === 400 || resp.status === 422)) {
    resp = await callEndpoint(false);
  }

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`${preset.label} HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  if (!resp.body) throw new Error(`Stream ${preset.label} kosong.`);

  for await (const dataLine of readSseLines(resp.body)) {
    if (dataLine === '[DONE]') break;
    try {
      const parsed = JSON.parse(dataLine) as {
        choices?: Array<{ delta?: { content?: string } }>;
      };
      const delta = parsed.choices?.[0]?.delta?.content;
      if (delta) yield delta;
    } catch {
      /* lewati chunk parsial */
    }
  }
}

async function* readSseLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          const payload = trimmed.slice(5).trim();
          if (payload) yield payload;
        }
      }
    }
    if (buffer.trim().startsWith('data:')) {
      const payload = buffer.trim().slice(5).trim();
      if (payload) yield payload;
    }
  } finally {
    reader.releaseLock();
  }
}
