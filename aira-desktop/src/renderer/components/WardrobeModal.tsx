import React, { useState } from 'react';
import { Check, Image as ImageIcon, Shirt, Trash2, Upload, X } from 'lucide-react';
import type { CharacterOutfit, CharacterProfile, VrmOptimizeReport } from '../../shared/types';
import { analyzeAndOptimizeVrm } from '../stage/vrmOptimizer';

interface Props {
  open: boolean;
  character: CharacterProfile | null;
  presetBackgrounds: { aira: string | null; akari: string | null };
  onClose: () => void;
  onCharacterUpdated: (updated: CharacterProfile, notice?: string) => void;
  onNotify: (msg: string) => void;
}

export const WardrobeModal: React.FC<Props> = ({
  open,
  character,
  presetBackgrounds,
  onClose,
  onCharacterUpdated,
  onNotify,
}) => {
  const [tab, setTab] = useState<'outfits' | 'backgrounds'>('outfits');
  const [busy, setBusy] = useState(false);
  const [lastReport, setLastReport] = useState<VrmOptimizeReport | null>(null);

  if (!open || !character) return null;

  const outfits = character.outfits?.length
    ? character.outfits
    : [{ id: `${character.id}-base`, name: `${character.name} Orisinal`, vrmPath: character.avatarVrmPath }];

  const handleEquipOutfit = async (outfit: CharacterOutfit) => {
    const saved = await window.airaAPI.upsertCharacter({
      ...character,
      avatarVrmPath: outfit.vrmPath,
    });
    onCharacterUpdated(saved, `Outfit "${outfit.name}" dipakai!`);
  };

  const handleAddOutfit = async (file: File) => {
    setBusy(true);
    setLastReport(null);
    try {
      const bytes = await file.arrayBuffer();
      const report = await analyzeAndOptimizeVrm(file.name, bytes);
      setLastReport(report);
      if (!report.cachedUrl) {
        onNotify('Gagal menyimpan file .vrm.');
        return;
      }
      const label = file.name.replace(/\.vrm$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 28) || 'Outfit Custom';
      const newOutfit: CharacterOutfit = {
        id: `out-${Date.now().toString(36)}`,
        name: label,
        vrmPath: report.cachedUrl,
      };
      const saved = await window.airaAPI.upsertCharacter({
        ...character,
        avatarVrmPath: newOutfit.vrmPath,
        outfits: [...outfits, newOutfit],
      });
      onCharacterUpdated(saved, `Outfit "${newOutfit.name}" ditambahkan & dipakai!`);
    } catch {
      onNotify('Gagal mengimpor file .vrm.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOutfit = async (outfit: CharacterOutfit) => {
    if (outfits.length <= 1) return;
    const nextOutfits = outfits.filter((o) => o.id !== outfit.id);
    const nextVrm = character.avatarVrmPath === outfit.vrmPath ? nextOutfits[0].vrmPath : character.avatarVrmPath;
    const saved = await window.airaAPI.upsertCharacter({
      ...character,
      avatarVrmPath: nextVrm,
      outfits: nextOutfits,
    });
    onCharacterUpdated(saved, `Outfit "${outfit.name}" dihapus.`);
  };

  const handleSelectBg = async (bgPath: string | null, label: string) => {
    const saved = await window.airaAPI.upsertCharacter({
      ...character,
      backgroundPath: bgPath,
    });
    onCharacterUpdated(saved, `Latar ruangan: ${label}`);
  };

  const handleUploadBg = async (file: File) => {
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const res = await window.airaAPI.saveCustomWallpaper(file.name, bytes);
      const saved = await window.airaAPI.upsertCharacter({
        ...character,
        backgroundPath: res.cachedUrl,
      });
      onCharacterUpdated(saved, `Latar custom "${file.name}" dipasang!`);
    } catch {
      onNotify('Gagal mengunggah gambar latar.');
    } finally {
      setBusy(false);
    }
  };

  const bgOptions: Array<{ id: string; label: string; value: string | null; preview?: string | null; css?: string }> = [
    { id: 'aira', label: 'Kamar Aira', value: presetBackgrounds.aira, preview: presetBackgrounds.aira },
    { id: 'akari', label: 'Parlor Akari', value: presetBackgrounds.akari, preview: presetBackgrounds.akari },
    { id: 'lavender', label: 'Gradasi Tema', value: 'theme:lavender', css: 'linear-gradient(135deg, var(--surface-1), var(--bg-canvas-accent))' },
    { id: 'default', label: 'Default Aplikasi', value: null, preview: presetBackgrounds.aira },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose} data-overlay-ui="true">
      <div className="modal-card wardrobe-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="row" style={{ gap: 10 }}>
            <h2>Outfit {character.name}</h2>
          </div>
          <button className="tb-icon-btn" onClick={onClose} title="Tutup"><X size={16} /></button>
        </div>

        <div className="wardrobe-tabs">
          <button
            type="button"
            className={`wardrobe-tab ${tab === 'outfits' ? 'active' : ''}`}
            onClick={() => setTab('outfits')}
          >
            <Shirt size={14} /> Kostum
          </button>
          <button
            type="button"
            className={`wardrobe-tab ${tab === 'backgrounds' ? 'active' : ''}`}
            onClick={() => setTab('backgrounds')}
          >
            <ImageIcon size={14} /> Latar
          </button>
        </div>

        <div className="settings-content" style={{ gap: 12 }}>
          {tab === 'outfits' ? (
            <>
              <div className="roster-info-note">
                Ganti tampilan kostum {character.name} tanpa memengaruhi chat, memori, atau suaranya.
              </div>

              <div className="wardrobe-grid">
                {outfits.map((outfit, idx) => {
                  const equipped = (character.avatarVrmPath ?? null) === (outfit.vrmPath ?? null);
                  return (
                    <div key={outfit.id} className={`wardrobe-card ${equipped ? 'active' : ''}`}>
                      <div className="wardrobe-card-icon">
                        <Shirt size={24} />
                      </div>
                      <strong>{outfit.name}</strong>
                      <span className="badge">{equipped ? 'Dipakai' : idx === 0 ? 'Bawaan' : 'Custom'}</span>
                      <div className="row" style={{ gap: 6, marginTop: 6 }}>
                        <button
                          type="button"
                          className={`btn-candy ${equipped ? 'btn-candy-green' : 'btn-candy-blue'}`}
                          style={{ padding: '5px 12px', fontSize: 11.5 }}
                          onClick={() => void handleEquipOutfit(outfit)}
                        >
                          {equipped ? <><Check size={12} /> Aktif</> : 'Pakai'}
                        </button>
                        {outfits.length > 1 && idx > 0 && (
                          <button
                            type="button"
                            className="mini-icon-btn danger"
                            onClick={() => void handleDeleteOutfit(outfit)}
                            title="Hapus outfit ini"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                <label className="wardrobe-add-card">
                  <Upload size={22} />
                  <strong>{busy ? 'Memuat…' : '+ Tambah Outfit .vrm'}</strong>
                  <span>File lokal teroptimasi otomatis</span>
                  <input
                    type="file"
                    accept=".vrm"
                    hidden
                    onChange={(e) => e.target.files?.[0] && void handleAddOutfit(e.target.files[0])}
                  />
                </label>
              </div>

              {lastReport && (
                <div className="card-box" style={{ fontSize: 12 }}>
                  <strong>{lastReport.fileName}</strong> (VRM {lastReport.vrmVersion}) — {lastReport.triangles.toLocaleString()} tris, {lastReport.materials} material, tekstur maks {lastReport.maxTextureSize}px.
                </div>
              )}
            </>
          ) : (
            <>
              <div className="wardrobe-bg-grid">
                {bgOptions.map((opt) => {
                  const selected = character.backgroundPath === opt.value;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`wardrobe-bg-card ${selected ? 'active' : ''}`}
                      onClick={() => void handleSelectBg(opt.value, opt.label)}
                    >
                      <div
                        className="wardrobe-bg-thumb"
                        style={
                          opt.preview
                            ? { backgroundImage: `url("${opt.preview}")` }
                            : { background: opt.css }
                        }
                      />
                      <div className="row-between" style={{ width: '100%' }}>
                        <strong>{opt.label}</strong>
                        {selected && <Check size={14} />}
                      </div>
                    </button>
                  );
                })}
                <label className="wardrobe-bg-add">
                  <Upload size={20} />
                  <strong>{busy ? 'Mengunggah…' : '+ Unggah Latar'}</strong>
                  <span>JPG / PNG / WebP</span>
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => e.target.files?.[0] && void handleUploadBg(e.target.files[0])}
                  />
                </label>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
