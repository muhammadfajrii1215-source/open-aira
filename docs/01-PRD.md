# 01 — Product Requirements Document (PRD): Open-Aira Desktop v1.0

| Atribut | Nilai |
| :--- | :--- |
| **Nama Produk** | Open-Aira Desktop (`aira-desktop`) |
| **Versi Target** | v1.0.0 (Public Open-Source Release) |
| **Platform** | Windows 10/11 (x64), macOS (Apple Silicon & Intel), Linux (AppImage) |
| **Stack Utama** | Electron + TypeScript + Vite + React + Three.js (`@pixiv/three-vrm`) + SQLite (`sqlite-vec`) |
| **Model Distribusi** | Open-Source (MIT / Apache-2.0), Installer siap pakai di GitHub Releases |
| **Status** | Draft Final — Siap Eksekusi Milestone 0 |

---

## 1. Latar Belakang & Rumusan Masalah

Generasi sebelumnya (`aira-app` dan `aira-saas-project`) memiliki tiga hambatan struktural yang membuatnya sulit digunakan secara luas maupun dijadikan proyek open-source:

1. **Lambat & Berat:** Arsitektur *double-hop* (Client → Gateway → Subprocess Worker Python) menimbulkan *cold-start* **15–20 detik**, sementara pemanggilan LLM *non-streaming* (menunggu JSON penuh) ditambah system prompt >1.000 baris menghasilkan total latensi **3–8 detik per balasan**.
2. **Terasa Kaku & Boros Kuota:** Puluhan aturan prompt mikro yang saling bertolak belakang, 3 jadwal ekstraksi memori terpisah, serta animasi diskrit klip-ke-klip tanpa gerakan prosedural membuat karakter kurang natural sekaligus boros panggilan API.
3. **Terikat Server & Risiko Hukum/Keamanan:** Aplikasi membutuhkan server SaaS, Google Sign-In, PostgreSQL, serta billing. Selain itu belum tersedia kontrol privasi AI lokal (melihat/mengedit/menghapus memori, *consent screen*, *incognito mode*), dan repositori lama mengandung secret serta aset 3D berhak cipta.

**Visi Produk Open-Aira Desktop:**
> *"AI companion 3D berbasis VRM yang cepat, ekspresif, 100% milik pengguna (*local-first*), dapat berjalan tanpa server maupun biaya tersembunyi, mudah dipasang dalam 2 menit, dan patuh terhadap prinsip privasi & transparansi AI modern."*

---

## 2. Target Persona Pengguna

| Persona | Kebutuhan Utama | Ukuran Keberhasilan |
| :--- | :--- | :--- |
| **Pengguna Umum (Non-Teknis)** | Download installer, tempel API key gratis (mis. Gemini Free Tier / OpenRouter), langsung ngobrol tanpa install Python/Node/Docker. | Dari instalasi sampai balasan pertama **< 2 menit**. |
| **Pengguna Privacy-First & Offline** | Menjalankan LLM lokal (Ollama / LM Studio), embedding lokal, dan suara lokal tanpa mengirim data obrolan ke cloud. | Berfungsi penuh dengan koneksi internet dimatikan. |
| **Kreator & Kontributor Open-Source** | Mengimpor model `.vrm` buatan sendiri, mengatur kepribadian karakter lewat slider/Character Card `.json`, atau menambah provider AI baru. | Dokumentasi jelas, impor VRM otomatis teroptimasi, struktur kode modular. |

---

## 3. Ruang Lingkup Fitur v1.0

### A. In-Scope (Must-Have v1.0)

| ID | Fitur | Deskripsi Ringkas |
| :--- | :--- | :--- |
| **F-01** | **Onboarding Wizard 3 Langkah** | (1) Layar *AI Disclosure & Privacy Consent* → (2) Pilih Provider LLM/TTS + tempel API key (atau pilih Ollama lokal) + tombol *Test Connection* → (3) Langsung masuk ke 3D Stage & chat. |
| **F-02** | **Real-Time Streaming Chat & Voice** | Streaming respons LLM (SSE) dengan tag emosi/aksi di awal teks (`[expression\|action]`), pemecahan kalimat otomatis untuk TTS (*sentence-chunked*), pemutaran WebAudio mulus, dan *stop/interrupt* instan. |
| **F-03** | **3D VRM Stage & Procedural Life** | Render VRM 0.x/1.0 dengan Three.js, sistem animasi 3-tingkat (`ShuffleBag` VRMA), ditambah gerakan prosedural: *idle breathing*, *auto-blink*, *smooth eye/head look-at* mengikuti kursor, *lipsync* viseme A/I/U/E/O, dan anggukan ringan mengikuti energi suara. |
| **F-04** | **Character & Personality Studio** | Mendukung multi-karakter dengan isolasi memori per karakter. Setiap karakter memiliki **Personality Sliders** (*Tsundere/Warmth*, *Energy/Playfulness*, *Verbosity*, *Initiative*), tag sifat, *custom prompt/lore*, pilihan suara TTS, dan **Export/Import Character Card (`.json`)**. |
| **F-05** | **Base Model Aira + Custom VRM Pre-Optimizer** | Hanya menyertakan 1 model dasar Aira yang aman lisensinya. User dapat menambah file `.vrm` manual melalui pipeline **VRM Pre-Optimizer** (validasi, *auto-downscale* tekstur, kompresi/mipmaps, batas SpringBone, *auto-mapping* ekspresi, dan cache lokal). |
| **F-06** | **Local Hybrid Memory (`aira.db`)** | Memori 3 lapis (STM, LTM Facts, Episodic) + *Source Attribution* (`user_fact`, `shared_moment`, `joke_or_roleplay`), pencarian hybrid *vector + FTS5 + recency + importance* menggunakan `sqlite-vec` dan *local embedding* ONNX gratis secara default. |
| **F-07** | **Pengenalan Objek Hybrid (Vision)** | Lapis 1: deteksi objek *on-device* ringan gratis via ONNX/Transformers.js (label teks pendek tanpa biaya token). Lapis 2: *Deep Vision* *on-demand* via Multimodal LLM pilihan user (1 frame terkompresi di RAM, tidak disimpan ke disk). |
| **F-08** | **Transparent Click-Through Overlay** | Mode *widget/overlay* selalu-di-atas (*always-on-top*) dengan *click-through* cerdas (`setIgnoreMouseEvents`), *hover-fade*, *auto-hide* UI saat idle, dan shortcut global (`Alt + Space`) untuk memanggil input chat cepat. |
| **F-09** | **Privacy, Memory Inspector & Compliance** | Menu terpusat untuk melihat seluruh memori dalam bahasa manusia, mengedit, menghapus per item, *Wipe All Memory & Chat* 1 klik, **Incognito Mode**, *Export/Import* backup `aira.db`/JSON, serta toggle *auto-remember*. |
| **F-10** | **Multi-Provider BYOK Modular** | Adapter plug-and-play untuk **LLM** (Gemini, OpenAI, Groq, OpenRouter, Ollama/LM Studio), **TTS** (OS/Web Native gratis, Edge-TTS, Fish Audio, ElevenLabs, Kokoro lokal), dan **STT** (Web Speech / Whisper ONNX / Groq Whisper). |

### B. Out-of-Scope / Non-Goals v1.0

Fitur-fitur berikut **sengaja dikeluarkan** dari inti aplikasi v1.0 agar kode tetap ramping, stabil, dan fokus:

- **Livestreaming:** TikTokLive reader, antrean komentar live, sistem gift, *slap worker*, dan bot interaksi penonton. *(Jika dibutuhkan komunitas, dibangun sebagai plugin eksternal terpisah).*
- **Content Creator Studio:** *Directed Mode*, *Scripted Mode*, *cue compiler*, dan *floating teleprompter*.
- **Backend SaaS & Billing:** `gateway.py`, `worker.py`, Google Sign-In, PostgreSQL, invite key, *energy ledger*, dan integrasi Midtrans.
- **Aset Karakter Berhak Cipta:** Model dan prompt karakter pihak ketiga (`furina.vrm`, `hutao.vrm`, `nilou.vrm`, `kurisu.vrm`, `hutao.py`) dilarang keras masuk repo publik.
- **Pengenalan Wajah Biometrik (*Face Recognition*):** Ditunda ke **Fase 2** karena klasifikasi data biometrik sensitif memerlukan modul enrollment & enkripsi khusus (skema tabel cadangan sudah disiapkan di `03-MEMORY-AND-PRIVACY.md`).

---

## 4. Alur Pengguna Utama (*Core User Journeys*)

### Journey 1 — Instalasi & First-Run (Target < 2 Menit)
1. User mengunduh installer dari GitHub Releases dan membuka aplikasi.
2. **Langkah 1 (Consent):** Layar menampilkan pernyataan transparan: *"Aira adalah karakter AI. Seluruh chat & memori disimpan lokal di perangkatmu. Pesan yang dikirim akan diproses oleh penyedia API yang kamu pilih."* User mencentang setuju.
3. **Langkah 2 (Provider):** User memilih preset cepat (mis. *Google Gemini Free Tier*, *OpenRouter*, atau *Ollama Lokal*), menempelkan API key (disimpan ke OS `safeStorage`), lalu menekan **Test Connection**. Suara default disetel ke *OS/Web Native TTS* (langsung bunyi tanpa setup tambahan).
4. **Langkah 3 (Selesai):** Onboarding menutup dengan animasi halus, Aira menyapa singkat di 3D Stage.

### Journey 2 — Percakapan Cepat dengan Suara & Ekspresi
1. User mengetik pesan atau berbicara lewat mic/VAD.
2. Aplikasi mengambil maks 5 memori relevan dari `aira.db` (< 10 ms) dan konteks visual ringkas jika fitur pengenalan objek aktif.
3. LLM mulai mengalirkan teks via SSE. Dalam **< 0,5 detik**, tag awal `[happy|bahagia]` terdeteksi → ekspresi wajah & animasi tubuh Aira langsung berubah.
4. Begitu kalimat pertama selesai, kalimat tersebut langsung dikirim ke TTS dan diputar via WebAudio lengkap dengan *lipsync* sementara kalimat kedua masih di-generate LLM.

### Journey 3 — Kustomisasi Karakter & Impor VRM Baru
1. User membuka tab **Character & Personality Studio** → klik **Buat Karakter Baru** atau edit karakter Aira.
2. User menggeser slider sifat (*Tsundere/Warmth*, *Playfulness*, *Verbosity*, *Initiative*) dan memilih suara TTS.
3. User klik **Import `.vrm`** → **VRM Pre-Optimizer** menampilkan ringkasan beban model (polygon, material, ukuran tekstur) dan otomatis mengoptimasi serta menyimpan cache lokal agar pemuatan berikutnya instan.

### Journey 4 — Audit & Penghapusan Memori
1. User membuka **Settings → Memory & Privacy**.
2. User melihat daftar fakta & momen yang diingat Aira, mengedit fakta yang salah ketik, menghapus satu memori tertentu, atau menekan **Wipe All Memory**.
3. Saat ingin mengobrol hal sementara tanpa direkam, user menekan ikon **Incognito** di *History Drawer* sehingga sesi tersebut berjalan 100% di RAM dan lenyap saat ditutup.

---

## 5. Kebutuhan Non-Fungsional & Metrik Keberhasilan

| Kategori | Target v1.0 | Cara Pengukuran |
| :--- | :--- | :--- |
| **Latensi Teks Pertama (TTFT)** | **< 0,8 detik** *(cloud LLM cepat seperti Gemini Flash / Groq)* | Pengukuran timestamp kirim → token non-tag pertama tampil di UI. |
| **Latensi Audio Pertama (TTFA)** | **< 1,5 detik** *(kalimat pertama via TTS cepat/native)* | Pengukuran timestamp kirim → chunk audio pertama diputar WebAudio. |
| **Waktu Retrieval Memori** | **< 10 ms** *(1.000–5.000 baris memori lokal)* | Benchmark query hybrid `sqlite-vec` + FTS5 di Node.js. |
| **Performa Render 3D** | **60 FPS** (GPU standar) / **30 FPS cap** (mode hemat daya) | Telemetry frame-time lokal di tab *Display & Performance*. |
| **Penggunaan Memori VRM** | Turun minimal **50–75%** untuk model custom bertekstur besar (4K → 1K/512px) | Perbandingan estimasi VRAM sebelum & sesudah Pre-Optimizer. |
| **Stabilitas & Ukuran Build** | Crash-free > 99%; zero Python runtime dependency | Automated smoke test + verifikasi paket `electron-builder`. |
| **Keamanan & Privasi** | **0** API key plaintext di disk, **0** secret di git, **0** log isi chat/prompt | Audit statis + inspeksi `userData` + `safeStorage` verification. |
| **Kesiapan Open-Source** | Setup developer (`npm install && npm run dev`) jalan tanpa konfigurasi server | Uji *clean clone* di mesin baru + CI/CD build otomatis hijau. |

---

## 6. Risiko Utama & Mitigasi

| Risiko | Dampak | Mitigasi |
| :--- | :--- | :--- |
| Rebuild native module (`better-sqlite3` / `sqlite-vec`) gagal di salah satu OS saat packaging | Build installer macOS/Linux/Windows rusak | Gunakan prebuilt binary resmi di GitHub Actions matrix CI sejak Milestone 0 (`win-x64`, `darwin-arm64`, `darwin-x64`, `linux-x64`). |
| Model VRM custom user terlalu berat (>100k tris, tekstur 4K) | App lambat / hang di laptop tanpa GPU diskrit | Validasi & *auto-optimizer* tekstur wajib di awal impor, disertai peringatan ramah dan fallback tier kualitas `Low` otomatis. |
| Kuota API user habis karena ekstraksi memori berlebihan | Pengalaman buruk & keluhan biaya | Default **Local Embedding** gratis, *triage* memori hanya tiap 8–10 giliran (bukan tiap chat), dan toggle *auto-remember* yang jelas. |
| LLM gagal mengikuti format tag awal `[expression\|action]` | Ekspresi tidak berubah / tag bocor ke subtitle | Parser streaming toleran (*graceful fallback*): strip tag parsial dari tampilan & suara; jika tidak ada tag, gunakan `neutral` tanpa pernah menampilkan error mentah. |
| Kontaminasi aset/secret lama saat migrasi ke repo publik | Risiko DMCA & kebocoran API key | **Wajib** membuat repositori GitHub publik baru dengan riwayat git bersih; biarkan repo lama tetap Private sebagai arsip dan revoke semua secret lama. |
