import fs from 'fs';
import path from 'path';
import type { VaultKeyEntry, VaultKeyName, VaultStatus } from '../../shared/types';

export interface VaultCipherAdapter {
  isEncryptionAvailable: () => boolean;
  encryptString: (plain: string) => Buffer;
  decryptString: (buf: Buffer) => string;
}

interface StoredKeyItem {
  id: string;
  masked: string;
  enc: string;
}

interface VaultFile {
  encrypted: boolean;
  entries: Partial<Record<VaultKeyName, StoredKeyItem[] | string>>;
}

const ALL_KEYS: VaultKeyName[] = [
  'gemini',
  'openai',
  'groq',
  'openrouter',
  'fish',
  'elevenlabs',
  'custom',
];

function maskKey(raw: string): string {
  if (raw.length <= 6) return '••••';
  return `••••${raw.slice(-4)}`;
}

function genKeyId(): string {
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function splitRawApiKeys(rawText: string): string[] {
  return rawText
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
}

/**
 * Pool API Key Tanpa Batas (Unlimited Multi-Key) dengan Round-Robin & Cooldown 429/503.
 * Setiap key dienkripsi menggunakan Electron safeStorage (DPAPI/Keychain/libsecret)
 * dan tidak pernah dikirim utuh atau dicetak ke log.
 */
export class KeyVault {
  private readonly filePath: string | null;
  private readonly cooldownFilePath: string | null;
  private readonly cipher: VaultCipherAdapter;
  private data: { encrypted: boolean; entries: Partial<Record<VaultKeyName, StoredKeyItem[]>> };
  private stickyIndex: Partial<Record<VaultKeyName, number>> = {};
  private ttsRotateIndex: Partial<Record<VaultKeyName, number>> = {};
  private cooldowns = new Map<string, number>();

  constructor(userDataDir: string | null, cipherAdapter?: VaultCipherAdapter) {
    this.filePath = userDataDir ? path.join(userDataDir, 'vault.json') : null;
    this.cooldownFilePath = userDataDir ? path.join(userDataDir, 'key-cooldowns.json') : null;
    if (cipherAdapter) {
      this.cipher = cipherAdapter;
    } else {
      // Lazy require agar class ini mudah di-unit-test di Node/Vitest tanpa Electron
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { safeStorage } = require('electron') as { safeStorage: VaultCipherAdapter };
      this.cipher = safeStorage;
    }
    this.data = this.load();
    this.loadCooldowns();
  }

  private loadCooldowns(): void {
    if (!this.cooldownFilePath || !fs.existsSync(this.cooldownFilePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.cooldownFilePath, 'utf-8')) as Record<string, number>;
      const now = Date.now();
      for (const [id, until] of Object.entries(raw)) {
        if (typeof until === 'number' && until > now) {
          this.cooldowns.set(id, until);
        }
      }
    } catch {
      /* abaikan file cooldown rusak */
    }
  }

  private persistCooldowns(): void {
    if (!this.cooldownFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this.cooldownFilePath), { recursive: true });
      const now = Date.now();
      const obj: Record<string, number> = {};
      for (const [id, until] of this.cooldowns.entries()) {
        if (until > now) obj[id] = until;
      }
      fs.writeFileSync(this.cooldownFilePath, JSON.stringify(obj, null, 2), 'utf-8');
    } catch {
      /* abaikan gagal tulis non-fatal */
    }
  }

  private encrypt(plain: string): string {
    if (this.cipher.isEncryptionAvailable()) {
      return `enc:${this.cipher.encryptString(plain).toString('base64')}`;
    }
    return `b64:${Buffer.from(plain, 'utf-8').toString('base64')}`;
  }

  private decrypt(enc: string): string {
    try {
      if (enc.startsWith('enc:') && this.cipher.isEncryptionAvailable()) {
        return this.cipher.decryptString(Buffer.from(enc.slice(4), 'base64'));
      }
      if (enc.startsWith('b64:')) {
        return Buffer.from(enc.slice(4), 'base64').toString('utf-8');
      }
    } catch {
      return '';
    }
    return '';
  }

  private load(): { encrypted: boolean; entries: Partial<Record<VaultKeyName, StoredKeyItem[]>> } {
    const empty = { encrypted: this.cipher.isEncryptionAvailable(), entries: {} };
    if (!this.filePath || !fs.existsSync(this.filePath)) return empty;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as VaultFile;
      if (!raw || typeof raw.entries !== 'object') return empty;
      const normalized: Partial<Record<VaultKeyName, StoredKeyItem[]>> = {};

      for (const name of ALL_KEYS) {
        const val = raw.entries[name];
        if (!val) continue;
        if (Array.isArray(val)) {
          normalized[name] = val.filter((x) => x && typeof x.enc === 'string');
        } else if (typeof val === 'string') {
          // Migrasi otomatis dari format lama (single key string)
          const plain = this.decrypt(val);
          if (plain) {
            normalized[name] = [{ id: genKeyId(), masked: maskKey(plain), enc: val }];
          }
        }
      }
      return { encrypted: Boolean(raw.encrypted), entries: normalized };
    } catch {
      return empty;
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  }

  /** Tambahkan 1 atau banyak API key (dipisah newline/koma) ke pool tanpa duplikat. */
  addKeys(name: VaultKeyName, rawText: string): VaultStatus {
    const candidates = splitRawApiKeys(rawText);
    if (candidates.length === 0) return this.getStatus();

    const list = [...(this.data.entries[name] ?? [])];
    const existingPlains = new Set(list.map((item) => this.decrypt(item.enc)).filter(Boolean));
    let changed = false;

    for (const plain of candidates) {
      if (existingPlains.has(plain)) continue;
      list.push({
        id: genKeyId(),
        masked: maskKey(plain),
        enc: this.encrypt(plain),
      });
      existingPlains.add(plain);
      changed = true;
    }

    if (changed) {
      this.data.encrypted = this.cipher.isEncryptionAvailable();
      this.data.entries[name] = list;
      this.persist();
    }
    return this.getStatus();
  }

  private deleteCooldownsForKey(keyId: string): void {
    this.cooldowns.delete(keyId);
    const prefix = `${keyId}::`;
    for (const k of [...this.cooldowns.keys()]) {
      if (k.startsWith(prefix)) this.cooldowns.delete(k);
    }
  }

  private getActiveCooldownUntil(keyId: string, scope?: string): { until: number; expired: boolean } {
    const now = Date.now();
    let maxUntil = 0;
    let expired = false;

    const globalUntil = this.cooldowns.get(keyId) ?? 0;
    if (globalUntil > now) maxUntil = Math.max(maxUntil, globalUntil);
    else if (globalUntil > 0) {
      this.cooldowns.delete(keyId);
      expired = true;
    }

    if (scope) {
      const scopedKey = `${keyId}::${scope}`;
      const scopedUntil = this.cooldowns.get(scopedKey) ?? 0;
      if (scopedUntil > now) maxUntil = Math.max(maxUntil, scopedUntil);
      else if (scopedUntil > 0) {
        this.cooldowns.delete(scopedKey);
        expired = true;
      }
    }

    return { until: maxUntil, expired };
  }

  removeKey(name: VaultKeyName, keyId: string): VaultStatus {
    const list = this.data.entries[name] ?? [];
    this.data.entries[name] = list.filter((x) => x.id !== keyId);
    this.deleteCooldownsForKey(keyId);
    this.persistCooldowns();
    this.persist();
    return this.getStatus();
  }

  clearProvider(name: VaultKeyName): VaultStatus {
    const list = this.data.entries[name] ?? [];
    for (const item of list) this.deleteCooldownsForKey(item.id);
    delete this.data.entries[name];
    delete this.stickyIndex[name];
    delete this.ttsRotateIndex[name];
    this.persistCooldowns();
    this.persist();
    return this.getStatus();
  }

  markKeyQuotaError(keyId: string, durationMs = 60_000, scope?: string): void {
    const cdKey = scope ? `${keyId}::${scope}` : keyId;
    this.cooldowns.set(cdKey, Date.now() + durationMs);
    this.persistCooldowns();
    // Hanya geser sticky LLM jika cooldown bersifat global (tanpa scope)
    if (!scope) {
      for (const name of ALL_KEYS) {
        const list = this.data.entries[name];
        if (!list || list.length <= 1) continue;
        const idx = list.findIndex((x) => x.id === keyId);
        if (idx !== -1 && (this.stickyIndex[name] ?? 0) % list.length === idx) {
          this.stickyIndex[name] = (idx + 1) % list.length;
        }
      }
    }
  }

  markKeyError(keyId: string, statusCode?: number, scope?: string, errorBody = ''): void {
    if (statusCode === 401 || statusCode === 403) {
      // Invalid/banned key berlaku global
      this.markKeyQuotaError(keyId, 30 * 60_000);
    } else if (statusCode === 429) {
      const isDaily = /per\s*day|daily|rpd/i.test(errorBody);
      this.markKeyQuotaError(keyId, isDaily ? 10 * 60_000 : 60_000, scope);
    } else if (statusCode === 500 || statusCode === 503 || statusCode === 504) {
      this.markKeyQuotaError(keyId, 20_000, scope);
    } else {
      this.markKeyQuotaError(keyId, 15_000, scope);
    }
  }

  /**
   * Sticky-Key dengan Failover otomatis:
   * - Memakai 1 key sehat terus-menerus selama masih lancar agar Prompt Cache
   *   (Implicit maupun Explicit Gemini Context Cache) tetap hangat & hemat token.
   * - Pointer hanya bergeser saat key aktif kena cooldown/error lewat `markKeyError`.
   */
  isKeyHealthy(keyId: string, scope?: string): boolean {
    const cd = this.getActiveCooldownUntil(keyId, scope);
    if (cd.expired) this.persistCooldowns();
    return cd.until <= 0;
  }

  getOrderedKeys(name: VaultKeyName, scope?: string): Array<{ id: string; key: string }> {
    const list = this.data.entries[name] ?? [];
    if (list.length === 0) return [];

    const start = (this.stickyIndex[name] ?? 0) % list.length;
    const rotated = [...list.slice(start), ...list.slice(0, start)];
    const healthy: Array<{ id: string; key: string }> = [];
    const cooling: Array<{ id: string; key: string }> = [];
    let expiredAny = false;

    for (const item of rotated) {
      const key = this.decrypt(item.enc);
      if (!key) continue;
      const cd = this.getActiveCooldownUntil(item.id, scope);
      if (cd.expired) expiredAny = true;
      if (cd.until > 0) cooling.push({ id: item.id, key });
      else healthy.push({ id: item.id, key });
    }
    if (expiredAny) this.persistCooldowns();

    return [...healthy, ...cooling];
  }

  /**
   * Rotasi Round-Robin independen untuk TTS (Gemini TTS, Fish Audio, ElevenLabs).
   * Memakai pointer terpisah (`ttsRotateIndex`) dan mendukung cooldown per-model (`scope`)
   * agar kuota 1 model TTS yang habis tidak memblokir model TTS lain maupun LLM.
   */
  getRotatedKeys(name: VaultKeyName, scope?: string): Array<{ id: string; key: string }> {
    const list = this.data.entries[name] ?? [];
    if (list.length === 0) return [];
    if (list.length === 1) return this.getOrderedKeys(name, scope);

    const start = (this.ttsRotateIndex[name] ?? 0) % list.length;
    const rotated = [...list.slice(start), ...list.slice(0, start)];
    const healthy: Array<{ id: string; key: string }> = [];
    const cooling: Array<{ id: string; key: string }> = [];
    let expiredAny = false;

    for (const item of rotated) {
      const key = this.decrypt(item.enc);
      if (!key) continue;
      const cd = this.getActiveCooldownUntil(item.id, scope);
      if (cd.expired) expiredAny = true;
      if (cd.until > 0) cooling.push({ id: item.id, key });
      else healthy.push({ id: item.id, key });
    }
    if (expiredAny) this.persistCooldowns();

    // Majukan pointer tepat setelah key sehat yang terpilih agar tidak mengulang key sama
    // ketika ada key lain yang sedang cooldown!
    const chosen = healthy[0] ?? cooling[0];
    if (chosen) {
      const chosenIdx = list.findIndex((x) => x.id === chosen.id);
      if (chosenIdx !== -1) {
        this.ttsRotateIndex[name] = (chosenIdx + 1) % list.length;
      }
    } else {
      this.ttsRotateIndex[name] = (start + 1) % list.length;
    }

    return [...healthy, ...cooling];
  }

  getStatus(): VaultStatus {
    const now = Date.now();
    const status = {} as VaultStatus;
    for (const name of ALL_KEYS) {
      const list = this.data.entries[name] ?? [];
      status[name] = list.map((item): VaultKeyEntry => {
        const until = this.cooldowns.get(item.id) ?? 0;
        return until > now
          ? { id: item.id, masked: item.masked, cooldownUntil: until }
          : { id: item.id, masked: item.masked };
      });
    }
    return status;
  }

  clearAll(): void {
    this.data = { encrypted: this.cipher.isEncryptionAvailable(), entries: {} };
    this.stickyIndex = {};
    this.ttsRotateIndex = {};
    this.cooldowns.clear();
    if (this.filePath && fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
    if (this.cooldownFilePath && fs.existsSync(this.cooldownFilePath)) {
      fs.unlinkSync(this.cooldownFilePath);
    }
  }
}
