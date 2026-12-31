import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AIRA_TTS_INSTRUCTION,
  formatTextAndStyleForGemini38,
} from '../src/main/providers/tts';

describe('Gemini 3.8 TTS formatting best practices', () => {
  it('mengonversi tag vokal sesaat ke <angle> dan memindahkan tag emosi ke speechMetadata.style', () => {
    const out = formatTextAndStyleForGemini38(
      '[giggles] [flustered] Ish, jangan muji gitu dong! [sighs] [pout] Nyebelin banget.',
      DEFAULT_AIRA_TTS_INSTRUCTION.id,
      'happy'
    );

    expect(out.transcript).toContain('<giggle>');
    expect(out.transcript).toContain('<sigh>');
    expect(out.transcript).not.toContain('[');
    expect(out.transcript).not.toContain(']');
    expect(out.transcript).not.toContain('flustered');
    expect(out.transcript).not.toContain('pout');
    expect(out.transcript).not.toMatch(/read the following|voice style|strictly youthful/i);

    expect(out.style).toContain('high-pitched young anime girl');
    expect(out.style).toContain('flustered shy embarrassed');
    expect(out.style).toContain('pouting cute annoyed tsundere');
  });

  it('tidak membocorkan instruksi atau markdown ke transcript saat tanpa tag', () => {
    const out = formatTextAndStyleForGemini38(
      '## Transcript: *tersenyum* Halo kamu! [short pause] Udah makan?',
      DEFAULT_AIRA_TTS_INSTRUCTION.id,
      'neutral'
    );
    expect(out.transcript).toBe('Halo kamu! <short pause> Udah makan?');
  });
});
