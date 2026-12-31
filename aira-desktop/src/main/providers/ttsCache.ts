import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

interface CacheIndexEntry {
  key: string;
  file: string;
  bytes: number;
  durationSec: number;
  lastUsedAt: number;
  hits: number;
}

const MAX_BYTES = 100 * 1024 * 1024; // 100 MB
const TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 hari
const MIN_TEXT_LEN = 6;
const MAX_DURATION_SEC = 30;
const PRIVATE_NUM_RE = /\d{5,}/;

/**
 * Local Zero-Dependency TTS Audio Cache:
 * - Simpan PCM terkompresi gzip (`zlib`) di `userData/tts-cache/` + index LRU JSON.
 * - Tanpa Postgres, tanpa `libopus`, latensi hit < 5ms.
 * - Privacy guard: teks terlalu pendek atau mengandung deret >= 5 digit tidak di-cache.
 */
export class TTSAudioCache {
  private dir: string | null = null;
  private indexPath: string | null = null;
  private index: Record<string, CacheIndexEntry> = {};
  private hitProbability = 0.75;

  configure(userDataDir: string | null, hitProbability = 0.75): void {
    this.hitProbability = Math.max(0, Math.min(1, hitProbability));
    if (!userDataDir) {
      this.dir = null;
      this.indexPath = null;
      this.index = {};
      return;
    }
    this.dir = path.join(userDataDir, 'tts-cache');
    this.indexPath = path.join(this.dir, 'index.json');
    this.loadIndex();
  }

  private loadIndex(): void {
    if (!this.indexPath || !fs.existsSync(this.indexPath)) {
      this.index = {};
      return;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.indexPath, 'utf-8')) as Record<string, CacheIndexEntry>;
      this.index = raw && typeof raw === 'object' ? raw : {};
    } catch {
      this.index = {};
    }
  }

  private saveIndex(): void {
    if (!this.dir || !this.indexPath) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.indexPath, JSON.stringify(this.index), 'utf-8');
    } catch {
      /* abaikan error non-fatal */
    }
  }

  shouldCache(text: string): boolean {
    const clean = text.trim();
    if (clean.length < MIN_TEXT_LEN) return false;
    if (PRIVATE_NUM_RE.test(clean)) return false;
    return true;
  }

  makeKey(params: {
    text: string;
    expression: string;
    lang: string;
    voice: string;
    model: string;
  }): string {
    const norm = params.text.trim().toLowerCase().replace(/\s+/g, ' ');
    return crypto
      .createHash('sha256')
      .update(`${norm}|${params.expression}|${params.lang}|${params.voice}|${params.model}`)
      .digest('hex')
      .slice(0, 24);
  }

  lookup(
    params: { text: string; expression: string; lang: string; voice: string; model: string },
    ignoreProbability = false
  ): Buffer | null {
    if (!this.dir || !this.shouldCache(params.text)) return null;
    if (!ignoreProbability && Math.random() >= this.hitProbability) return null;

    const key = this.makeKey(params);
    const entry = this.index[key];
    if (!entry) return null;

    if (Date.now() - entry.lastUsedAt > TTL_MS) {
      this.removeEntry(key);
      return null;
    }

    const filePath = path.join(this.dir, entry.file);
    if (!fs.existsSync(filePath)) {
      delete this.index[key];
      this.saveIndex();
      return null;
    }

    try {
      const compressed = fs.readFileSync(filePath);
      const pcm = zlib.gunzipSync(compressed);
      entry.lastUsedAt = Date.now();
      entry.hits = (entry.hits ?? 0) + 1;
      this.saveIndex();
      return pcm;
    } catch {
      this.removeEntry(key);
      return null;
    }
  }

  store(
    params: { text: string; expression: string; lang: string; voice: string; model: string },
    pcmBuffer: Buffer,
    sampleRate = 24000
  ): void {
    if (!this.dir || !this.shouldCache(params.text) || pcmBuffer.length === 0) return;
    const durationSec = pcmBuffer.length / (sampleRate * 2);
    if (durationSec > MAX_DURATION_SEC) return;

    const key = this.makeKey(params);
    const file = `${key}.pcm.gz`;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const compressed = zlib.gzipSync(pcmBuffer, { level: 5 });
      fs.writeFileSync(path.join(this.dir, file), compressed);
      this.index[key] = {
        key,
        file,
        bytes: compressed.length,
        durationSec,
        lastUsedAt: Date.now(),
        hits: 0,
      };
      this.enforceBudget();
      this.saveIndex();
    } catch {
      /* abaikan error non-fatal */
    }
  }

  private removeEntry(key: string): void {
    const entry = this.index[key];
    if (entry && this.dir) {
      const p = path.join(this.dir, entry.file);
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        /* ignore */
      }
    }
    delete this.index[key];
  }

  private enforceBudget(): void {
    let total = 0;
    const entries = Object.values(this.index);
    for (const e of entries) total += e.bytes;
    if (total <= MAX_BYTES) return;

    entries.sort((a, b) => a.lastUsedAt - b.lastUsedAt);
    for (const e of entries) {
      if (total <= MAX_BYTES * 0.85) break;
      this.removeEntry(e.key);
      total -= e.bytes;
    }
  }

  clearAll(): void {
    if (this.dir && fs.existsSync(this.dir)) {
      try {
        fs.rmSync(this.dir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
    this.index = {};
  }
}

export const ttsAudioCache = new TTSAudioCache();
