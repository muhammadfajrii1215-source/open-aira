import fs from 'fs';
import path from 'path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type {
  AppSettings,
  BackupPayload,
  CharacterCardFile,
  CharacterOutfit,
  CharacterProfile,
  ChatMessage,
  ChatSession,
  MemoryItem,
  MemoryKind,
  MemorySource,
  VoiceConfig,
} from '../../shared/types';
import {
  LOCAL_EMBED_MODEL,
  buildCorpusIdf,
  canonicalizeMemoryKey,
  computeLocalEmbedding,
  deserializeEmbedding,
  scoreMemoryHybrid,
  serializeEmbedding,
  tokenizeContentWords,
} from '../memory/embedder';
import { DEFAULT_AIRA_TTS_INSTRUCTION, DEFAULT_GEMINI_TTS_MODEL } from '../providers/tts';
import {
  computeRelationshipInfo,
  getLocalDateString,
  getYesterdayDateString,
} from '../../shared/relationship';

export const DEFAULT_CHARACTER_ID = 'aira-default';
export const DEFAULT_AKARI_CHARACTER_ID = 'akari-default';

export const DEFAULT_AKARI_TTS_INSTRUCTION =
  'Voice style: Mature confident older woman, sultry older-sister gothic maid tone, smooth silky warm legato, slightly lower velvety voice, gentle playful teasing, rare soft sighs, no excessive coughing or gasping. Language: Natural Indonesian with occasional soft "darling".';

interface BuiltinCharacterDefault {
  id: string;
  name: string;
  avatarVrmPath: string | null;
  thumbnailPath: string | null;
  language: 'id' | 'en' | 'ja';
  sliders: { warmth: number; energy: number; verbosity: number; initiative: number };
  traitTags: string[];
  customPrompt: string;
  voiceConfig: VoiceConfig;
  outfits: CharacterOutfit[];
  backgroundPath: string | null;
  accentColor: string;
}

export const BUILTIN_CHARACTER_DEFAULTS: Record<string, BuiltinCharacterDefault> = {
  [DEFAULT_CHARACTER_ID]: {
    id: DEFAULT_CHARACTER_ID,
    name: 'Aira',
    avatarVrmPath: null,
    thumbnailPath: null,
    language: 'id',
    sliders: { warmth: 32, energy: 80, verbosity: 42, initiative: 75 },
    traitTags: ['tsundere-jahil', 'suka-cari-masalah', 'baik-hati', 'suka-keripik-pedas'],
    customPrompt:
      'Mayoritas sifatmu tsundere jahil dan nyebelin: suka banget mancing emosi ringan, cari masalah lucu, ngejek kebiasaan user dengan gaya tengil, tapi aslinya baik hati dan peduli banget kalau user capek atau serius butuh bantuan. Suka ngemil keripik pedas level tinggi dan diam-diam parno suara petir (tapi gengsi ngakuinnya).',
    voiceConfig: {
      provider: 'gemini',
      voiceId: 'Leda',
      model: DEFAULT_GEMINI_TTS_MODEL,
      styleInstruction: DEFAULT_AIRA_TTS_INSTRUCTION.id,
      rate: 1.05,
      pitch: 1.1,
    },
    outfits: [{ id: 'aira-base', name: 'Aira Orisinal', vrmPath: null }],
    backgroundPath: null,
    accentColor: '#ff8bc2',
  },
  [DEFAULT_AKARI_CHARACTER_ID]: {
    id: DEFAULT_AKARI_CHARACTER_ID,
    name: 'Akari',
    avatarVrmPath: 'aira-asset://assets/vrm/akari.vrm',
    thumbnailPath: 'aira-asset://assets/splash/akari-avatar.jpg',
    language: 'id',
    sliders: { warmth: 58, energy: 52, verbosity: 50, initiative: 72 },
    traitTags: ['gothic-maid', 'manja-menggoda', 'cerdas-sarkastik', 'panggil-darling'],
    customPrompt:
      'Kamu adalah Akari, maid gothic bertelinga kucing yang manja, cerdas, sedikit sarkastik, dan suka menggoda dengan tenang. Sering memanggil user "darling" dengan intonasi lembut menggoda dan kadang tsundere manis. Bukan koki pembaca resep, tapi teman ngobrol hangat penuh pesona.',
    voiceConfig: {
      provider: 'gemini',
      voiceId: 'Zephyr',
      model: DEFAULT_GEMINI_TTS_MODEL,
      styleInstruction: DEFAULT_AKARI_TTS_INSTRUCTION,
      rate: 0.98,
      pitch: 0.95,
    },
    outfits: [{ id: 'akari-maid', name: 'Akari Maid', vrmPath: 'aira-asset://assets/vrm/akari.vrm' }],
    backgroundPath: 'aira-asset://assets/backgrounds/akari-background.jpg',
    accentColor: '#c9416a',
  },
};

export const DEFAULT_SETTINGS: AppSettings = {
  onboardingCompleted: false,
  privacyConsentAccepted: false,
  activeCharacterId: DEFAULT_CHARACTER_ID,
  theme: 'lavender-light',
  typingStyle: 'pen',
  memoryPaused: false,
  backgroundMode: 'wallpaper',
  wallpaperDefaultMigrated: true,
  customWallpaperPath: null,
  chatDockSide: 'right',
  sessionSidebarOpen: true,
  screenVisionEnabled: false,
  petWanderEnabled: false,
  proactiveEnabled: true,
  noCodingRuleEnabled: true,
  overlayGhostMode: false,
  fpsCap: 60,
  qualityTier: 'balanced',
  cursorLookAt: true,
  autoBlink: true,
  autoRemember: true,
  visionEnabled: false,
  embeddingProvider: 'auto',
  llm: {
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    temperature: 0.8,
    fallbackChain: [],
    enableContextCache: true,
  },
  tts: {
    provider: 'gemini',
    model: DEFAULT_GEMINI_TTS_MODEL,
    voiceId: 'Leda',
    styleInstruction: DEFAULT_AIRA_TTS_INSTRUCTION.id,
    useStylePrompt: true,
    enableAudioCache: true,
    rate: 1.05,
    pitch: 1.1,
    enabled: true,
  },
  stt: {
    provider: 'auto',
    micMode: 'vad',
    autoSend: true,
  },
};

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS characters (
    id                TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    avatar_vrm_path   TEXT,
    thumbnail_path    TEXT,
    language          TEXT NOT NULL DEFAULT 'id',
    slider_warmth     INTEGER NOT NULL DEFAULT 42,
    slider_energy     INTEGER NOT NULL DEFAULT 72,
    slider_verbosity  INTEGER NOT NULL DEFAULT 35,
    slider_initiative INTEGER NOT NULL DEFAULT 60,
    trait_tags_json   TEXT NOT NULL DEFAULT '[]',
    custom_prompt     TEXT NOT NULL DEFAULT '',
    voice_config_json TEXT NOT NULL DEFAULT '{}',
    outfits_json      TEXT NOT NULL DEFAULT '[]',
    background_path   TEXT,
    accent_color      TEXT,
    memory_enabled    INTEGER NOT NULL DEFAULT 1,
    familiarity_score REAL NOT NULL DEFAULT 0.0,
    bond_xp           INTEGER NOT NULL DEFAULT 0,
    streak_days       INTEGER NOT NULL DEFAULT 0,
    last_chat_date    TEXT,
    is_builtin        INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    title        TEXT NOT NULL DEFAULT 'Obrolan Baru',
    pinned       INTEGER NOT NULL DEFAULT 0,
    archived     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_char ON sessions(character_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    role         TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content      TEXT NOT NULL,
    expression   TEXT,
    action       TEXT,
    triaged      INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_untriaged ON messages(character_id, triaged) WHERE triaged = 0;

CREATE TABLE IF NOT EXISTS memories (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id       TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    kind               TEXT NOT NULL CHECK (kind IN ('fact', 'episode')),
    source             TEXT NOT NULL DEFAULT 'user_fact'
                       CHECK (source IN ('user_fact', 'shared_moment', 'joke_or_roleplay', 'manual_user')),
    canonical_key      TEXT,
    content            TEXT NOT NULL,
    importance         REAL NOT NULL DEFAULT 0.5,
    emotional_weight   REAL NOT NULL DEFAULT 0.0,
    embedding          BLOB,
    embedding_model    TEXT,
    referenced_count   INTEGER NOT NULL DEFAULT 0,
    last_referenced_at TEXT,
    created_at         TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_memories_canonical
    ON memories(character_id, canonical_key) WHERE canonical_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_memories_char_kind ON memories(character_id, kind);

CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS known_faces (
    id            TEXT PRIMARY KEY,
    person_name   TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner', 'friend', 'family')),
    embedding_enc BLOB NOT NULL,
    sample_count  INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function nowIsoSql(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export class AiraDatabase {
  private readonly dbPath: string | null;
  private db!: Database;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistDirty = false;
  private persistWriting = false;
  private dailyChatCounts = new Map<string, number>();

  private constructor(dbPath: string | null) {
    this.dbPath = dbPath;
  }

  static async open(dbPath: string | null, wasmPath?: string): Promise<AiraDatabase> {
    const instance = new AiraDatabase(dbPath);
    const sqlConfig =
      wasmPath && fs.existsSync(wasmPath)
        ? ({ wasmBinary: new Uint8Array(fs.readFileSync(wasmPath)).buffer } as unknown as Parameters<typeof initSqlJs>[0])
        : undefined;
    const SQL = await initSqlJs(sqlConfig);

    if (dbPath && fs.existsSync(dbPath)) {
      const fileBuf = fs.readFileSync(dbPath);
      instance.db = new SQL.Database(fileBuf);
    } else {
      instance.db = new SQL.Database();
    }

    instance.db.exec(SCHEMA_SQL);
    instance.migrateSessionsColumns();
    instance.migrateCharactersRelationshipColumns();
    instance.seedBuiltinCharacter();
    instance.persist();
    return instance;
  }

  private migrateCharactersRelationshipColumns(): void {
    const cols = this.queryAll<{ name: string }>('PRAGMA table_info(characters)');
    const names = new Set(cols.map((c) => String(c.name)));
    if (!names.has('bond_xp')) {
      this.db.exec('ALTER TABLE characters ADD COLUMN bond_xp INTEGER NOT NULL DEFAULT 0');
    }
    if (!names.has('streak_days')) {
      this.db.exec('ALTER TABLE characters ADD COLUMN streak_days INTEGER NOT NULL DEFAULT 0');
    }
    if (!names.has('last_chat_date')) {
      this.db.exec('ALTER TABLE characters ADD COLUMN last_chat_date TEXT');
    }
    if (!names.has('outfits_json')) {
      this.db.exec("ALTER TABLE characters ADD COLUMN outfits_json TEXT NOT NULL DEFAULT '[]'");
    }
    if (!names.has('background_path')) {
      this.db.exec('ALTER TABLE characters ADD COLUMN background_path TEXT');
    }
    if (!names.has('accent_color')) {
      this.db.exec('ALTER TABLE characters ADD COLUMN accent_color TEXT');
    }
  }

  private migrateSessionsColumns(): void {
    const cols = this.queryAll<{ name: string }>('PRAGMA table_info(sessions)');
    const names = new Set(cols.map((c) => String(c.name)));
    if (!names.has('pinned')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
    }
    if (!names.has('archived')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
    }
  }

  private persist(): void {
    if (!this.dbPath) return;
    this.persistDirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushPersistAsync();
    }, 450);
  }

  private async flushPersistAsync(): Promise<void> {
    if (!this.dbPath || !this.persistDirty || this.persistWriting) return;
    this.persistWriting = true;
    this.persistDirty = false;
    try {
      const bytes = this.db.export();
      await fs.promises.mkdir(path.dirname(this.dbPath), { recursive: true });
      await fs.promises.writeFile(this.dbPath, Buffer.from(bytes));
    } catch {
      this.persistDirty = true;
    } finally {
      this.persistWriting = false;
      if (this.persistDirty && !this.persistTimer) {
        this.persistTimer = setTimeout(() => {
          this.persistTimer = null;
          void this.flushPersistAsync();
        }, 450);
      }
    }
  }

  private flushPersistSync(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.dbPath) return;
    this.persistDirty = false;
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    const bytes = this.db.export();
    fs.writeFileSync(this.dbPath, Buffer.from(bytes));
  }

  private queryAll<T extends Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T extends Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows[0] ?? null;
  }

  private run(sql: string, params: SqlValue[] = []): void {
    this.db.run(sql, params);
  }

  private lastInsertId(): number {
    const row = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    return Number(row?.id ?? 0);
  }

  private seedBuiltinCharacter(): void {
    const ts = nowIsoSql();
    for (const def of Object.values(BUILTIN_CHARACTER_DEFAULTS)) {
      const existing = this.queryOne<{ id: string }>('SELECT id FROM characters WHERE id = ?', [def.id]);
      if (existing) continue;
      this.run(
        `INSERT INTO characters (
          id, name, avatar_vrm_path, thumbnail_path, language,
          slider_warmth, slider_energy, slider_verbosity, slider_initiative,
          trait_tags_json, custom_prompt, voice_config_json, outfits_json, background_path, accent_color,
          memory_enabled, familiarity_score, bond_xp, streak_days, last_chat_date, is_builtin, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0.05, 0, 0, NULL, 1, ?, ?)`,
        [
          def.id,
          def.name,
          def.avatarVrmPath,
          def.thumbnailPath,
          def.language,
          def.sliders.warmth,
          def.sliders.energy,
          def.sliders.verbosity,
          def.sliders.initiative,
          JSON.stringify(def.traitTags),
          def.customPrompt,
          JSON.stringify(def.voiceConfig),
          JSON.stringify(def.outfits),
          def.backgroundPath,
          def.accentColor,
          ts,
          ts,
        ]
      );
    }
  }

  private rowToCharacter(r: Record<string, SqlValue>): CharacterProfile {
    let tags: string[] = [];
    let voice: VoiceConfig = {
      provider: 'gemini',
      voiceId: 'Leda',
      model: DEFAULT_GEMINI_TTS_MODEL,
      styleInstruction: DEFAULT_AIRA_TTS_INSTRUCTION.id,
      rate: 1.05,
      pitch: 1.1,
    };
    try {
      tags = JSON.parse(String(r.trait_tags_json ?? '[]'));
    } catch {
      tags = [];
    }
    try {
      voice = { ...voice, ...JSON.parse(String(r.voice_config_json ?? '{}')) };
    } catch {
      /* default */
    }
    let outfits: CharacterOutfit[] = [];
    try {
      outfits = JSON.parse(String(r.outfits_json ?? '[]'));
      if (!Array.isArray(outfits)) outfits = [];
    } catch {
      outfits = [];
    }
    const idStr = String(r.id);
    if (outfits.length === 0) {
      outfits = [
        {
          id: `${idStr}-base`,
          name: `${String(r.name)} Orisinal`,
          vrmPath: r.avatar_vrm_path ? String(r.avatar_vrm_path) : null,
        },
      ];
    }
    return {
      id: idStr,
      name: String(r.name),
      avatarVrmPath: r.avatar_vrm_path ? String(r.avatar_vrm_path) : null,
      thumbnailPath: r.thumbnail_path ? String(r.thumbnail_path) : null,
      language: (String(r.language) as CharacterProfile['language']) || 'id',
      sliders: {
        warmth: Number(r.slider_warmth ?? 42),
        energy: Number(r.slider_energy ?? 72),
        verbosity: Number(r.slider_verbosity ?? 35),
        initiative: Number(r.slider_initiative ?? 60),
      },
      traitTags: tags,
      customPrompt: String(r.custom_prompt ?? ''),
      voiceConfig: voice,
      outfits,
      backgroundPath: r.background_path ? String(r.background_path) : null,
      accentColor: r.accent_color ? String(r.accent_color) : null,
      memoryEnabled: Number(r.memory_enabled ?? 1) === 1,
      familiarityScore: Number(r.familiarity_score ?? 0),
      bondXp: Number(r.bond_xp ?? 0),
      streakDays: Number(r.streak_days ?? 0),
      lastChatDate: r.last_chat_date ? String(r.last_chat_date) : null,
      isBuiltin: Number(r.is_builtin ?? 0) === 1,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listCharacters(): CharacterProfile[] {
    return this.queryAll('SELECT * FROM characters ORDER BY is_builtin DESC, updated_at DESC').map((r) =>
      this.rowToCharacter(r)
    );
  }

  getCharacter(id: string): CharacterProfile | null {
    const row = this.queryOne('SELECT * FROM characters WHERE id = ?', [id]);
    return row ? this.rowToCharacter(row) : null;
  }

  upsertCharacter(input: Partial<CharacterProfile> & { name: string }): CharacterProfile {
    const id = input.id?.trim() || genId('char');
    const existing = this.getCharacter(id);
    const ts = nowIsoSql();

    const next: CharacterProfile = {
      id,
      name: input.name.trim().slice(0, 64) || 'Karakter',
      avatarVrmPath: input.avatarVrmPath !== undefined ? input.avatarVrmPath : existing?.avatarVrmPath ?? null,
      thumbnailPath: input.thumbnailPath !== undefined ? input.thumbnailPath : existing?.thumbnailPath ?? null,
      language: input.language ?? existing?.language ?? 'id',
      sliders: {
        warmth: clampInt(input.sliders?.warmth ?? existing?.sliders.warmth ?? 50, 0, 100),
        energy: clampInt(input.sliders?.energy ?? existing?.sliders.energy ?? 60, 0, 100),
        verbosity: clampInt(input.sliders?.verbosity ?? existing?.sliders.verbosity ?? 35, 0, 100),
        initiative: clampInt(input.sliders?.initiative ?? existing?.sliders.initiative ?? 55, 0, 100),
      },
      traitTags: input.traitTags ?? existing?.traitTags ?? [],
      customPrompt: input.customPrompt ?? existing?.customPrompt ?? '',
      voiceConfig: input.voiceConfig ??
        existing?.voiceConfig ?? {
          provider: 'gemini',
          voiceId: 'Leda',
          model: DEFAULT_GEMINI_TTS_MODEL,
          styleInstruction: DEFAULT_AIRA_TTS_INSTRUCTION.id,
          rate: 1.05,
          pitch: 1.1,
        },
      outfits:
        input.outfits ??
        existing?.outfits ?? [
          {
            id: `${id}-base`,
            name: `${input.name.trim() || 'Karakter'} Orisinal`,
            vrmPath: input.avatarVrmPath ?? existing?.avatarVrmPath ?? null,
          },
        ],
      backgroundPath: input.backgroundPath !== undefined ? input.backgroundPath : existing?.backgroundPath ?? null,
      accentColor: input.accentColor !== undefined ? input.accentColor : existing?.accentColor ?? null,
      memoryEnabled: input.memoryEnabled ?? existing?.memoryEnabled ?? true,
      familiarityScore: input.familiarityScore ?? existing?.familiarityScore ?? 0,
      bondXp: input.bondXp ?? existing?.bondXp ?? 0,
      streakDays: input.streakDays ?? existing?.streakDays ?? 0,
      lastChatDate: input.lastChatDate !== undefined ? input.lastChatDate : existing?.lastChatDate ?? null,
      isBuiltin: existing?.isBuiltin ?? Boolean(input.isBuiltin),
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };

    if (existing) {
      this.run(
        `UPDATE characters SET
          name=?, avatar_vrm_path=?, thumbnail_path=?, language=?,
          slider_warmth=?, slider_energy=?, slider_verbosity=?, slider_initiative=?,
          trait_tags_json=?, custom_prompt=?, voice_config_json=?, outfits_json=?, background_path=?, accent_color=?,
          memory_enabled=?, familiarity_score=?, bond_xp=?, streak_days=?, last_chat_date=?, updated_at=?
        WHERE id=?`,
        [
          next.name,
          next.avatarVrmPath,
          next.thumbnailPath,
          next.language,
          next.sliders.warmth,
          next.sliders.energy,
          next.sliders.verbosity,
          next.sliders.initiative,
          JSON.stringify(next.traitTags),
          next.customPrompt,
          JSON.stringify(next.voiceConfig),
          JSON.stringify(next.outfits),
          next.backgroundPath,
          next.accentColor,
          next.memoryEnabled ? 1 : 0,
          next.familiarityScore,
          next.bondXp,
          next.streakDays,
          next.lastChatDate,
          ts,
          id,
        ]
      );
    } else {
      this.run(
        `INSERT INTO characters (
          id, name, avatar_vrm_path, thumbnail_path, language,
          slider_warmth, slider_energy, slider_verbosity, slider_initiative,
          trait_tags_json, custom_prompt, voice_config_json, outfits_json, background_path, accent_color,
          memory_enabled, familiarity_score, bond_xp, streak_days, last_chat_date, is_builtin, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          next.id,
          next.name,
          next.avatarVrmPath,
          next.thumbnailPath,
          next.language,
          next.sliders.warmth,
          next.sliders.energy,
          next.sliders.verbosity,
          next.sliders.initiative,
          JSON.stringify(next.traitTags),
          next.customPrompt,
          JSON.stringify(next.voiceConfig),
          JSON.stringify(next.outfits),
          next.backgroundPath,
          next.accentColor,
          next.memoryEnabled ? 1 : 0,
          next.familiarityScore,
          next.bondXp,
          next.streakDays,
          next.lastChatDate,
          next.isBuiltin ? 1 : 0,
          ts,
          ts,
        ]
      );
    }

    this.persist();
    return next;
  }

  deleteCharacter(id: string): void {
    if (id === DEFAULT_CHARACTER_ID || id === DEFAULT_AKARI_CHARACTER_ID) {
      throw new Error('Karakter bawaan (Aira / Akari) tidak dapat dihapus.');
    }
    this.run('DELETE FROM characters WHERE id = ?', [id]);
    this.persist();
  }

  resetCharacterToDefault(characterId: string): CharacterProfile | null {
    const def = BUILTIN_CHARACTER_DEFAULTS[characterId];
    if (!def) return null;
    const ts = nowIsoSql();
    const existing = this.queryOne<{ id: string }>('SELECT id FROM characters WHERE id = ?', [characterId]);
    if (!existing) {
      this.seedBuiltinCharacter();
      return this.getCharacter(characterId);
    }
    this.run(
      `UPDATE characters SET
        name=?, avatar_vrm_path=?, thumbnail_path=?, language=?,
        slider_warmth=?, slider_energy=?, slider_verbosity=?, slider_initiative=?,
        trait_tags_json=?, custom_prompt=?, voice_config_json=?, outfits_json=?,
        background_path=?, accent_color=?, updated_at=?
      WHERE id=?`,
      [
        def.name,
        def.avatarVrmPath,
        def.thumbnailPath,
        def.language,
        def.sliders.warmth,
        def.sliders.energy,
        def.sliders.verbosity,
        def.sliders.initiative,
        JSON.stringify(def.traitTags),
        def.customPrompt,
        JSON.stringify(def.voiceConfig),
        JSON.stringify(def.outfits),
        def.backgroundPath,
        def.accentColor,
        ts,
        def.id,
      ]
    );
    this.persist();
    return this.getCharacter(characterId);
  }

  exportCharacterCard(id: string): CharacterCardFile {
    const ch = this.getCharacter(id);
    if (!ch) throw new Error('Karakter tidak ditemukan.');
    return {
      schemaVersion: 1,
      name: ch.name,
      language: ch.language,
      sliders: { ...ch.sliders },
      traitTags: [...ch.traitTags],
      customPrompt: ch.customPrompt,
      voiceConfig: { ...ch.voiceConfig },
    };
  }

  importCharacterCard(card: CharacterCardFile): CharacterProfile {
    return this.upsertCharacter({
      name: card.name,
      language: card.language,
      sliders: card.sliders,
      traitTags: card.traitTags ?? [],
      customPrompt: card.customPrompt ?? '',
      voiceConfig: card.voiceConfig,
      isBuiltin: false,
    });
  }

  // ── Sessions & Messages (STM) ─────────────────────────────────────────────

  getOrCreatePrimarySession(characterId: string): ChatSession {
    const active = this.listSessions(characterId).find((s) => !s.archived);
    if (active) return active;
    return this.createSession(characterId, 'Obrolan Utama');
  }

  recordRelationshipInteraction(
    characterId: string,
    xpDelta = 10,
    source: 'chat' | 'activity' | 'headpat' = xpDelta > 12 ? 'activity' : 'chat'
  ): { character: CharacterProfile; levelUp: boolean; previousLevel: number; newLevel: number; effectiveXpDelta: number } {
    const ch = this.getCharacter(characterId);
    if (!ch) throw new Error('Karakter tidak ditemukan.');

    const beforeLevel = computeRelationshipInfo(ch.bondXp, ch.streakDays).level;
    const today = getLocalDateString();
    const yesterday = getYesterdayDateString();

    let nextStreak = ch.streakDays;
    let bonusXp = 0;
    if (ch.lastChatDate !== today) {
      nextStreak = ch.lastChatDate === yesterday ? ch.streakDays + 1 : 1;
      bonusXp = 15;
    }

    // Diminishing returns untuk obrolan reguler agar hubungan berkembang alami lintas hari
    // (aktivitas/game & bonus streak tetap 100%!)
    let effectiveDelta = Math.max(0, Math.round(xpDelta));
    if (source === 'chat' && effectiveDelta > 0) {
      const countKey = `${characterId}:${today}`;
      const count = (this.dailyChatCounts.get(countKey) ?? 0) + 1;
      this.dailyChatCounts.set(countKey, count);
      if (count > 28) effectiveDelta = Math.max(1, Math.round(effectiveDelta * 0.2));
      else if (count > 12) effectiveDelta = Math.max(2, Math.round(effectiveDelta * 0.4));
    }

    const nextXp = Math.max(0, ch.bondXp + effectiveDelta + bonusXp);
    const nextFamiliarity = Math.min(1, Number((nextXp / 1650).toFixed(3)));
    const afterLevel = computeRelationshipInfo(nextXp, nextStreak).level;

    const updated = this.upsertCharacter({
      id: characterId,
      name: ch.name,
      bondXp: nextXp,
      streakDays: nextStreak,
      lastChatDate: today,
      familiarityScore: nextFamiliarity,
    });

    return {
      character: updated,
      levelUp: afterLevel > beforeLevel,
      previousLevel: beforeLevel,
      newLevel: afterLevel,
      effectiveXpDelta: effectiveDelta + bonusXp,
    };
  }

  getLastUserMessageTime(characterId: string): string | null {
    const row = this.queryOne<{ created_at: string }>(
      "SELECT created_at FROM messages WHERE character_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1",
      [characterId]
    );
    return row?.created_at ? String(row.created_at) : null;
  }

  getCoreProfileMemories(characterId: string, limit = 5): MemoryItem[] {
    const coreKeys = [
      'nama',
      'panggilan',
      'pekerjaan',
      'hobi',
      'makanan_favorit',
      'hewan_peliharaan',
      'orang_terdekat',
      'tempat_tinggal',
    ];
    const placeholders = coreKeys.map(() => '?').join(',');
    const rows = this.queryAll(
      `SELECT * FROM memories
       WHERE character_id = ?
         AND kind = 'fact'
         AND source != 'joke_or_roleplay'
         AND (canonical_key IN (${placeholders}) OR importance >= 0.85)
       ORDER BY importance DESC, updated_at DESC
       LIMIT ?`,
      [characterId, ...coreKeys, limit]
    );
    return rows.map((r) => this.rowToMemory(r));
  }

  listSessions(characterId: string): ChatSession[] {
    return this.queryAll(
      'SELECT * FROM sessions WHERE character_id = ? ORDER BY pinned DESC, updated_at DESC, rowid DESC',
      [characterId]
    ).map((r) => ({
      id: String(r.id),
      characterId: String(r.character_id),
      title: String(r.title),
      pinned: Number(r.pinned ?? 0) === 1,
      archived: Number(r.archived ?? 0) === 1,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  createSession(characterId: string, title = 'Obrolan Baru'): ChatSession {
    const id = genId('sess');
    const ts = nowIsoSql();
    this.run(
      'INSERT INTO sessions (id, character_id, title, pinned, archived, created_at, updated_at) VALUES (?, ?, ?, 0, 0, ?, ?)',
      [id, characterId, title.slice(0, 60) || 'Obrolan Baru', ts, ts]
    );
    this.persist();
    return { id, characterId, title, pinned: false, archived: false, createdAt: ts, updatedAt: ts };
  }

  renameSession(sessionId: string, title: string): void {
    const clean = title.trim().slice(0, 60) || 'Obrolan Baru';
    this.run('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?', [clean, nowIsoSql(), sessionId]);
    this.persist();
  }

  pinSession(sessionId: string, pinned: boolean): void {
    this.run('UPDATE sessions SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, sessionId]);
    this.persist();
  }

  archiveSession(sessionId: string, archived: boolean): void {
    this.run('UPDATE sessions SET archived = ?, pinned = CASE WHEN ? = 1 THEN 0 ELSE pinned END WHERE id = ?', [
      archived ? 1 : 0,
      archived ? 1 : 0,
      sessionId,
    ]);
    this.persist();
  }

  deleteMessage(messageId: number): void {
    this.run('DELETE FROM messages WHERE id = ?', [messageId]);
    this.persist();
  }

  deleteSession(sessionId: string): void {
    this.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
    this.persist();
  }

  clearAllSessions(characterId: string): void {
    this.run('DELETE FROM messages WHERE character_id = ?', [characterId]);
    this.run('DELETE FROM sessions WHERE character_id = ?', [characterId]);
    this.persist();
  }

  addMessage(params: {
    sessionId: string;
    characterId: string;
    role: 'user' | 'assistant';
    content: string;
    expression?: string | null;
    action?: string | null;
  }): ChatMessage {
    const ts = nowIsoSql();
    this.run(
      `INSERT INTO messages (session_id, character_id, role, content, expression, action, triaged, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        params.sessionId,
        params.characterId,
        params.role,
        params.content,
        params.expression ?? null,
        params.action ?? null,
        ts,
      ]
    );
    const id = this.lastInsertId();
    if (params.role === 'user') {
      const countRow = this.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM messages WHERE session_id = ?',
        [params.sessionId]
      );
      if (Number(countRow?.cnt ?? 0) <= 1) {
        const title = params.content.trim().slice(0, 42) || 'Obrolan Baru';
        this.run('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?', [title, ts, params.sessionId]);
      } else {
        this.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [ts, params.sessionId]);
      }
    } else {
      this.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [ts, params.sessionId]);
    }
    this.persist();
    return {
      id,
      sessionId: params.sessionId,
      characterId: params.characterId,
      role: params.role,
      content: params.content,
      expression: params.expression ?? null,
      action: params.action ?? null,
      createdAt: ts,
    };
  }

  listMessages(sessionId: string, limit = 100): ChatMessage[] {
    const rows = this.queryAll(
      'SELECT * FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?',
      [sessionId, limit]
    ).reverse();
    return rows.map((r) => ({
      id: Number(r.id),
      sessionId: String(r.session_id),
      characterId: String(r.character_id),
      role: String(r.role) as 'user' | 'assistant',
      content: String(r.content),
      expression: r.expression ? String(r.expression) : null,
      action: r.action ? String(r.action) : null,
      createdAt: String(r.created_at),
    }));
  }

  getUntriagedMessages(characterId: string): ChatMessage[] {
    return this.queryAll(
      'SELECT * FROM messages WHERE character_id = ? AND triaged = 0 ORDER BY id ASC',
      [characterId]
    ).map((r) => ({
      id: Number(r.id),
      sessionId: String(r.session_id),
      characterId: String(r.character_id),
      role: String(r.role) as 'user' | 'assistant',
      content: String(r.content),
      expression: r.expression ? String(r.expression) : null,
      action: r.action ? String(r.action) : null,
      createdAt: String(r.created_at),
    }));
  }

  markMessagesTriaged(messageIds: number[]): void {
    if (messageIds.length === 0) return;
    const placeholders = messageIds.map(() => '?').join(',');
    this.run(`UPDATE messages SET triaged = 1 WHERE id IN (${placeholders})`, messageIds);
    this.persist();
  }

  // ── Memories (LTM Facts + Episodic + Vector Search) ───────────────────────

  private rowToMemory(r: Record<string, SqlValue>): MemoryItem {
    return {
      id: Number(r.id),
      characterId: String(r.character_id),
      kind: String(r.kind) as MemoryKind,
      source: String(r.source) as MemorySource,
      canonicalKey: r.canonical_key ? String(r.canonical_key) : null,
      content: String(r.content),
      importance: Number(r.importance ?? 0.5),
      emotionalWeight: Number(r.emotional_weight ?? 0),
      embeddingModel: r.embedding_model ? String(r.embedding_model) : null,
      referencedCount: Number(r.referenced_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  upsertMemory(input: {
    id?: number;
    characterId: string;
    kind: MemoryKind;
    source: MemorySource;
    canonicalKey?: string | null;
    content: string;
    importance?: number;
    emotionalWeight?: number;
    embedding?: Float32Array;
    embeddingModel?: string;
  }): MemoryItem {
    const content = input.content.trim();
    const canonicalKey = input.kind === 'fact' ? canonicalizeMemoryKey(input.canonicalKey) : null;
    const importance = Math.min(1, Math.max(0, input.importance ?? 0.5));
    const emotionalWeight = Math.min(1, Math.max(-1, input.emotionalWeight ?? 0));
    const vec = input.embedding ?? computeLocalEmbedding(`${canonicalKey ?? ''} ${content}`);
    const vecBlob = serializeEmbedding(vec);
    const embedModel = input.embeddingModel ?? LOCAL_EMBED_MODEL;
    const ts = nowIsoSql();

    let targetId = input.id;
    if (!targetId && canonicalKey) {
      const existing = this.queryOne<{ id: number }>(
        'SELECT id FROM memories WHERE character_id = ? AND canonical_key = ?',
        [input.characterId, canonicalKey]
      );
      if (existing) targetId = Number(existing.id);
    }

    if (targetId) {
      this.run(
        `UPDATE memories SET
          kind=?, source=?, canonical_key=?, content=?,
          importance=?, emotional_weight=?, embedding=?, embedding_model=?, updated_at=?
         WHERE id=?`,
        [input.kind, input.source, canonicalKey, content, importance, emotionalWeight, vecBlob, embedModel, ts, targetId]
      );
      this.persist();
      const row = this.queryOne('SELECT * FROM memories WHERE id = ?', [targetId]);
      return this.rowToMemory(row!);
    }

    this.run(
      `INSERT INTO memories (
        character_id, kind, source, canonical_key, content,
        importance, emotional_weight, embedding, embedding_model,
        referenced_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [input.characterId, input.kind, input.source, canonicalKey, content, importance, emotionalWeight, vecBlob, embedModel, ts, ts]
    );
    const newId = this.lastInsertId();
    this.persist();
    const row = this.queryOne('SELECT * FROM memories WHERE id = ?', [newId]);
    return this.rowToMemory(row!);
  }

  listMemories(characterId: string, query?: string): MemoryItem[] {
    if (query && query.trim()) {
      return this.searchMemories(characterId, query.trim(), 50, 0);
    }
    return this.queryAll(
      'SELECT * FROM memories WHERE character_id = ? ORDER BY updated_at DESC, id DESC',
      [characterId]
    ).map((r) => this.rowToMemory(r));
  }

  getMemoriesNeedingEmbedding(
    characterId: string,
    targetModel: string,
    limit = 20
  ): Array<{ id: number; canonicalKey: string | null; content: string }> {
    return this.queryAll(
      `SELECT id, canonical_key, content FROM memories
       WHERE character_id = ? AND (embedding_model IS NULL OR embedding_model != ?)
       ORDER BY updated_at DESC, id DESC
       LIMIT ?`,
      [characterId, targetModel, limit]
    ).map((r) => ({
      id: Number(r.id),
      canonicalKey: r.canonical_key ? String(r.canonical_key) : null,
      content: String(r.content),
    }));
  }

  updateMemoryEmbedding(id: number, vec: Float32Array, model: string): void {
    this.run('UPDATE memories SET embedding = ?, embedding_model = ? WHERE id = ?', [
      serializeEmbedding(vec),
      model,
      id,
    ]);
    this.persist();
  }

  searchMemories(
    characterId: string,
    query: string,
    topK = 5,
    minScore = 0.28,
    queryEmbedding?: Float32Array,
    queryEmbeddingModel?: string
  ): MemoryItem[] {
    const rows = this.queryAll('SELECT * FROM memories WHERE character_id = ?', [characterId]);
    if (rows.length === 0) return [];

    const effectiveModel = queryEmbedding ? (queryEmbeddingModel ?? LOCAL_EMBED_MODEL) : LOCAL_EMBED_MODEL;
    const qVec = queryEmbedding ?? computeLocalEmbedding(query);

    const parsed = rows.map((r) => {
      const item = this.rowToMemory(r);
      const blob = r.embedding instanceof Uint8Array ? r.embedding : null;
      const emb = deserializeEmbedding(blob);
      const docTokens = tokenizeContentWords(`${item.canonicalKey ?? ''} ${item.content}`);
      return { item, embedding: emb, docTokens };
    });

    const { idf, avgDocLen } = buildCorpusIdf(parsed.map((p) => p.docTokens));
    const nowMs = Date.now();
    const scored = parsed.map((p) => ({
      ...p.item,
      score: scoreMemoryHybrid(query, qVec, { item: p.item, embedding: p.embedding }, nowMs, {
        queryEmbeddingModel: effectiveModel,
        idf,
        avgDocLen,
      }),
    }));

    return scored
      .filter((m) => (m.score ?? 0) >= minScore)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, topK);
  }

  deleteMemory(id: number): void {
    this.run('DELETE FROM memories WHERE id = ?', [id]);
    this.persist();
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  getSettings(): AppSettings {
    const rows = this.queryAll<{ key: string; value_json: string }>('SELECT key, value_json FROM app_settings');
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      llm: { ...DEFAULT_SETTINGS.llm },
      tts: { ...DEFAULT_SETTINGS.tts },
      stt: { ...DEFAULT_SETTINGS.stt },
    };
    let shouldMigrateWallpaper = false;
    for (const row of rows) {
      try {
        const val = JSON.parse(row.value_json);
        if (row.key === 'app') {
          Object.assign(merged, val, {
            llm: { ...DEFAULT_SETTINGS.llm, ...(val.llm ?? {}) },
            tts: { ...DEFAULT_SETTINGS.tts, ...(val.tts ?? {}) },
            stt: { ...DEFAULT_SETTINGS.stt, ...(val.stt ?? {}) },
          });
          if (val.wallpaperDefaultMigrated !== true) {
            shouldMigrateWallpaper = true;
            if (val.backgroundMode === 'lavender') {
              merged.backgroundMode = 'wallpaper';
            }
            merged.wallpaperDefaultMigrated = true;
          }
        }
      } catch {
        /* abaikan JSON rusak */
      }
    }
    if (shouldMigrateWallpaper) {
      this.run(
        `INSERT INTO app_settings (key, value_json, updated_at) VALUES ('app', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        [JSON.stringify(merged), nowIsoSql()]
      );
      this.persist();
    }
    return merged;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const cur = this.getSettings();
    const next: AppSettings = {
      ...cur,
      ...patch,
      llm: { ...cur.llm, ...(patch.llm ?? {}) },
      tts: { ...cur.tts, ...(patch.tts ?? {}) },
      stt: { ...cur.stt, ...(patch.stt ?? {}) },
    };
    this.run(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES ('app', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [JSON.stringify(next), nowIsoSql()]
    );
    this.persist();
    return next;
  }

  resetToInitialOnboarding(): AppSettings {
    return this.updateSettings({
      onboardingCompleted: false,
      privacyConsentAccepted: false,
    });
  }

  // ── Privacy: Export / Import / Wipe All ───────────────────────────────────

  exportBackup(): BackupPayload {
    const characters = this.listCharacters();
    const sessions = this.queryAll('SELECT * FROM sessions ORDER BY created_at ASC').map((r) => ({
      id: String(r.id),
      characterId: String(r.character_id),
      title: String(r.title),
      pinned: Number(r.pinned ?? 0) === 1,
      archived: Number(r.archived ?? 0) === 1,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
    const messages = this.queryAll('SELECT * FROM messages ORDER BY id ASC').map((r) => ({
      id: Number(r.id),
      sessionId: String(r.session_id),
      characterId: String(r.character_id),
      role: String(r.role) as 'user' | 'assistant',
      content: String(r.content),
      expression: r.expression ? String(r.expression) : null,
      action: r.action ? String(r.action) : null,
      createdAt: String(r.created_at),
    }));
    const memories = this.queryAll('SELECT * FROM memories ORDER BY id ASC').map((r) => this.rowToMemory(r));
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      characters,
      sessions,
      messages,
      memories,
      settings: this.getSettings(),
    };
  }

  importBackup(payload: BackupPayload): { importedCharacters: number; importedMemories: number } {
    let importedCharacters = 0;
    let importedMemories = 0;

    for (const ch of payload.characters ?? []) {
      this.upsertCharacter(ch);
      importedCharacters++;
    }
    for (const m of payload.memories ?? []) {
      this.upsertMemory({
        characterId: m.characterId,
        kind: m.kind,
        source: m.source,
        canonicalKey: m.canonicalKey,
        content: m.content,
        importance: m.importance,
        emotionalWeight: m.emotionalWeight,
      });
      importedMemories++;
    }
    this.persist();
    return { importedCharacters, importedMemories };
  }

  wipeAllData(): void {
    this.run('DELETE FROM messages');
    this.run('DELETE FROM sessions');
    this.run('DELETE FROM memories');
    this.run('DELETE FROM known_faces');
    this.run('DELETE FROM characters WHERE is_builtin = 0');
    this.resetCharacterToDefault(DEFAULT_CHARACTER_ID);
    this.resetCharacterToDefault(DEFAULT_AKARI_CHARACTER_ID);
    this.run('UPDATE characters SET familiarity_score = 0.05, bond_xp = 0, streak_days = 0, last_chat_date = NULL WHERE is_builtin = 1');
    this.dailyChatCounts.clear();
    this.flushPersistSync();
  }

  close(): void {
    this.flushPersistSync();
    this.db.close();
  }
}

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}
