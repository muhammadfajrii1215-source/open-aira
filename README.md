<div align="center">

<img src="docs/assets/banner-hero.jpg" alt="Open-Aira — Local-First 3D VRM AI Companion" width="100%" />

<br />

# Open-Aira

**Local-First, Open-Source 3D VRM AI Companion for Desktop**  
Fast, expressive, zero mandatory server — supports **Bring Your Own Key (BYOK)** with round-robin multi-key pooling and **100% Offline Mode** via Ollama.

<p>
  <a href="https://github.com/muhammadfajrii1215-source/open-aira/releases/latest">
    <img src="https://img.shields.io/badge/Release-v0.1.0-ee6ba8?style=flat-square&logo=github" alt="Release v0.1.0" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-9b5de5?style=flat-square" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/Electron-33-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Three.js-VRM-ff8bc2?style=flat-square&logo=three.js&logoColor=white" alt="Three.js VRM" />
  <img src="https://img.shields.io/badge/Local--First-SQLite%20%2B%20Hybrid%20RAG-21b86d?style=flat-square" alt="Local-First" />
</p>

<p>
  <a href="https://github.com/muhammadfajrii1215-source/open-aira/releases/latest/download/Open-Aira-Setup-0.1.0.exe">
    <img src="docs/assets/btn-download-win.svg" alt="Download Open-Aira for Windows (.exe)" height="54" />
  </a>
  &nbsp;&nbsp;
  <a href="https://github.com/muhammadfajrii1215-source/open-aira/releases">
    <img src="docs/assets/btn-releases.svg" alt="GitHub Releases" height="54" />
  </a>
  &nbsp;&nbsp;
  <a href="docs/README.md">
    <img src="docs/assets/btn-docs.svg" alt="Read Documentation" height="54" />
  </a>
</p>

</div>

---

## Preview Modes

<div align="center">
  <img src="docs/assets/preview-studio-chat.jpg" alt="Open-Aira Studio Chat Mode" width="100%" />
</div>

<p align="center">
  <img src="docs/assets/preview-splash.jpg" alt="Open-Aira Loading Splash Screen" width="49%" />
  &nbsp;
  <img src="docs/assets/preview-desktop-pet.jpg" alt="Open-Aira Transparent Desktop Pet Overlay" width="49%" />
</p>

| Mode | Highlights |
| --- | --- |
| **Studio Chat Mode** | Full-bleed 3D VRM stage, modern minimal AI chat bar with `+` photo/camera attach menu, stickers, live **Screen Vision (`Lihat Layar`)**, and transparent top-fade message stream. |
| **Transparent Desktop Pet** | Click-through overlay floating freely on your Windows desktop (`Alt + Space` quick summon), hover **headpat** reactions, double-click-hold lift & drag, and window-sitting support. |
| **Immersive Game Arena** | Full-scene split arena with **Sambung 4 (Connect 4)**, **Suit (Best-of-5)**, **Keberuntungan Harian**, and global **Focus Timer** — with hidden event reactions so game prompts never clutter chat history. |

---

## Key Features

- **Zero Server / 100% Local-First:** All chat history, character profiles, bond progression, and memories live locally in SQLite (`aira.db`). No backend required.
- **Multi-Character Studio (Aira & Akari + Custom):** Switch between built-in **Aira** and **Akari**, or create custom companions with isolated chat, memory, bond XP, voice, and room wallpaper. Built-in characters include a one-click **Reset Sifat Awal** button.
- **Auto-Tiered Hybrid RAG (Zero ONNX Overhead):** Combines STM, Core Profile Pins, Episodic Memory, and BM25 + vector hybrid retrieval (auto-selects Gemini / OpenAI / Ollama embeddings when available, seamlessly falls back to local offline vectors).
- **Expressive Streaming Voice (TTS + STT):** Real-time PCM streaming via inline AudioWorklet (`24 kHz`) with **Gemini 3.8 Flash TTS** (`speechMetadata` style instructions + `<giggle>`/`<sigh>` events), **ElevenLabs**, **Fish Audio**, or **OS Native TTS**. Supports **multi-key round-robin API pooling** and automatic failover.
- **Natural 3D VRM Life:** `@pixiv/three-vrm` with VRMA animations, smooth low-pass speaking head motion, RMS lipsync, auto-blink, cursor look-at, mood-aware headpatting, and a custom **VRM Pre-Optimizer** for imported models.
- **Privacy & Compliance Ready:** Built with UU PDP / GDPR principles — encrypted OS-backed API key vault, **Memory Inspector**, **Pause Memory**, Export/Import backup, and full **Wipe All Data** reset.

---

## Quick Start

### Option 1 — Windows Installer (`.exe`)
1. Click **[Download for Windows (.exe)](https://github.com/muhammadfajrii1215-source/open-aira/releases/latest/download/Open-Aira-Setup-0.1.0.exe)** above.
2. Run `Open-Aira-Setup-0.1.0.exe` and launch **Open-Aira**.
3. Choose your AI provider (**Google Gemini**, **OpenRouter**, **Groq**, **OpenAI**, or **Ollama Local**), add one or more API keys (stored encrypted locally), click **Test Connection**, and start chatting!

> **Note:** Since v0.1.0 is unsigned, Windows SmartScreen may show *"More info → Run anyway"* on first launch.

### Option 2 — Build & Run from Source
```bash
git clone https://github.com/muhammadfajrii1215-source/open-aira.git
cd open-aira/aira-desktop
npm install
npm run dev
```

Useful scripts:
```bash
npm run typecheck   # TypeScript validation (tsc --noEmit)
npm test            # Unit & integration tests (Vitest)
npm run build       # Build main, preload, and renderer
npm run dist:win    # Package Windows installer (release/Open-Aira-Setup-0.1.0.exe)
```

---

## Architecture Overview

```text
open-aira/
├── README.md
├── LICENSE                    # MIT
├── PRIVACY.md                 # Local-first privacy & AI disclosure
├── SECURITY.md                # Threat model & vulnerability reporting
├── CONTRIBUTING.md            # Contribution guide & provider adapters
├── docs/                      # PRD, Architecture, Memory/Privacy, UI/UX, Assets
├── shared/                    # Cross-platform SQLite & Character Card schemas
└── aira-desktop/              # Electron + TypeScript + Vite + React + Three.js VRM
    ├── assets/                # VRM models, VRMA clips, backgrounds, UI sprites
    ├── src/main/              # SQLite DB, Vault, Orchestrator, RAG, LLM/TTS/STT
    ├── src/preload/           # Context-isolated IPC bridge
    ├── src/renderer/          # 3D VRM Stage, Studio UI, Game Arena, Mini Overlay
    └── tests/                 # Vitest test suite (9 files / 50 tests)
```

---

## Roadmap

- [x] Local-first Electron + SQLite + Hybrid RAG desktop companion
- [x] Multi-character studio (Aira & Akari), custom VRM import & optimizer
- [x] Transparent desktop pet mode, headpat, lift & window-sitting physics
- [x] Immersive Game Arena (Connect 4, RPS, Daily Fortune, Focus Timer)
- [x] Gemini 3.8 expressive TTS + AudioWorklet PCM streaming + multi-key pool
- [ ] macOS (`.dmg`) and Linux (`.AppImage`) automated release builds
- [ ] Companion **Web SaaS / Portfolio Edition** (auth, daily quota proxy, `pgvector` cloud sync)

---

## Documentation

- [Documentation Index](docs/README.md)
- [01 — PRD](docs/01-PRD.md)
- [02 — Architecture & ADRs](docs/02-ARCHITECTURE.md)
- [03 — Memory, Database & Privacy](docs/03-MEMORY-AND-PRIVACY.md)
- [04 — UI/UX Design System](docs/04-UI-UX-DESIGN-SYSTEM.md)
- [05 — Roadmap & Quality Standards](docs/05-ROADMAP-AND-QUALITY.md)

---

## License & Assets

Source code is released under the [MIT License](LICENSE).  
If you import third-party `.vrm` models locally, please respect the original creator's license and redistribution rights.
