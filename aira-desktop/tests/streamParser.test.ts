import { describe, expect, it } from 'vitest';
import { SentenceSplitter, StreamTagParser } from '../src/main/core/streamParser';
import {
  ensureTtsExpressionTag,
  getTtsCapabilities,
  sanitizeForTts,
} from '../src/main/providers/tts';

describe('StreamTagParser', () => {
  it('mem-parsing tag [expression|action] utuh dan memisahkan teks', () => {
    const parser = new StreamTagParser();
    const res = parser.push('[happy|bahagia] Akhirnya kamu balik juga!');
    expect(res.emotionEvent).toEqual({ expression: 'happy', action: 'bahagia' });
    expect(res.textDelta).toBe('Akhirnya kamu balik juga!');
  });

  it('menangani tag yang terpecah di beberapa chunk streaming', () => {
    const parser = new StreamTagParser();
    expect(parser.push('[sur').textDelta).toBe('');
    expect(parser.push('prised|ka').textDelta).toBe('');
    const done = parser.push('get] Eh, beneran?!');
    expect(done.emotionEvent).toEqual({ expression: 'surprised', action: 'kaget' });
    expect(done.textDelta).toBe('Eh, beneran?!');
    expect(parser.push(' Halo.').textDelta).toBe(' Halo.');
  });

  it('memisahkan jalur chat (bersih) vs TTS (tag ekspresi whitelist tetap ada)', () => {
    const parser = new StreamTagParser(true);
    const a = parser.push('[happy|malu] [gig');
    const b = parser.push('gles] Ish, jangan muji gitu dong! [flustered] Aku malu nih.');
    const c = parser.flush();

    expect(a.emotionEvent).toEqual({ expression: 'happy', action: 'malu' });
    expect(a.textDelta + b.textDelta + c.textDelta).toBe('Ish, jangan muji gitu dong! Aku malu nih.');
    expect(a.ttsDelta + b.ttsDelta + c.ttsDelta).toBe('[giggles] Ish, jangan muji gitu dong! [flustered] Aku malu nih.');
  });

  it('membuang inline tag ekspresi dari kedua jalur jika TTS tidak mendukung inline tags', () => {
    const parser = new StreamTagParser(false);
    const res = parser.push('[happy|bahagia] [giggles] Halo kamu!');
    expect(res.textDelta).toBe('Halo kamu!');
    expect(res.ttsDelta).toBe('Halo kamu!');
  });

  it('fallback ke neutral|ngobrol bila LLM tidak mengirim tag', () => {
    const parser = new StreamTagParser();
    const res = parser.push('Halo, ada apa hari ini?');
    expect(res.emotionEvent).toEqual({ expression: 'neutral', action: 'ngobrol' });
    expect(res.textDelta).toBe('Halo, ada apa hari ini?');
  });

  it('membuang tag meta yang tidak valid agar tidak bocor ke subtitle/TTS', () => {
    const parser = new StreamTagParser();
    const res = parser.push('[bingung|aneh] Hmm, gimana ya?');
    expect(res.emotionEvent).toEqual({ expression: 'neutral', action: 'ngobrol' });
    expect(res.textDelta).toBe('Hmm, gimana ya?');
  });
});

describe('TTS capabilities & fallback tag injection', () => {
  it('mengaktifkan inline tag & style prompt hanya untuk Gemini non-2.5', () => {
    const caps38 = getTtsCapabilities({ provider: 'gemini', model: 'gemini-3.8-flash-lite-tts' });
    expect(caps38.supportsInlineTags).toBe(true);
    expect(caps38.supportsStylePrompt).toBe(true);

    const caps25 = getTtsCapabilities({ provider: 'gemini', model: 'gemini-2.5-flash-preview-tts' });
    expect(caps25.supportsInlineTags).toBe(false);
    expect(caps25.supportsStylePrompt).toBe(false);

    const capsNative = getTtsCapabilities({ provider: 'native', model: '' });
    expect(capsNative.supportsInlineTags).toBe(false);
  });

  it('menyuntikkan tag fallback dari expression|action jika LLM lupa menyertakan tag', () => {
    const caps38 = getTtsCapabilities({ provider: 'gemini', model: 'gemini-3.8-flash-tts' });
    expect(ensureTtsExpressionTag('Jangan dilihatin terus dong!', 'happy', 'tsundere_malu', caps38)).toBe(
      '[flustered] Jangan dilihatin terus dong!'
    );
    expect(ensureTtsExpressionTag('[giggles] Haha lucu banget!', 'happy', 'bahagia', caps38)).toBe(
      '[giggles] Haha lucu banget!'
    );
  });

  it('sanitizeForTts mempertahankan tag whitelist saat allowInlineTags=true dan membuang tag liar', () => {
    expect(sanitizeForTts('[giggles] Halo [tag_liar] kamu!', true)).toBe('[giggles] Halo kamu!');
    expect(sanitizeForTts('[giggles] Halo kamu!', false)).toBe('Halo kamu!');
  });
});

describe('SentenceSplitter', () => {
  it('memecah kalimat utuh dengan batas panjang minimum', () => {
    const splitter = new SentenceSplitter(18);
    expect(splitter.push('Eh? ')).toEqual([]);
    expect(splitter.push('Kamu baru pulang ya sekarang? ')).toEqual([
      'Eh? Kamu baru pulang ya sekarang?',
    ]);
    expect(splitter.flush()).toEqual([]);
  });

  it('tidak memecah elipsis di tengah kalimat', () => {
    const splitter = new SentenceSplitter(10);
    expect(splitter.push('Hmm... aku tidak yakin sih.')).toEqual([
      'Hmm... aku tidak yakin sih.',
    ]);
  });
});
