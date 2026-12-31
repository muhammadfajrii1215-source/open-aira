import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  Download,
  Palette,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  X,
  UserRound,
} from 'lucide-react';
import type {
  AppSettings,
  CharacterCardFile,
  CharacterProfile,
  LLMProviderId,
  MemoryItem,
  MemoryKind,
  MemorySource,
  MicInputMode,
  STTProviderId,
  TTSProviderId,
  VaultKeyName,
  VaultStatus,
  VrmOptimizeReport,
} from '../../shared/types';
import { analyzeAndOptimizeVrm } from '../stage/vrmOptimizer';
import { KeyPoolManager } from './KeyPoolManager';

export type SettingsTab = 'ai' | 'characters' | 'voice' | 'memory' | 'display';

interface Props {
  open: boolean;
  initialTab: SettingsTab;
  settings: AppSettings;
  characters: CharacterProfile[];
  activeCharacterId: string;
  onClose: () => void;
  onSettingsChange: (next: AppSettings) => void;
  onCharactersChange: (next: CharacterProfile[], selectId?: string) => void;
  onClearAllSessions: () => void;
  onWipeAllDone: () => void;
}

const EMPTY_VAULT: VaultStatus = {
  gemini: [],
  openai: [],
  groq: [],
  openrouter: [],
  fish: [],
  elevenlabs: [],
  custom: [],
};

const LLM_OPTIONS: Array<{
  id: LLMProviderId;
  label: string;
  model: string;
  baseUrl: string;
  keyName?: VaultKeyName;
  suggested: string[];
}> = [
  { id: 'gemini', label: 'Google Gemini (Round-Robin Multi-Key)', model: 'gemini-3.5-flash-lite', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', keyName: 'gemini', suggested: ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-2.0-flash'] },
  { id: 'ollama', label: 'Ollama (Lokal / Offline)', model: 'qwen2.5:7b', baseUrl: 'http://127.0.0.1:11434/v1', suggested: ['qwen2.5:7b', 'llama3.2:3b', 'gemma3:4b'] },
  { id: 'groq', label: 'Groq', model: 'llama-3.3-70b-versatile', baseUrl: 'https://api.groq.com/openai/v1', keyName: 'groq', suggested: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'] },
  { id: 'openrouter', label: 'OpenRouter', model: 'openrouter/free', baseUrl: 'https://openrouter.ai/api/v1', keyName: 'openrouter', suggested: ['openrouter/free', 'google/gemini-2.5-flash'] },
  { id: 'openai', label: 'OpenAI', model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1', keyName: 'openai', suggested: ['gpt-4o-mini', 'gpt-4o'] },
  { id: 'custom', label: 'Custom OpenAI-Compatible', model: 'local-model', baseUrl: 'http://127.0.0.1:1234/v1', keyName: 'custom', suggested: [] },
];

const GEMINI_FEMALE_VOICES = [
  { id: 'Leda', label: 'Leda — Cewek Imut / Muda (Default Aira)' },
  { id: 'Zephyr', label: 'Zephyr — Dewasa / Menggoda (Default Akari)' },
  { id: 'Laomedeia', label: 'Laomedeia — Cewek Anime High-Pitch / Cerah' },
  { id: 'Kore', label: 'Kore — Cewek Jernih (JP / EN / ID)' },
  { id: 'Aoede', label: 'Aoede — Cewek Lembut / Hangat' },
];

const GEMINI_TTS_MODELS = [
  { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash Lite TTS (Tercepat & Hemat)' },
  { id: 'gemini-3.8-flash-tts', label: 'Gemini 3.8 Flash TTS (Kualitas Tinggi)' },
  { id: 'gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash Preview TTS (Stabil)' },
];

export const SettingsModal: React.FC<Props> = ({
  open,
  initialTab,
  settings,
  characters,
  activeCharacterId,
  onClose,
  onSettingsChange,
  onCharactersChange,
  onClearAllSessions,
  onWipeAllDone,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [vault, setVault] = useState<VaultStatus>(EMPTY_VAULT);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [localModels, setLocalModels] = useState<string[]>([]);
  const [localDetectMsg, setLocalDetectMsg] = useState<string | null>(null);
  const [ttsTestMsg, setTtsTestMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [ttsTesting, setTtsTesting] = useState(false);

  const [editCharId, setEditCharId] = useState(activeCharacterId);
  const activeEdit = characters.find((c) => c.id === editCharId) ?? characters[0];
  const [draftChar, setDraftChar] = useState<CharacterProfile | null>(activeEdit ?? null);
  const [traitTagsText, setTraitTagsText] = useState('');
  const [vrmReport, setVrmReport] = useState<VrmOptimizeReport | null>(null);
  const [vrmBusy, setVrmBusy] = useState(false);

  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const saveNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memQuery, setMemQuery] = useState('');
  const [newMemText, setNewMemText] = useState('');
  const [newMemKind, setNewMemKind] = useState<MemoryKind>('fact');
  const [newMemSource, setNewMemSource] = useState<MemorySource>('manual_user');
  const [confirmWipe, setConfirmWipe] = useState(false);

  const flashSaved = (msg: string) => {
    setSaveNotice(msg);
    if (saveNoticeTimerRef.current) clearTimeout(saveNoticeTimerRef.current);
    saveNoticeTimerRef.current = setTimeout(() => setSaveNotice(null), 2400);
  };

  const applySettings = (patch: Partial<AppSettings>, notice = 'Pengaturan tersimpan') => {
    void window.airaAPI.updateSettings(patch).then((next) => {
      onSettingsChange(next);
      flashSaved(notice);
    });
  };

  useEffect(() => {
    return () => {
      if (saveNoticeTimerRef.current) clearTimeout(saveNoticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setTab(initialTab);
    setConfirmWipe(false);
  }, [initialTab, open]);

  useEffect(() => {
    setConfirmWipe(false);
  }, [tab]);

  useEffect(() => {
    if (!open) return;
    setEditCharId(activeCharacterId);
    void window.airaAPI.getVaultStatus().then(setVault);
  }, [open, activeCharacterId]);

  useEffect(() => {
    if (!open) return;
    const ch = characters.find((c) => c.id === editCharId) ?? characters[0];
    if (ch) {
      setDraftChar({ ...ch, sliders: { ...ch.sliders }, traitTags: [...ch.traitTags], voiceConfig: { ...ch.voiceConfig } });
      setTraitTagsText(ch.traitTags.join(', '));
    }
    // Sengaja tidak memasukkan `characters` ke deps agar update Bond XP di latar
    // tidak menimpa draft perubahan user yang belum disimpan!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editCharId, open]);

  useEffect(() => {
    if (!open || tab !== 'memory') return;
    void window.airaAPI.listMemories(activeCharacterId, memQuery).then(setMemories);
  }, [open, tab, activeCharacterId, memQuery]);

  if (!open) return null;

  const currentLlmOpt = LLM_OPTIONS.find((o) => o.id === settings.llm.provider) ?? LLM_OPTIONS[0];

  const handleTestLlm = async () => {
    setTestMsg(null);
    const res = await window.airaAPI.testLlmConnection(settings.llm);
    setTestMsg(
      res.ok
        ? { ok: true, msg: `Koneksi berhasil (${res.latencyMs ?? 0} ms)` }
        : { ok: false, msg: res.error || 'Koneksi gagal.' }
    );
  };

  const handleTestTts = async () => {
    setTtsTesting(true);
    setTtsTestMsg(null);
    const res = await window.airaAPI.testTtsVoice(settings.tts);
    setTtsTesting(false);
    setTtsTestMsg(
      res.ok
        ? { ok: true, msg: 'Memutar suara tes Aira!' }
        : { ok: false, msg: res.error || 'Gagal menguji suara.' }
    );
  };

  const handleSaveCharacter = async () => {
    if (!draftChar) return;
    const parsedTags = traitTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const payload: CharacterProfile = { ...draftChar, traitTags: parsedTags };
    const saved = await window.airaAPI.upsertCharacter(payload);
    const all = await window.airaAPI.listCharacters();
    onCharactersChange(all, saved.id);
    setEditCharId(saved.id);
    setTraitTagsText(saved.traitTags.join(', '));
    flashSaved(`Karakter "${saved.name}" tersimpan!`);
  };

  const handleCreateCharacter = async () => {
    const created = await window.airaAPI.upsertCharacter({
      name: 'Karakter Baru',
      sliders: { warmth: 60, energy: 60, verbosity: 35, initiative: 55 },
      traitTags: ['ramah', 'lucu'],
    });
    const all = await window.airaAPI.listCharacters();
    onCharactersChange(all, created.id);
    setEditCharId(created.id);
    flashSaved('Karakter baru dibuat!');
  };

  const handleImportVrm = async (file: File) => {
    if (!draftChar) return;
    setVrmBusy(true);
    setVrmReport(null);
    try {
      const bytes = await file.arrayBuffer();
      const report = await analyzeAndOptimizeVrm(file.name, bytes);
      setVrmReport(report);
      if (report.cachedUrl) {
        const updated = { ...draftChar, avatarVrmPath: report.cachedUrl };
        setDraftChar(updated);
        const saved = await window.airaAPI.upsertCharacter(updated);
        onCharactersChange(await window.airaAPI.listCharacters(), saved.id);
        flashSaved(`Model VRM "${file.name}" terpasang!`);
      }
    } catch (err) {
      setVrmReport({
        fileName: file.name,
        vrmVersion: 'unknown',
        fileSizeBytes: file.size,
        triangles: 0,
        materials: 0,
        textures: 0,
        maxTextureSize: 0,
        springBones: 0,
        recommendedTier: 'balanced',
        expressionMap: {},
        warnings: [err instanceof Error ? err.message : 'Gagal menganalisis VRM.'],
      });
    } finally {
      setVrmBusy(false);
    }
  };

  const handleExportCard = async () => {
    if (!draftChar) return;
    const card = await window.airaAPI.exportCharacterCard(draftChar.id);
    const blob = new Blob([JSON.stringify(card, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${draftChar.name.toLowerCase().replace(/\s+/g, '-')}.aira-char.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleImportCard = async (file: File) => {
    const parsed = JSON.parse(await file.text()) as CharacterCardFile;
    const created = await window.airaAPI.importCharacterCard(parsed);
    const all = await window.airaAPI.listCharacters();
    onCharactersChange(all, created.id);
    setEditCharId(created.id);
    flashSaved(`Card "${created.name}" berhasil diimpor!`);
  };

  const handleAddMemory = async () => {
    if (!newMemText.trim()) return;
    await window.airaAPI.upsertMemory({
      characterId: activeCharacterId,
      kind: newMemKind,
      source: newMemSource,
      content: newMemText.trim(),
      importance: 0.8,
    });
    setNewMemText('');
    setMemories(await window.airaAPI.listMemories(activeCharacterId, memQuery));
    flashSaved('Memori baru ditambahkan!');
  };

  const handleExportBackup = async () => {
    const payload = await window.airaAPI.exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `open-aira-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    flashSaved('Backup berhasil diekspor!');
  };

  const handleWipeAll = async () => {
    await window.airaAPI.wipeAllData();
    setMemories([]);
    setConfirmWipe(false);
    onWipeAllDone();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="row" style={{ gap: 10 }}>
            <h2>Pengaturan</h2>
            {saveNotice && (
              <span className="settings-save-pill">
                <Check size={12} /> {saveNotice}
              </span>
            )}
          </div>
          <button className="tb-icon-btn" onClick={onClose} title="Tutup"><X size={16} /></button>
        </div>

        <div className="settings-body">
          <nav className="settings-nav">
            <button className={`nav-item ${tab === 'ai' ? 'active' : ''}`} onClick={() => setTab('ai')}>
              <Bot size={15} /> AI
            </button>
            <button className={`nav-item ${tab === 'characters' ? 'active' : ''}`} onClick={() => setTab('characters')}>
              <UserRound size={15} /> Karakter
            </button>
            <button className={`nav-item ${tab === 'voice' ? 'active' : ''}`} onClick={() => setTab('voice')}>
              <Volume2 size={15} /> Suara
            </button>
            <button className={`nav-item ${tab === 'memory' ? 'active' : ''}`} onClick={() => setTab('memory')}>
              <Brain size={15} /> Privasi
            </button>
            <button className={`nav-item ${tab === 'display' ? 'active' : ''}`} onClick={() => setTab('display')}>
              <Palette size={15} /> Tampilan
            </button>
          </nav>

          <div className="settings-content">
            {tab === 'ai' && (
              <>
                <div className="field-group">
                  <label className="field-label">Layanan AI</label>
                  <select
                    className="select"
                    value={settings.llm.provider}
                    onChange={(e) => {
                      const opt = LLM_OPTIONS.find((o) => o.id === e.target.value)!;
                      applySettings(
                        { llm: { ...settings.llm, provider: opt.id, model: opt.model, baseUrl: opt.baseUrl } },
                        `Provider LLM: ${opt.label.split(' (')[0]}`
                      );
                    }}
                  >
                    {LLM_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label">Model</label>
                  <input
                    className="input"
                    value={settings.llm.model}
                    onChange={(e) =>
                      applySettings({ llm: { ...settings.llm, model: e.target.value } }, 'Model LLM diperbarui')
                    }
                  />
                  {currentLlmOpt.suggested.length > 0 && (
                    <div className="row" style={{ gap: 4 }}>
                      {currentLlmOpt.suggested.map((m) => (
                        <button
                          key={m}
                          className="btn"
                          style={{ padding: '3px 8px', fontSize: 11 }}
                          onClick={() =>
                            applySettings({ llm: { ...settings.llm, model: m } }, `Model: ${m}`)
                          }
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="field-group">
                  <label className="field-label">Alamat Server</label>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <input
                      className="input"
                      value={settings.llm.baseUrl}
                      onChange={(e) =>
                        applySettings({ llm: { ...settings.llm, baseUrl: e.target.value } }, 'Base URL diperbarui')
                      }
                    />
                    {(settings.llm.provider === 'ollama' || settings.llm.provider === 'custom') && (
                      <button
                        className="btn"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={async () => {
                          setLocalDetectMsg('Mencari…');
                          const res = await window.airaAPI.listLocalModels(
                            settings.llm.provider as 'ollama' | 'custom',
                            settings.llm.baseUrl
                          );
                          if (res.ok && res.models.length > 0) {
                            setLocalModels(res.models);
                            setLocalDetectMsg(`${res.models.length} model lokal ditemukan`);
                          } else {
                            setLocalModels([]);
                            setLocalDetectMsg(res.error || 'Tidak ada model terdeteksi.');
                          }
                        }}
                      >
                        Deteksi Model
                      </button>
                    )}
                  </div>
                  {localDetectMsg && <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{localDetectMsg}</div>}
                  {localModels.length > 0 && (
                    <div className="row" style={{ gap: 4 }}>
                      {localModels.map((m) => (
                        <button
                          key={m}
                          className="btn"
                          style={{ padding: '3px 8px', fontSize: 11 }}
                          onClick={() =>
                            applySettings({ llm: { ...settings.llm, model: m } }, `Model: ${m}`)
                          }
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <label className="row" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.llm.enableContextCache !== false}
                    onChange={(e) =>
                      applySettings(
                        { llm: { ...settings.llm, enableContextCache: e.target.checked } },
                        e.target.checked ? 'Context Cache aktif' : 'Context Cache mati'
                      )
                    }
                  />
                  Aktifkan LLM Context Cache (Sticky-Key + Prefix Cache hemat token &amp; lebih cepat)
                </label>

                {currentLlmOpt.keyName && (
                  <KeyPoolManager
                    providerName={currentLlmOpt.keyName}
                    label={currentLlmOpt.label}
                    vault={vault}
                    onChange={setVault}
                  />
                )}

                <div className="card-box">
                  <span className="field-label">Layanan Cadangan</span>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    Jika layanan utama sedang penuh atau tidak tersedia, aplikasi otomatis berpindah ke layanan cadangan yang aktif.
                  </div>
                  {LLM_OPTIONS.filter((o) => o.id !== settings.llm.provider).map((opt) => {
                    const chain = settings.llm.fallbackChain ?? [];
                    const slot = chain.find((s) => s.provider === opt.id);
                    const enabled = Boolean(slot?.enabled);
                    const keyCount = opt.keyName ? vault[opt.keyName].length : 0;
                    return (
                      <label key={opt.id} className="row-between" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                        <span className="row">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => {
                              const nextChain = chain.filter((s) => s.provider !== opt.id);
                              if (e.target.checked) {
                                nextChain.push({
                                  provider: opt.id,
                                  model: opt.model,
                                  baseUrl: opt.baseUrl,
                                  enabled: true,
                                });
                              }
                              applySettings(
                                { llm: { ...settings.llm, fallbackChain: nextChain } },
                                'Failover provider diperbarui'
                              );
                            }}
                          />
                          <span>{opt.label}</span>
                        </span>
                        <span className={`badge ${!opt.keyName || keyCount > 0 ? 'ok' : ''}`}>
                          {opt.keyName ? `${keyCount} key` : 'Lokal'}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="row">
                  <button className="btn btn-primary" onClick={() => void handleTestLlm()}>Test Koneksi LLM</button>
                  {testMsg && <span className={`badge ${testMsg.ok ? 'ok' : 'err'}`}>{testMsg.msg}</span>}
                </div>
              </>
            )}

            {tab === 'characters' && draftChar && (
              <>
                <div className="row-between">
                  <div className="row">
                    <select
                      className="select"
                      style={{ width: 185 }}
                      value={editCharId}
                      onChange={(e) => setEditCharId(e.target.value)}
                    >
                      {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <button className="btn" onClick={() => void handleCreateCharacter()}><Plus size={14} /> Baru</button>
                    <button className="btn btn-primary" onClick={() => {
                      applySettings({ activeCharacterId: draftChar.id }, `Aktif: ${draftChar.name}`);
                    }}>Pakai</button>
                  </div>
                  <div className="row">
                    <button className="btn" onClick={() => void handleExportCard()}><Download size={13} /> Card</button>
                    <label className="btn" style={{ cursor: 'pointer' }}>
                      <Upload size={13} /> Import Card
                      <input type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && void handleImportCard(e.target.files[0])} />
                    </label>
                  </div>
                </div>

                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <div className="field-group" style={{ flex: 1 }}>
                    <label className="field-label">Nama</label>
                    <input className="input" value={draftChar.name} onChange={(e) => setDraftChar({ ...draftChar, name: e.target.value })} />
                  </div>
                  <div className="field-group" style={{ width: 130 }}>
                    <label className="field-label">Bahasa</label>
                    <select
                      className="select"
                      value={draftChar.language}
                      onChange={(e) => setDraftChar({ ...draftChar, language: e.target.value as CharacterProfile['language'] })}
                    >
                      <option value="id">Indonesia</option>
                      <option value="en">English</option>
                      <option value="ja">日本語</option>
                    </select>
                  </div>
                </div>

                <div className="card-box">
                  <span className="field-label">Kepribadian</span>
                  {([
                    ['warmth', 'Tsundere / Gengsi ↔ Hangat / Suportif'],
                    ['energy', 'Kalem / Serius ↔ Ceria / Jahil'],
                    ['verbosity', 'Singkat Padat ↔ Bercerita Panjang'],
                    ['initiative', 'Pasif Menunggu ↔ Aktif Bertanya'],
                  ] as const).map(([key, label]) => (
                    <div key={key} className="slider-row">
                      <div className="row-between" style={{ fontSize: 12 }}>
                        <span>{label}</span>
                        <strong>{draftChar.sliders[key]}</strong>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={draftChar.sliders[key]}
                        onChange={(e) =>
                          setDraftChar({
                            ...draftChar,
                            sliders: { ...draftChar.sliders, [key]: Number(e.target.value) },
                          })
                        }
                      />
                    </div>
                  ))}
                </div>

                <div className="field-group">
                  <label className="field-label">Sifat Utama</label>
                  <input
                    className="input"
                    spellCheck={false}
                    value={traitTagsText}
                    onChange={(e) => setTraitTagsText(e.target.value)}
                    placeholder="Pisahkan dengan koma, mis. ceria, perhatian"
                  />
                  <div className="trait-preview-row">
                    {traitTagsText
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .map((tag, idx) => (
                        <span key={`${tag}-${idx}`} className="badge">{tag}</span>
                      ))}
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">Suara Karakter</label>
                  <select
                    className="select"
                    value={draftChar.voiceConfig.voiceId || 'Leda'}
                    onChange={(e) =>
                      setDraftChar({
                        ...draftChar,
                        voiceConfig: { ...draftChar.voiceConfig, provider: 'gemini', voiceId: e.target.value },
                      })
                    }
                  >
                    {GEMINI_FEMALE_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <div className="row-between">
                    <label className="field-label">Latar Belakang Karakter</label>
                    {draftChar.isBuiltin && (
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '3px 10px', fontSize: 11.5 }}
                        onClick={async () => {
                          const reset = await window.airaAPI.resetCharacterToDefault(draftChar.id);
                          if (!reset) return;
                          setDraftChar(reset);
                          setTraitTagsText(reset.traitTags.join(', '));
                          const all = await window.airaAPI.listCharacters();
                          onCharactersChange(all, reset.id);
                          flashSaved(`${reset.name} dikembalikan ke sifat awal`);
                        }}
                      >
                        <RotateCcw size={12} /> Reset Sifat Awal
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    className="textarea"
                    value={draftChar.customPrompt}
                    onChange={(e) => setDraftChar({ ...draftChar, customPrompt: e.target.value })}
                  />
                </div>

                <label className="row" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.noCodingRuleEnabled !== false}
                    onChange={(e) =>
                      applySettings({ noCodingRuleEnabled: e.target.checked }, 'Aturan coding diperbarui')
                    }
                  />
                  Tolak permintaan menulis/debug kode program (sesuai karakter Aira asli)
                </label>

                <div className="card-box">
                  <div className="row-between">
                    <span className="field-label">Model 3D</span>
                    <div className="row">
                      {draftChar.avatarVrmPath && (
                        <button
                          className="btn"
                          onClick={async () => {
                            const updated = { ...draftChar, avatarVrmPath: null };
                            setDraftChar(updated);
                            const saved = await window.airaAPI.upsertCharacter(updated);
                            onCharactersChange(await window.airaAPI.listCharacters(), saved.id);
                            flashSaved('Model direset ke Base Aira');
                          }}
                        >
                          Reset Base Aira
                        </button>
                      )}
                      <label className="btn" style={{ cursor: 'pointer' }}>
                        <Upload size={13} /> {vrmBusy ? 'Menganalisis…' : 'Import .vrm'}
                        <input
                          type="file"
                          accept=".vrm"
                          hidden
                          onChange={(e) => e.target.files?.[0] && void handleImportVrm(e.target.files[0])}
                        />
                      </label>
                    </div>
                  </div>
                  {vrmReport && (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      <strong>{vrmReport.fileName}</strong> (VRM {vrmReport.vrmVersion}) — {vrmReport.triangles.toLocaleString()} tris, {vrmReport.materials} material, tekstur maks {vrmReport.maxTextureSize}px, SpringBone: {vrmReport.springBones}.{' '}
                      <span className="badge ok">{vrmReport.recommendedTier}</span>
                      {vrmReport.warnings.map((w, i) => (
                        <div key={i} style={{ color: 'var(--warning)' }}>⚠ {w}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="row-between">
                  {!draftChar.isBuiltin ? (
                    <button className="btn btn-danger" onClick={async () => {
                      const delName = draftChar.name;
                      await window.airaAPI.deleteCharacter(draftChar.id);
                      const all = await window.airaAPI.listCharacters();
                      onCharactersChange(all, all[0]?.id);
                      setEditCharId(all[0]?.id ?? 'aira-default');
                      flashSaved(`Karakter "${delName}" dihapus`);
                    }}><Trash2 size={13} /> Hapus</button>
                  ) : <span />}
                  <button className="btn btn-primary" onClick={() => void handleSaveCharacter()}>Simpan Karakter</button>
                </div>
              </>
            )}

            {tab === 'voice' && (
              <>
                <label className="row" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={settings.tts.enabled}
                    onChange={(e) =>
                      applySettings({ tts: { ...settings.tts, enabled: e.target.checked } }, e.target.checked ? 'Suara (TTS) aktif' : 'Suara (TTS) dimatikan')
                    }
                  />
                  Aktifkan Suara (TTS)
                </label>

                <div className="field-group">
                  <label className="field-label">Layanan Suara</label>
                  <select
                    className="select"
                    value={settings.tts.provider}
                    onChange={(e) =>
                      applySettings(
                        { tts: { ...settings.tts, provider: e.target.value as TTSProviderId } },
                        'Layanan suara diperbarui'
                      )
                    }
                  >
                    <option value="gemini">Google Gemini (Standar)</option>
                    <option value="elevenlabs">ElevenLabs</option>
                    <option value="fish">Fish Audio</option>
                    <option value="native">Suara Bawaan Perangkat (Offline)</option>
                  </select>
                </div>

                {settings.tts.provider === 'gemini' && (
                  <div className="card-box">
                    <div className="row-between">
                      <span className="field-label">Pengaturan Gemini</span>
                      <span className={`badge ${vault.gemini.length > 0 ? 'ok' : 'warn'}`}>
                        {vault.gemini.length} Kunci Aktif
                      </span>
                    </div>
                    <div className="field-group">
                      <label className="field-label">Pilihan Suara</label>
                      <select
                        className="select"
                        value={settings.tts.voiceId || 'Leda'}
                        onChange={(e) =>
                          applySettings(
                            { tts: { ...settings.tts, voiceId: e.target.value } },
                            `Suara: ${e.target.value}`
                          )
                        }
                      >
                        {GEMINI_FEMALE_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>{v.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field-group">
                      <label className="field-label">Kualitas Suara</label>
                      <select
                        className="select"
                        value={settings.tts.model}
                        onChange={(e) =>
                          applySettings(
                            { tts: { ...settings.tts, model: e.target.value } },
                            'Kualitas suara diperbarui'
                          )
                        }
                      >
                        {GEMINI_TTS_MODELS.map((m) => (
                          <option key={m.id} value={m.id}>{m.label}</option>
                        ))}
                      </select>
                    </div>
                    <label className="row" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(settings.tts.useStylePrompt)}
                        onChange={(e) =>
                          applySettings(
                            { tts: { ...settings.tts, useStylePrompt: e.target.checked } },
                            'Style Suara Gemini 3.8 diperbarui'
                          )
                        }
                      />
                      Gunakan Style Suara &amp; Ekspresi Gemini 3.8 (dikirim terpisah via metadata, tidak ikut dibacakan)
                    </label>
                    {settings.tts.useStylePrompt && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div className="row-between">
                          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            Gaya suara singkat untuk Gemini 3.8 (bukan kalimat panjang)
                          </span>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '3px 9px', fontSize: 11 }}
                            onClick={() =>
                              applySettings(
                                {
                                  tts: {
                                    ...settings.tts,
                                    styleInstruction:
                                      'Very cute high-pitched young anime girl, cheerful bouncy teenage VTuber voice, sweet airy playful tsundere, lively rising inflection, quick natural Indonesian speech, strictly youthful never deep or mature',
                                  },
                                },
                                'Style suara direset ke anime imut Gemini 3.8'
                              )
                            }
                          >
                            Reset Style Imut
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          className="textarea"
                          value={settings.tts.styleInstruction}
                          onChange={(e) =>
                            applySettings(
                              { tts: { ...settings.tts, styleInstruction: e.target.value } },
                              'Instruksi suara diperbarui'
                            )
                          }
                        />
                      </div>
                    )}
                    <KeyPoolManager
                      providerName="gemini"
                      label="Gemini (Dipakai LLM + TTS)"
                      vault={vault}
                      onChange={setVault}
                    />
                  </div>
                )}

                {settings.tts.provider === 'elevenlabs' && (
                  <>
                    <KeyPoolManager
                      providerName="elevenlabs"
                      label="ElevenLabs"
                      vault={vault}
                      onChange={setVault}
                    />
                    <div className="field-group">
                      <label className="field-label">Voice ID ElevenLabs</label>
                      <input
                        className="input"
                        value={settings.tts.voiceId}
                        onChange={(e) =>
                          applySettings(
                            { tts: { ...settings.tts, voiceId: e.target.value } },
                            `Suara: ${e.target.value}`
                          )
                        }
                      />
                    </div>
                  </>
                )}

                {settings.tts.provider === 'fish' && (
                  <>
                    <KeyPoolManager
                      providerName="fish"
                      label="Fish Audio"
                      vault={vault}
                      onChange={setVault}
                    />
                    <div className="field-group">
                      <label className="field-label">Reference ID Fish Audio</label>
                      <input
                        className="input"
                        value={settings.tts.voiceId}
                        onChange={(e) =>
                          applySettings(
                            { tts: { ...settings.tts, voiceId: e.target.value } },
                            `Suara: ${e.target.value}`
                          )
                        }
                      />
                    </div>
                  </>
                )}

                <div className="row">
                  <button className="btn btn-primary" onClick={() => void handleTestTts()} disabled={ttsTesting || !settings.tts.enabled}>
                    <Volume2 size={14} /> {ttsTesting ? 'Memuat suara…' : 'Tes Suara Aira'}
                  </button>
                  {ttsTestMsg && <span className={`badge ${ttsTestMsg.ok ? 'ok' : 'err'}`}>{ttsTestMsg.msg}</span>}
                </div>

                <div className="card-box">
                  <span className="field-label">Mikrofon</span>

                  <div className="field-group">
                    <label className="field-label">Mode Bicara</label>
                    <select
                      className="select"
                      value={settings.stt.micMode}
                      onChange={(e) =>
                        applySettings(
                          { stt: { ...settings.stt, micMode: e.target.value as MicInputMode } },
                          'Mode mikrofon diperbarui'
                        )
                      }
                    >
                      <option value="vad">Otomatis (Selalu Dengar)</option>
                      <option value="toggle">Klik untuk Rekam</option>
                      <option value="ptt">Tahan untuk Bicara</option>
                    </select>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {settings.stt.micMode === 'vad' &&
                        'Klik 1x untuk menyalakan. Mikrofon otomatis mendeteksi kapan kamu bicara dan diam sejenak saat karakter menjawab.'}
                      {settings.stt.micMode === 'toggle' &&
                        'Klik 1x untuk mulai merekam, klik lagi saat selesai. Cocok untuk ruangan ramai.'}
                      {settings.stt.micMode === 'ptt' &&
                        'Di desktop: klik 2x lalu tahan klik kedua sampai selesai bicara. Di layar sentuh: sentuh & tahan.'}
                    </div>
                  </div>

                  <div className="field-group">
                    <label className="field-label">Pengenalan Suara</label>
                    <select
                      className="select"
                      value={settings.stt.provider}
                      onChange={(e) =>
                        applySettings(
                          { stt: { ...settings.stt, provider: e.target.value as STTProviderId } },
                          'Pengenalan suara diperbarui'
                        )
                      }
                    >
                      <option value="auto">Otomatis</option>
                      <option value="chrome-sidecar">Google Chrome (Gratis, Langsung)</option>
                      <option value="gemini">Google Gemini Audio</option>
                      <option value="groq">Groq Whisper (Cepat)</option>
                      <option value="openai">OpenAI Whisper (whisper-1)</option>
                    </select>
                  </div>

                  {settings.stt.provider === 'groq' && (
                    <KeyPoolManager
                      providerName="groq"
                      label="Groq (Whisper STT)"
                      vault={vault}
                      onChange={setVault}
                    />
                  )}

                  {settings.stt.provider === 'openai' && (
                    <KeyPoolManager
                      providerName="openai"
                      label="OpenAI (Whisper STT)"
                      vault={vault}
                      onChange={setVault}
                    />
                  )}

                  <label className="row" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={settings.stt.autoSend}
                      onChange={(e) =>
                        applySettings(
                          { stt: { ...settings.stt, autoSend: e.target.checked } },
                          'Auto-kirim suara diperbarui'
                        )
                      }
                    />
                    Langsung kirim hasil suara ke Aira (matikan jika hanya ingin dikte ke kotak ketik)
                  </label>
                </div>

                <div className="card-box">
                  <div className="row-between">
                    <label className="row" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={settings.tts.enableAudioCache !== false}
                        onChange={(e) =>
                          applySettings(
                            { tts: { ...settings.tts, enableAudioCache: e.target.checked } },
                            'Cache audio TTS diperbarui'
                          )
                        }
                      />
                      Cache Audio TTS Lokal (&lt; 5 ms untuk frasa berulang, hemat kuota)
                    </label>
                    <button
                      className="btn"
                      style={{ padding: '4px 10px', fontSize: 11.5 }}
                      onClick={() => {
                        void window.airaAPI.clearTtsCache().then(() => flashSaved('Cache TTS dibersihkan!'));
                      }}
                    >
                      Bersihkan Cache
                    </button>
                  </div>
                  <label className="row" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={settings.proactiveEnabled}
                      onChange={(e) =>
                        applySettings({ proactiveEnabled: e.target.checked }, 'Pengaturan proaktif tersimpan')
                      }
                    />
                    Aira inisiatif menyapa duluan saat lama diam (Proactive Idle)
                  </label>
                </div>
              </>
            )}

            {tab === 'memory' && (
              <>
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <label className="row" style={{ fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={settings.autoRemember}
                      onChange={(e) =>
                        applySettings({ autoRemember: e.target.checked }, 'Auto-Remember diperbarui')
                      }
                    />
                    Auto-Remember (ekstrak memori tiap 10 pesan)
                  </label>
                  <div className="row">
                    <button className="btn" onClick={() => void handleExportBackup()}><Download size={13} /> Export</button>
                  </div>
                </div>

                <label className="row" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.memoryPaused)}
                    onChange={(e) =>
                      applySettings({ memoryPaused: e.target.checked }, e.target.checked ? 'Simpan memori dijeda' : 'Simpan memori aktif')
                    }
                  />
                  Jeda Simpan Memori sementara (obrolan tetap jalan tanpa dicatat ke LTM)
                </label>

                <div className="field-group">
                  <label className="field-label">Pencarian Memori (RAG)</label>
                  <select
                    className="select"
                    value={settings.embeddingProvider === 'local' ? 'local' : 'auto'}
                    onChange={(e) =>
                      applySettings(
                        { embeddingProvider: e.target.value as 'auto' | 'local' },
                        e.target.value === 'local'
                          ? 'Mode memori: Lokal saja (100% offline)'
                          : 'Mode memori: Otomatis (Hybrid pintar)'
                      )
                    }
                  >
                    <option value="auto">Otomatis — Hybrid Pintar (Disarankan)</option>
                    <option value="local">Lokal Saja (100% Offline)</option>
                  </select>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Otomatis memakai Gemini / OpenAI / Ollama jika tersedia, dan langsung beralih ke lokal saat offline.
                  </span>
                </div>

                <div className="card-box privacy-info-card">
                  <span className="field-label">Bagaimana Data &amp; Memori Aira Disimpan?</span>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                    • <strong>100% Lokal di PC Kamu:</strong> Seluruh riwayat obrolan, memori, profil karakter, dan level hubungan disimpan di database SQLite lokal perangkatmu — bukan di server pihak ketiga.<br />
                    • <strong>API Key Terenkripsi:</strong> Kunci BYOK diamankan lewat penyimpanan terenkripsi OS dan hanya dikirim ke provider AI yang kamu pilih sendiri.<br />
                    • <strong>Tanpa Tracking / Pelatihan:</strong> Open-Aira tidak punya server penampung, tidak melacak iklan, dan tidak menjual atau melatih model dari chat kamu.
                  </div>
                </div>

                <div className="card-box" style={{ borderColor: 'var(--danger)' }}>
                  <span className="field-label" style={{ color: 'var(--danger)' }}>Hapus Data</span>
                  {!confirmWipe ? (
                    <div className="row" style={{ gap: 8 }}>
                      <button className="btn btn-danger" onClick={() => { onClose(); onClearAllSessions(); }}>
                        <Trash2 size={13} /> Hapus Riwayat Chat…
                      </button>
                      <button className="btn btn-danger" onClick={() => setConfirmWipe(true)}>
                        <Trash2 size={13} /> Reset Semua Data
                      </button>
                    </div>
                  ) : (
                    <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--danger)' }}>
                        Hapus permanen semua chat, memori, karakter custom &amp; cache?
                      </span>
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn btn-danger" onClick={() => void handleWipeAll()}>
                          Ya, Hapus Permanen
                        </button>
                        <button className="btn" onClick={() => setConfirmWipe(false)}>
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="card-box">
                  <span className="field-label">Tambah Memori Manual</span>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <select className="select" style={{ width: 110 }} value={newMemKind} onChange={(e) => setNewMemKind(e.target.value as MemoryKind)}>
                      <option value="fact">Fakta</option>
                      <option value="episode">Momen</option>
                    </select>
                    <select className="select" style={{ width: 160 }} value={newMemSource} onChange={(e) => setNewMemSource(e.target.value as MemorySource)}>
                      <option value="manual_user">Manual User</option>
                      <option value="user_fact">Fakta User</option>
                      <option value="joke_or_roleplay">Candaan/Roleplay</option>
                    </select>
                  </div>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <input
                      className="input"
                      value={newMemText}
                      onChange={(e) => setNewMemText(e.target.value)}
                      placeholder="Contoh: Aku suka kopi susu dan musik lo-fi..."
                    />
                    <button className="btn btn-primary" onClick={() => void handleAddMemory()}>Tambah</button>
                  </div>
                </div>

                <input
                  className="input"
                  value={memQuery}
                  onChange={(e) => setMemQuery(e.target.value)}
                  placeholder="Cari kenangan…"
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {memories.length === 0 ? (
                    <div className="empty-hint">Belum ada memori tersimpan untuk karakter ini.</div>
                  ) : (
                    memories.map((m) => (
                      <div key={m.id} className="card-box" style={{ gap: 6 }}>
                        <div className="row-between">
                          <div className="row">
                            <span className="badge">{m.kind === 'fact' ? 'Fakta' : 'Momen'}</span>
                            <span className="badge">{m.source}</span>
                            {m.score !== undefined && <span className="badge ok">{m.score.toFixed(2)}</span>}
                          </div>
                          <button
                            className="mini-icon-btn danger"
                            onClick={async () => {
                              await window.airaAPI.deleteMemory(m.id);
                              setMemories(await window.airaAPI.listMemories(activeCharacterId, memQuery));
                              flashSaved('Memori dihapus');
                            }}
                            title="Hapus memori ini"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <div style={{ fontSize: 13 }}>{m.content}</div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {tab === 'display' && (
              <>
                <div className="row">
                  <div className="field-group" style={{ flex: 1 }}>
                    <label className="field-label">Tema</label>
                    <select
                      className="select"
                      value={settings.theme}
                      onChange={(e) =>
                        applySettings({ theme: e.target.value as AppSettings['theme'] }, 'Tema diperbarui')
                      }
                    >
                      <option value="lavender-light">Aira Kawaii Lavender Glossy</option>
                      <option value="warm-stationery">Warm Cozy Stationery (Ala NariYume)</option>
                      <option value="lavender-night">Lavender Night (Dark)</option>
                      <option value="system">Ikuti Sistem</option>
                    </select>
                  </div>
                  <div className="field-group" style={{ flex: 1 }}>
                    <label className="field-label">Indikator Mengetik</label>
                    <select
                      className="select"
                      value={settings.typingStyle ?? 'pen'}
                      onChange={(e) =>
                        applySettings({ typingStyle: e.target.value as AppSettings['typingStyle'] }, 'Gaya indikator mengetik diperbarui')
                      }
                    >
                      <option value="pen">Garis Pena ✒️</option>
                      <option value="dots">Titik Klasik •••</option>
                      <option value="ink">Tetes Tinta 💧</option>
                      <option value="heart">Titik Hati 💗</option>
                    </select>
                  </div>
                </div>

                <div className="row">
                  <div className="field-group" style={{ flex: 1 }}>
                    <label className="field-label">Latar Belakang</label>
                    <select
                      className="select"
                      value={settings.backgroundMode}
                      onChange={(e) =>
                        applySettings({ backgroundMode: e.target.value as AppSettings['backgroundMode'] }, 'Latar belakang diperbarui')
                      }
                    >
                      <option value="wallpaper">Wallpaper Default Aira</option>
                      <option value="lavender">Gradasi Lavender</option>
                      <option value="solid">Solid Polos</option>
                    </select>
                  </div>
                </div>

                <div className="row">
                  <div className="field-group" style={{ flex: 1 }}>
                    <label className="field-label">Batas FPS</label>
                    <select
                      className="select"
                      value={settings.fpsCap}
                      onChange={(e) =>
                        applySettings({ fpsCap: Number(e.target.value) as 30 | 60 }, 'Batas FPS diperbarui')
                      }
                    >
                      <option value={60}>60 FPS (Mulus)</option>
                      <option value={30}>30 FPS (Hemat Daya)</option>
                    </select>
                  </div>
                  <div className="field-group" style={{ flex: 1 }}>
                    <label className="field-label">Kualitas Grafis</label>
                    <select
                      className="select"
                      value={settings.qualityTier}
                      onChange={(e) =>
                        applySettings({ qualityTier: e.target.value as AppSettings['qualityTier'] }, 'Kualitas render diperbarui')
                      }
                    >
                      <option value="low">Low (Laptop Ringan)</option>
                      <option value="balanced">Balanced</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>

                <label className="row" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={settings.cursorLookAt}
                    onChange={(e) =>
                      applySettings({ cursorLookAt: e.target.checked }, 'Cursor Look-At diperbarui')
                    }
                  />
                  Kepala mengikuti kursor (Cursor Look-At)
                </label>
                <label className="row" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={settings.autoBlink}
                    onChange={(e) =>
                      applySettings({ autoBlink: e.target.checked }, 'Auto-Blink diperbarui')
                    }
                  />
                  Kedipan mata otomatis (Auto-Blink)
                </label>
                <label className="row" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={settings.petWanderEnabled}
                    onChange={(e) =>
                      applySettings({ petWanderEnabled: e.target.checked }, 'Jalan santai otomatis diperbarui')
                    }
                  />
                  Jalan santai otomatis saat idle di Mode Desktop
                </label>

                <div className="card-box">
                  <div className="row-between">
                    <span className="field-label">Ulangi Panduan Awal</span>
                    <button
                      className="btn"
                      onClick={async () => {
                        const updated = await window.airaAPI.resetOnboarding();
                        onSettingsChange(updated);
                        onClose();
                      }}
                    >
                      <RotateCcw size={13} /> Ulangi Onboarding
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
