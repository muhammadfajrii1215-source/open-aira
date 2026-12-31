# 03 — Sistem Memori, Database & Kepatuhan Privasi AI

Dokumen ini merinci evolusi sistem memori dari arsitektur lama ke **SQLite lokal (`aira.db` + `sqlite-vec` + FTS5)**, skema tabel siap pakai, algoritma *hybrid retrieval* hemat kuota API, serta standar kepatuhan hukum AI & keamanan (*threat model*) untuk **Open-Aira Desktop**.

---

## 1. Audit Memori Lama vs Desain Baru (Sederhana tapi Tetap Cerdas)

Backend SaaS lama (`aira-saas-project/migrations/001_initial_schema.sql`) memiliki **9 tabel konten & state** dengan **3 jadwal triage LLM terpisah** dan panggilan embedding berulang:

| Lapisan Lama (`pgvector` / Postgres) | Masalah di Versi Lama | Nasib di Open-Aira (`aira.db`) |
| :--- | :--- | :--- |
| `sessions` + `messages` + `session_state` | Terpisah-pisah, `history` in-memory sempat rawan bocor & tidak sinkron. | **Dipertahankan & Disederhanakan:** `sessions` + `messages` sebagai **STM** (15–20 pesan terakhir). |
| `user_memory` (LTM Facts) | Triage tiap 6 chat → boros kuota API; bug "nama hantu" karena key ganda tidak konsisten. | **Dipertahankan:** Digabung ke tabel `memories` dengan `kind = 'fact'` + normalisasi `canonical_key`. |
| `episodic_memories` | Triage paralel dengan `extract_and_store_moment` terpisah → dobel panggilan LLM & vektor *orphan*. | **Dipertahankan:** Digabung ke tabel `memories` dengan `kind = 'episode'`. |
| `inside_jokes` + `user_lexicon` | 2 tabel terpisah + jadwal triage tiap 20 chat; seluruh lexicon diinjeksi mentah ke setiap prompt. | **Digabung:** Disimpan sebagai `memories` dengan `kind = 'fact'` dan `source = 'joke_or_roleplay'`. |
| `world_model` | Menyimpulkan kepribadian user secara kaku dari 20–100 chat; menambah kerumitan prompt. | **Dibuang** *(over-engineered & berisiko membuat persepsi bias/creepy)*. |
| `emotional_states` + `relationship_state` | Melacak `fatigue_factor`, `grudge_level`, `fabricated_distress`, 4 lapis `ConstraintAdjuster`. | **Disederhanakan:** Hanya 2 atribut ringan per karakter (`current_mood`, `familiarity_score` opsional). |

### Prinsip Baru: 3 Lapisan + *Source Attribution*
Adaptasi konsep terbaik dari arsitektur `moeru-ai/airi`:
1. **STM (Short-Term Memory):** 15–20 pesan terbaru dari `messages` (jendela geser / *sliding window*).
2. **LTM Facts (`kind = 'fact'`):** Fakta stabil tentang pengguna (nama, hobi, preferensi, slang khas, *inside joke*).
3. **Episodic (`kind = 'episode'`):** Momen atau kejadian bermakna dalam 1 kalimat singkat beserta bobot emosi.
4. **Source Attribution (`source`):** Setiap memori diberi label asal yang jelas agar AI tidak mencampuradukkan candaan dengan fakta nyata:
   - `user_fact` — fakta langsung yang disampaikan user.
   - `shared_moment` — pengalaman obrolan langsung bersama karakter.
   - `joke_or_roleplay` — candaan, fiksi, atau skenario roleplay (tidak boleh diperlakukan sebagai fakta dunia nyata).
   - `manual_user` — ditambahkan atau diedit langsung oleh user di Memory Inspector.

---

## 2. Skema SQL Lengkap `aira.db` (`shared/schema.sql`)

Skema ini dirancang agar **100% identik** antara `aira-desktop` (Node.js `better-sqlite3` + `sqlite-vec`) dan `aira-mobile` (Unity SQLite + `sqlite-vec`).

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- 1. Profil Karakter & Personality Sliders
CREATE TABLE IF NOT EXISTS characters (
    id                TEXT PRIMARY KEY,              -- contoh: 'aira-default'
    name              TEXT NOT NULL,
    avatar_vrm_path   TEXT,                          -- path relatif ke cache VRM lokal
    thumbnail_path    TEXT,
    language          TEXT NOT NULL DEFAULT 'id',
    -- Personality Sliders (0..100) — dikonversi otomatis menjadi instruksi ringkas
    slider_warmth     INTEGER NOT NULL DEFAULT 35,   -- 0=tsundere/gengsi, 100=hangat/suportif
    slider_energy     INTEGER NOT NULL DEFAULT 65,   -- 0=kalem/serius, 100=ceria/jahil
    slider_verbosity  INTEGER NOT NULL DEFAULT 35,   -- 0=singkat padat, 100=bercerita
    slider_initiative INTEGER NOT NULL DEFAULT 55,   -- 0=pasif, 100=aktif bertanya/menggoda
    trait_tags_json   TEXT NOT NULL DEFAULT '[]',    -- contoh: '["tsundere","suka pedas"]'
    custom_prompt     TEXT NOT NULL DEFAULT '',      -- opsional untuk power-user
    voice_config_json TEXT NOT NULL DEFAULT '{}',    -- provider, voiceId, pitch, speed
    memory_enabled    INTEGER NOT NULL DEFAULT 1,    -- 1=aktif, 0=nonaktif
    familiarity_score REAL NOT NULL DEFAULT 0.0,     -- opsional ringan (0.0..1.0)
    is_builtin        INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Sesi Percakapan
CREATE TABLE IF NOT EXISTS sessions (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    title        TEXT NOT NULL DEFAULT 'Obrolan Baru',
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_char ON sessions(character_id, updated_at DESC);

-- 3. Short-Term Memory (Riwayat Pesan)
CREATE TABLE IF NOT EXISTS messages (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    role         TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content      TEXT NOT NULL,
    expression   TEXT,                               -- ekspresi saat pesan assistant dibuat
    action       TEXT,
    triaged      INTEGER NOT NULL DEFAULT 0,         -- 1=sudah dievaluasi triage memori
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_untriaged ON messages(character_id, triaged) WHERE triaged = 0;

-- 4. Long-Term & Episodic Memory (Sumber Kebenaran Utama)
CREATE TABLE IF NOT EXISTS memories (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id      TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    kind              TEXT NOT NULL CHECK (kind IN ('fact', 'episode')),
    source            TEXT NOT NULL DEFAULT 'user_fact'
                      CHECK (source IN ('user_fact', 'shared_moment', 'joke_or_roleplay', 'manual_user')),
    canonical_key     TEXT,                          -- contoh: 'nama', 'hobi' (khusus fact, cegah duplikat)
    content           TEXT NOT NULL,                 -- kalimat ramah manusia untuk Memory Inspector
    importance        REAL NOT NULL DEFAULT 0.5,     -- 0.0..1.0
    emotional_weight  REAL NOT NULL DEFAULT 0.0,     -- -1.0..1.0
    embedding_model   TEXT,                          -- contoh: 'multilingual-e5-small'
    referenced_count  INTEGER NOT NULL DEFAULT 0,
    last_referenced_at TEXT,
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_memories_canonical
    ON memories(character_id, canonical_key) WHERE canonical_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_memories_char_kind ON memories(character_id, kind);

-- 5. Full-Text Search (FTS5) — Pencarian Keyword Offline & Hybrid
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
    content,
    canonical_key,
    content='memories',
    content_rowid='id',
    tokenize='unicode61'
);

-- Trigger sinkronisasi otomatis FTS5 agar tidak pernah out-of-sync
CREATE TRIGGER IF NOT EXISTS trg_memories_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts(rowid, content, canonical_key)
    VALUES (new.id, new.content, COALESCE(new.canonical_key, ''));
END;
CREATE TRIGGER IF NOT EXISTS trg_memories_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, content, canonical_key)
    VALUES ('delete', old.id, old.content, COALESCE(old.canonical_key, ''));
END;
CREATE TRIGGER IF NOT EXISTS trg_memories_au AFTER UPDATE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, content, canonical_key)
    VALUES ('delete', old.id, old.content, COALESCE(old.canonical_key, ''));
    INSERT INTO memories_fts(rowid, content, canonical_key)
    VALUES (new.id, new.content, COALESCE(new.canonical_key, ''));
END;

-- 6. Vector Index (sqlite-vec) — 384 dim default (multilingual-e5-small)
--    Catatan: Jika user mengganti model embedding (mis. gemini-embedding-001 / 3072 dim),
--    sistem menyediakan tombol "Rebuild Vector Index" di Settings.
CREATE VIRTUAL TABLE IF NOT EXISTS memories_vec USING vec0(
    memory_id INTEGER PRIMARY KEY,
    character_id TEXT PARTITION KEY,
    embedding FLOAT[384] distance_metric=cosine
);

-- 7. Pengaturan Aplikasi (NON-SECRET! API key dilarang disimpan di sini)
CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8. [CADANGAN FASE 2 — NONAKTIF DI v1.0] Biometrik Wajah Lokal
--    Hanya menyimpan vektor embedding wajah (tanpa foto mentah).
--    Wajib opt-in eksplisit + enkripsi payload sebelum ditulis.
CREATE TABLE IF NOT EXISTS known_faces (
    id             TEXT PRIMARY KEY,
    person_name    TEXT NOT NULL,
    role           TEXT NOT NULL CHECK (role IN ('owner', 'friend', 'family')),
    embedding_enc  BLOB NOT NULL,                  -- vektor 128/512-dim terenkripsi OS key
    sample_count   INTEGER NOT NULL DEFAULT 1,
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
```

---

## 3. Algoritma Hybrid Retrieval & Triage Hemat Kuota

### A. Hybrid Scoring (Menemukan Top-5 Memori dalam < 10 ms)
Saat user mengirim pesan baru, *Memory Engine* menggabungkan hasil dari **`memories_vec`** (semantik) dan **`memories_fts`** (keyword eksak), khusus untuk `character_id` aktif:

```text
final_score = 0.45 * semantic_score
            + 0.20 * keyword_bm25_norm
            + 0.20 * recency_score          // exp(-0.005 * days_old) -> 30 hari ≈ 0.86
            + 0.15 * importance_or_emotion  // max(importance, abs(emotional_weight))
```

- **Aturan Injeksi Prompt:** Hanya ambil **maksimal 5 memori** dengan `final_score >= 0.35`. Memori dengan `source = 'joke_or_roleplay'` selalu diberi label `[candaan/roleplay]` agar LLM tidak menganggapnya sebagai fakta literal.
- **Fallback Offline:** Jika model embedding belum terunduh atau API embedding gagal, skor semantik otomatis dilepas dan pencarian tetap berjalan normal menggunakan `FTS5 + recency + importance`.

### B. Jadwal Triage Memori (Hemat API Key)
- **Kapan berjalan:** Hanya **1× setiap 10 giliran pesan belum ter-triage** (atau saat user menutup sesi), berjalan di background dan **dilewati total** bila:
  - `Incognito Mode` sedang aktif, atau
  - `memory_enabled = 0` pada karakter aktif, atau
  - toggle global *Auto-Remember* dimatikan di Settings.
- **1 Panggilan LLM Ringkas:** Mengekstrak `facts` dan `episodes` sekaligus (bukan 3 panggilan terpisah seperti sistem lama), dengan *canonicalization* kunci standar (`name`/`nama_panggilan`/`nickname` → `nama`).
- **Transparansi:** User dapat melihat badge halus *"2 memori baru disimpan"* (klik untuk langsung membuka & mengedit di Memory Inspector).

---

## 4. Kepatuhan Hukum AI & Privasi (UU PDP, GDPR, EU AI Act)

| Prinsip Hukum | Implementasi Teknis di Open-Aira Desktop |
| :--- | :--- |
| **Transparansi AI (*AI Disclosure*)** | Layar onboarding & deskripsi aplikasi secara eksplisit menyatakan bahwa Aira adalah karakter AI (bukan manusia). |
| **Persetujuan Eksplisit (*Consent*)** | *First-run Consent Screen* menjelaskan penyimpanan lokal + fakta bahwa jika user memilih provider cloud (BYOK), teks chat/audio yang dikirim akan diproses sesuai kebijakan privasi penyedia tersebut. |
| **Minimisasi Data** | Hanya 15–20 pesan STM + Top-5 memori relevan yang dikirim ke LLM. Foto untuk *Deep Vision* hanya disimpan di RAM sementara, dikompresi, dan langsung dibuang setelah respons diterima. |
| **Hak Akses & Koreksi (*Access & Rectification*)** | **Memory Inspector UI** menampilkan seluruh `memories` dalam kalimat bahasa manusia yang mudah dibaca, lengkap dengan tombol *Edit* dan *Tambah Manual*. |
| **Hak Penghapusan (*Right to Erasure*)** | Tombol **Hapus per memori**, **Hapus sesi chat**, serta tombol merah **Wipe All Data** (menghapus `aira.db`, `memories_vec`, `memories_fts`, dan cache lokal secara permanen dengan konfirmasi). |
| **Portabilitas Data (*Data Portability*)** | Tombol **Export Backup** (file `aira.db` atau JSON human-readable) dan **Import Backup** untuk pindah perangkat atau audit manual. |
| **Mode Tanpa Jejak (*Privacy by Default Option*)** | **Incognito Mode** — satu klik di *History Drawer* untuk mencegah penulisan ke `messages` dan `memories`. |
| **Privasi Kamera & Mikrofon** | Indikator ikon aktif berwarna merah (`#E0234E`) selalu terlihat saat mic/kamera menyala; pengenalan objek lokal tidak pernah mengirim gambar keluar perangkat. |
| **Kesiapan Data Biometrik (Fase 2)** | Tabel `known_faces` default nonaktif, wajib *Biometric Consent* terpisah, proses 100% on-device, nol foto mentah, dan vektor dienkripsi. |

---

## 5. Keamanan & Threat Model (Electron + BYOK)

| Ancaman | Mitigasi Wajib |
| :--- | :--- |
| **Pencurian API Key di Disk** | API key **hanya** disimpan lewat Electron **`safeStorage.encryptString()`** (DPAPI di Windows, Keychain di macOS, libsecret/KWallet di Linux). Dilarang menyimpan API key plaintext di `app_settings`, `electron-store`, atau `.env`. |
| **Kebocoran Data via Log** | **Larangan mutlak** mencetak isi prompt, pesan user, memori, atau API key ke `console.log` maupun file log. Logger hanya mencatat event teknis & kode error yang sudah disanitasi. |
| **Serangan XSS / Remote Code di Renderer** | `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`, serta *Content Security Policy (CSP)* ketat. Aset lokal hanya dilayani lewat protokol terbatasi `aira-asset://` dengan validasi *path traversal*. |
| **Prompt Injection dari Teks/Vision** | Memisahkan blok *system instructions* dan konteks data (memori/label objek kamera) dengan delimiter jelas. Renderer tidak pernah mengeksekusi HTML/JS mentah dari respons LLM (sanitasi Markdown). |
| **Kebocoran Secret ke GitHub** | `.gitignore` ketat + secret scanner (*gitleaks* / GitHub Secret Scanning) aktif di CI sebelum setiap commit/PR. |
