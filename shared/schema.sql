-- Open-Aira Unified Local Database Schema (SQLite 3)
-- Kompatibel untuk aira-desktop (sql.js / better-sqlite3) dan aira-mobile (Unity SQLite).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS characters (
    id                TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    avatar_vrm_path   TEXT,
    thumbnail_path    TEXT,
    language          TEXT NOT NULL DEFAULT 'id',
    slider_warmth     INTEGER NOT NULL DEFAULT 35,
    slider_energy     INTEGER NOT NULL DEFAULT 65,
    slider_verbosity  INTEGER NOT NULL DEFAULT 35,
    slider_initiative INTEGER NOT NULL DEFAULT 55,
    trait_tags_json   TEXT NOT NULL DEFAULT '[]',
    custom_prompt     TEXT NOT NULL DEFAULT '',
    voice_config_json TEXT NOT NULL DEFAULT '{}',
    memory_enabled    INTEGER NOT NULL DEFAULT 1,
    familiarity_score REAL NOT NULL DEFAULT 0.0,
    is_builtin        INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    title        TEXT NOT NULL DEFAULT 'Obrolan Baru',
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

-- Cadangan Fase 2 (NONAKTIF di v1.0): Biometrik Wajah Lokal
CREATE TABLE IF NOT EXISTS known_faces (
    id            TEXT PRIMARY KEY,
    person_name   TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner', 'friend', 'family')),
    embedding_enc BLOB NOT NULL,
    sample_count  INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
