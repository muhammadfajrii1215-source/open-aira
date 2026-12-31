# Kebijakan Keamanan — Open-Aira

## Model Keamanan Desktop

Open-Aira Desktop menerapkan praktik keamanan standar Electron:
- **`contextIsolation: true`**, **`nodeIntegration: false`**, **`webSecurity: true`**, dan **`allowRunningInsecureContent: false`**.
- Seluruh rahasia (API key) dan akses filesystem/database berada di **Main Process**; Renderer berkomunikasi hanya melalui *typed IPC bridge* (`window.airaAPI`).
- API key dienkripsi menggunakan Electron **`safeStorage`** sebelum ditulis ke `userData/vault.json`.
- Protokol kustom **`aira-asset://`** melakukan normalisasi path dan memblokir *path traversal* di luar folder aset resmi dan cache VRM lokal.
- **Nol Logging Konten Sensitif:** Isi prompt, chat pengguna, memori, dan API key dilarang keras dicetak ke `console.log` maupun file log.
- Sanitasi teks & nol eksekusi HTML mentah dari respons LLM.

## Melaporkan Kerentanan

Jika Anda menemukan celah keamanan, **jangan** membuka Issue publik berisi detail eksploit. Silakan laporkan secara privat melalui fitur **GitHub Security Advisories** pada repositori ini dengan informasi:
1. Deskripsi singkat kerentanan dan dampaknya.
2. Langkah reproduksi.
3. Saran perbaikan (jika ada).
