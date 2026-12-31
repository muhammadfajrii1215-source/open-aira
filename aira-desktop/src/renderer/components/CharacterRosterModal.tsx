import React, { useEffect, useState } from 'react';
import { Check, Plus, Trash2, Upload, Volume2, X } from 'lucide-react';
import type { CharacterProfile, LanguageCode, VrmOptimizeReport } from '../../shared/types';
import { computeRelationshipInfo } from '../../shared/relationship';
import { analyzeAndOptimizeVrm } from '../stage/vrmOptimizer';
import { IconAiraLogo } from './CuteIcons';

const VOICE_CHOICES = [
  { id: 'Leda', label: 'Leda — Imut / Muda (Default Aira)' },
  { id: 'Zephyr', label: 'Zephyr — Dewasa / Menggoda (Default Akari)' },
  { id: 'Laomedeia', label: 'Laomedeia — Anime High-Pitch / Cerah' },
  { id: 'Kore', label: 'Kore — Jernih (JP / EN / ID)' },
  { id: 'Aoede', label: 'Aoede — Lembut / Hangat' },
];

const ACCENT_CHOICES = ['#ff8bc2', '#c9416a', '#7c4bc4', '#3b82e6', '#21a675', '#e69500'];

interface Props {
  open: boolean;
  characters: CharacterProfile[];
  activeCharacterId: string;
  builtinAvatars: { aira: string | null; akari: string | null };
  onClose: () => void;
  onSelectCharacter: (char: CharacterProfile) => void;
  onCharactersChange: (all: CharacterProfile[], activateId?: string) => void;
  onNotify: (msg: string) => void;
}

export function resolveCharacterAvatar(
  ch: CharacterProfile,
  builtinAvatars: { aira: string | null; akari: string | null }
): string | null {
  if (ch.id === 'aira-default') return ch.thumbnailPath || builtinAvatars.aira;
  if (ch.id === 'akari-default') return ch.thumbnailPath || builtinAvatars.akari;
  return ch.thumbnailPath || null;
}

export const CharacterRosterModal: React.FC<Props> = ({
  open,
  characters,
  activeCharacterId,
  builtinAvatars,
  onClose,
  onSelectCharacter,
  onCharactersChange,
  onNotify,
}) => {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [language, setLanguage] = useState<LanguageCode>('id');
  const [warmth, setWarmth] = useState(55);
  const [energy, setEnergy] = useState(60);
  const [verbosity, setVerbosity] = useState(40);
  const [initiative, setInitiative] = useState(65);
  const [traitText, setTraitText] = useState('ramah, lucu, perhatian');
  const [customPrompt, setCustomPrompt] = useState('');
  const [voiceId, setVoiceId] = useState('Laomedeia');
  const [styleInstruction, setStyleInstruction] = useState('');
  const [accentColor, setAccentColor] = useState('#7c4bc4');
  const [vrmUrl, setVrmUrl] = useState<string | null>(null);
  const [vrmReport, setVrmReport] = useState<VrmOptimizeReport | null>(null);
  const [vrmBusy, setVrmBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDeleteId(null);
  }, [open]);

  if (!open) return null;

  const resetForm = () => {
    setName('');
    setLanguage('id');
    setWarmth(55);
    setEnergy(60);
    setVerbosity(40);
    setInitiative(65);
    setTraitText('ramah, lucu, perhatian');
    setCustomPrompt('');
    setVoiceId('Laomedeia');
    setStyleInstruction('');
    setAccentColor('#7c4bc4');
    setVrmUrl(null);
    setVrmReport(null);
  };

  const handleUploadVrm = async (file: File) => {
    setVrmBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const report = await analyzeAndOptimizeVrm(file.name, bytes);
      setVrmReport(report);
      if (report.cachedUrl) {
        setVrmUrl(report.cachedUrl);
        onNotify(`Model "${file.name}" siap dipakai!`);
      }
    } catch {
      onNotify('Gagal menganalisis file .vrm.');
    } finally {
      setVrmBusy(false);
    }
  };

  const handleCreate = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      onNotify('Isi nama karakter dulu ya.');
      return;
    }
    setSaving(true);
    try {
      const tags = traitText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const idBase = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 16) || 'char';
      const created = await window.airaAPI.upsertCharacter({
        name: cleanName,
        language,
        avatarVrmPath: vrmUrl,
        sliders: { warmth, energy, verbosity, initiative },
        traitTags: tags,
        customPrompt: customPrompt.trim(),
        voiceConfig: {
          provider: 'gemini',
          voiceId,
          model: 'gemini-3.8-flash-lite-tts',
          styleInstruction:
            styleInstruction.trim() ||
            `Natural expressive anime female voice for ${cleanName}. Warm, clear, and conversational.`,
          rate: 1.0,
          pitch: 1.0,
        },
        outfits: [
          {
            id: `${idBase}-base`,
            name: `${cleanName} Orisinal`,
            vrmPath: vrmUrl,
          },
        ],
        backgroundPath: null,
        accentColor,
        isBuiltin: false,
      });
      const all = await window.airaAPI.listCharacters();
      onCharactersChange(all, created.id);
      resetForm();
      setCreating(false);
      onClose();
      onNotify(`Karakter "${created.name}" berhasil dibuat — chat, memori & suaranya terpisah!`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ch: CharacterProfile) => {
    if (ch.isBuiltin) return;
    setConfirmDeleteId(null);
    await window.airaAPI.deleteCharacter(ch.id);
    const all = await window.airaAPI.listCharacters();
    const nextActive = ch.id === activeCharacterId ? all[0]?.id : activeCharacterId;
    onCharactersChange(all, nextActive);
    onNotify(`Karakter "${ch.name}" dihapus.`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose} data-overlay-ui="true">
      <div className="modal-card roster-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="row" style={{ gap: 10 }}>
            {creating && (
              <button type="button" className="btn" style={{ padding: '4px 10px' }} onClick={() => setCreating(false)}>
                ← Daftar
              </button>
            )}
            <h2>{creating ? 'Tambah Karakter Baru' : 'Pilih Karakter'}</h2>
            {!creating && <span className="badge">{characters.length} Karakter</span>}
          </div>
          <button className="tb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="settings-content" style={{ gap: 14 }}>
          {!creating ? (
            <>
              <div className="roster-info-note">
                Setiap karakter memiliki <strong>chat, memori, bond level, kepribadian, suara, dan ruangan</strong> yang 100% terpisah. Untuk ganti pakaian/model `.vrm` karakter yang sama, gunakan tombol <strong>Outfit</strong>.
              </div>

              <div className="roster-grid">
                {characters.map((ch) => {
                  const isActive = ch.id === activeCharacterId;
                  const avatar = resolveCharacterAvatar(ch, builtinAvatars);
                  const rel = computeRelationshipInfo(ch.bondXp ?? 0, ch.streakDays ?? 0);
                  const accent = ch.accentColor || '#ff8bc2';
                  return (
                    <div
                      key={ch.id}
                      className={`roster-card ${isActive ? 'active' : ''}`}
                      style={{ borderColor: isActive ? accent : undefined }}
                    >
                      <div className="roster-card-top">
                        <div className="roster-avatar" style={{ borderColor: accent }}>
                          {avatar ? (
                            <img src={avatar} alt={ch.name} />
                          ) : (
                            <IconAiraLogo size={42} />
                          )}
                        </div>
                        <div className="roster-card-meta">
                          <div className="row" style={{ gap: 6 }}>
                            <strong>{ch.name}</strong>
                            {isActive && <span className="badge ok"><Check size={10} /> Aktif</span>}
                            {ch.isBuiltin && <span className="badge">Bawaan</span>}
                          </div>
                          <div className="roster-badges">
                            <span className="badge">Lv.{rel.level} · {rel.stageName}</span>
                            <span className="badge"><Volume2 size={10} /> {ch.voiceConfig.voiceId || 'Leda'}</span>
                            <span className="badge">{ch.language.toUpperCase()}</span>
                          </div>
                        </div>
                      </div>

                      <div className="roster-tags">
                        {ch.traitTags.slice(0, 4).map((t, i) => (
                          <span key={`${t}-${i}`} className="roster-tag-chip">{t}</span>
                        ))}
                      </div>

                      <div className="row-between" style={{ marginTop: 'auto', paddingTop: 6 }}>
                        {!ch.isBuiltin ? (
                          confirmDeleteId === ch.id ? (
                            <div className="row" style={{ gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-danger"
                                style={{ padding: '4px 8px', fontSize: 11 }}
                                onClick={() => void handleDelete(ch)}
                              >
                                Hapus?
                              </button>
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: '4px 8px', fontSize: 11 }}
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="mini-icon-btn danger"
                              onClick={() => setConfirmDeleteId(ch.id)}
                              title={`Hapus ${ch.name}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          )
                        ) : (
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {ch.outfits.length} outfit
                          </span>
                        )}
                        <button
                          type="button"
                          className={`btn-candy ${isActive ? 'btn-candy-soft' : 'btn-candy-pink'}`}
                          style={{ padding: '6px 14px', fontSize: 12 }}
                          onClick={() => {
                            onSelectCharacter(ch);
                            onClose();
                          }}
                        >
                          {isActive ? 'Lanjut Ngobrol' : `Pindah ke ${ch.name}`}
                        </button>
                      </div>
                    </div>
                  );
                })}

                <button
                  type="button"
                  className="roster-add-card"
                  onClick={() => {
                    resetForm();
                    setCreating(true);
                  }}
                >
                  <div className="roster-add-icon"><Plus size={26} /></div>
                  <strong>Tambah Karakter Baru</strong>
                  <span>Chat, memori, sifat &amp; suara terpisah</span>
                </button>
              </div>
            </>
          ) : (
            <div className="roster-create-form">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <div className="field-group" style={{ flex: 1 }}>
                  <label className="field-label">Nama Karakter *</label>
                  <input
                    className="input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Hana, Luna, Ren…"
                  />
                </div>
                <div className="field-group" style={{ width: 140 }}>
                  <label className="field-label">Bahasa Utama</label>
                  <select className="select" value={language} onChange={(e) => setLanguage(e.target.value as LanguageCode)}>
                    <option value="id">Indonesia</option>
                    <option value="en">English</option>
                    <option value="ja">日本語</option>
                  </select>
                </div>
              </div>

              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <div className="field-group" style={{ flex: 1 }}>
                  <label className="field-label">Suara TTS Karakter (Gemini)</label>
                  <select className="select" value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
                    {VOICE_CHOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label">Warna Aksen</label>
                  <div className="row" style={{ gap: 6, height: 36 }}>
                    {ACCENT_CHOICES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`accent-swatch ${accentColor === hex ? 'selected' : ''}`}
                        style={{ background: hex }}
                        onClick={() => setAccentColor(hex)}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">Trait Tags (pisahkan koma — boleh pakai spasi)</label>
                <input
                  className="input"
                  spellCheck={false}
                  value={traitText}
                  onChange={(e) => setTraitText(e.target.value)}
                  placeholder="contoh: kalem penyayang, suka kopi, pendiam manis"
                />
                <div className="trait-preview-row">
                  {traitText.split(',').map((s) => s.trim()).filter(Boolean).map((tag, i) => (
                    <span key={`${tag}-${i}`} className="badge">{tag}</span>
                  ))}
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">Kepribadian &amp; Lore Karakter</label>
                <textarea
                  rows={3}
                  className="textarea"
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="Ceritakan sifat, gaya bicara, panggilan akrab, dan kebiasaan karakter baru ini…"
                />
              </div>

              <div className="field-group">
                <label className="field-label">Instruksi Gaya Suara (Opsional)</label>
                <input
                  className="input"
                  value={styleInstruction}
                  onChange={(e) => setStyleInstruction(e.target.value)}
                  placeholder="Contoh: Gentle calm warm sisterly voice, soft Indonesian."
                />
              </div>

              <div className="card-box">
                <div className="row-between">
                  <span className="field-label">Model 3D VRM Awal (Opsional)</span>
                  <label className="btn" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> {vrmBusy ? 'Menganalisis…' : 'Pilih File .vrm'}
                    <input
                      type="file"
                      accept=".vrm"
                      hidden
                      onChange={(e) => e.target.files?.[0] && void handleUploadVrm(e.target.files[0])}
                    />
                  </label>
                </div>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {vrmReport
                    ? `${vrmReport.fileName} (${vrmReport.triangles.toLocaleString()} tris) siap dipakai.`
                    : 'Kalau dikosongkan, sementara akan memakai model base Aira — nanti bisa diganti lewat tombol Outfit.'}
                </span>
              </div>

              <div className="card-box">
                <span className="field-label">Slider Sifat</span>
                {([
                  ['warmth', 'Tsundere ↔ Hangat', warmth, setWarmth],
                  ['energy', 'Kalem ↔ Ceria', energy, setEnergy],
                  ['verbosity', 'Singkat ↔ Panjang', verbosity, setVerbosity],
                  ['initiative', 'Pasif ↔ Aktif', initiative, setInitiative],
                ] as const).map(([key, label, val, setter]) => (
                  <div key={key} className="slider-row">
                    <div className="row-between" style={{ fontSize: 12 }}>
                      <span>{label}</span>
                      <strong>{val}</strong>
                    </div>
                    <input type="range" min={0} max={100} value={val} onChange={(e) => setter(Number(e.target.value))} />
                  </div>
                ))}
              </div>

              <div className="row-between">
                <button type="button" className="btn" onClick={() => setCreating(false)}>Batal</button>
                <button type="button" className="btn-candy btn-candy-green" disabled={saving || !name.trim()} onClick={() => void handleCreate()}>
                  {saving ? 'Menyimpan…' : 'Buat Karakter & Mulai Ngobrol'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
