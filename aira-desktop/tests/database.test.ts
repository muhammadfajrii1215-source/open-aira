import { describe, expect, it } from 'vitest';
import { AiraDatabase, DEFAULT_AKARI_CHARACTER_ID, DEFAULT_CHARACTER_ID, DEFAULT_SETTINGS } from '../src/main/db/database';

describe('AiraDatabase (sql.js local)', () => {
  it('melakukan seed 2 karakter bawaan (Aira & Akari) dengan suara dan profil terpisah', async () => {
    const db = await AiraDatabase.open(null);
    const chars = db.listCharacters();
    expect(chars.length).toBe(2);
    const aira = chars.find((c) => c.id === DEFAULT_CHARACTER_ID)!;
    const akari = chars.find((c) => c.id === DEFAULT_AKARI_CHARACTER_ID)!;
    expect(aira.name).toBe('Aira');
    expect(aira.voiceConfig.provider).toBe('gemini');
    expect(aira.voiceConfig.voiceId).toBe('Leda');
    expect(akari.name).toBe('Akari');
    expect(akari.voiceConfig.provider).toBe('gemini');
    expect(akari.voiceConfig.voiceId).toBe('Zephyr');
    expect(akari.avatarVrmPath).toContain('akari.vrm');
    expect(akari.backgroundPath).toContain('akari-background.jpg');
    expect(() => db.deleteCharacter(DEFAULT_AKARI_CHARACTER_ID)).toThrow();
    expect(DEFAULT_SETTINGS.llm.model).toBe('gemini-3.5-flash-lite');
    expect(DEFAULT_SETTINGS.tts.provider).toBe('gemini');
    expect(DEFAULT_SETTINGS.tts.model).toBe('gemini-3.8-flash-lite-tts');
    expect(DEFAULT_SETTINGS.tts.voiceId).toBe('Leda');
    expect(DEFAULT_SETTINGS.tts.useStylePrompt).toBe(true);
    expect(DEFAULT_SETTINGS.stt.micMode).toBe('vad');
    expect(DEFAULT_SETTINGS.stt.provider).toBe('auto');
    expect(DEFAULT_SETTINGS.backgroundMode).toBe('wallpaper');
    expect(DEFAULT_SETTINGS.proactiveEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.llm.enableContextCache).toBe(true);
    expect(DEFAULT_SETTINGS.tts.enableAudioCache).toBe(true);

    db.updateSettings({ onboardingCompleted: true, privacyConsentAccepted: true });
    expect(db.getSettings().onboardingCompleted).toBe(true);
    const reset = db.resetToInitialOnboarding();
    expect(reset.onboardingCompleted).toBe(false);
    expect(reset.privacyConsentAccepted).toBe(false);
    db.close();
  });

  it('menormalisasi canonical_key nama untuk mencegah duplikat fakta nama', async () => {
    const db = await AiraDatabase.open(null);
    db.upsertMemory({
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'fact',
      source: 'user_fact',
      canonicalKey: 'nickname',
      content: 'Nama user adalah Budi',
      importance: 0.8,
    });
    db.upsertMemory({
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'fact',
      source: 'manual_user',
      canonicalKey: 'nama_panggilan',
      content: 'Nama user adalah Aji',
      importance: 0.9,
    });
    const list = db.listMemories(DEFAULT_CHARACTER_ID);
    expect(list.length).toBe(1);
    expect(list[0].canonicalKey).toBe('nama');
    expect(list[0].content).toBe('Nama user adalah Aji');
    db.close();
  });

  it('mendukung renameSession dan clearAllSessions tanpa menghapus memori jangka panjang', async () => {
    const db = await AiraDatabase.open(null);
    const s1 = db.createSession(DEFAULT_CHARACTER_ID, 'Sesi 1');
    const s2 = db.createSession(DEFAULT_CHARACTER_ID, 'Sesi 2');
    db.renameSession(s1.id, 'Obrolan Sore');
    expect(db.listSessions(DEFAULT_CHARACTER_ID).find((s) => s.id === s1.id)?.title).toBe('Obrolan Sore');

    db.addMessage({ sessionId: s2.id, characterId: DEFAULT_CHARACTER_ID, role: 'user', content: 'Halo' });
    db.upsertMemory({
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'fact',
      source: 'user_fact',
      content: 'Suka teh tarik hangat.',
      importance: 0.8,
    });

    db.clearAllSessions(DEFAULT_CHARACTER_ID);
    expect(db.listSessions(DEFAULT_CHARACTER_ID).length).toBe(0);
    expect(db.listMemories(DEFAULT_CHARACTER_ID).length).toBe(1);
    db.close();
  });

  it('mendukung pinSession, archiveSession, dan deleteMessage (rollback orphan user message)', async () => {
    const db = await AiraDatabase.open(null);
    const s1 = db.createSession(DEFAULT_CHARACTER_ID, 'Pertama');
    const s2 = db.createSession(DEFAULT_CHARACTER_ID, 'Kedua');
    db.pinSession(s1.id, true);
    const afterPin = db.listSessions(DEFAULT_CHARACTER_ID);
    expect(afterPin[0].id).toBe(s1.id);
    expect(afterPin[0].pinned).toBe(true);

    db.archiveSession(s1.id, true);
    const afterArchive = db.listSessions(DEFAULT_CHARACTER_ID).find((s) => s.id === s1.id)!;
    expect(afterArchive.archived).toBe(true);
    expect(afterArchive.pinned).toBe(false);

    const msg = db.addMessage({ sessionId: s2.id, characterId: DEFAULT_CHARACTER_ID, role: 'user', content: 'Gagal' });
    expect(db.listMessages(s2.id).length).toBe(1);
    db.deleteMessage(msg.id);
    expect(db.listMessages(s2.id).length).toBe(0);
    db.close();
  });

  it('mengisolasi memori antar karakter dan mendukung pencarian hybrid', async () => {
    const db = await AiraDatabase.open(null);
    const other = db.upsertCharacter({ name: 'Lina' });

    db.upsertMemory({
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'fact',
      source: 'user_fact',
      content: 'User sangat suka minum kopi susu gula aren di pagi hari.',
      importance: 0.9,
    });
    db.upsertMemory({
      characterId: other.id,
      kind: 'fact',
      source: 'user_fact',
      content: 'User suka makan ramen pedas di malam hari.',
      importance: 0.9,
    });

    const hitAira = db.searchMemories(DEFAULT_CHARACTER_ID, 'kopi susu pagi', 5, 0.2);
    expect(hitAira.length).toBe(1);
    expect(hitAira[0].content).toContain('kopi susu');

    const hitLina = db.searchMemories(other.id, 'kopi susu pagi', 5, 0.2);
    expect(hitLina.every((m) => !m.content.includes('kopi susu'))).toBe(true);
    db.close();
  });

  it('mendukung export backup, wipeAll permanen, dan import ulang', async () => {
    const db = await AiraDatabase.open(null);
    const sess = db.createSession(DEFAULT_CHARACTER_ID);
    db.addMessage({ sessionId: sess.id, characterId: DEFAULT_CHARACTER_ID, role: 'user', content: 'Halo Aira!' });
    db.upsertMemory({
      characterId: DEFAULT_CHARACTER_ID,
      kind: 'episode',
      source: 'shared_moment',
      content: 'User pertama kali menyapa Aira.',
      importance: 0.7,
    });

    const backup = db.exportBackup();
    expect(backup.memories.length).toBe(1);

    db.wipeAllData();
    expect(db.listSessions(DEFAULT_CHARACTER_ID).length).toBe(0);
    expect(db.listMemories(DEFAULT_CHARACTER_ID).length).toBe(0);

    const res = db.importBackup(backup);
    expect(res.importedMemories).toBe(1);
    expect(db.listMemories(DEFAULT_CHARACTER_ID).length).toBe(1);
    db.close();
  });

  it('mengelola 1 sesi utama kontinu serta progres Relationship XP, streak, dan level-up', async () => {
    const db = await AiraDatabase.open(null);
    const s1 = db.getOrCreatePrimarySession(DEFAULT_CHARACTER_ID);
    const s2 = db.getOrCreatePrimarySession(DEFAULT_CHARACTER_ID);
    expect(s1.id).toBe(s2.id);

    const r1 = db.recordRelationshipInteraction(DEFAULT_CHARACTER_ID, 10);
    // Interaksi pertama hari ini: +10 XP + 15 daily streak bonus = 25 XP, streak 1
    expect(r1.character.bondXp).toBe(25);
    expect(r1.character.streakDays).toBe(1);
    expect(r1.levelUp).toBe(false);

    // Tambah +30 XP -> total 55 XP (naik ke Lv.2 Teman Ribut!)
    const r2 = db.recordRelationshipInteraction(DEFAULT_CHARACTER_ID, 30);
    expect(r2.character.bondXp).toBe(55);
    expect(r2.character.streakDays).toBe(1);
    expect(r2.levelUp).toBe(true);
    db.close();
  });

  it('menyimpan outfits & backgroundPath terpisah per karakter tanpa saling mengganggu', async () => {
    const db = await AiraDatabase.open(null);
    const aira = db.getCharacter(DEFAULT_CHARACTER_ID)!;
    const akari = db.getCharacter(DEFAULT_AKARI_CHARACTER_ID)!;
    db.upsertCharacter({
      ...aira,
      outfits: [
        ...aira.outfits,
        { id: 'aira-black', name: 'Aira Hitam', vrmPath: 'aira-asset://cache/black.vrm' },
      ],
      backgroundPath: 'aira-asset://cache/wallpapers/custom-room.jpg',
    });
    expect(db.getCharacter(DEFAULT_CHARACTER_ID)!.outfits.length).toBe(2);
    expect(db.getCharacter(DEFAULT_AKARI_CHARACTER_ID)!.outfits.length).toBe(akari.outfits.length);
    expect(db.getCharacter(DEFAULT_AKARI_CHARACTER_ID)!.backgroundPath).toContain('akari-background.jpg');
    db.close();
  });

  it('memblokir noise RAG, mendukung sinonim lokal, dan mengunci Core Profile Memories', async () => {
    const db = await AiraDatabase.open(null);
    db.upsertMemory({ characterId: DEFAULT_CHARACTER_ID, kind: 'fact', source: 'user_fact', canonicalKey: 'nama', content: 'Nama user adalah Aji', importance: 0.9 });
    db.upsertMemory({ characterId: DEFAULT_CHARACTER_ID, kind: 'fact', source: 'user_fact', canonicalKey: 'makanan_favorit', content: 'User paling suka mie ayam pedas dan kopi susu gula aren', importance: 0.8 });
    db.upsertMemory({ characterId: DEFAULT_CHARACTER_ID, kind: 'fact', source: 'user_fact', canonicalKey: 'hewan_peliharaan', content: 'User punya kucing oren bernama Mochi', importance: 0.75 });
    db.upsertMemory({ characterId: DEFAULT_CHARACTER_ID, kind: 'fact', source: 'joke_or_roleplay', canonicalKey: 'astronaut', content: 'User pernah bercanda jadi astronaut', importance: 0.9 });
    db.upsertMemory({ characterId: DEFAULT_CHARACTER_ID, kind: 'episode', source: 'shared_moment', content: 'Kami pernah debat kocak soal bubur diaduk vs tidak diaduk', importance: 0.7 });

    const unrelated = db.searchMemories(DEFAULT_CHARACTER_ID, 'xyz random unrelated query', 5, 0.25);
    expect(unrelated.length).toBe(0);

    const catHits = db.searchMemories(DEFAULT_CHARACTER_ID, 'kucingku barusan nakal banget di rumah', 5, 0.25);
    expect(catHits.length).toBeGreaterThan(0);
    expect(catHits[0].content).toContain('Mochi');

    const coffeeHits = db.searchMemories(DEFAULT_CHARACTER_ID, 'minuman kafein kesukaanku apa sih?', 5, 0.25);
    expect(coffeeHits.length).toBeGreaterThan(0);
    expect(coffeeHits[0].content).toContain('kopi susu');

    const core = db.getCoreProfileMemories(DEFAULT_CHARACTER_ID, 5);
    expect(core.some((m) => m.canonicalKey === 'nama')).toBe(true);
    expect(core.some((m) => m.source === 'joke_or_roleplay')).toBe(false);
    db.close();
  });

  it('menerapkan diminishing returns XP chat agar tidak speedrun Lv.6 dalam 1 hari', async () => {
    const db = await AiraDatabase.open(null);
    let last = db.recordRelationshipInteraction(DEFAULT_CHARACTER_ID, 10, 'chat');
    for (let i = 2; i <= 100; i++) {
      last = db.recordRelationshipInteraction(DEFAULT_CHARACTER_ID, 10, 'chat');
    }
    expect(last.newLevel).toBeLessThan(6);
    expect(last.character.bondXp).toBeLessThan(900);
    db.wipeAllData();
    expect(db.getCharacter(DEFAULT_CHARACTER_ID)!.bondXp).toBe(0);
    expect(db.getCharacter(DEFAULT_CHARACTER_ID)!.streakDays).toBe(0);
    db.close();
  });

  it('mereset customPrompt dan traitTags karakter bawaan lewat resetCharacterToDefault dan wipeAllData', async () => {
    const db = await AiraDatabase.open(null);
    const origAira = db.getCharacter(DEFAULT_CHARACTER_ID)!;
    db.upsertCharacter({
      ...origAira,
      customPrompt: 'Prompt kustom sementara untuk test',
      traitTags: ['sementara'],
    });
    expect(db.getCharacter(DEFAULT_CHARACTER_ID)!.customPrompt).toBe('Prompt kustom sementara untuk test');

    const reset = db.resetCharacterToDefault(DEFAULT_CHARACTER_ID);
    expect(reset).not.toBeNull();
    expect(reset!.customPrompt).toBe(origAira.customPrompt);
    expect(reset!.traitTags).toEqual(origAira.traitTags);
    expect(db.resetCharacterToDefault('custom-non-builtin')).toBeNull();

    db.upsertCharacter({
      ...reset!,
      customPrompt: 'Prompt diubah lagi sebelum wipe',
    });
    db.wipeAllData();
    expect(db.getCharacter(DEFAULT_CHARACTER_ID)!.customPrompt).toBe(origAira.customPrompt);
    db.close();
  });
});
