import type { MemoryItem, MemoryKind, MemorySource } from '../../shared/types';

export const LOCAL_EMBED_MODEL = 'local-hash-384';
export const LOCAL_EMBED_DIM = 384;

const STOPWORDS = new Set([
  // Indonesian conversational filler & pronouns
  'aku', 'kamu', 'saya', 'gw', 'gue', 'lu', 'lo', 'kita', 'kami', 'dia', 'mereka',
  'yang', 'yg', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'nya', 'pernah', 'user',
  'ada', 'aja', 'nih', 'sih', 'dong', 'deh', 'ya', 'yah', 'loh', 'lho', 'kok',
  'ga', 'gak', 'nggak', 'enggak', 'tidak', 'bukan', 'sama', 'buat', 'untuk',
  'jadi', 'lagi', 'banget', 'bgt', 'bisa', 'mau', 'akan', 'sudah', 'udah',
  'belum', 'kalau', 'kalo', 'bila', 'jika', 'soal', 'tentang', 'coba', 'juga',
  'atau', 'tapi', 'tetapi', 'dengan', 'pada', 'adalah', 'ialah', 'seorang',
  'dalam', 'seperti', 'sampai', 'hingga', 'sangat', 'paling', 'sering', 'barusan',
  'tadi', 'besok', 'kemarin', 'hari', 'sekarang', 'nanti', 'aja', 'apa', 'siapa',
  'kapan', 'dimana', 'kenapa', 'mengapa', 'gimana', 'bagaimana', 'beneran',
  'masih', 'inget', 'ingat', 'enaknya', 'kali', 'terus', 'pun', 'kan', 'dong',
  'punya', 'suka', 'cerita', 'bilang', 'bahwa', 'saat', 'ketika', 'karena',
  'sebab', 'harus', 'perlu', 'sedang', 'hanya', 'cuma', 'semua', 'banyak',
  // English stopwords
  'the', 'is', 'are', 'am', 'was', 'were', 'be', 'been', 'being', 'to', 'of',
  'in', 'on', 'at', 'by', 'as', 'an', 'and', 'or', 'but', 'for', 'with', 'from',
  'about', 'what', 'who', 'when', 'where', 'why', 'how', 'that', 'this', 'these',
  'those', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'can', 'may', 'might', 'my', 'your', 'our', 'their', 'me', 'you',
  'it', 'its', 'not', 'no', 'yes', 'very', 'just', 'so', 'if', 'then',
]);

function fnv1a(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/**
 * Mengambil kata bermakna (tanpa stopword ID/EN) untuk BM25 & lexical matching.
 * Jatuh balik ke tokenizeText() bila seluruh kalimat berisi stopword.
 */
export function tokenizeContentWords(text: string): string[] {
  const raw = tokenizeText(text);
  const filtered = raw.filter((t) => !STOPWORDS.has(t));
  return filtered.length > 0 ? filtered : raw;
}

/**
 * Membangun tabel IDF & rata-rata panjang dokumen dari seluruh memori karakter (BM25).
 */
export function buildCorpusIdf(docsTokens: string[][]): {
  idf: Map<string, number>;
  avgDocLen: number;
} {
  const n = docsTokens.length;
  const df = new Map<string, number>();
  let totalLen = 0;

  for (const tokens of docsTokens) {
    totalLen += tokens.length;
    const unique = new Set(tokens);
    for (const tok of unique) {
      df.set(tok, (df.get(tok) ?? 0) + 1);
    }
  }

  const idf = new Map<string, number>();
  for (const [tok, count] of df.entries()) {
    idf.set(tok, Math.log(1 + (n - count + 0.5) / (count + 0.5)));
  }

  return {
    idf,
    avgDocLen: n > 0 ? Math.max(1, totalLen / n) : 1,
  };
}

/**
 * Menghitung skor BM25 ternormalisasi ke rentang [0, 1].
 * Token asli query berbobot 1.0, token hasil ekspansi sinonim berbobot 0.65.
 */
export function computeBm25Normalized(
  rawQTokens: string[],
  expandedQTokens: string[],
  docTokens: string[],
  idf?: Map<string, number>,
  avgDocLen = 8
): number {
  if (docTokens.length === 0 || (rawQTokens.length === 0 && expandedQTokens.length === 0)) {
    return 0;
  }

  const k1 = 1.2;
  const b = 0.75;
  const dl = docTokens.length;
  const tfMap = new Map<string, number>();
  for (const tok of docTokens) {
    tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
  }

  const rawSet = new Set(rawQTokens);
  const scoredTerms = new Set<string>();
  let score = 0;

  const addTermScore = (term: string, weight: number) => {
    if (scoredTerms.has(term)) return;
    // Direct exact hit or Indonesian prefix/suffix match (e.g. "kucingku" <-> "kucing", "kerjaan" <-> "kerja")
    let tf = tfMap.get(term) ?? 0;
    let matchedKey = term;
    if (tf === 0 && term.length >= 4) {
      for (const [docTok, docFreq] of tfMap.entries()) {
        if (docTok.length >= 4 && (docTok.startsWith(term) || term.startsWith(docTok))) {
          tf = docFreq;
          matchedKey = docTok;
          break;
        }
      }
    }
    if (tf === 0) return;

    scoredTerms.add(term);
    scoredTerms.add(matchedKey);
    const termIdf = idf?.get(matchedKey) ?? idf?.get(term) ?? 1.25;
    const denom = tf + k1 * (1 - b + b * (dl / Math.max(1, avgDocLen)));
    score += weight * termIdf * ((tf * (k1 + 1)) / denom);
  };

  for (const qt of rawSet) addTermScore(qt, 1.0);
  for (const et of expandedQTokens) {
    if (!rawSet.has(et)) addTermScore(et, 0.65);
  }

  if (score <= 0) return 0;
  return score / (score + 1.6);
}

/**
 * Embedding lokal ringan 384-dimensi (gratis, 100% offline, < 1 ms).
 * Memakai kata bermakna (non-stopword) + character 3-gram agar tahan typo & lintas bahasa.
 */
export function computeLocalEmbedding(text: string): Float32Array {
  const vec = new Float32Array(LOCAL_EMBED_DIM);
  const normalized = text.toLowerCase().trim();
  if (!normalized) return vec;

  const tokens = tokenizeContentWords(normalized);
  for (const tok of tokens) {
    const idx = fnv1a(tok, 17) % LOCAL_EMBED_DIM;
    const sign = (fnv1a(tok, 97) & 1) === 0 ? 1 : -1;
    vec[idx] += sign * 1.4;

    if (tok.length >= 3) {
      for (let i = 0; i <= tok.length - 3; i++) {
        const gram = tok.slice(i, i + 3);
        const gi = fnv1a(gram, 53) % LOCAL_EMBED_DIM;
        const gs = (fnv1a(gram, 131) & 1) === 0 ? 1 : -1;
        vec[gi] += gs * 0.45;
      }
    }
  }

  return l2Normalize(vec);
}

export function l2Normalize(vec: Float32Array): Float32Array {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * Kalibrasi anisotropy khusus neural embedding modern (Gemini/OpenAI/Ollama):
 * pasangan kalimat Indonesia tidak nyambung sering memberi cos 0.35–0.42.
 */
export function normalizeNeuralCosine(cos: number): number {
  if (!Number.isFinite(cos) || cos <= 0.42) return 0;
  return Math.min(1, Math.max(0, (cos - 0.42) / 0.45));
}

export function serializeEmbedding(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength).slice();
}

export function deserializeEmbedding(blob: Uint8Array | null | undefined): Float32Array | null {
  if (!blob || blob.byteLength === 0 || blob.byteLength % 4 !== 0) return null;
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer);
}

const NAME_FACT_KEYS = new Set([
  'name',
  'nama',
  'nickname',
  'nama_panggilan',
  'panggilan',
  'nama_user',
  'user_name',
]);

export function canonicalizeMemoryKey(key: string | null | undefined): string | null {
  if (!key) return null;
  const cleaned = key
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
  if (!cleaned) return null;
  return NAME_FACT_KEYS.has(cleaned) ? 'nama' : cleaned;
}

export interface ScoredMemoryCandidate {
  item: MemoryItem;
  embedding: Float32Array | null;
}

export interface ScoreMemoryOptions {
  queryEmbeddingModel?: string;
  idf?: Map<string, number>;
  avgDocLen?: number;
}

const SYNONYM_GROUPS: string[][] = [
  ['laper', 'lapar', 'makan', 'makanan', 'sarapan', 'kuliner', 'emam', 'eat', 'food', 'hungry'],
  ['kafein', 'kopi', 'coffee', 'ngantuk', 'minum', 'minuman', 'teh', 'latte', 'caffeine'],
  ['kerja', 'kerjaan', 'kantor', 'ngoding', 'coding', 'developer', 'programmer', 'lembur', 'proyek', 'deadline', 'work', 'job'],
  ['kucing', 'kucingku', 'cat', 'anjing', 'pet', 'hewan', 'peliharaan', 'meong'],
  ['gabut', 'bosan', 'nonton', 'main', 'game', 'rpg', 'anime', 'hobi', 'santai', 'bored', 'hobby'],
  ['nama', 'namaku', 'panggil', 'panggilan', 'siapa', 'name', 'nickname'],
  ['kalah', 'menang', 'tanding', 'rematch', 'sambung', 'catur', 'score'],
  ['tidur', 'begadang', 'insomnia', 'capek', 'lelah', 'sleep', 'tired'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  for (const term of group) {
    SYNONYM_LOOKUP.set(term, group);
  }
}

export function expandQueryTokens(tokens: string[]): string[] {
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    const group = SYNONYM_LOOKUP.get(tok);
    if (group) {
      for (const g of group) expanded.add(g);
      continue;
    }
    // Partial match for Indonesian suffixes like "kucingku", "kerjaannya", "namaku"
    for (const [key, grp] of SYNONYM_LOOKUP) {
      if (key.length >= 4 && tok.startsWith(key)) {
        for (const g of grp) expanded.add(g);
      }
    }
  }
  return Array.from(expanded);
}

/**
 * Penilaian Hybrid RAG dengan Isolasi Ruang Vektor ketat:
 * - Case A (model neural query === model memori): 0.70*neuralCalibrated + 0.30*BM25.
 * - Case B (offline / local / beda ruang vektor): 0.35*localHash + 0.65*BM25
 *   (TIDAK PERNAH membandingkan cosine antar provider berbeda!).
 */
export function scoreMemoryHybrid(
  query: string,
  queryVec: Float32Array,
  candidate: ScoredMemoryCandidate,
  nowMs = Date.now(),
  options?: ScoreMemoryOptions
): number {
  const rawQTokens = tokenizeContentWords(query);
  const expandedQTokens = expandQueryTokens(rawQTokens);
  const docText = `${candidate.item.canonicalKey ?? ''} ${candidate.item.content}`;
  const docTokens = tokenizeContentWords(docText);

  const bm25Score = computeBm25Normalized(
    rawQTokens,
    expandedQTokens,
    docTokens,
    options?.idf,
    options?.avgDocLen
  );

  const qModel = options?.queryEmbeddingModel ?? LOCAL_EMBED_MODEL;
  const cModel = candidate.item.embeddingModel ?? LOCAL_EMBED_MODEL;

  let relevance = 0;
  const matchingNeural =
    qModel !== LOCAL_EMBED_MODEL &&
    cModel === qModel &&
    candidate.embedding !== null &&
    candidate.embedding.length === queryVec.length;

  if (matchingNeural && candidate.embedding) {
    const neuralScore = normalizeNeuralCosine(cosineSimilarity(queryVec, candidate.embedding));
    relevance = 0.70 * neuralScore + 0.30 * bm25Score;
  } else {
    const localQVec = qModel === LOCAL_EMBED_MODEL ? queryVec : computeLocalEmbedding(query);
    const localCVec =
      cModel === LOCAL_EMBED_MODEL &&
      candidate.embedding !== null &&
      candidate.embedding.length === LOCAL_EMBED_DIM
        ? candidate.embedding
        : computeLocalEmbedding(docText);
    const localSem = Math.max(0, cosineSimilarity(localQVec, localCVec));
    relevance = 0.35 * localSem + 0.65 * bm25Score;
  }

  // Noise-floor gate: recency & importance TIDAK BOLEH meloloskan memori yang tidak relevan!
  if (relevance < 0.16) {
    return 0;
  }

  const createdMs = Date.parse(candidate.item.createdAt.replace(' ', 'T') + 'Z');
  const daysOld = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 86_400_000) : 0;
  const recencyScore = Math.exp(-0.005 * daysOld);

  const importanceOrEmotion = Math.max(
    Math.min(1, Math.max(0, candidate.item.importance)),
    Math.min(1, Math.abs(candidate.item.emotionalWeight))
  );

  return (
    0.65 * relevance +
    0.20 * recencyScore +
    0.15 * importanceOrEmotion
  );
}

export function parseMemoryExtractionJson(
  raw: string
): Array<{ kind: MemoryKind; source: MemorySource; canonicalKey?: string; content: string; importance: number; emotionalWeight: number }> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return [];

  try {
    const parsed = JSON.parse(match[0]) as {
      facts?: Array<{ key?: string; content?: string; source?: string; importance?: number }>;
      episodes?: Array<{ content?: string; emotionalWeight?: number; importance?: number }>;
    };
    const out: Array<{
      kind: MemoryKind;
      source: MemorySource;
      canonicalKey?: string;
      content: string;
      importance: number;
      emotionalWeight: number;
    }> = [];

    for (const f of parsed.facts ?? []) {
      const content = String(f.content ?? '').trim();
      if (!content) continue;
      const src: MemorySource =
        f.source === 'joke_or_roleplay' ? 'joke_or_roleplay' : 'user_fact';
      out.push({
        kind: 'fact',
        source: src,
        canonicalKey: canonicalizeMemoryKey(f.key) ?? undefined,
        content,
        importance: Math.min(1, Math.max(0.1, Number(f.importance ?? 0.6))),
        emotionalWeight: 0,
      });
    }

    for (const ep of parsed.episodes ?? []) {
      const content = String(ep.content ?? '').trim();
      if (!content) continue;
      out.push({
        kind: 'episode',
        source: 'shared_moment',
        content,
        importance: Math.min(1, Math.max(0.1, Number(ep.importance ?? 0.65))),
        emotionalWeight: Math.min(1, Math.max(-1, Number(ep.emotionalWeight ?? 0))),
      });
    }

    return out;
  } catch {
    return [];
  }
}
