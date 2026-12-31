import crypto from 'crypto';

interface CacheEntry {
  cacheName: string;
  createdAt: number;
  ttlSeconds: number;
}

const DEFAULT_TTL_SECONDS = 3600; // 1 jam
const REFRESH_MARGIN_SECONDS = 300; // refresh bila sisa < 5 menit
const MIN_PREFIX_CHARS = 3600; // ~1.024 token minimum Gemini explicit cache

/**
 * Gemini Explicit Context Cache per (keyId, model, prefixHash).
 * - Aman dipakai pada key Free Tier: jika API menolak caching (400/403/404),
 *   key langsung ditandai di `unsupportedKeys` dan otomatis lanjut memakai
 *   Implicit Prompt Caching tanpa memperlambat giliran berikutnya.
 */
export class LLMContextCache {
  private store = new Map<string, CacheEntry>();
  private unsupportedKeys = new Set<string>();

  private makeKey(keyId: string, model: string, staticPrefix: string): string {
    const hash = crypto.createHash('sha1').update(staticPrefix).digest('hex').slice(0, 12);
    return `${keyId}|${model}|${hash}`;
  }

  invalidateKey(keyId: string): void {
    const prefix = `${keyId}|`;
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) this.store.delete(k);
    }
    this.unsupportedKeys.delete(keyId);
  }

  clearAll(): void {
    this.store.clear();
    this.unsupportedKeys.clear();
  }

  async ensureGeminiCache(params: {
    baseUrl: string;
    apiKey: string;
    keyId: string;
    model: string;
    staticPrefix: string;
    signal?: AbortSignal;
  }): Promise<string | null> {
    if (this.unsupportedKeys.has(params.keyId)) return null;
    if (params.staticPrefix.length < MIN_PREFIX_CHARS) return null;

    const mapKey = this.makeKey(params.keyId, params.model, params.staticPrefix);
    const existing = this.store.get(mapKey);
    if (existing) {
      const remaining = existing.ttlSeconds - (Date.now() - existing.createdAt) / 1000;
      if (remaining > REFRESH_MARGIN_SECONDS) {
        return existing.cacheName;
      }
      this.store.delete(mapKey);
    }

    const base = params.baseUrl.replace(/\/+$/, '');
    const url = `${base}/cachedContents?key=${encodeURIComponent(params.apiKey)}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: `models/${params.model}`,
          systemInstruction: { parts: [{ text: params.staticPrefix }] },
          ttl: `${DEFAULT_TTL_SECONDS}s`,
        }),
        signal: params.signal ? AbortSignal.any([params.signal, controller.signal]) : controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!resp.ok) {
        // Free tier atau model yang tidak mendukung explicit cache → tandai agar tidak dicoba ulang terus
        if (resp.status === 400 || resp.status === 403 || resp.status === 404 || resp.status === 429) {
          this.unsupportedKeys.add(params.keyId);
        }
        return null;
      }

      const data = (await resp.json()) as { name?: string };
      if (!data.name) return null;

      this.store.set(mapKey, {
        cacheName: data.name,
        createdAt: Date.now(),
        ttlSeconds: DEFAULT_TTL_SECONDS,
      });
      return data.name;
    } catch {
      this.unsupportedKeys.add(params.keyId);
      return null;
    }
  }
}

export const llmContextCache = new LLMContextCache();
