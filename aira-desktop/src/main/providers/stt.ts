import type { LanguageCode, LLMSettings, STTProviderId, STTSettings } from '../../shared/types';
import type { KeyVault } from '../security/vault';
import { LLM_PRESETS } from './llm';

const NOISE_MARKER_RE =
  /[\[\(]\s*(silence|silent|hening|sunyi|noise|derau|music|musik|blank[_\s-]*audio|applause|inaudible|unintelligible|no[_\s-]*speech)\s*[\]\)]/gi;

const PURE_TIMESTAMP_RE =
  /^[\s\[\(\{]*\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?(?:\s*[-–—~]\s*\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)?[\s\]\)\}\.,:;!?]*$/;

const LEADING_TIMESTAMP_RE =
  /^(?:[\[\(]?\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?(?:\s*[-–—~]\s*\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)?[\]\)]?[\s:,-]*)+/;

const HALLUCINATION_PATTERNS: RegExp[] = [
  /subtitles?\s+by/i,
  /amara\.org/i,
  /terima\s+kasih\s+telah\s+menonton/i,
  /selamat\s+menonton/i,
  /thank\s+you\s+for\s+watching/i,
];

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|403|503|504)\b|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

/**
 * Membersihkan teks hasil STT dari tanda kutip pembungkus, penanda hening/musik,
 * serta halusinasi watermark Whisper yang umum muncul pada audio sunyi.
 */
export function cleanSttTranscript(raw: string): string {
  let text = (raw ?? '').replace(NOISE_MARKER_RE, ' ').replace(/\s+/g, ' ').trim();
  // Lepas tanda kutip pembungkus luar jika seluruh kalimat dikutip
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'")) ||
    (text.startsWith('“') && text.endsWith('”'))
  ) {
    text = text.slice(1, -1).trim();
  }
  if (!text || PURE_TIMESTAMP_RE.test(text)) return '';
  text = text.replace(LEADING_TIMESTAMP_RE, '').trim();
  if (!text || PURE_TIMESTAMP_RE.test(text)) return '';

  for (const pat of HALLUCINATION_PATTERNS) {
    if (pat.test(text)) return '';
  }

  // Hitung karakter huruf/angka bermakna (mendukung Latin & CJK/Jepang)
  const meaningful = text.replace(/[^\p{L}\p{N}]+/gu, '');
  if (meaningful.length < 2) return '';

  return text;
}

function languageHintName(lang: LanguageCode): string {
  if (lang === 'ja') return 'Japanese';
  if (lang === 'en') return 'English';
  return 'Indonesian';
}

async function transcribeWithGemini(params: {
  cleanB64: string;
  language: LanguageCode;
  llmSettings: LLMSettings;
  vault: KeyVault;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; text?: string; providerUsed?: string; error?: string }> {
  const keys = params.vault.getOrderedKeys('gemini');
  if (keys.length === 0) {
    return { ok: false, error: 'API key Gemini belum diatur di Settings.' };
  }

  const base = (
    params.llmSettings.provider === 'gemini' && params.llmSettings.baseUrl
      ? params.llmSettings.baseUrl
      : LLM_PRESETS.gemini.defaultBaseUrl
  ).replace(/\/+$/, '');

  const preferred =
    params.llmSettings.provider === 'gemini' && params.llmSettings.model
      ? params.llmSettings.model
      : 'gemini-3.5-flash-lite';
  const modelCandidates = Array.from(new Set([preferred, 'gemini-2.5-flash', 'gemini-2.0-flash']));

  const systemPrompt =
    `You are a strict speech-to-text transcriber. Primary language hint: ${languageHintName(params.language)}. ` +
    `Output ONLY the exact words spoken by the human in the audio, in the language actually spoken. ` +
    `Do NOT add commentary, quotes, explanations, or translations. ` +
    `If the audio contains only silence, breathing, clicks, or background noise, return an empty string. ` +
    `NEVER output timestamps, timecodes, or durations such as 00:00 or [00:00].`;

  let lastError = 'Transkripsi Gemini gagal.';

  for (const entry of keys) {
    if (params.signal?.aborted) return { ok: false, error: 'Dibatalkan.' };

    for (const model of modelCandidates) {
      const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(entry.key)}`;
      const generationConfig: Record<string, unknown> = {
        temperature: 0,
        maxOutputTokens: 220,
      };
      if (model.includes('2.5')) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      } else if (model.includes('3.5') || model.includes('3.8')) {
        generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
      }

      try {
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [
              {
                role: 'user',
                parts: [
                  { text: 'Transkripsikan ucapan manusia pada audio ini apa adanya tanpa tambahan kata apa pun.' },
                  { inline_data: { mime_type: 'audio/wav', data: params.cleanB64 } },
                ],
              },
            ],
            generationConfig,
          }),
          signal: params.signal,
        });

        if (!resp.ok) {
          const errText = await resp.text().catch(() => '');
          lastError = `Gemini STT HTTP ${resp.status}: ${errText.slice(0, 180)}`;
          // Jika model tidak mendukung input audio / tidak ditemukan, coba model fallback berikutnya
          if (resp.status === 400 || resp.status === 404) {
            continue;
          }
          if (isQuotaError(lastError)) {
            params.vault.markKeyQuotaError(entry.id, 60_000);
            break; // Pindah ke API key berikutnya
          }
          break;
        }

        const data = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
        };
        const parts = data.candidates?.[0]?.content?.parts ?? [];
        const rawText = parts
          .filter((p) => !p.thought && typeof p.text === 'string')
          .map((p) => p.text!)
          .join(' ');
        const cleaned = cleanSttTranscript(rawText);
        return { ok: true, text: cleaned, providerUsed: `gemini:${model}` };
      } catch (err) {
        if (params.signal?.aborted) return { ok: false, error: 'Dibatalkan.' };
        lastError = err instanceof Error ? err.message : String(err);
        if (isQuotaError(lastError)) {
          params.vault.markKeyQuotaError(entry.id, 60_000);
        }
        break;
      }
    }
  }

  return { ok: false, error: lastError };
}

async function transcribeWithWhisper(params: {
  provider: 'groq' | 'openai';
  cleanB64: string;
  language: LanguageCode;
  vault: KeyVault;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; text?: string; providerUsed?: string; error?: string }> {
  const keys = params.vault.getOrderedKeys(params.provider);
  if (keys.length === 0) {
    return {
      ok: false,
      error: `API key ${params.provider === 'groq' ? 'Groq' : 'OpenAI'} belum diatur di Settings.`,
    };
  }

  const endpoint =
    params.provider === 'groq'
      ? 'https://api.groq.com/openai/v1/audio/transcriptions'
      : 'https://api.openai.com/v1/audio/transcriptions';
  const model = params.provider === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1';
  const wavBytes = Buffer.from(params.cleanB64, 'base64');

  let lastError = `Transkripsi ${params.provider} gagal.`;

  for (const entry of keys) {
    if (params.signal?.aborted) return { ok: false, error: 'Dibatalkan.' };

    const form = new FormData();
    form.append('file', new Blob([wavBytes], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', model);
    form.append('language', params.language);
    form.append('response_format', 'json');
    form.append('temperature', '0');

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${entry.key}` },
        body: form,
        signal: params.signal,
      });

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        lastError = `${params.provider} STT HTTP ${resp.status}: ${errText.slice(0, 180)}`;
        if (isQuotaError(lastError)) {
          params.vault.markKeyQuotaError(entry.id, 60_000);
        }
        continue;
      }

      const data = (await resp.json()) as { text?: string };
      const cleaned = cleanSttTranscript(data.text ?? '');
      return { ok: true, text: cleaned, providerUsed: `${params.provider}:${model}` };
    } catch (err) {
      if (params.signal?.aborted) return { ok: false, error: 'Dibatalkan.' };
      lastError = err instanceof Error ? err.message : String(err);
      if (isQuotaError(lastError)) {
        params.vault.markKeyQuotaError(entry.id, 60_000);
      }
    }
  }

  return { ok: false, error: lastError };
}

export async function transcribeSpeechAudio(params: {
  wavBase64: string;
  language: LanguageCode;
  sttSettings: STTSettings;
  llmSettings: LLMSettings;
  vault: KeyVault;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; text?: string; providerUsed?: string; error?: string }> {
  const cleanB64 = (params.wavBase64 ?? '').replace(/^data:audio\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  if (!cleanB64) {
    return { ok: false, error: 'Audio rekaman kosong.' };
  }

  const candidates: Exclude<STTProviderId, 'auto' | 'chrome-sidecar'>[] = [];
  if (params.sttSettings.provider === 'auto' || params.sttSettings.provider === 'chrome-sidecar') {
    if (params.vault.getOrderedKeys('groq').length > 0) candidates.push('groq');
    if (params.vault.getOrderedKeys('gemini').length > 0) candidates.push('gemini');
    if (params.vault.getOrderedKeys('openai').length > 0) candidates.push('openai');
  } else {
    candidates.push(params.sttSettings.provider);
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      error: 'Tambahkan API key Gemini, Groq, atau OpenAI di Settings untuk fitur mikrofon (STT).',
    };
  }

  let lastError = 'Transkripsi suara gagal.';
  for (const provider of candidates) {
    const res =
      provider === 'gemini'
        ? await transcribeWithGemini({
            cleanB64,
            language: params.language,
            llmSettings: params.llmSettings,
            vault: params.vault,
            signal: params.signal,
          })
        : await transcribeWithWhisper({
            provider,
            cleanB64,
            language: params.language,
            vault: params.vault,
            signal: params.signal,
          });

    if (res.ok) return res;
    if (res.error) lastError = res.error;
  }

  return { ok: false, error: lastError };
}
