# Open-Aira Desktop — Blueprint & Dokumentasi Pengembangan Ulang

Selamat datang di paket dokumentasi resmi untuk perombakan **Aira Desktop** menjadi aplikasi **Open-Source, Local-First, & Bring Your Own Key (BYOK)** berbasis **Electron + TypeScript + Vite + React**.

Dokumen ini disusun sebagai acuan tunggal (*single source of truth*) sebelum penulisan kode dimulai agar pengembangan terarah, terukur, aman secara hukum & privasi, serta ramah bagi kontributor open-source.

---

## Ringkasan Keputusan Utama

| Aspek | Keputusan Final | Alasan Singkat |
| :--- | :--- | :--- |
| **Engine Desktop** | **Electron + TypeScript + Vite + React** *(tanpa Python)* | Konsistensi WebGL/Three.js lintas OS, *transparent click-through overlay* paling matang (`setIgnoreMouseEvents`), dan ramah kontributor JS/TS (selaras dengan keputusan akhir `moeru-ai/airi`). |
| **Arsitektur Backend** | **Direct-to-API & Local-First (Tanpa Server)** | Menghapus total `gateway.py`, `worker.py`, billing, dan cold-start ~20 detik. User cukup install → masukkan API key sendiri (atau pilih Ollama lokal) → langsung ngobrol. |
| **Database & Vector Search** | **SQLite Tunggal (`aira.db`) + `sqlite-vec` + FTS5** | Satu file lokal ringan berisi relasional SQL, pencarian kata kunci FTS5, dan pencarian semantik vektor. Skema 100% kompatibel untuk `aira-mobile` (Unity). |
| **Embedding Default** | **Local ONNX (`multilingual-e5-small`)** *(opsional API)* | Gratis, 100% offline, tidak menyedot kuota API key user di background. |
| **Pipeline AI & Suara** | **Streaming LLM SSE → Inline Emotion Tag → Sentence-Chunked TTS** | Memangkas latensi dari ~3–8 detik menjadi **< 1,5 detik** menuju audio pertama (*Time-to-First-Audio*). |
| **Identitas Visual UI** | **Soft Lavender & Deep Mauve** + mode **Lavender Night** | Mempertahankan DNA warna khas Aira yang orisinil dan lolos kontras WCAG AA, dengan tata letak 4 zona responsif baru (bukan menjiplak UI proyek lain). |
| **Kepatuhan Hukum AI** | **Built-in UU PDP / GDPR / EU AI Act Ready** | Consent & AI Disclosure saat onboarding, Memory Inspector (lihat/edit/hapus/wipe all), Incognito Mode, Export/Import data, API key terenkripsi OS (`safeStorage`), dan nol logging isi chat. |
| **Ruang Lingkup Fitur** | **Fokus Companion 3D Inti + Object Recognition Hybrid** | Menghapus livestreaming (TikTokLive/gift/slap) & Creator Studio. Menyediakan *Character & Personality Studio*, *Base Model Aira*, dan *Import Custom `.vrm` + Pre-Optimizer*. |

---

## Daftar Dokumen

| No | Dokumen | Isi Utama |
| :---: | :--- | :--- |
| 01 | **[01-PRD.md](01-PRD.md)** | *Product Requirements Document*: visi produk, target persona, cakupan fitur v1.0 (*In-Scope* vs *Non-Goals*), alur pengguna (*user journey*), dan metrik keberhasilan. |
| 02 | **[02-ARCHITECTURE.md](02-ARCHITECTURE.md)** | Arsitektur teknis Electron (Main ↔ Preload ↔ Renderer), diagram alur *low-latency streaming*, antarmuka *Provider Adapters* modular, pipeline *VRM Pre-Optimizer*, dan **ADR-001 s.d. ADR-005**. |
| 03 | **[03-MEMORY-AND-PRIVACY.md](03-MEMORY-AND-PRIVACY.md)** | Audit sistem memori lama vs desain baru 3 lapis, skema SQL lengkap `aira.db` (`sqlite-vec` + FTS5 + skema cadangan `known_faces`), algoritma *hybrid retrieval*, *threat model* keamanan, dan kepatuhan hukum AI. |
| 04 | **[04-UI-UX-DESIGN-SYSTEM.md](04-UI-UX-DESIGN-SYSTEM.md)** | Token warna *Soft Lavender & Deep Mauve* dan *Lavender Night*, tipografi, *responsive breakpoints*, *smart camera framing*, serta wireframe seluruh layar & modal utama. |
| 05 | **[05-ROADMAP-AND-QUALITY.md](05-ROADMAP-AND-QUALITY.md)** | Peta migrasi aset/kode lama (pakai ulang / tulis ulang / buang), roadmap bertahap **M0–M5**, strategi pengujian otomatis, *performance budget*, dan checklist rilis open-source. |

---

## Cara Membaca Dokumen Ini

- **Untuk Pemilik Produk / Maintainer:** Mulai dari `01-PRD.md` → `04-UI-UX-DESIGN-SYSTEM.md` → `05-ROADMAP-AND-QUALITY.md`.
- **Untuk Developer / Kontributor:** Mulai dari `02-ARCHITECTURE.md` → `03-MEMORY-AND-PRIVACY.md` → `05-ROADMAP-AND-QUALITY.md`.
- **Prinsip Pengelolaan:** Setiap perubahan arsitektur besar wajib dicatat sebagai ADR baru di `02-ARCHITECTURE.md`, dan dokumen ini diperbarui bersamaan dengan kode — bukan dibiarkan menjadi arsip usang.
