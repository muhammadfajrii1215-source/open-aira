# Kebijakan Privasi — Open-Aira

Open-Aira dirancang dengan prinsip **Local-First & Privacy by Design** sehingga selaras dengan **UU PDP Indonesia**, **GDPR**, dan prinsip transparansi **EU AI Act**.

## 1. Transparansi AI
Aira dan seluruh karakter di dalam aplikasi adalah **entitas AI (bukan manusia)**. Respons dihasilkan oleh model bahasa (LLM) yang Anda pilih sendiri.

## 2. Penyimpanan Data Lokal
- Seluruh **riwayat chat**, **profil karakter**, dan **memori jangka panjang/episodik** disimpan **secara lokal** di perangkat Anda dalam file SQLite (`aira.db` di folder `userData` aplikasi).
- Open-Aira **tidak mengoperasikan server pusat**, tidak memiliki akun cloud, tidak mengumpulkan telemetri, dan tidak melacak penggunaan Anda.

## 3. Pemrosesan oleh Penyedia API Pihak Ketiga (BYOK)
- Jika Anda memilih provider **cloud** (Google Gemini, OpenAI, Groq, OpenRouter, Fish Audio, ElevenLabs), teks pesan (beserta konteks STM & maks 5 memori relevan) dan/atau audio/gambar yang Anda kirim secara eksplisit akan diproses langsung oleh penyedia tersebut menggunakan API key milik Anda sendiri.
- Jika Anda memilih provider **lokal** (Ollama, LM Studio, OS Native TTS), tidak ada data obrolan yang keluar dari perangkat Anda.

## 4. Penyimpanan API Key
API key Anda **tidak pernah** disimpan sebagai teks biasa di database maupun file konfigurasi. API key dienkripsi menggunakan layanan keamanan sistem operasi melalui Electron `safeStorage` (DPAPI di Windows, Keychain di macOS, libsecret/KWallet di Linux).

## 5. Kamera, Mikrofon, & Vision
- Akses kamera dan mikrofon bersifat **opt-in** dan hanya aktif ketika Anda menekannya.
- Indikator merah selalu tampil di layar selama kamera atau mikrofon aktif.
- Frame gambar untuk *Deep Vision* diproses di RAM (dikompresi maks 512px JPEG) dan **tidak pernah disimpan ke disk**.

## 6. Hak Pengguna atas Data
Anda memiliki kendali penuh melalui **Settings → Memory & Privacy**:
- **Lihat & Edit:** Membaca dan mengoreksi setiap memori yang tersimpan.
- **Hapus Selektif:** Menghapus satu memori atau satu sesi obrolan.
- **Wipe All Data:** Menghapus seluruh chat, memori, dan cache secara permanen dalam 1 klik.
- **Incognito Mode:** Mengobrol tanpa menyimpan pesan maupun mengekstrak memori ke `aira.db`.
- **Portabilitas:** Mengekspor dan mengimpor seluruh data dalam format JSON yang mudah dibaca.
