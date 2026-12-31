# 02 — Arsitektur Sistem & Technical Design: Open-Aira Desktop

Dokumen ini menjelaskan arsitektur teknis **Open-Aira Desktop** yang sepenuhnya berjalan secara lokal (*Local-First, Direct-to-API, tanpa Python & tanpa server*), antarmuka modular lintas provider, pipeline streaming rendah-latensi, pipeline optimasi VRM, serta **Architecture Decision Records (ADR)**.

---

## 1. Struktur Monorepo Target (`open-aira`)

Untuk memudahkan pengguna awam mengunduh dari satu halaman GitHub sekaligus menjaga konsistensi antara Desktop dan Mobile di masa depan:

```text
open-aira/
├── README.md                  # Landing page + tombol Download installer (GitHub Releases)
├── LICENSE                    # MIT atau Apache-2.0
├── PRIVACY.md                 # Kebijakan privasi local-first & transparansi AI
├── SECURITY.md                # Prosedur pelaporan kerentanan keamanan
├── CONTRIBUTING.md            # Panduan kontribusi & cara menambah provider baru
├── docs/                      # Dokumentasi lengkap (PRD, Arsitektur, Memori, UI, Roadmap)
├── shared/                    # SATU sumber kebenaran lintas Desktop & Mobile:
│   ├── schema.sql             # Skema SQLite + sqlite-vec + FTS5 (identik Desktop/Mobile)
│   ├── character-schema.json  # Standar format Character Card (.json) komunitas
│   └── prompts/               # Template system prompt ringkas & protokol tag emosi
├── aira-desktop/              # Aplikasi Electron + TypeScript + Vite + React
│   ├── src/
│   │   ├── main/              # Electron Main Process (Node.js TS)
│   │   │   ├── window/        # Window manager, overlay click-through, tray, shortcut
│   │   │   ├── security/      # safeStorage key vault & IPC guard
│   │   │   ├── db/            # SQLite + sqlite-vec + FTS5 + migrasi
│   │   │   ├── providers/     # Adapter LLM, TTS, STT, Embedding, Vision
│   │   │   ├── memory/        # Hybrid RAG retriever & background triage scheduler
│   │   │   ├── assets/        # Protokol aira-asset:// & cache VRM hasil optimasi
│   │   │   └── ipc/           # Typed IPC handlers (zero raw fs/node di renderer)
│   │   ├── preload/           # ContextBridge aman (contextIsolation: true)
│   │   └── renderer/          # React + Vite + CSS Design Tokens
│   │       ├── stage/         # Three.js, @pixiv/three-vrm, animasi 3-tier, procedural motion
│   │       ├── vrm-optimizer/ # Validator, downscaler tekstur, mapper blendshape
│   │       ├── audio/         # WebAudio streaming player, lipsync viseme, mic + VAD
│   │       ├── vision/        # On-device ONNX object detector (Web Worker)
│   │       ├── components/    # Top bar, floating subtitle, chat dock, drawers, modals
│   │       ├── screens/       # Onboarding Wizard, Character Studio, Memory Inspector, Settings
│   │       └── styles/        # Design tokens (Lavender Light & Lavender Night)
│   └── electron-builder.yml   # Konfigurasi installer .exe / .dmg / .AppImage
└── aira-mobile/               # Aplikasi Unity 6 (disinkronkan di fase berikutnya)
```

---

## 2. Arsitektur High-Level (Electron Process Isolation)

Seluruh rahasia (API key), akses database lokal, dan pemanggilan HTTP API berada di **Main Process** sehingga **Renderer Process** murni menangani UI React, render 3D Three.js, audio, dan deteksi objek lokal di Web Worker.

```mermaid
flowchart TB
    subgraph Renderer["Renderer Process (Sandbox + WebSecurity: true)"]
        UI["React UI Shell (4 Zona Responsif)"]
        Stage["3D Stage (Three.js + three-vrm + Procedural Motion)"]
        Audio["Audio Engine (WebAudio Stream + Lipsync + VAD)"]
        VrmOpt["VRM Pre-Optimizer (Canvas Resize + Expression Map)"]
        VisionW["Vision Worker (ONNX / Transformers.js)"]
    end

    Preload["Preload Bridge (Typed IPC API / contextIsolation: true)"]

    subgraph Main["Electron Main Process (Node.js TypeScript)"]
        IPC["Typed IPC Router"]
        Vault["Key Vault (Electron safeStorage)"]
        WinMgr["Window & Overlay Manager (Click-Through + Alt+Space)"]
        Core["Chat Orchestrator (Stream Parser + Prompt Builder)"]
        Mem["Memory Engine (Hybrid RAG + Triage Scheduler)"]
        DB["SQLite (aira.db + sqlite-vec + FTS5)"]
        Adapters["Provider Adapters (LLM / TTS / STT / Embedding / Vision)"]
        AssetProto["aira-asset:// Local Asset Server"]
    end

    subgraph External["Penyedia AI Pilihan User (BYOK / Offline)"]
        CloudAPI["Gemini / OpenAI / Groq / OpenRouter / Fish Audio / ElevenLabs"]
        LocalAI["Ollama / LM Studio / Local ONNX / OS Native TTS"]
    end

    UI <--> Preload
    Stage <--> Preload
    Audio <--> Preload
    VrmOpt <--> Preload
    VisionW --> UI

    Preload <--> IPC
    IPC --> WinMgr
    IPC --> AssetProto
    IPC --> Core
    IPC --> Mem
    Core --> Vault
    Core --> Mem
    Mem --> DB
    Core --> Adapters
    Adapters --> CloudAPI
    Adapters --> LocalAI
```

---

## 3. Low-Latency Streaming Pipeline (Dari Input ke Suara < 1,5 Detik)

Berbeda dari sistem lama yang memblokir UI hingga seluruh JSON LLM selesai, Open-Aira menggunakan **Inline Emotion Tag Streaming + Sentence-Chunked TTS**:

```mermaid
sequenceDiagram
    participant U as User (Ketik/Mic)
    participant R as Renderer (UI + 3D + Audio)
    participant C as Main (Orchestrator)
    participant M as Memory (sqlite-vec + FTS5)
    participant L as LLM Provider (SSE)
    participant T as TTS Provider

    U->>R: Kirim pesan (+ label objek opsional)
    R->>C: ipc.chat.send(text, characterId, incognito)
    C->>M: Hybrid Search (Top-5 memori relevan)
    M-->>C: LTM & Episodic (< 10 ms)
    C->>L: Stream request (System prompt ringkas ~400 token + STM + RAG)
    L-->>C: Token awal: "[happy|bahagia]"
    C-->>R: event.emotion("happy", "bahagia") (< 0,5s)
    R->>R: Picu ekspresi wajah & klip/gestur tubuh Aira
    L-->>C: Token teks kalimat 1 selesai (".", "!", "?")
    C-->>R: event.textDelta("Ih, kamu baru pulang?")
    C->>T: Sintesis TTS kalimat 1 (paralel!)
    T-->>C: Audio stream chunk (PCM / MP3)
    C-->>R: event.audioChunk(bytes)
    R->>R: WebAudio putar + Lipsync viseme + anggukan kepala
    Note over L,T: Kalimat 2 di-generate LLM sementara kalimat 1 sedang diputar
    C-->>R: event.done()
    C->>M: Simpan STM + jadwalkan triage background (jika bukan incognito)
```

### Kontrak Format Output LLM (Ringan & Tahan Banting)
Alih-alih memaksa LLM membungkus JSON ketat, prompt meminta format sederhana:
```text
[happy|bahagia] Ih, kamu baru pulang sekarang? Aku udah nungguin tau... bukan berarti kangen ya!
```
Aturan *StreamTagParser*:
1. Buffer maksimal 32 karakter pertama hingga ditemukan `]`.
2. Ekstrak pasangan `expression` (`neutral`, `happy`, `angry`, `sad`, `relaxed`, `surprised`) dan `action` (dipetakan ke pool animasi VRMA).
3. Jika format tag tidak valid atau hilang dalam 32 karakter pertama → lepaskan seluruh buffer sebagai teks biasa dengan fallback `neutral|ngobrol`.
4. Tag tidak pernah diteruskan ke subtitle maupun TTS.

### Sentence Splitter Cerdas untuk TTS
- Memecah teks ke antrean TTS pada batas tanda baca akhir kalimat (`.`, `!`, `?`, `。`, `！`, `？`, atau baris baru) **dengan batas minimum 18 karakter** agar kata pendek seperti *"Eh?"* tidak selalu memicu request TTS terpisah yang boros.
- Jika user menekan **Stop** atau mengirim pesan baru saat Aira masih bicara → `AbortController` langsung membatalkan stream LLM dan TTS secara serentak (*barge-in*).

---

## 4. Arsitektur Provider Modular (Plug-and-Play)

Semua integrasi AI dipisahkan di `src/main/providers/` dengan antarmuka TypeScript baku. Kontributor cukup menambah 1 file adapter baru dan mendaftarkannya ke *Provider Registry*.

```ts
// Ringkasan kontrak utama (src/main/providers/types.ts)

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  imageBase64?: string; // hanya diisi di RAM untuk Deep Vision on-demand
}

export interface ILLMProvider {
  readonly id: string;
  readonly supportsVision: boolean;
  readonly requiresApiKey: boolean;
  testConnection(config: ProviderConfig): Promise<{ ok: boolean; error?: string }>;
  listModels?(config: ProviderConfig): Promise<string[]>;
  streamChat(
    messages: ChatMessage[],
    config: ProviderConfig,
    signal: AbortSignal
  ): AsyncIterable<string>;
}

export interface ITTSProvider {
  readonly id: string;
  readonly requiresApiKey: boolean;
  synthesizeStream(
    text: string,
    voiceConfig: VoiceConfig,
    signal: AbortSignal
  ): AsyncIterable<Uint8Array>;
}

export interface ISTTProvider {
  readonly id: string;
  transcribe(audioPcm16: Uint8Array, lang: string, config: ProviderConfig): Promise<string>;
}

export interface IEmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<Float32Array[]>;
}

export interface DetectedObject {
  label: string;
  confidence: number;
}
```

### Daftar Adapter Bawaan Target v1.0

| Kategori | Default (Gratis / Nol Setup) | Opsi BYOK / Lokal Lainnya |
| :--- | :--- | :--- |
| **LLM** | Gemini Flash (Free Tier) / Ollama Lokal | OpenAI, Groq, OpenRouter, LM Studio (OpenAI-compatible) |
| **TTS** | OS / Web Native Speech Synthesis (0 ms) | Edge-TTS, Fish Audio, ElevenLabs, Kokoro / Piper Lokal |
| **STT** | Web Speech / Whisper Tiny ONNX Lokal | Groq Whisper (sangat cepat & murah), OpenAI Whisper |
| **Embedding** | **Local ONNX (`multilingual-e5-small`)** | Gemini `gemini-embedding-001`, OpenAI `text-embedding-3-small` |
| **Vision** | On-Device ONNX Object Detector (Web Worker) | Vision LLM on-demand (Gemini / GPT-4o / LLaVA via Ollama) |

---

## 5. Pipeline 3D Stage & Procedural Life

Agar Aira tidak lagi terasa seperti patung kaku yang sekadar berganti klip:

1. **Basis Animasi 3-Tingkat (Porting dari `animation.js`):**
   - **Tingkat 1:** Aksi bicara sesuai tag `[expression|action]`.
   - **Tingkat 2:** Idle kontekstual berbasis `ShuffleBag` (tanpa pengulangan beruntun).
   - **Tingkat 3:** Idle default saat sunyi > 15 detik.
2. **Layer Gerakan Prosedural (Berjalan Setiap Frame di Atas Animasi):**
   - **Idle Breathing:** Modulasi halus tulang `chest` / `spine` mengikuti gelombang sinus berirama natural.
   - **Auto-Blink & Eye Saccade:** Kedipan mata acak alami (interval 2,5–6 detik) dan pergerakan mikro bola mata.
   - **Cursor Look-At:** Rotasi halus tulang `head`, `neck`, dan `eyes` mengikuti posisi kursor mouse (dengan batas sudut anatomis & tombol toggle).
   - **Audio-Reactive Lipsync & Head Nod:** Analisis FFT/RMS dari *WebAudio AnalyserNode* menggerakkan viseme `aa / ih / ou / ee / oh` secara halus serta sedikit anggukan kepala mengikuti puncak energi suara.
3. **Smart Camera Framing:** Saat drawer kiri/kanan dibuka, target kamera Three.js di-lerp halus ke sisi berlawanan agar karakter Aira tetap terlihat utuh di ruang kosong.

---

## 6. VRM Import & Pre-Optimizer Pipeline

Model bawaan repo publik **hanya 1 model base Aira** (aman lisensi). Saat pengguna mengimpor file `.vrm` custom manual:

1. **Validasi Struktur:** Cek header glTF/VRM 0.x atau VRM 1.0, batas ukuran file, dan integritas mesh.
2. **Analisis Beban Model:** Hitung total *triangles*, jumlah *draw calls / materials*, jumlah tekstur, dimensi maksimum tekstur, dan jumlah *SpringBone*.
   - Hijau (< 40k tris): Ringan untuk semua laptop.
   - Kuning (40k–80k tris): Tampilkan saran optimasi tekstur.
   - Merah (> 80k tris): Tampilkan peringatan ramah + rekomendasi *Tier Kualitas Low*.
3. **Optimasi Otomatis (Per-Perangkat):**
   - **Downscale Tekstur:** Resize tekstur di atas batas profil (`High`: 2048px, `Balanced`: 1024px, `Low`: 512px) melalui OffscreenCanvas dengan menjaga aspek rasio & alpha channel.
   - **Strip Metadata Tidak Perlu & Kompresi:** Simpan ulang tekstur teroptimasi (WebP/PNG terkompresi) ke folder cache lokal `userData/vrm-cache/<hash>/`.
   - **SpringBone Cap:** Batasi frekuensi update fisika rambut/baju pada mode hemat daya (30 Hz).
4. **Auto-Mapping Ekspresi & Viseme:** Memetakan otomatis nama ekspresi VRM 0.x (`Joy`, `Angry`, `Sorrow`, `Fun`, `A/I/U/E/O`) maupun VRM 1.0 (`happy`, `angry`, `sad`, `surprised`, `aa/ih/ou/ee/oh`). Jika ada ekspresi hilang, fallback aman ke `neutral` tanpa crash.
5. **Thumbnail & Metadata Cache:** Generate thumbnail PNG 256×256 untuk tampilan kartu karakter sehingga loading berikutnya tidak perlu mengulang optimasi.

---

## 7. Architecture Decision Records (ADR)

### ADR-001 — Memilih Electron (TS + Vite + React) Dibanding Tauri v2 (Rust)
- **Konteks:** Sistem lama memakai Electron sebagai *thin client* untuk Python backend. Tauri v2 menawarkan RAM/ukuran installer lebih kecil, tetapi memerlukan backend Rust dan penulisan ulang kode native per OS.
- **Keputusan:** Tetap menggunakan **Electron (murni TypeScript tanpa Python)**.
- **Konsekuensi:**
  - *(+)* Performa WebGL/Three.js konsisten di Windows/macOS/Linux; API `setIgnoreMouseEvents(true, { forward: true })` sangat matang untuk overlay transparan; selaras dengan keputusan akhir proyek referensi `moeru-ai/airi`; ramah kontributor JS/TS; kode VRM/VRMA & VAD lama langsung bisa dipakai ulang.
  - *(–)* Ukuran installer (~100–160 MB) dan RAM idle (~180–280 MB) lebih besar dari Tauri.
- **Catatan Masa Depan:** Semua akses Main Process dibungkus di balik `window.airaAPI` (*typed IPC*), sehingga frontend React + Three.js tetap portabel jika di masa depan ada eksperimen migrasi shell.

### ADR-002 — Memilih SQLite + `sqlite-vec` + FTS5 Dibanding ChromaDB / Postgres / LanceDB
- **Konteks:** Backend lama memakai PostgreSQL + `pgvector` (sebelumnya ChromaDB). Aplikasi open-source lokal membutuhkan vector search tanpa server yang juga kompatibel dengan `aira-mobile` (Unity).
- **Keputusan:** Menggunakan **1 file SQLite (`aira.db`)** dengan ekstensi **`sqlite-vec`** dan **FTS5**.
- **Konsekuensi:**
  - *(+)* Nol server, 1 file tunggal mudah di-backup/export/hapus (kepatuhan UU PDP/GDPR), mendukung query *hybrid* (filter karakter + FTS5 + vektor) dalam 1 transaksi SQL, kompatibel lintas Desktop & Mobile.
  - *(–)* Bukan untuk jutaan vektor skala enterprise — namun untuk memori personal (ratusan hingga puluhan ribu baris), latensi query tetap < 10 ms.

### ADR-003 — Direct-to-API BYOK & Local-First (Menghapus Server SaaS)
- **Konteks:** Server SaaS lama menyebabkan biaya operasional, *cold-start* 20 detik, ketergantungan autentikasi Google, dan risiko privasi data user tersimpan di server pihak ketiga.
- **Keputusan:** Menghapus total server backend; semua panggilan API langsung dilakukan dari perangkat pengguna menggunakan key sendiri atau model lokal.
- **Konsekuensi:**
  - *(+)* Biaya hosting maintainer Rp 0, privasi maksimal, nol *cold-start*, mudah di-open-source-kan.
  - *(–)* User cloud perlu menyiapkan API key sendiri (dimitigasi dengan panduan & link free tier di Onboarding Wizard + opsi Ollama 100% lokal).

### ADR-004 — Inline Emotion Tag Streaming Dibanding Blocking Full-JSON
- **Konteks:** Memaksa LLM menghasilkan JSON utuh sebelum ditampilkan/disintesis membuat user menunggu 100% token selesai.
- **Keputusan:** Menggunakan streaming SSE dengan prefix `[expression|action]` di awal respons.
- **Konsekuensi:**
  - *(+)* Respons visual muncul < 0,5 detik dan kalimat pertama mulai bersuara sementara kalimat berikutnya masih dihasilkan.
  - *(–)* Membutuhkan parser streaming toleran (*graceful fallback*) jika LLM mengabaikan format tag.

### ADR-005 — Monorepo `open-aira` yang Bersih
- **Konteks:** Saat ini kode tersebar di 3 repositori privat (`aira-app`, `aira-saas-project`, `aira-saas-android`) dengan riwayat git berisi secret dan file biner raksasa (~1,63 GiB).
- **Keputusan:** Membuat **1 repositori publik baru (`open-aira`)** dengan riwayat git bersih dan struktur `aira-desktop/`, `aira-mobile/`, `shared/`, dan `docs/`. Repo lama tetap **Private** sebagai arsip.
- **Konsekuensi:**
  - *(+)* Satu halaman rilis untuk semua pengguna, dokumentasi & format `shared/` selalu sinkron, ukuran clone kecil dan aman dari kebocoran secret lama.
