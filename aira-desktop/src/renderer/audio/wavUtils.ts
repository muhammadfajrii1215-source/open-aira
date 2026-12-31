/**
 * Utilitas audio murni (aman dipakai di Renderer Chromium maupun unit test Node/Vitest):
 * - Downsampling box-averaging ke 16 kHz mono
 * - Encoding WAV 16-bit PCM LE ke base64
 * - Gerbang energi ucapan (anti-hening / anti-halusinasi Whisper & Gemini)
 */

export const TARGET_SAMPLE_RATE = 16000;

export function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (input.length === 0) return new Float32Array(0);
  if (inputSampleRate <= 0 || Math.round(inputSampleRate) === TARGET_SAMPLE_RATE) {
    return new Float32Array(input);
  }
  if (inputSampleRate < TARGET_SAMPLE_RATE) {
    return new Float32Array(input);
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i];
      count++;
    }
    out[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

export function encodeWav16BitBase64(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): string {
  const n = samples.length;
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + n * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, n * 2, true);

  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + CHUNK));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function concatFloat32Arrays(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

export interface SpeechEnergyOptions {
  sampleRate?: number;
  minDurationSec?: number;
  minPeak?: number;
  minSnr?: number;
  trimPrerollSec?: number;
  trimTailSec?: number;
}

/**
 * Memastikan potongan audio memiliki durasi, amplitudo puncak, dan SNR inti yang
 * cukup agar suara hening / klik mouse tidak dikirim ke API STT.
 */
export function hasMeaningfulSpeechEnergy(
  samples: Float32Array,
  noiseFloor: number,
  opts: SpeechEnergyOptions = {}
): boolean {
  const sampleRate = opts.sampleRate ?? TARGET_SAMPLE_RATE;
  const minDurationSec = opts.minDurationSec ?? 0.32;
  const minPeak = opts.minPeak ?? 0.016;
  const minSnr = opts.minSnr ?? 1.6;

  if (samples.length === 0) return false;
  if (samples.length / sampleRate < minDurationSec) return false;

  const trimStart = Math.min(
    samples.length,
    Math.max(0, Math.round((opts.trimPrerollSec ?? 0) * sampleRate))
  );
  const trimEnd = Math.max(
    0,
    Math.round((opts.trimTailSec ?? 0) * sampleRate)
  );
  let coreStart = trimStart;
  let coreEnd = samples.length - trimEnd;
  if (coreEnd <= coreStart) {
    coreStart = 0;
    coreEnd = samples.length;
  }

  let peak = 0;
  let sumSq = 0;
  for (let i = coreStart; i < coreEnd; i++) {
    const v = samples[i];
    const abs = v < 0 ? -v : v;
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }
  const coreLen = coreEnd - coreStart;
  const rms = coreLen > 0 ? Math.sqrt(sumSq / coreLen) : 0;
  const floor = Math.max(noiseFloor, 0.0005);
  const snr = rms / floor;

  return peak >= minPeak && snr >= minSnr;
}
