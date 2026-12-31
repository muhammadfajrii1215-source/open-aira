import { describe, expect, it } from 'vitest';
import { KeyVault, splitRawApiKeys, type VaultCipherAdapter } from '../src/main/security/vault';
import { sanitizeForTts } from '../src/main/providers/tts';

const mockCipher: VaultCipherAdapter = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from(`ENC:${plain}`, 'utf-8'),
  decryptString: (buf) => buf.toString('utf-8').replace(/^ENC:/, ''),
};

describe('KeyVault (Unlimited Round-Robin Pool)', () => {
  it('memisahkan banyak API key dari newline dan koma serta mengabaikan duplikat', () => {
    const raw = 'AIzaKey0001\nAIzaKey0002, AIzaKey0001\n  AIzaKey0003  ';
    expect(splitRawApiKeys(raw)).toEqual(['AIzaKey0001', 'AIzaKey0002', 'AIzaKey0001', 'AIzaKey0003']);

    const vault = new KeyVault(null, mockCipher);
    const status = vault.addKeys('gemini', raw);
    expect(status.gemini.length).toBe(3);
    expect(status.gemini[0].masked).toBe('••••0001');
    expect(status.gemini[2].masked).toBe('••••0003');
  });

  it('memakai Sticky-Key agar prompt cache hangat, berpindah saat error/cooldown, dan mendukung getRotatedKeys untuk TTS', () => {
    const vault = new KeyVault(null, mockCipher);
    vault.addKeys('gemini', 'KEY_AAAA_1111\nKEY_BBBB_2222\nKEY_CCCC_3333');

    // Sticky-Key: tetap memakai KEY_AAAA_1111 selama masih sehat (cache hit!)
    const call1 = vault.getOrderedKeys('gemini');
    expect(call1.map((k) => k.key)).toEqual(['KEY_AAAA_1111', 'KEY_BBBB_2222', 'KEY_CCCC_3333']);
    const call2 = vault.getOrderedKeys('gemini');
    expect(call2[0].key).toBe('KEY_AAAA_1111');

    // Tandai KEY_AAAA_1111 terkena limit 429 -> sticky otomatis pindah ke KEY_BBBB_2222
    vault.markKeyError(call1[0].id, 429);
    const call3 = vault.getOrderedKeys('gemini');
    expect(call3[0].key).toBe('KEY_BBBB_2222');
    expect(call3[call3.length - 1].key).toBe('KEY_AAAA_1111');

    // getRotatedKeys merotasi urutan untuk parallel TTS prefetch
    const rot1 = vault.getRotatedKeys('gemini');
    const rot2 = vault.getRotatedKeys('gemini');
    expect(rot1[0].key).not.toBe(rot2[0].key);
  });

  it('mendukung hapus per key dan clearProvider untuk ElevenLabs/Gemini', () => {
    const vault = new KeyVault(null, mockCipher);
    let status = vault.addKeys('elevenlabs', 'el_key_1111\nel_key_2222');
    expect(status.elevenlabs.length).toBe(2);

    status = vault.removeKey('elevenlabs', status.elevenlabs[0].id);
    expect(status.elevenlabs.length).toBe(1);

    status = vault.clearProvider('elevenlabs');
    expect(status.elevenlabs.length).toBe(0);
  });

  it('memisahkan cooldown per-model agar limit 429 TTS tidak mengunci model lain maupun LLM', () => {
    const vault = new KeyVault(null, mockCipher);
    vault.addKeys('gemini', 'KEY_1111_AAAA\nKEY_2222_BBBB');

    const keys38 = vault.getOrderedKeys('gemini', 'gemini-3.8-flash-lite-tts');
    vault.markKeyError(keys38[0].id, 429, 'gemini-3.8-flash-lite-tts', 'quota exceeded per day');

    // Model gemini-3.8-flash-lite-tts harus pindah ke key ke-2
    expect(vault.getOrderedKeys('gemini', 'gemini-3.8-flash-lite-tts')[0].key).toBe('KEY_2222_BBBB');
    // Model fallback gemini-2.5-flash-preview-tts & LLM tetap sehat di key ke-1!
    expect(vault.getOrderedKeys('gemini', 'gemini-2.5-flash-preview-tts')[0].key).toBe('KEY_1111_AAAA');
    expect(vault.getOrderedKeys('gemini')[0].key).toBe('KEY_1111_AAAA');
  });
});

describe('sanitizeForTts', () => {
  it('membersihkan tag ekspresi, header Transcript, dan markdown agar TTS tidak membaca instruksi', () => {
    const dirty = '[happy|bahagia] ## Transcript: Halo *ketawa* `Aji`! Apa kabar?';
    expect(sanitizeForTts(dirty)).toBe('Halo Aji! Apa kabar?');
  });
});
