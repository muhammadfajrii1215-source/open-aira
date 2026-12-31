import { describe, expect, it } from 'vitest';
import {
  TARGET_SAMPLE_RATE,
  downsampleTo16k,
  encodeWav16BitBase64,
  hasMeaningfulSpeechEnergy,
} from '../src/renderer/audio/wavUtils';
import { cleanSttTranscript } from '../src/main/providers/stt';

function makeSine(freqHz: number, durationSec: number, sampleRate: number, amplitude = 0.25): Float32Array {
  const count = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

describe('wavUtils', () => {
  it('melakukan downsample 48kHz ke 16kHz dengan rasio panjang akurat dan menjaga gelombang', () => {
    const input = makeSine(440, 0.5, 48000, 0.3);
    const out = downsampleTo16k(input, 48000);
    expect(out.length).toBe(8000);

    let peak = 0;
    for (let i = 0; i < out.length; i++) {
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    expect(peak).toBeGreaterThan(0.25);
    expect(peak).toBeLessThanOrEqual(0.31);
  });

  it('menghasilkan header WAV 16-bit mono 16kHz yang valid dalam base64', () => {
    const samples = makeSine(300, 0.25, TARGET_SAMPLE_RATE, 0.2);
    const b64 = encodeWav16BitBase64(samples, TARGET_SAMPLE_RATE);
    const buf = Buffer.from(b64, 'base64');

    expect(buf.length).toBe(44 + samples.length * 2);
    expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buf.toString('ascii', 8, 12)).toBe('WAVE');
    expect(buf.toString('ascii', 12, 16)).toBe('fmt ');
    expect(buf.readUInt16LE(20)).toBe(1); // PCM
    expect(buf.readUInt16LE(22)).toBe(1); // mono
    expect(buf.readUInt32LE(24)).toBe(16000); // sampleRate
    expect(buf.readUInt16LE(34)).toBe(16); // bitsPerSample
    expect(buf.toString('ascii', 36, 40)).toBe('data');
    expect(buf.readUInt32LE(40)).toBe(samples.length * 2);
  });

  it('menolak audio hening/noise rendah dan menerima ucapan nyata', () => {
    const silence = new Float32Array(16000).fill(0.002);
    expect(hasMeaningfulSpeechEnergy(silence, 0.002)).toBe(false);

    const tooShort = makeSine(320, 0.1, 16000, 0.2);
    expect(hasMeaningfulSpeechEnergy(tooShort, 0.004, { minDurationSec: 0.32 })).toBe(false);

    const speechLike = makeSine(320, 1.0, 16000, 0.18);
    expect(
      hasMeaningfulSpeechEnergy(speechLike, 0.005, {
        minDurationSec: 0.32,
        minPeak: 0.016,
        minSnr: 1.6,
        trimPrerollSec: 0.2,
        trimTailSec: 0.2,
      })
    ).toBe(true);
  });
});

describe('cleanSttTranscript', () => {
  it('membersihkan tanda kutip pembungkus dan marker hening/musik', () => {
    expect(cleanSttTranscript('  "Halo Aira, apa kabar?"  ')).toBe('Halo Aira, apa kabar?');
    expect(cleanSttTranscript('[music] Selamat pagi [silence]')).toBe('Selamat pagi');
    expect(cleanSttTranscript('(hening)')).toBe('');
  });

  it('memblokir halusinasi watermark Whisper dan string terlalu pendek', () => {
    expect(cleanSttTranscript('Terima kasih telah menonton!')).toBe('');
    expect(cleanSttTranscript('Subtitles by Amara.org')).toBe('');
    expect(cleanSttTranscript('Thank you for watching')).toBe('');
    expect(cleanSttTranscript('a')).toBe('');
    expect(cleanSttTranscript('...')).toBe('');
  });

  it('tetap mempertahankan kalimat valid Indonesia, Jepang, dan Inggris', () => {
    expect(cleanSttTranscript('Aku lagi ngerjain tugas nih')).toBe('Aku lagi ngerjain tugas nih');
    expect(cleanSttTranscript('こんにちはアイラ')).toBe('こんにちはアイラ');
    expect(cleanSttTranscript('Hello Aira!')).toBe('Hello Aira!');
  });

  it('membuang timestamp murni dan prefix timecode sambil menjaga jam di tengah kalimat', () => {
    expect(cleanSttTranscript('00:00')).toBe('');
    expect(cleanSttTranscript('[00:00]')).toBe('');
    expect(cleanSttTranscript('00:00 - 00:02')).toBe('');
    expect(cleanSttTranscript('00:00:01')).toBe('');
    expect(cleanSttTranscript('[00:01] Halo Aira')).toBe('Halo Aira');
    expect(cleanSttTranscript('00:00 Halo Aira')).toBe('Halo Aira');
    expect(cleanSttTranscript('Ketemu jam 08:30 ya')).toBe('Ketemu jam 08:30 ya');
  });
});
