import { describe, expect, it, vi } from 'vitest';
import { AiraDatabase, DEFAULT_CHARACTER_ID, DEFAULT_SETTINGS } from '../src/main/db/database';
import { KeyVault, type VaultCipherAdapter } from '../src/main/security/vault';
import {
  LOCAL_EMBED_MODEL,
  computeLocalEmbedding,
  normalizeNeuralCosine,
  scoreMemoryHybrid,
} from '../src/main/memory/embedder';
import {
  EmbeddingService,
  GEMINI_EMBED_MODEL,
  NEURAL_EMBED_DIM,
  OPENAI_EMBED_MODEL,
} from '../src/main/memory/embeddingService';

const mockCipher: VaultCipherAdapter = {
  isEncryptionAvailable: () => false,
  encryptString: (s) => Buffer.from(s, 'utf-8'),
  decryptString: (b) => b.toString('utf-8'),
};

function makeVec(dim: number, index: number, val = 1): Float32Array {
  const v = new Float32Array(dim);
  v[index] = val;
  return v;
}

describe('Auto-Tiered Hybrid RAG (BM25 + Stopwords + Vector Isolation + Resilience)', () => {
  it('mengkalibrasi anisotropy cosine neural embedding dengan benar', () => {
    expect(normalizeNeuralCosine(0.35)).toBe(0);
    expect(normalizeNeuralCosine(0.42)).toBe(0);
    const strong = normalizeNeuralCosine(0.78);
    expect(strong).toBeGreaterThan(0.75);
    expect(strong).toBeLessThanOrEqual(1);
    expect(normalizeNeuralCosine(0.95)).toBe(1);
  });

  it('mengisolasi ruang vektor (tidak pernah membandingkan cosine Gemini vs OpenAI)', () => {
    const geminiVec = makeVec(NEURAL_EMBED_DIM, 0, 1);
    const openaiVec = makeVec(NEURAL_EMBED_DIM, 0, 1); // identik di angka, tapi beda ruang koordinat!
    const baseItem = {
      id: 1,
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'fact' as const,
      source: 'user_fact' as const,
      canonicalKey: 'rahasia',
      content: 'Angkasa luar berwarna ungu tua',
      importance: 0.7,
      emotionalWeight: 0,
      embeddingModel: `gemini:${GEMINI_EMBED_MODEL}:${NEURAL_EMBED_DIM}`,
      referencedCount: 0,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      updatedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };

    // Jika query memakai OpenAI untuk query yang sama sekali tidak nyambung: harus 0 (tidak boleh tertipu cosine=1.0!)
    const mismatched = scoreMemoryHybrid(
      'xyz unrelated completely different',
      openaiVec,
      { item: baseItem, embedding: geminiVec },
      Date.now(),
      { queryEmbeddingModel: `openai:${OPENAI_EMBED_MODEL}:${NEURAL_EMBED_DIM}` }
    );
    expect(mismatched).toBe(0);

    // Jika query memakai model Gemini yang COCOK: harus memberi skor tinggi!
    const matched = scoreMemoryHybrid(
      'xyz unrelated completely different',
      geminiVec,
      { item: baseItem, embedding: geminiVec },
      Date.now(),
      { queryEmbeddingModel: `gemini:${GEMINI_EMBED_MODEL}:${NEURAL_EMBED_DIM}` }
    );
    expect(matched).toBeGreaterThan(0.5);
  });

  it('BM25 + Stopwords meranking query pendek Indonesia dengan presisi tinggi & 0 noise', async () => {
    const db = await AiraDatabase.open(null);
    const rows = [
      { kind: 'fact' as const, key: 'nama', content: 'Nama user adalah Aji' },
      { kind: 'fact' as const, key: 'pekerjaan', content: 'User seorang developer software yang sering begadang coding' },
      { kind: 'fact' as const, key: 'makanan_favorit', content: 'User paling suka mie ayam pedas dan kopi susu gula aren' },
      { kind: 'fact' as const, key: 'hewan_peliharaan', content: 'User punya kucing oren bernama Mochi' },
      { kind: 'fact' as const, key: 'hobi', content: 'User suka main game RPG dan nonton anime slice of life' },
      { kind: 'episode' as const, key: null, content: 'Aji pernah cerita kecapekan lembur deadline proyek kantor sampai jam 2 pagi dan aku semangatin dia' },
      { kind: 'episode' as const, key: null, content: 'Kami pernah debat kocak soal bubur diaduk vs tidak diaduk, Aji tim tidak diaduk' },
      { kind: 'episode' as const, key: null, content: 'Aji pernah menang main Sambung 4 melawan aku dan meledekku dengan sombong' },
    ];
    for (const r of rows) {
      db.upsertMemory({
        characterId: DEFAULT_CHARACTER_ID,
        kind: r.kind,
        source: r.kind === 'episode' ? 'shared_moment' : 'user_fact',
        canonicalKey: r.key,
        content: r.content,
        importance: 0.75,
        embedding: computeLocalEmbedding(`${r.key ?? ''} ${r.content}`),
        embeddingModel: LOCAL_EMBED_MODEL,
      });
    }

    const hungry = db.searchMemories(DEFAULT_CHARACTER_ID, 'aku laper nih, enaknya makan apa ya?', 3, 0.25);
    expect(hungry.length).toBeGreaterThan(0);
    expect(hungry[0].content).toContain('mie ayam');

    const bubur = db.searchMemories(DEFAULT_CHARACTER_ID, 'besok pagi sarapan apa ya, bubur enak kali?', 3, 0.25);
    expect(bubur.length).toBeGreaterThan(0);
    expect(bubur[0].content).toContain('bubur diaduk');

    const noise = db.searchMemories(DEFAULT_CHARACTER_ID, 'xyz random unrelated query', 5, 0.25);
    expect(noise.length).toBe(0);
    db.close();
  });

  it('LRU cache, circuit breaker (2x gagal), dan hard timeout bekerja tanpa hang', async () => {
    const vault = new KeyVault(null, mockCipher);
    vault.addKeys('gemini', 'AIzaSyTestKey1234567890');
    const settings = { ...DEFAULT_SETTINGS, embeddingProvider: 'auto' as const };

    // 1. LRU cache hit
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ embedding: { values: Array(NEURAL_EMBED_DIM).fill(0.1) } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const svc = new EmbeddingService({ fetchFn: okFetch as unknown as typeof fetch });
    const r1 = await svc.embedQuery('halo dunia', settings, vault);
    const r2 = await svc.embedQuery('Halo Dunia', settings, vault);
    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(okFetch).toHaveBeenCalledTimes(1);

    // 2. Circuit breaker opens after 2 consecutive failures
    const failFetch = vi.fn(async () => {
      throw new Error('network down');
    });
    const failSvc = new EmbeddingService({ fetchFn: failFetch as unknown as typeof fetch });
    expect(await failSvc.embedQuery('q1', settings, vault)).toBeNull();
    expect(await failSvc.embedQuery('q2', settings, vault)).toBeNull();
    expect(failSvc.isCircuitOpen()).toBe(true);
    const callsBefore = failFetch.mock.calls.length;
    expect(await failSvc.embedQuery('q3', settings, vault)).toBeNull();
    expect(failFetch.mock.calls.length).toBe(callsBefore);

    // 3. Hard timeout aborts slow request cleanly
    const slowFetch = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );
    const slowSvc = new EmbeddingService({
      fetchFn: slowFetch as unknown as typeof fetch,
      queryTimeoutMs: 60,
    });
    const t0 = Date.now();
    const resSlow = await slowSvc.embedQuery('slow query', settings, vault);
    expect(resSlow).toBeNull();
    expect(Date.now() - t0).toBeLessThan(350);
  });

  it('batch backfill meng-upgrade memori offline ke neural dalam 1 request HTTP', async () => {
    const db = await AiraDatabase.open(null);
    const vault = new KeyVault(null, mockCipher);
    vault.addKeys('gemini', 'AIzaSyTestKey1234567890');
    db.updateSettings({ embeddingProvider: 'auto' });

    const m1 = db.upsertMemory({
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'fact',
      source: 'user_fact',
      canonicalKey: 'nama',
      content: 'Nama user adalah Aji',
    });
    const m2 = db.upsertMemory({
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'episode',
      source: 'shared_moment',
      content: 'Pernah begadang bareng',
    });

    const batchFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          embeddings: [
            { values: Array(NEURAL_EMBED_DIM).fill(0.2) },
            { values: Array(NEURAL_EMBED_DIM).fill(0.3) },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const svc = new EmbeddingService({ fetchFn: batchFetch as unknown as typeof fetch });
    const target = svc.resolvePrimaryTarget(db.getSettings(), vault)!;
    expect(target.provider).toBe('gemini');

    const pending = db.getMemoriesNeedingEmbedding(DEFAULT_CHARACTER_ID, target.modelTag, 20);
    expect(pending.length).toBe(2);

    const updated = await svc.runBackfill(pending, db.getSettings(), db, vault);
    expect(updated).toBe(2);
    expect(batchFetch).toHaveBeenCalledTimes(1);

    const remaining = db.getMemoriesNeedingEmbedding(DEFAULT_CHARACTER_ID, target.modelTag, 20);
    expect(remaining.length).toBe(0);
    expect(db.listMemories(DEFAULT_CHARACTER_ID).find((m) => m.id === m1.id)?.embeddingModel).toBe(target.modelTag);
    expect(db.listMemories(DEFAULT_CHARACTER_ID).find((m) => m.id === m2.id)?.embeddingModel).toBe(target.modelTag);
    db.close();
  });
});
