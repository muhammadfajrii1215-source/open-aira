import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { VaultKeyName, VaultStatus } from '../../shared/types';

interface Props {
  providerName: VaultKeyName;
  label: string;
  vault: VaultStatus;
  onChange: (next: VaultStatus) => void;
  placeholder?: string;
}

/**
 * Komponen manajemen pool API Key tanpa batas (Round-Robin):
 * - Bisa tempel 1 atau puluhan key sekaligus (pisahkan baris baru / koma).
 * - Menampilkan chip key tersamar (••••xxxx) tanpa pernah menampilkan key utuh.
 * - Mendukung hapus per key atau bersihkan semua key provider ini.
 */
export const KeyPoolManager: React.FC<Props> = ({
  providerName,
  label,
  vault,
  onChange,
  placeholder,
}) => {
  const [draft, setDraft] = useState('');
  const entries = vault[providerName] ?? [];
  const now = Date.now();

  const handleAdd = async () => {
    if (!draft.trim()) return;
    const next = await window.airaAPI.addApiKeys(providerName, draft);
    onChange(next);
    setDraft('');
  };

  const handleRemove = async (id: string) => {
    const next = await window.airaAPI.removeApiKey(providerName, id);
    onChange(next);
  };

  const handleClear = async () => {
    const next = await window.airaAPI.clearProviderKeys(providerName);
    onChange(next);
  };

  return (
    <div className="card-box" style={{ gap: 8 }}>
      <div className="row-between">
        <span className="field-label">API Key Pool ({label})</span>
        <span className={`badge ${entries.length > 0 ? 'ok' : 'warn'}`}>
          {entries.length > 0
            ? `${entries.length} Key Aktif · Round-Robin`
            : 'Belum Ada Key'}
        </span>
      </div>

      {entries.length > 0 && (
        <div className="row" style={{ gap: 6 }}>
          {entries.map((entry, idx) => {
            const cooling = Boolean(entry.cooldownUntil && entry.cooldownUntil > now);
            return (
              <span
                key={entry.id}
                className={`badge ${cooling ? 'warn' : ''}`}
                style={{ gap: 5, padding: '4px 8px' }}
                title={cooling ? 'Sedang cooldown (kena limit sementara)' : 'Key siap dipakai round-robin'}
              >
                <span>
                  #{idx + 1} {entry.masked}
                  {cooling ? ' (limit)' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void handleRemove(entry.id)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'inherit',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    padding: 0,
                  }}
                  title="Hapus key ini"
                >
                  <X size={11} />
                </button>
              </span>
            );
          })}
        </div>
      )}

      <textarea
        rows={2}
        className="textarea"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={
          placeholder ??
          'Tempel 1 atau banyak API key sekaligus (1 key per baris / pisah koma, tidak terbatas)...'
        }
        style={{ fontSize: 12 }}
      />

      <div className="row-between">
        <button type="button" className="btn btn-primary" onClick={() => void handleAdd()} disabled={!draft.trim()}>
          <Plus size={13} /> Tambah ke Pool
        </button>
        {entries.length > 0 && (
          <button type="button" className="btn btn-danger" onClick={() => void handleClear()}>
            <Trash2 size={12} /> Hapus Semua
          </button>
        )}
      </div>
    </div>
  );
};
