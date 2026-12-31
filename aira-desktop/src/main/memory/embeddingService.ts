import type { AppSettings } from '../../shared/types';
import type { AiraDatabase } from '../db/database';
import type { KeyVault } from '../security/vault';
import { l2Normalize } from './embedder';

export const GEMINI_EMBED_MODEL = 'gemini-embedding-001';
export const OPENAI_EMBED_MODEL = 'text-embedding-3-small';
export const NEURAL_EMBED_DIM = 512;
export const OLLAMA_EMBED_CANDIDATES = [
  'nomic-embed-text',
  'bge-m3',
  'mxbai-embed-large',
  'all-minilm',
];

const QUERY_TIMEOUT_MS = 650;
const BATCH_TIMEOUT_MS = 8_000;
const CIRCUIT_BREAKER_MS = 60_000;
const BACKFILL_COOLDOWN_MS = 30_000;
const BACKFILL_BATCH_SIZE = 20;
const LRU_MAX = 32;
const LRU_TTL_MS = 10 * 60_000;

export interface NeuralEmbedTarget {
  provider: 'gemini' | 'openai' | 'ollama';
  model: string;
  modelTag: string;
}

export interface EmbedQueryResult {
  vector: Float32Array;
  model: string;
}

export interface EmbedBatchResult {
  vectors: Float32Array[];
  model: string;
}

export interface EmbeddingServiceOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  queryTimeoutMs?: number;
  batchTimeoutMs?: number;
}

interface CacheEntry {
  vector: Float32Array;
  model: string;
  expiresAt: number;
}

function getOllamaOrigin(rawBaseUrl: string): string {
  const clean = (rawBaseUrl || 'http://127.0.0.1:11434/v1').trim().replace(/\/+$/, '');
  return clean.replace(/\/v\d+$/i, '');
}

function getGeminiBaseUrl(rawBaseUrl?: string): string {
  const clean = (rawBaseUrl || 'https://generativelanguage.googleapis.com/v1beta')
    .trim()
    .replace(/\/+$/, '');
  return clean.includes('generativelanguage.googleapis.com')
    ? clean
    : 'https://generativelanguage.googleapis.com/v1beta';
}

function toNormalizedFloat32(values: number[]): Float32Array {
  return l2Normalize(new Float32Array(values));
}

/**
 * Layanan Embedding Hybrid Otomatis (tanpa ONNX):
 * - Memilih 1 Primary Neural Provider yang konsisten: Gemini → OpenAI → Ollama (jika aktif).
 * - Tidak pernah fallback query ke neural provider lain (mencegah vector space mismatch & ping-pong).
 * - Timeout keras 650ms, Circuit Breaker 60s, LRU cache 32 query, & lazy batch backfill 20 memori/req.
 */
export class EmbeddingService {
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly queryTimeoutMs: number;
  private readonly batchTimeoutMs: number;

  private failStreak = 0;
  private circuitOpenUntil = 0;
  private lru = new Map<string, CacheEntry>();

  private cachedOllamaModel: string | null = null;
  private lastOllamaProbeAt = 0;
  private ollamaProbing = false;

  private backfillRunning = new Set<string>();
  private lastBackfillAt = new Map<string, number>();

  constructor(opts: EmbeddingServiceOptions = {}) {
    this.fetchFn = opts.fetchFn ?? fetch;
    this.nowFn = opts.nowFn ?? (() => Date.now());
    this.queryTimeoutMs = opts.queryTimeoutMs ?? QUERY_TIMEOUT_MS;
    this.batchTimeoutMs = opts.batchTimeoutMs ?? BATCH_TIMEOUT_MS;
  }

  isCircuitOpen(): boolean {
    return this.failStreak >= 2 && this.nowFn() < this.circuitOpenUntil;
  }

  resetCircuit(): void {
    this.failStreak = 0;
    this.circuitOpenUntil = 0;
  }

  private recordFailure(): void {
    this.failStreak++;
    if (this.failStreak >= 2) {
      this.circuitOpenUntil = this.nowFn() + CIRCUIT_BREAKER_MS;
    }
  }

  private recordSuccess(): void {
    this.failStreak = 0;
    this.circuitOpenUntil = 0;
  }

  private getCached(cacheKey: string): EmbedQueryResult | null {
    const entry = this.lru.get(cacheKey);
    if (!entry) return null;
    if (entry.expiresAt <= this.nowFn()) {
      this.lru.delete(cacheKey);
      return null;
    }
    // Refresh recency
    this.lru.delete(cacheKey);
    this.lru.set(cacheKey, entry);
    return { vector: entry.vector, model: entry.model };
  }

  private setCached(cacheKey: string, vector: Float32Array, model: string): void {
    if (this.lru.has(cacheKey)) this.lru.delete(cacheKey);
    this.lru.set(cacheKey, {
      vector,
      model,
      expiresAt: this.nowFn() + LRU_TTL_MS,
    });
    if (this.lru.size > LRU_MAX) {
      const oldest = this.lru.keys().next().value;
      if (oldest !== undefined) this.lru.delete(oldest);
    }
  }

  /**
   * Menentukan 1 Primary Neural Provider konsisten.
   * Mengembalikan null jika mode 'local' atau belum ada provider neural tersedia.
   */
  resolvePrimaryTarget(settings: AppSettings, vault: KeyVault): NeuralEmbedTarget | null {
    const mode = settings.embeddingProvider;
    if (mode === 'local') return null;

    const status = vault.getStatus();
    const hasGemini = (status.gemini?.length ?? 0) > 0;
    const hasOpenai = (status.openai?.length ?? 0) > 0;

    if (mode === 'gemini') {
      return hasGemini
        ? {
            provider: 'gemini',
            model: GEMINI_EMBED_MODEL,
            modelTag: `gemini:${GEMINI_EMBED_MODEL}:${NEURAL_EMBED_DIM}`,
          }
        : null;
    }
    if (mode === 'openai') {
      return hasOpenai
        ? {
            provider: 'openai',
            model: OPENAI_EMBED_MODEL,
            modelTag: `openai:${OPENAI_EMBED_MODEL}:${NEURAL_EMBED_DIM}`,
          }
        : null;
    }
    if (mode === 'ollama') {
      const m = this.cachedOllamaModel;
      return m ? { provider: 'ollama', model: m, modelTag: `ollama:${m}` } : null;
    }

    // Mode 'auto': Gemini → OpenAI → Ollama (hanya bila LLM aktif Ollama & embed model terdeteksi)
    if (hasGemini) {
      return {
        provider: 'gemini',
        model: GEMINI_EMBED_MODEL,
        modelTag: `gemini:${GEMINI_EMBED_MODEL}:${NEURAL_EMBED_DIM}`,
      };
    }
    if (hasOpenai) {
      return {
        provider: 'openai',
        model: OPENAI_EMBED_MODEL,
        modelTag: `openai:${OPENAI_EMBED_MODEL}:${NEURAL_EMBED_DIM}`,
      };
    }
    if (settings.llm.provider === 'ollama') {
      this.probeOllamaModelInBackground(settings.llm.baseUrl);
      if (this.cachedOllamaModel) {
        return {
          provider: 'ollama',
          model: this.cachedOllamaModel,
          modelTag: `ollama:${this.cachedOllamaModel}`,
        };
      }
    }
    return null;
  }

  private probeOllamaModelInBackground(rawBaseUrl: string): void {
    const now = this.nowFn();
    if (this.ollamaProbing || now - this.lastOllamaProbeAt < 60_000) return;
    this.ollamaProbing = true;
    this.lastOllamaProbeAt = now;

    const origin = getOllamaOrigin(rawBaseUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    void this.fetchFn(`${origin}/api/tags`, { signal: controller.signal })
      .then(async (resp) => {
        if (!resp.ok) return;
        const data = (await resp.json()) as { models?: Array<{ name?: string; model?: string }> };
        const names = (data.models ?? []).map((m) => (m.name || m.model || '').toLowerCase());
        const matched = OLLAMA_EMBED_CANDIDATES.find((cand) =>
          names.some((n) => n === cand || n.startsWith(`${cand}:`))
        );
        this.cachedOllamaModel = matched ?? null;
      })
      .catch(() => {
        this.cachedOllamaModel = null;
      })
      .finally(() => {
        clearTimeout(timer);
        this.ollamaProbing = false;
      });
  }

  async embedQuery(
    text: string,
    settings: AppSettings,
    vault: KeyVault,
    callerSignal?: AbortSignal
  ): Promise<EmbedQueryResult | null> {
    const clean = text.trim();
    if (!clean) return null;

    const target = this.resolvePrimaryTarget(settings, vault);
    if (!target || this.isCircuitOpen()) return null;

    const cacheKey = `${target.modelTag}::${clean.toLowerCase()}`;
    const hit = this.getCached(cacheKey);
    if (hit) return hit;

    const deadline = this.nowFn() + this.queryTimeoutMs;
    const scope = `embed:${target.model}`;

    const tryKeys: Array<{ id: string; key: string }> =
      target.provider === 'gemini'
        ? vault.getOrderedKeys('gemini', scope).slice(0, 2)
        : target.provider === 'openai'
          ? vault.getOrderedKeys('openai', scope).slice(0, 2)
          : [{ id: 'ollama', key: '' }];

    if (tryKeys.length === 0) return null;

    for (const entry of tryKeys) {
      if (callerSignal?.aborted) return null;
      const remainingMs = deadline - this.nowFn();
      if (remainingMs < 40) break;

      const controller = new AbortController();
      const onCallerAbort = () => controller.abort();
      callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), remainingMs);

      try {
        let values: number[] | null = null;
        if (target.provider === 'gemini') {
          const base = getGeminiBaseUrl(settings.llm.baseUrl);
          const url = `${base}/models/${target.model}:embedContent?key=${encodeURIComponent(entry.key)}`;
          const resp = await this.fetchFn(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: `models/${target.model}`,
              content: { parts: [{ text: clean }] },
              taskType: 'RETRIEVAL_QUERY',
              outputDimensionality: NEURAL_EMBED_DIM,
            }),
            signal: controller.signal,
          });
          if (!resp.ok) {
            if ([401, 403, 429, 500, 502, 503, 504].includes(resp.status)) {
              const errText = await resp.text().catch(() => '');
              vault.markKeyError(entry.id, resp.status, scope, errText);
              continue;
            }
            this.recordFailure();
            return null;
          }
          const json = (await resp.json()) as { embedding?: { values?: number[] } };
          if (Array.isArray(json.embedding?.values) && json.embedding.values.length > 0) {
            values = json.embedding.values;
          }
        } else if (target.provider === 'openai') {
          const resp = await this.fetchFn('https://api.openai.com/v1/embeddings', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${entry.key}`,
            },
            body: JSON.stringify({
              model: target.model,
              input: clean,
              dimensions: NEURAL_EMBED_DIM,
            }),
            signal: controller.signal,
          });
          if (!resp.ok) {
            if ([401, 403, 429, 500, 502, 503, 504].includes(resp.status)) {
              const errText = await resp.text().catch(() => '');
              vault.markKeyError(entry.id, resp.status, scope, errText);
              continue;
            }
            this.recordFailure();
            return null;
          }
          const json = (await resp.json()) as { data?: Array<{ embedding?: number[] }> };
          const emb = json.data?.[0]?.embedding;
          if (Array.isArray(emb) && emb.length > 0) values = emb;
        } else {
          const origin = getOllamaOrigin(settings.llm.baseUrl);
          const resp = await this.fetchFn(`${origin}/api/embed`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: target.model, input: clean }),
            signal: controller.signal,
          });
          if (!resp.ok) {
            this.recordFailure();
            return null;
          }
          const json = (await resp.json()) as { embeddings?: number[][] };
          const emb = json.embeddings?.[0];
          if (Array.isArray(emb) && emb.length > 0) values = emb;
        }

        if (values) {
          const vector = toNormalizedFloat32(values);
          this.recordSuccess();
          this.setCached(cacheKey, vector, target.modelTag);
          return { vector, model: target.modelTag };
        }
      } catch {
        // Timeout / network failure — tidak retry provider neural lain!
        if (callerSignal?.aborted) return null;
      } finally {
        clearTimeout(timer);
        callerSignal?.removeEventListener('abort', onCallerAbort);
      }
    }

    this.recordFailure();
    return null;
  }

  async embedDocumentsBatch(
    texts: string[],
    settings: AppSettings,
    vault: KeyVault
  ): Promise<EmbedBatchResult | null> {
    if (texts.length === 0) return null;
    const target = this.resolvePrimaryTarget(settings, vault);
    if (!target || this.isCircuitOpen()) return null;

    const scope = `embed:${target.model}`;
    const candidateKey =
      target.provider === 'gemini'
        ? vault.getOrderedKeys('gemini', scope)[0]
        : target.provider === 'openai'
          ? vault.getOrderedKeys('openai', scope)[0]
          : { id: 'ollama', key: '' };

    if (!candidateKey) return null;
    if (target.provider !== 'ollama' && !vault.isKeyHealthy(candidateKey.id, scope)) {
      return null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.batchTimeoutMs);

    try {
      if (target.provider === 'gemini') {
        const base = getGeminiBaseUrl(settings.llm.baseUrl);
        const url = `${base}/models/${target.model}:batchEmbedContents?key=${encodeURIComponent(candidateKey.key)}`;
        const resp = await this.fetchFn(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requests: texts.map((text) => ({
              model: `models/${target.model}`,
              content: { parts: [{ text }] },
              taskType: 'RETRIEVAL_DOCUMENT',
              outputDimensionality: NEURAL_EMBED_DIM,
            })),
          }),
          signal: controller.signal,
        });
        if (!resp.ok) {
          if ([401, 403, 429, 500, 502, 503, 504].includes(resp.status)) {
            const errText = await resp.text().catch(() => '');
            vault.markKeyError(candidateKey.id, resp.status, scope, errText);
          }
          this.recordFailure();
          return null;
        }
        const json = (await resp.json()) as { embeddings?: Array<{ values?: number[] }> };
        const embs = json.embeddings ?? [];
        if (embs.length !== texts.length) return null;
        const vectors = embs.map((e) =>
          Array.isArray(e.values) && e.values.length > 0 ? toNormalizedFloat32(e.values) : null
        );
        if (vectors.some((v) => v === null)) return null;
        this.recordSuccess();
        return { vectors: vectors as Float32Array[], model: target.modelTag };
      }

      if (target.provider === 'openai') {
        const resp = await this.fetchFn('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${candidateKey.key}`,
          },
          body: JSON.stringify({
            model: target.model,
            input: texts,
            dimensions: NEURAL_EMBED_DIM,
          }),
          signal: controller.signal,
        });
        if (!resp.ok) {
          if ([401, 403, 429, 500, 502, 503, 504].includes(resp.status)) {
            const errText = await resp.text().catch(() => '');
            vault.markKeyError(candidateKey.id, resp.status, scope, errText);
          }
          this.recordFailure();
          return null;
        }
        const json = (await resp.json()) as { data?: Array<{ index?: number; embedding?: number[] }> };
        const rows = [...(json.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        if (rows.length !== texts.length) return null;
        const vectors = rows.map((r) =>
          Array.isArray(r.embedding) && r.embedding.length > 0 ? toNormalizedFloat32(r.embedding) : null
        );
        if (vectors.some((v) => v === null)) return null;
        this.recordSuccess();
        return { vectors: vectors as Float32Array[], model: target.modelTag };
      }

      // Ollama batch embed
      const origin = getOllamaOrigin(settings.llm.baseUrl);
      const resp = await this.fetchFn(`${origin}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: target.model, input: texts }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        this.recordFailure();
        return null;
      }
      const json = (await resp.json()) as { embeddings?: number[][] };
      const embs = json.embeddings ?? [];
      if (embs.length !== texts.length) return null;
      const vectors = embs.map((e) => (Array.isArray(e) && e.length > 0 ? toNormalizedFloat32(e) : null));
      if (vectors.some((v) => v === null)) return null;
      this.recordSuccess();
      return { vectors: vectors as Float32Array[], model: target.modelTag };
    } catch {
      this.recordFailure();
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Lazy Batch Backfill di background:
   * - Maks 1 batch (20 memori) per 30 detik per karakter.
   * - Otomatis berhenti bila offline / circuit open / key sedang cooldown.
   */
  scheduleBackgroundBackfill(characterId: string, db: AiraDatabase, vault: KeyVault): void {
    const now = this.nowFn();
    if (this.backfillRunning.has(characterId)) return;
    if (now - (this.lastBackfillAt.get(characterId) ?? 0) < BACKFILL_COOLDOWN_MS) return;

    const settings = db.getSettings();
    const target = this.resolvePrimaryTarget(settings, vault);
    if (!target || this.isCircuitOpen()) return;

    const pending = db.getMemoriesNeedingEmbedding(characterId, target.modelTag, BACKFILL_BATCH_SIZE);
    if (pending.length === 0) return;

    this.backfillRunning.add(characterId);
    this.lastBackfillAt.set(characterId, now);

    void this.runBackfill(pending, settings, db, vault).finally(() => {
      this.backfillRunning.delete(characterId);
    });
  }

  async runBackfill(
    pending: Array<{ id: number; canonicalKey: string | null; content: string }>,
    settings: AppSettings,
    db: AiraDatabase,
    vault: KeyVault
  ): Promise<number> {
    if (pending.length === 0) return 0;
    const texts = pending.map((m) => `${m.canonicalKey ? `${m.canonicalKey}: ` : ''}${m.content}`);
    const batch = await this.embedDocumentsBatch(texts, settings, vault);
    if (!batch) return 0;

    let updated = 0;
    for (let i = 0; i < pending.length; i++) {
      const vec = batch.vectors[i];
      if (!vec) continue;
      db.updateMemoryEmbedding(pending[i].id, vec, batch.model);
      updated++;
    }
    return updated;
  }
}
