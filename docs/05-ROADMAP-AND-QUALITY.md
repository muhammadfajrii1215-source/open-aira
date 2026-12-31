# 05 — Roadmap Eksekusi, Migrasi Aset & Standar Kualitas

Dokumen ini memetakan **apa yang dipakai ulang, ditulis ulang, atau dibuang** dari proyek lama, rencana kerja bertahap dari **Milestone 0 hingga rilis v1.0**, strategi pengujian otomatis, serta standar rilis open-source profesional.

---

## 1. Peta Migrasi dari Proyek Lama (`aira-saas-project` & `aira-saas-android`)

| Komponen Lama | Status | Keterangan |
| :--- | :---: | :--- |
| Palet warna `style.css` & `AiraTheme.cs` | **Pertahankan** | Dipindahkan ke design token CSS (`Soft Lavender & Deep Mauve` + tambahan `Lavender Night`). |
| Logika VRM/VRMA Three.js (`vrm-controller.js`, `animation.js`) | **Port ke TS** | Dipertahankan sistem 3-tingkat `ShuffleBag` + ditambah gerakan prosedural (*breathing, blink, look-at, lipsync*). |
| Mekanisme Overlay & Click-Through (`main.js`) | **Port ke TS** | `setIgnoreMouseEvents`, `aira-asset://`, tray icon, dan `saveWindowState`. |
| Aset VAD (`@ricky0123/vad-web`, `ring-processor.js`) | **Pertahankan** | Diperbarui agar terhubung ke adapter STT lokal/cloud. |
| Model **base `aira.vrm`** & VRMA original | **Audit & Pertahankan** | Pastikan hak distribusi publik aman sebelum disalin ke repo `open-aira` (atau gunakan Git LFS / Releases asset). |
| **Frontend UI (`index.html`, `app.js`, `input-panel.js`)** | **Tulis Ulang** | Dibangun ulang dengan **React + Vite + TypeScript** mengikuti layout 4 zona responsif di `04-UI-UX-DESIGN-SYSTEM.md`. |
| **Pipeline AI, Memory, Database (`src/*.py`, `aira/*.py`)** | **Tulis Ulang di TS** | Seluruh backend Python dihapus dan diganti modul TypeScript langsung di Electron Main Process (`SQLite + sqlite-vec + FTS5`, Streaming LLM, Sentence-Chunked TTS). |
| **`gateway.py`, `worker.py`, `auth_google.py`, `energy_ledger.py`, Midtrans** | **Buang Total** | Tidak diperlukan untuk arsitektur *Local-First BYOK*. |
| **TikTokLive, Gift Worker, Slap Worker, Live Comment Queue** | **Buang Total** | Di luar cakupan *companion* inti v1.0. |
| **Creator Studio / Scripted / Teleprompter** | **Buang Total** | Di luar cakupan v1.0. |
| **Model & prompt pihak ketiga (`furina`, `hutao`, `nilou`, `kurisu`)** | **Hapus Mutlak** | Risiko hak cipta / DMCA takedown. |
| **File log, `.wav` eksperimen, `.env`, `beta_invite_keys*.json`, `aira.db` lama** | **Hapus Mutlak** | Tidak boleh ikut terbawa ke repo publik baru. |

---

## 2. Roadmap Pengembangan Bertahap (M0 – M5)

### Milestone 0 — Sanitasi Keamanan & Fondasi Repo
- **Tindakan Owner (Kritis):** Revoke/rotate semua API key & kredensial yang pernah tersentuh repo lama (`FISH_API_KEY_1`, invite keys, token VTube, password VPS). Biarkan ketiga repo lama tetap **Private**.
- Buat repositori publik/draft baru **`open-aira`** (riwayat git bersih).
- Setup workspace `aira-desktop/`: **Electron + TypeScript + Vite + React + ESLint + Prettier + Vitest**.
- Pasang & uji build native `better-sqlite3` + `sqlite-vec` + `safeStorage` + `aira-asset://` protocol di Electron.
- **Target Selesai:** `npm run dev` membuka jendela kosong bertema *Soft Lavender*, dan `aira.db` berhasil dibuat & di-query.

### Milestone 1 — Core Engine Tanpa Python & Onboarding Wizard
- Implementasi *Provider Registry* & adapter pertama: **LLM** (Gemini, OpenAI-compatible untuk OpenRouter/Groq/Ollama) + **TTS** (OS Native Speech gratis + Fish Audio) + **Key Vault** (`safeStorage`).
- Bangun **StreamTagParser** (`[expression|action]`) dan **Sentence Splitter** untuk *Sentence-Chunked TTS* lengkap dengan `AbortController` (*barge-in*).
- Bangun **Onboarding Wizard 3 Langkah** (Consent & AI Disclosure → Setup Provider + Test Connection → Selesai).
- **Target Selesai:** User bisa memasukkan API key (atau Ollama), chat real-time dengan streaming teks + audio pertama < 1,5 detik.

### Milestone 2 — 3D Stage, Procedural Life & VRM Pre-Optimizer
- Porting loader VRM 0.x/1.0 (`@pixiv/three-vrm`) dan animasi 3-tingkat VRMA (`ShuffleBag`).
- Tambahkan gerakan prosedural: *idle breathing*, *auto-blink*, *cursor look-at*, *lipsync* viseme via WebAudio `AnalyserNode`, dan anggukan kepala responsif suara.
- Hubungkan tag emosi/aksi dari streaming LLM langsung ke ekspresi & animasi.
- Bangun **VRM Pre-Optimizer** (validasi polygon/material, downscale tekstur via OffscreenCanvas, cache lokal, auto-map blendshape, thumbnail otomatis).
- **Target Selesai:** Base Aira hidup & responsif di 60 FPS; user bisa impor `.vrm` custom dan langsung teroptimasi otomatis.

### Milestone 3 — Memori `sqlite-vec`, Character Studio & Privacy Dashboard
- Implementasi `shared/schema.sql` penuh (`characters`, `sessions`, `messages`, `memories`, `memories_fts`, `memories_vec`).
- Integrasi **Local Embedding ONNX (`multilingual-e5-small`)** + fallback API opsional + *Hybrid Retrieval* (< 10 ms).
- Implementasi **Background Triage Scheduler** (tiap 10 giliran atau akhir sesi, hormati `Incognito` & toggle per karakter).
- Bangun **Character & Personality Studio** (4 slider sifat, custom prompt, Export/Import Character Card `.json`).
- Bangun **Memory Inspector & Privacy Dashboard** (cari/filter, edit, hapus per item, tambah manual, *Wipe All*, Export/Import backup `aira.db`/JSON).
- **Target Selesai:** Multi-karakter terisolasi memorinya, seluruh kontrol privasi AI berfungsi penuh.

### Milestone 4 — Pengenalan Objek Hybrid, Overlay & Polish UI
- Implementasi **Vision Worker** (on-device ONNX object detector gratis di Web Worker) + **Deep Vision** *on-demand* via Vision LLM (kompresi di RAM, nol simpan disk, indikator merah aktif).
- Finalisasi **4 Zona UI Responsif** (`Compact / Standard / Wide`), *smart camera framing* saat drawer terbuka, *auto-hide* header.
- Finalisasi **Transparent Click-Through Overlay**, *hover-fade*, system tray, dan shortcut global **`Alt + Space`**.
- Tambahkan tema **Lavender Night** + pengaturan FPS Cap (`30`/`60`) & tier kualitas (`Low`/`Balanced`/`High`).
- **Target Selesai:** Seluruh fitur v1.0 di `01-PRD.md` selesai & nyaman dipakai harian di mode Window maupun Overlay.

### Milestone 5 — Hardening, Pengujian, Dokumentasi & Rilis Publik v1.0
- Audit keamanan menyeluruh (cek `userData` tidak ada plaintext key, cek log tidak ada isi chat, audit CSP & *path traversal* `aira-asset://`, scan secret dengan `gitleaks`).
- Lengkapi file standar open-source di root repo: `README.md` (GIF demo + 3 langkah cepat), `LICENSE`, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, dan panduan *"Cara Membuat Character Card & Optimasi VRM"*.
- Setup **GitHub Actions CI/CD** untuk build otomatis installer (`.exe`, `.dmg`, `.AppImage`) dan unggah ke GitHub Releases saat tag versi `v1.0.0` di-push.
- Uji *clean install* di komputer bersih tanpa Node.js/Python terpasang.

---

## 3. Strategi Pengujian & Quality Gates

| Lapisan Test | Tooling | Yang Wajib Diuji |
| :--- | :--- | :--- |
| **Unit Tests** | **Vitest** | `StreamTagParser` (tag utuh, terpotong, hilang, rusak), `SentenceSplitter`, *Prompt Builder* (4 slider sifat), *canonicalization* kunci memori, dan *Hybrid Scoring* `sqlite-vec` + FTS5. |
| **Integration Tests** | **Vitest + temp SQLite** | Migrasi `aira.db`, trigger sinkronisasi FTS5 (insert/update/delete), isolasi memori antar `character_id`, Incognito tidak menulis 1 baris pun, *Wipe All* benar-benar mengosongkan tabel & vec. |
| **Security Tests** | Checklist otomatis | Tidak ada API key di `app_settings`/log, IPC menolak akses path di luar `userData/assets`, `contextIsolation === true`. |
| **E2E / Smoke Test** | **Playwright (Electron)** | Onboarding Wizard → mock LLM streaming → ekspresi berubah → pesan masuk History Drawer → hapus memori di Inspector → restart app state tetap utuh. |
| **Performance Budget** | Manual + HUD dev | Render stabil 60 FPS di laptop menengah; retrieval memori < 10 ms; *VRM Pre-Optimizer* menurunkan tekstur 4K → 1K tanpa merusak transparansi/alpha. |

---

## 4. Definition of Done (DoD) Sebelum Rilis v1.0 Publik

Sebuah rilis dianggap siap dipublikasikan ke GitHub apabila **seluruh poin** berikut terpenuhi:

- [ ] Seluruh secret & kredensial proyek lama sudah di-revoke; hasil scan `gitleaks` pada repo baru = **0 temuan**.
- [ ] Tidak ada satu pun model 3D, tekstur, atau prompt karakter berhak cipta pihak ketiga di dalam repositori maupun installer.
- [ ] Pengguna baru dapat mengunduh installer, melewati Onboarding Wizard, dan mendapatkan balasan suara pertama dalam **< 2 menit** tanpa install tools developer apa pun.
- [ ] Aplikasi berjalan lancar dalam mode **100% Offline** (Ollama + Local Embedding + OS Native TTS).
- [ ] Seluruh kontrol hukum AI tersedia & teruji (Consent Screen, AI Disclosure, Memory Inspector edit/delete, Incognito Mode, Export/Import, Wipe All, indikator kamera/mic).
- [ ] Dokumentasi publik lengkap (`README.md`, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, `LICENSE`) dan CI/CD GitHub Actions berhasil menghasilkan installer Windows, macOS, & Linux.
