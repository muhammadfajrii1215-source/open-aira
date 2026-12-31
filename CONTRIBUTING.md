# Panduan Kontribusi — Open-Aira

Terima kasih telah tertarik berkontribusi ke **Open-Aira**!

## Memulai Development

1. Fork dan clone repositori ini.
2. Masuk ke `aira-desktop/`:
   ```bash
   cd aira-desktop
   npm install
   npm run dev
   ```
3. Pastikan sebelum membuat Pull Request:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

## Menambah Adapter Provider Baru

- **LLM Provider:** Tambahkan implementasi streaming SSE di `aira-desktop/src/main/providers/llm.ts` (sebagian besar provider modern sudah kompatibel dengan mode OpenAI-compatible dan cukup ditambahkan sebagai preset!).
- **TTS Provider:** Tambahkan implementasi di `aira-desktop/src/main/providers/tts.ts`.

## Aturan Penting untuk Kontributor

1. **Dilarang keras** meng-commit API key, `.env`, database lokal (`.db`), atau file log.
2. **Dilarang keras** meng-commit model 3D, audio, atau prompt karakter berhak cipta pihak ketiga.
3. Jangan pernah mencetak isi pesan user, memori, atau API key ke log.
4. Ikuti palet design token di `aira-desktop/src/renderer/styles/tokens.css` (jangan hardcode hex warna di komponen).
5. Perubahan arsitektur besar wajib disertai catatan ADR di `docs/02-ARCHITECTURE.md`.
