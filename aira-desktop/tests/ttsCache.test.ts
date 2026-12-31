import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { TTSAudioCache } from '../src/main/providers/ttsCache';

describe('TTSAudioCache (local zero-dependency gzip)', () => {
  it('menyimpan, membaca kembali PCM, menjaga privacy guard, dan mendukung clearAll', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-ttscache-'));
    try {
      const cache = new TTSAudioCache();
      cache.configure(tmpDir, 1.0);

      const sampleParams = {
        text: 'Halo, akhirnya kamu balik juga!',
        expression: 'happy',
        lang: 'id',
        voice: 'Leda',
        model: 'gemini-3.8-flash-lite-tts',
      };
      const fakePcm = Buffer.alloc(4800, 7);

      expect(cache.lookup(sampleParams, true)).toBeNull();
      cache.store(sampleParams, fakePcm, 24000);

      const hit = cache.lookup(sampleParams, true);
      expect(hit).not.toBeNull();
      expect(hit!.equals(fakePcm)).toBe(true);

      // Privacy guard: angka panjang >= 5 digit tidak boleh di-cache
      expect(cache.shouldCache('Nomor kode 123456 nih')).toBe(false);
      // Teks terlalu pendek juga tidak di-cache
      expect(cache.shouldCache('ok')).toBe(false);

      cache.clearAll();
      expect(cache.lookup(sampleParams, true)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
