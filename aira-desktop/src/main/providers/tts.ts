import type { ExpressionName, LanguageCode, TTSSettings } from '../../shared/types';
import type { KeyVault } from '../security/vault';
import { ttsAudioCache } from './ttsCache';

export interface SynthesizedAudio {
  audioBase64: string;
  mimeType: string;
}

export interface TtsCapabilities {
  supportsInlineTags: boolean;
  supportsStylePrompt: boolean;
  supportedTags: readonly string[];
}

export const TTS_EXPRESSION_TAGS = [
  'giggles',
  'laughing',
  'chuckle',
  'sighs',
  'gasp',
  'whispers',
  'softly',
  'cheerfully',
  'playfully',
  'teasing',
  'excited',
  'happy',
  'flustered',
  'shy',
  'nervous',
  'pout',
  'hmph',
  'annoyed',
  'surprised',
  'sad',
  'short pause',
  'long pause',
] as const;

export const TTS_EXPRESSION_TAG_SET: ReadonlySet<string> = new Set(TTS_EXPRESSION_TAGS);

export function getTtsCapabilities(tts: Pick<TTSSettings, 'provider' | 'model'>): TtsCapabilities {
  const model = (tts.model || '').toLowerCase();
  if (tts.provider === 'gemini' && !model.includes('2.5')) {
    return {
      supportsInlineTags: true,
      supportsStylePrompt: true,
      supportedTags: TTS_EXPRESSION_TAGS,
    };
  }
  return {
    supportsInlineTags: false,
    supportsStylePrompt: false,
    supportedTags: [],
  };
}

export function expressionActionToTtsTag(expression: ExpressionName, action: string): string | null {
  const act = (action || '').toLowerCase();
  if (act === 'tsundere_malu' || act === 'malu') return 'flustered';
  if (act === 'bahagia') return 'cheerfully';
  if (act === 'jahil' || act === 'ngeledek' || act === 'iseng') return 'playfully';
  if (act === 'kaget') return 'surprised';
  if (act === 'sedih') return 'sad';
  if (act === 'marah' || act === 'debat') return 'pout';

  if (expression === 'happy') return 'happy';
  if (expression === 'surprised') return 'surprised';
  if (expression === 'sad') return 'softly';
  if (expression === 'angry') return 'annoyed';
  if (expression === 'relaxed') return 'softly';
  return null;
}

export function ensureTtsExpressionTag(
  text: string,
  expression: ExpressionName,
  action: string,
  caps: TtsCapabilities
): string {
  const trimmed = text.trim();
  if (!trimmed || !caps.supportsInlineTags) return trimmed;
  if (/\[[a-z\s]+\]/i.test(trimmed)) return trimmed;
  const fallback = expressionActionToTtsTag(expression, action);
  return fallback ? `[${fallback}] ${trimmed}` : trimmed;
}

export const DEFAULT_GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const GEMINI_TTS_MODELS = [
  { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash Lite TTS (Tercepat & Hemat)' },
  { id: 'gemini-3.8-flash-tts', label: 'Gemini 3.8 Flash TTS (Kualitas Tinggi)' },
  { id: 'gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash Preview TTS (Stabil)' },
];

export const GEMINI_FEMALE_VOICES = [
  { id: 'Leda', label: 'Leda — Cewek Muda Imut / Youthful (Default Aira)' },
  { id: 'Zephyr', label: 'Zephyr — Cewek Anime High-Pitch / Paling Cerah' },
  { id: 'Laomedeia', label: 'Laomedeia — Cewek Ceria / Upbeat' },
  { id: 'Kore', label: 'Kore — Cewek Jernih (JP / EN / ID)' },
  { id: 'Aoede', label: 'Aoede — Cewek Lembut / Hangat' },
];

export const DEFAULT_AIRA_TTS_INSTRUCTION: Record<LanguageCode, string> = {
  id: 'Very cute high-pitched young anime girl, cheerful bouncy teenage VTuber voice, sweet airy playful tsundere, lively rising inflection, quick natural Indonesian speech, strictly youthful never deep or mature',
  ja: 'Very cute high-pitched young anime girl seiyuu, bright bouncy kawaii teenage voice, airy sweet playful tsundere, lively cadence, strictly youthful never mature',
  en: 'Very cute high-pitched young anime girl, bright bouncy teenage VTuber voice, sweet airy playful tsundere, lively rising inflection, strictly youthful never mature',
};

const INLINE_TAG_TO_ANGLE_EVENT: Record<string, string> = {
  giggles: '<giggle>',
  chuckle: '<giggle>',
  laughing: '<laugh>',
  sighs: '<sigh>',
  gasp: '<gasp>',
  'short pause': '<short pause>',
  'long pause': '<long pause>',
};

const INLINE_TAG_TO_STYLE_CUE: Record<string, string> = {
  whispers: 'softly whispered',
  softly: 'soft and gentle',
  cheerfully: 'bright and cheerful',
  playfully: 'playful and teasing',
  teasing: 'cheeky teasing',
  excited: 'excited and bouncy',
  happy: 'happy and smiling',
  flustered: 'flustered shy embarrassed',
  shy: 'shy and cute',
  nervous: 'nervous and flustered',
  pout: 'pouting cute annoyed tsundere',
  hmph: 'smug huffy tsundere',
  annoyed: 'playfully annoyed tsundere',
  surprised: 'cute surprised',
  sad: 'softly sad and pouting',
};

function shortStyleHash(str: string): string {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36).slice(0, 6);
}

/**
 * Format resmi Gemini 3.8 TTS:
 * - Pisahkan instruksi gaya ke `speechMetadata.style` (0% risiko ikut dibacakan!).
 * - Konversi event vokal sesaat (`[giggles]`, `[sighs]`, `[short pause]`, dst.) ke `<angle>`.
 * - Hapus SEMUA tag `[...]` dari `transcript` dan lipat nuansanya ke `style`.
 */
export function formatTextAndStyleForGemini38(
  rawText: string,
  baseStyle: string,
  expression: ExpressionName = 'neutral'
): { transcript: string; style: string } {
  const cues: string[] = [];
  if (expression === 'happy') cues.push('happy smiling');
  else if (expression === 'angry') cues.push('pouting annoyed tsundere');
  else if (expression === 'sad') cues.push('softly pouting');
  else if (expression === 'surprised') cues.push('cute surprised');
  else if (expression === 'relaxed') cues.push('soft cozy');

  const transcript = rawText
    .replace(/\[([^\]]*)\]/g, (_full, inner: string) => {
      const key = inner.trim().toLowerCase();
      if (INLINE_TAG_TO_ANGLE_EVENT[key]) return ` ${INLINE_TAG_TO_ANGLE_EVENT[key]} `;
      if (INLINE_TAG_TO_STYLE_CUE[key]) {
        cues.push(INLINE_TAG_TO_STYLE_CUE[key]);
        return ' ';
      }
      return ' ';
    })
    .replace(/##\s*Transcript\s*:/gi, ' ')
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/[`_#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const uniqueCues = Array.from(new Set(cues));
  const cleanBase = baseStyle.trim().replace(/[,\s]+$/, '');
  const style =
    uniqueCues.length > 0
      ? cleanBase
        ? `${cleanBase}, ${uniqueCues.join(', ')}`
        : uniqueCues.join(', ')
      : cleanBase;

  return { transcript, style };
}

export function getDefaultGeminiVoiceForLang(lang: LanguageCode): string {
  return lang === 'id' ? 'Leda' : 'Kore';
}

/**
 * Bersihkan teks dari markdown atau header instruksi.
 * - Saat `allowInlineTags = true` (mis. Gemini 3.8 TTS), tag `[expression]` yang masuk
 *   whitelist DIPERTAHANKAN agar suara lebih ekspresif; tag liar tetap dibuang.
 * - Saat `allowInlineTags = false` (mis. Gemini 2.5 / Native), seluruh `[...]` dibuang.
 */
export function sanitizeForTts(raw: string, allowInlineTags = false): string {
  return raw
    .replace(/\[([^\]]*)\]/g, (_full, inner: string) => {
      if (!allowInlineTags) return ' ';
      const key = inner.trim().toLowerCase();
      return TTS_EXPRESSION_TAG_SET.has(key) ? ` [${key}] ` : ' ';
    })
    .replace(/##\s*Transcript\s*:/gi, ' ')
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/[`_#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isQuotaOrRetryableStatus(status: number): boolean {
  return status === 429 || status === 403 || status === 500 || status === 503 || status === 504;
}

/**
 * Streaming Gemini TTS -> chunk PCM 16-bit LE mono 24kHz (alignment genap 2 byte).
 * - Default `!tts.useStylePrompt` mengirim MURNI dialog (0% risiko membaca prompt & TTFB tercepat!).
 * - Mendukung Round-Robin failover lintas banyak API key Gemini!
 */
export async function* streamGeminiTts(
  text: string,
  lang: LanguageCode,
  tts: TTSSettings,
  keys: Array<{ id: string; key: string }>,
  vault: KeyVault,
  signal: AbortSignal,
  expression: ExpressionName = 'neutral'
): AsyncGenerator<{ pcmBase64: string; sampleRate: number }> {
  const voiceName = tts.voiceId.trim() || getDefaultGeminiVoiceForLang(lang);
  const primaryModel = tts.model.trim() || DEFAULT_GEMINI_TTS_MODEL;
  const modelsToTry = Array.from(
    new Set([primaryModel, 'gemini-3.8-flash-tts', 'gemini-2.5-flash-preview-tts'].filter(Boolean))
  );

  const primaryCaps = getTtsCapabilities({ provider: 'gemini', model: primaryModel });
  const primaryClean = sanitizeForTts(text, primaryCaps.supportsInlineTags);
  if (!primaryClean || !tts.enabled || keys.length === 0) return;

  // ── Local TTS Audio Cache Lookup (< 5ms) — versi v38s agar audio lama yang baca prompt tidak terputar! ──
  const baseStyle = tts.styleInstruction.trim() || DEFAULT_AIRA_TTS_INSTRUCTION[lang] || DEFAULT_AIRA_TTS_INSTRUCTION.id;
  const { style: effectiveStyle } = formatTextAndStyleForGemini38(primaryClean, baseStyle, expression);
  const styleTag = tts.useStylePrompt ? `v38s:${shortStyleHash(effectiveStyle)}` : 'v38raw';
  const cacheParams = { text: primaryClean, expression, lang, voice: voiceName, model: `${primaryModel}:${styleTag}` };
  if (tts.enableAudioCache !== false) {
    const cachedPcm = ttsAudioCache.lookup(cacheParams);
    if (cachedPcm) {
      const chunkBytes = 24000 * 2 * 0.2; // 200ms PCM 16-bit 24kHz
      for (let i = 0; i < cachedPcm.length; i += chunkBytes) {
        if (signal.aborted) return;
        const slice = cachedPcm.subarray(i, Math.min(cachedPcm.length, i + chunkBytes));
        const aligned = Math.floor(slice.length / 2) * 2;
        if (aligned > 0) {
          yield { pcmBase64: slice.subarray(0, aligned).toString('base64'), sampleRate: 24000 };
        }
      }
      return;
    }
  }

  let lastErr: Error | null = null;

  for (const model of modelsToTry) {
    const modelCaps = getTtsCapabilities({ provider: 'gemini', model });
    const pureDialog = sanitizeForTts(text, false);
    if (!pureDialog) continue;

    // Best Practice Resmi Gemini 3.8 TTS:
    // - Pisahkan style ke `speechMetadata.style` (JANGAN tempel instruksi prosa ke `part.text`!).
    // - `part.text` HANYA berisi dialog verbatim + `<giggle>`/`<sigh>`/`<short pause>`.
    // - Untuk model 2.5 atau fallback 400: kirim dialog murni tanpa instruksi sama sekali.
    const includeStyle = Boolean(tts.useStylePrompt) && modelCaps.supportsStylePrompt;
    const formatted38 = formatTextAndStyleForGemini38(text, baseStyle, expression);
    const partCandidates: Array<{ text: string; speechMetadata?: { style: string } }> =
      includeStyle && formatted38.transcript
        ? [
            {
              text: formatted38.transcript,
              ...(formatted38.style ? { speechMetadata: { style: formatted38.style } } : {}),
            },
            { text: pureDialog },
          ]
        : [{ text: pureDialog }];

    // Ambil urutan Round-Robin segar per-model sehingga 11 key = 33 ember kuota independen!
    const scopedKeys = vault.getRotatedKeys('gemini', model);
    const modelKeys = scopedKeys.length > 0 ? scopedKeys : keys;
    const maxKeysPerModel = Math.min(modelKeys.length, 20);

    for (let kIdx = 0; kIdx < maxKeysPerModel; kIdx++) {
      const entry = modelKeys[kIdx];
      if (signal.aborted) return;
      let yieldedAny = false;
      let oddCarry: Uint8Array | null = null;
      const collectedChunks: Buffer[] = [];

      for (let pIdx = 0; pIdx < partCandidates.length; pIdx++) {
        const partPayload = partCandidates[pIdx];
        if (!partPayload.text || signal.aborted) break;

        const reqController = new AbortController();
        const timer = setTimeout(() => reqController.abort(), 15_000);

        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(entry.key)}`;
          const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [partPayload] }],
              generationConfig: {
                temperature: 1.0,
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
              },
              safetySettings: [
                { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
                { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
                { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
                { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
              ],
            }),
            signal: AbortSignal.any([signal, reqController.signal]),
          });
          clearTimeout(timer);

          if (!resp.ok) {
            const errBody = await resp.text().catch(() => '');
            if (resp.status === 404) {
              // Model tidak tersedia — langsung pindah ke model fallback tanpa mengunci key
              lastErr = new Error(`Gemini TTS (${model}) tidak ditemukan (404).`);
              kIdx = maxKeysPerModel;
              break;
            }
            if (resp.status === 400 && pIdx === 0 && partCandidates.length > 1) {
              // Jika endpoint menolak `speechMetadata` -> ulangi 1x pakai dialog murni saja (0% baca prompt!)
              continue;
            }
            if (resp.status === 401 || resp.status === 403) {
              vault.markKeyError(entry.id, resp.status);
            } else if (isQuotaOrRetryableStatus(resp.status)) {
              vault.markKeyError(entry.id, resp.status, model, errBody);
            }
            lastErr = new Error(`Gemini TTS (${model}) HTTP ${resp.status}: ${errBody.slice(0, 140)}`);
            break;
          }
          if (!resp.body) {
            lastErr = new Error('Gemini TTS stream kosong.');
            break;
          }

          const reader = resp.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let sseBuf = '';

          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              sseBuf += decoder.decode(value, { stream: true });
              const lines = sseBuf.split(/\r?\n/);
              sseBuf = lines.pop() ?? '';

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;

                try {
                  const parsed = JSON.parse(payload) as {
                    candidates?: Array<{
                      content?: {
                        parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
                      };
                    }>;
                  };
                  const parts = parsed.candidates?.[0]?.content?.parts ?? [];
                  for (const part of parts) {
                    const b64 = part.inlineData?.data;
                    if (!b64) continue;

                    const rawBuf = Buffer.from(b64, 'base64');
                    const merged: Buffer =
                      oddCarry !== null && oddCarry.length > 0
                        ? Buffer.concat([Buffer.from(oddCarry), rawBuf])
                        : rawBuf;
                    const alignedLen = Math.floor(merged.length / 2) * 2;
                    if (merged.length > alignedLen) {
                      oddCarry = new Uint8Array(merged.subarray(alignedLen));
                    } else {
                      oddCarry = null;
                    }
                    if (alignedLen > 0) {
                      yieldedAny = true;
                      const chunkBuf = merged.subarray(0, alignedLen);
                      if (tts.enableAudioCache !== false) collectedChunks.push(chunkBuf);
                      yield {
                        pcmBase64: chunkBuf.toString('base64'),
                        sampleRate: 24000,
                      };
                    }
                  }
                } catch {
                  /* lewati chunk SSE parsial */
                }
              }
            }
          } finally {
            reader.releaseLock();
          }

          if (yieldedAny) {
            if (tts.enableAudioCache !== false && collectedChunks.length > 0) {
              const fullPcm = Buffer.concat(collectedChunks);
              setImmediate(() => ttsAudioCache.store(cacheParams, fullPcm, 24000));
            }
            return;
          }
          lastErr = new Error(`Gemini TTS (${model}) selesai tanpa audio.`);
          break;
        } catch (err) {
          clearTimeout(timer);
          if (signal.aborted) return;
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (yieldedAny) throw lastErr;
          vault.markKeyError(entry.id, 503, model);
          break;
        }
      }
    }
  }

  if (lastErr) throw lastErr;
}

/** Adapter TTS cloud alternatif (Fish Audio & ElevenLabs) dengan Round-Robin pool. */
export async function synthesizeSentenceCloud(
  text: string,
  tts: TTSSettings,
  keys: Array<{ id: string; key: string }>,
  vault: KeyVault,
  signal: AbortSignal
): Promise<SynthesizedAudio | null> {
  const clean = sanitizeForTts(text);
  if (!clean || !tts.enabled || tts.provider === 'native' || tts.provider === 'gemini' || keys.length === 0) {
    return null;
  }

  let lastErr: Error | null = null;

  for (const entry of keys) {
    if (signal.aborted) return null;
    try {
      if (tts.provider === 'fish') {
        const payload: Record<string, unknown> = {
          text: clean,
          format: 'mp3',
          normalize: true,
          latency: 'balanced',
        };
        if (tts.voiceId.trim()) payload.reference_id = tts.voiceId.trim();

        const resp = await fetch('https://api.fish.audio/v1/tts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${entry.key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal,
        });
        if (!resp.ok) {
          const errBody = await resp.text().catch(() => '');
          if (isQuotaOrRetryableStatus(resp.status)) {
            vault.markKeyError(entry.id, resp.status, 'fish', errBody);
          }
          lastErr = new Error(`Fish Audio HTTP ${resp.status}`);
          continue;
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        return { audioBase64: buf.toString('base64'), mimeType: 'audio/mpeg' };
      }

      if (tts.provider === 'elevenlabs') {
        const voiceId = tts.voiceId.trim() || '21m00Tcm4TlvDq8ikWAM';
        const resp = await fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
          {
            method: 'POST',
            headers: {
              'xi-api-key': entry.key,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              text: clean,
              model_id: tts.model.trim() || 'eleven_flash_v2_5',
            }),
            signal,
          }
        );
        if (!resp.ok) {
          const errBody = await resp.text().catch(() => '');
          if (isQuotaOrRetryableStatus(resp.status)) {
            vault.markKeyError(entry.id, resp.status, 'elevenlabs', errBody);
          }
          lastErr = new Error(`ElevenLabs HTTP ${resp.status}`);
          continue;
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        return { audioBase64: buf.toString('base64'), mimeType: 'audio/mpeg' };
      }
    } catch (err) {
      if (signal.aborted) return null;
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  if (lastErr) throw lastErr;
  return null;
}
