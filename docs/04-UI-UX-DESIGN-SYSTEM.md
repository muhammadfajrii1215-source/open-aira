# 04 — UI/UX Design System & Spesifikasi Tata Letak

Desain antarmuka **Open-Aira Desktop** mempertahankan identitas warna **orisinil khas Aira** (*Soft Lavender & Deep Mauve* dengan aksen *Candy Pink*) yang sudah terbukti lolos kontras **WCAG AA**, namun merombak total tata letaknya agar bersih, responsif di semua ukuran jendela, dan jauh berbeda dari UI proyek referensi lain (`moeru-ai/airi`).

---

## 1. Design Tokens (Warna, Tipografi, & Kedalaman)

Semua nilai visual dipusatkan di `src/renderer/styles/tokens.css` (dilarang menulis hex langsung di komponen).

### A. Tema Default — **Soft Lavender & Deep Mauve (Light)**
*(Diselaraskan dari `style.css` & `AiraTheme.cs` Aira)*

| Token | Hex / Nilai | Penggunaan |
| :--- | :--- | :--- |
| `--bg-deep` | `#C9B6E0` | Latar kanvas utama (atau transparan saat Overlay Mode) |
| `--bg-deep-alt` | `#B79BDE` | Gradasi halus sudut latar belakang |
| `--surface` | `#F5F0FF` | Panel mengapung, modal, drawer |
| `--surface-elevated` | `#FBF4FF` | Kartu aktif, subtitle kaca, bubble Aira (`#FFFFFF`) |
| `--container` | `#EDE0FF` | Latar tombol normal, chip, input bar |
| `--primary` | `#6B4D8A` | Tombol aksi utama, state aktif (Deep Mauve) |
| `--primary-grape` | `#7A4FB5` | Aksen interaktif sekunder, fokus ring |
| `--primary-hover` | `#D4C4E8` | Hover lembut pada elemen netral |
| `--accent-candy` | `#D12E7A` | Badge penting, tombol record/highlight khas Aira |
| `--accent-candy-soft` | `#FFB3D4` | Bubble pesan user (dengan teks `--text-primary`) |
| `--text-primary` | `#2D1B45` | Teks utama kontras tinggi (Deep Purple Ink) |
| `--text-secondary` | `#5A4170` | Label sekunder, placeholder, timestamp |
| `--status-success` | `#3FBF7F` / `#147A4E` | Koneksi OK, Ollama aktif, VRM ringan |
| `--status-warning` | `#FFC93C` / `#9A6820` | VRM cukup berat, Incognito aktif |
| `--status-danger` | `#E0234E` | Indikator kamera/mic aktif, tombol Wipe All Data |
| `--border-soft` | `rgba(107, 77, 138, 0.16)` | Garis pemisah tipis |
| `--border-strong` | `rgba(107, 77, 138, 0.34)` | Fokus input & batas panel aktif |

### B. Tema Gelap — **Lavender Night (Dark)**

| Token | Hex / Nilai | Penggunaan |
| :--- | :--- | :--- |
| `--bg-deep` | `#1A1226` | Latar kanvas utama malam |
| `--surface` | `#261B38` | Panel, drawer, modal |
| `--surface-elevated` | `#302247` | Kartu, bubble Aira, subtitle kaca |
| `--container` | `#33254A` | Tombol normal & input |
| `--primary` | `#B79BDE` | Elemen aktif & fokus (teks gelap `#1A1226` di atasnya) |
| `--accent-candy` | `#FF6BA9` | Aksen interaktif kawaii malam |
| `--accent-candy-soft` | `#542544` | Bubble pesan user di mode gelap |
| `--text-primary` | `#F5F0FF` | Teks utama |
| `--text-secondary` | `#C7B6DE` | Teks sekunder |

### C. Tipografi, Radius & Shadow
- **Font Utama:** `Plus Jakarta Sans` / `Karla` (fallback `system-ui`), **Font Jepang:** `Noto Sans JP`.
- **Skala Tipografi:** Title `20px/600`, Section `15px/600`, Body `14px/400`, Subtitle `15px/500`, Caption `12px/500`.
- **Radius:** Small `10px`, Medium `18px`, Large `26px`, Pill `9999px`.
- **Shadow (Nuansa Ungu Halus):**
  - `--shadow-sm`: `0 2px 6px rgba(45, 27, 69, 0.12)`
  - `--shadow-md`: `0 8px 24px rgba(45, 27, 69, 0.18)`
  - `--shadow-lg`: `0 16px 48px rgba(45, 27, 69, 0.24)`
- **Glassmorphism Terukur:** `backdrop-filter: blur(14px)` dengan opasitas tinggi (`0.88–0.94`) agar teks selalu tajam terbaca di atas warna rambut/baju VRM apa pun.

---

## 2. Tata Letak 4 Zona Responsif (Mode Companion Window)

Seluruh layar utama difokuskan pada **Aira** tanpa tumpukan toolbar acak:

```text
┌──────────────────────────────────────────────────────────────────────┐
│ [◉ Aira · Senang ▾]                [👁] [📌] [💬] [⚙]   [─] [□] [×] │ ← Zona 1: Top Floating Header
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│                                                                      │
│                        3D VRM STAGE (100%)                           │ ← Zona 2: Full-Bleed Canvas
│                   (Breathing, Blink, Look-At)                        │
│                                                                      │
│                                                                      │
│           ┌──────────────────────────────────────────────┐           │
│           │ "Ih, kamu baru pulang? ...bukan kangen ya!"  │           │ ← Zona 3a: Floating Subtitle
│           └──────────────────────────────────────────────┘           │
│         ┌──────────────────────────────────────────────────┐         │
│         │ [Incognito Pill - hanya muncul jika aktif]       │         │
│         │ [+] [🎤]  Ketik pesan ke Aira...           [➤]   │         │ ← Zona 3b: Unified Chat Dock
│         └──────────────────────────────────────────────────┘         │
└──────────────────────────────────────────────────────────────────────┘
  ↳ Zona 4: Slide-Over Drawer (History / Character Quick Switch)
            & Centered 5-Tab Settings Modal (hanya muncul saat dibuka)
```

### Aturan Responsif (*Breakpoints*) & Smart Camera Framing

| Breakpoint | Lebar Jendela | Perilaku Tata Letak & Kamera |
| :--- | :--- | :--- |
| **Compact** | `< 800 px` | Top Bar menjadi sangat ringkas (ikon saja tanpa label mood). Chat Dock lebar `calc(100% - 24px)`. Drawer berubah menjadi overlay penuh dari bawah/samping. |
| **Standard** | `800 – 1280 px` | Layout default 4 zona seimbang. Saat History Drawer (`340px`) dibuka, kamera Three.js **smooth pan** menggeser Aira ke sisi berlawanan agar wajah & badan tidak tertutup. |
| **Wide** | `> 1280 px` | Subtitle dan Chat Dock dibatasi `max-width: 720px` tetap di tengah bawah. History Drawer dapat di-*dock* berdampingan (*split-view*) dengan mulus. |

### Perilaku Auto-Hide
- Jika kursor diam dan tidak mengetik selama **6 detik**, *Top Floating Header* memudar menjadi opasitas `0.15` (tetap muncul instan saat mouse bergerak ke area atas).
- Jika mode **Kamera/Vision** atau **Mic** sedang aktif, indikator titik merah (`#E0234E`) **tidak pernah ikut memudar** (kepatuhan privasi).

---

## 3. Mode Transparent Click-Through Overlay

Saat pengguna menekan ikon **Pin (`📌`)** atau shortcut global:
1. Latar berubah transparan penuh, border jendela hilang, dan `alwaysOnTop = true`.
2. Area kosong di luar siluet Aira dan UI aktif bersifat **click-through** (`setIgnoreMouseEvents(true, { forward: true })`).
3. Hover di atas UI interaktif atau menekan shortcut **`Alt + Space`** otomatis memunculkan Chat Dock ringkas untuk mengetik/berbicara cepat, lalu kembali menghilang setelah selesai.
4. Opsi **Lock Position / Hover-Fade** tersedia di klik kanan ikon tray sistem maupun popover kecil di bawah karakter.

---

## 4. Wireframe Layar Khusus

### A. Onboarding Wizard (3 Langkah, First-Run)
```text
┌──────────────────────────────────────────────────────────┐
│                 Selamat Datang di Aira                   │
│             ● 1. Privasi  ── ○ 2. AI  ── ○ 3. Mulai      │
├──────────────────────────────────────────────────────────┤
│  [Ilustrasi / Mini Preview Aira]                         │
│                                                          │
│  ✓ Aira adalah karakter AI (bukan manusia).              │
│  ✓ Chat & memori hanya disimpan lokal di perangkatmu.    │
│  ✓ Jika memilih provider cloud, pesan dikirim langsung   │
│    ke API penyedia tersebut dengan API key milikmu.      │
│                                                          │
│  [ ] Saya mengerti dan setuju melanjutkan                │
│                                     [ Lanjutkan → ]      │
└──────────────────────────────────────────────────────────┘
```
*Langkah 2:* Kartu pilihan cepat (**Gemini Free Tier** / **OpenRouter** / **Ollama 100% Lokal** / **OpenAI** / **Groq**) + input API key tersembunyi + tombol **Test Connection** + indikator hijau/merah ramah.

### B. Chat History Drawer (Slide-Over Kanan, `340px`)
- Header: Judul *Riwayat Chat*, tombol **Obrolan Baru (`+`)**, dan toggle **Incognito Mode** (ikon topeng).
- Daftar pesan:
  - Bubble **User**: `--accent-candy-soft` (rata kanan), sudut tegas kawaii halus.
  - Bubble **Aira**: `--surface-elevated` (rata kiri) dengan tag mood kecil & tombol salin / *regenerate* saat hover.
- Footer kecil: kolom cari pesan & tombol hapus sesi.

### C. Settings & Studio Modal (5 Tab Jelas)
Navigasi sidebar kiri (desktop lebar) atau tab horizontal atas (layar compact):

| Tab | Konten Utama |
| :--- | :--- |
| **1. AI & Providers** | Pilih LLM aktif, input/hapus API key (tersimpan via `safeStorage`), pilih model, URL Ollama lokal, tombol *Test Connection*, dan pilihan mode **Embedding** (Local ONNX default vs API). |
| **2. Character & VRM** | Daftar kartu karakter (+ tombol *Buat Baru* & *Import/Export Character Card `.json`*). Editor karakter berisi: Nama, Bahasa, **4 Personality Sliders** (*Tsundere/Warmth*, *Energy/Playfulness*, *Verbosity*, *Initiative*), tag sifat, custom prompt, suara TTS, dan tombol **Import Custom `.vrm`** (menampilkan status *VRM Pre-Optimizer*: jumlah triangle, tekstur sebelum→sesudah, tier kualitas). |
| **3. Voice & Vision** | Provider TTS (OS Native gratis / Edge-TTS / Fish Audio / ElevenLabs / Kokoro lokal), uji suara, STT/Mic + sensitivitas VAD, dan kontrol **Pengenalan Objek** (On-device gratis vs Deep Vision on-demand). |
| **4. Memory & Privacy** | Toggle *Auto-Remember*, **Memory Inspector** (pencarian, filter `fact`/`episode`/`source`, edit inline, hapus per item, tambah manual), tombol **Rebuild Vector Index**, **Export/Import Backup (`aira.db`/JSON)**, dan tombol merah **Wipe All Data**. |
| **5. Display & Performance** | Pilih tema (**Soft Lavender** / **Lavender Night** / Ikuti Sistem), Background (Lavender Gradient / Solid / Wallpaper / Transparan), FPS Cap (`30` / `60`), Kualitas Render (`Low` / `Balanced` / `High`), toggle *Cursor Look-At* & *Auto-Blink*, serta konfigurasi shortcut global (`Alt + Space`). |
