import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, buildSystemPromptParts } from '../src/main/core/promptBuilder';
import { getTtsCapabilities } from '../src/main/providers/tts';
import type { CharacterProfile, MemoryItem } from '../src/shared/types';

const sampleChar: CharacterProfile = {
  id: 'aira-default',
  name: 'Aira',
  avatarVrmPath: null,
  thumbnailPath: null,
  language: 'id',
  sliders: { warmth: 42, energy: 72, verbosity: 35, initiative: 60 },
  traitTags: ['tsundere-lucu', 'suka-keripik-pedas'],
  customPrompt: 'Suka kucing putih.',
  voiceConfig: { provider: 'gemini', voiceId: 'Leda', rate: 1.05, pitch: 1.1 },
  outfits: [{ id: 'aira-base', name: 'Aira Orisinal', vrmPath: null }],
  backgroundPath: null,
  accentColor: '#ff8bc2',
  memoryEnabled: true,
  familiarityScore: 0.5,
  bondXp: 180,
  streakDays: 4,
  lastChatDate: '2026-12-29',
  isBuiltin: true,
  createdAt: '2026-12-27 00:00:00',
  updatedAt: '2026-12-27 00:00:00',
};

describe('buildSystemPrompt', () => {
  it('menyertakan identitas asli Aira yang playful, slider sifat, tags, dan format tag awal', () => {
    const prompt = buildSystemPrompt(sampleChar, []);
    expect(prompt).toContain('Aira');
    expect(prompt).toContain('keripik pedas');
    expect(prompt).toContain('petir');
    expect(prompt).toContain('[expression|action]');
    expect(prompt).toContain('tsundere-lucu');
    expect(prompt).toContain('Suka kucing putih.');
    expect(prompt).toContain('Ceria, lincah');
    expect(prompt).toContain('STATUS HUBUNGAN SAAT INI');
    expect(prompt).toContain('Akrab Tapi Gengsi');
    expect(prompt).toContain('Streak: 4 hari');
    expect(prompt).toContain('mancing emosi');
    expect(prompt).toContain('desktop PC/komputer');
    expect(prompt).not.toMatch(/\baji\b/i);
  });

  it('memberi label khusus untuk memori joke_or_roleplay dan konteks Screen Vision', () => {
    const memories: MemoryItem[] = [
      {
        id: 1,
        characterId: 'aira-default',
        kind: 'fact',
        source: 'user_fact',
        canonicalKey: 'nama',
        content: 'Nama user adalah Aji.',
        importance: 0.9,
        emotionalWeight: 0,
        embeddingModel: 'local-hash-384',
        referencedCount: 0,
        createdAt: '2026-12-27 00:00:00',
        updatedAt: '2026-12-27 00:00:00',
      },
      {
        id: 2,
        characterId: 'aira-default',
        kind: 'fact',
        source: 'joke_or_roleplay',
        canonicalKey: null,
        content: 'User pernah bercanda jadi astronaut.',
        importance: 0.5,
        emotionalWeight: 0.2,
        embeddingModel: 'local-hash-384',
        referencedCount: 0,
        createdAt: '2026-12-27 00:00:00',
        updatedAt: '2026-12-27 00:00:00',
      },
    ];
    const prompt = buildSystemPrompt(sampleChar, memories, ['cangkir kopi'], true);
    expect(prompt).toContain('Nama user adalah Aji.');
    expect(prompt).toContain('[candaan/roleplay');
    expect(prompt).toContain('cangkir kopi');
    expect(prompt).toContain('KONTEKS LAYAR USER');
  });

  it('menyertakan instruksi tag ekspresi suara TTS hanya jika TTS mendukung inline tags', () => {
    const caps38 = getTtsCapabilities({ provider: 'gemini', model: 'gemini-3.8-flash-lite-tts' });
    const capsNative = getTtsCapabilities({ provider: 'native', model: '' });

    const withTags = buildSystemPrompt(sampleChar, [], undefined, false, caps38);
    expect(withTags).toContain('TAG EKSPRESI SUARA TTS');
    expect(withTags).toContain('[giggles]');

    const withoutTags = buildSystemPrompt(sampleChar, [], undefined, false, capsNative);
    expect(withoutTags).not.toContain('TAG EKSPRESI SUARA TTS');
  });

  it('memisahkan identitas Akari (gothic maid & darling) dari identitas Aira', () => {
    const akariChar: CharacterProfile = {
      ...sampleChar,
      id: 'akari-default',
      name: 'Akari',
      traitTags: ['gothic-maid', 'manja-menggoda'],
      customPrompt: '',
      voiceConfig: { provider: 'gemini', voiceId: 'Zephyr', rate: 0.98, pitch: 0.95 },
      outfits: [{ id: 'akari-maid', name: 'Akari Maid', vrmPath: 'aira-asset://assets/vrm/akari.vrm' }],
      accentColor: '#c9416a',
    };
    const prompt = buildSystemPrompt(akariChar, []);
    expect(prompt).toContain('Akari');
    expect(prompt).toContain('darling');
    expect(prompt).toContain('maid gothic');
    expect(prompt).not.toContain('keripik pedas');
  });

  it('menjaga staticPrefix tetap identik (cache-safe) sementara dynamicContext berevolusi per level', () => {
    const lv1 = buildSystemPromptParts({ ...sampleChar, bondXp: 10 }, [], undefined, false, undefined, {
      coreProfileMemories: [
        {
          id: 9,
          characterId: 'aira-default',
          kind: 'fact',
          source: 'user_fact',
          canonicalKey: 'nama',
          content: 'Nama user adalah Aji.',
          importance: 0.9,
          emotionalWeight: 0,
          embeddingModel: 'local-hash-384',
          referencedCount: 0,
          createdAt: '2026-12-27 00:00:00',
          updatedAt: '2026-12-27 00:00:00',
        },
      ],
      persistentMood: { mood: 'angry', turnsLeft: 2, reason: 'dijatuhkan' },
      absenceHint: 'Waktu sekarang: malam. User sempat absen sekitar 8 jam.',
    });
    const lv6 = buildSystemPromptParts({ ...sampleChar, bondXp: 1700 }, []);

    expect(lv1.staticPrefix).toBe(lv6.staticPrefix);
    expect(lv1.dynamicContext).toContain('80% jaim/gengsi');
    expect(lv6.dynamicContext).toContain('65% kepercayaan');
    expect(lv1.dynamicContext).toContain('PROFIL INTI USER');
    expect(lv1.dynamicContext).toContain('Nama user adalah Aji.');
    expect(lv1.dynamicContext).toContain('Sisa suasana hati');
    expect(lv1.dynamicContext).toContain('absen sekitar 8 jam');
  });
});
