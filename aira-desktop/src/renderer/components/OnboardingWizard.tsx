import React, { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, Sparkles, Volume2 } from 'lucide-react';
import type {
  AppSettings,
  LLMProviderId,
  TTSProviderId,
  VaultKeyName,
  VaultStatus,
} from '../../shared/types';
import { KeyPoolManager } from './KeyPoolManager';

interface Props {
  settings: AppSettings;
  onComplete: (next: AppSettings) => void;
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

const QUICK_PROVIDERS: Array<{
  id: LLMProviderId;
  title: string;
  desc: string;
  model: string;
  baseUrl: string;
  keyName?: VaultKeyName;
}> = [
  {
    id: 'gemini',
    title: 'Google Gemini',
    desc: 'Cepat + Multi-Key Round-Robin + TTS',
    model: 'gemini-3.5-flash-lite',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyName: 'gemini',
  },
  {
    id: 'ollama',
    title: 'Ollama (Lokal)',
    desc: '100% gratis & offline',
    model: 'qwen2.5:7b',
    baseUrl: 'http://127.0.0.1:11434/v1',
  },
  {
    id: 'groq',
    title: 'Groq',
    desc: 'Super cepat + Free Tier',
    model: 'llama-3.3-70b-versatile',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyName: 'groq',
  },
  {
    id: 'openrouter',
    title: 'OpenRouter',
    desc: 'Banyak model dalam 1 key',
    model: 'openrouter/free',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyName: 'openrouter',
  },
];

const GEMINI_FEMALE_VOICES = [
  { id: 'Leda', label: 'Leda — Cewek Imut / Muda (Default Aira)' },
  { id: 'Laomedeia', label: 'Laomedeia — Cewek Anime High-Pitch / Cerah' },
  { id: 'Zephyr', label: 'Zephyr — Cewek Ceria / Genki' },
  { id: 'Kore', label: 'Kore — Cewek Jernih (JP / EN / ID)' },
  { id: 'Aoede', label: 'Aoede — Cewek Lembut / Hangat' },
];

const GEMINI_TTS_MODELS = [
  { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash Lite TTS (Tercepat)' },
  { id: 'gemini-3.8-flash-tts', label: 'Gemini 3.8 Flash TTS (Kualitas Tinggi)' },
  { id: 'gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash Preview TTS (Stabil)' },
];

export const OnboardingWizard: React.FC<Props> = ({ settings, onComplete }) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [consent, setConsent] = useState(false);
  const [vault, setVault] = useState<VaultStatus>(EMPTY_VAULT);

  // LLM state
  const [provider, setProvider] = useState<LLMProviderId>(settings.llm.provider);
  const [model, setModel] = useState(settings.llm.model);
  const [baseUrl, setBaseUrl] = useState(settings.llm.baseUrl);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testing, setTesting] = useState(false);

  // TTS state
  const [ttsProvider, setTtsProvider] = useState<TTSProviderId>(settings.tts.provider);
  const [ttsModel, setTtsModel] = useState(settings.tts.model || 'gemini-3.8-flash-lite-tts');
  const [ttsVoice, setTtsVoice] = useState(settings.tts.voiceId || 'Leda');
  const [ttsEnabled, setTtsEnabled] = useState(settings.tts.enabled);
  const [ttsTestResult, setTtsTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [ttsTesting, setTtsTesting] = useState(false);

  useEffect(() => {
    void window.airaAPI.getVaultStatus().then(setVault);
  }, []);

  const selected = QUICK_PROVIDERS.find((p) => p.id === provider) ?? QUICK_PROVIDERS[0];

  const handleSelectLlm = (p: (typeof QUICK_PROVIDERS)[number]) => {
    setProvider(p.id);
    setModel(p.model);
    setBaseUrl(p.baseUrl);
    setTestResult(null);
    if (p.id === 'gemini') setTtsProvider('gemini');
  };

  const handleTestLlm = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await window.airaAPI.testLlmConnection({ provider, model, baseUrl });
    setTesting(false);
    setTestResult(
      res.ok
        ? { ok: true, msg: `Terhubung! (${res.latencyMs ?? 0} ms)` }
        : { ok: false, msg: res.error || 'Gagal terhubung.' }
    );
  };

  const handleTestTts = async () => {
    setTtsTesting(true);
    setTtsTestResult(null);
    const res = await window.airaAPI.testTtsVoice({
      provider: ttsProvider,
      model: ttsModel,
      voiceId: ttsVoice,
      useStylePrompt: false,
      enabled: true,
    });
    setTtsTesting(false);
    setTtsTestResult(
      res.ok
        ? { ok: true, msg: 'Memutar suara tes Aira!' }
        : { ok: false, msg: res.error || 'Gagal menguji suara.' }
    );
  };

  const handleFinish = async () => {
    const updated = await window.airaAPI.updateSettings({
      privacyConsentAccepted: true,
      onboardingCompleted: true,
      llm: {
        provider,
        model,
        baseUrl,
        temperature: settings.llm.temperature,
      },
      tts: {
        ...settings.tts,
        provider: ttsProvider,
        model: ttsModel,
        voiceId: ttsVoice,
        useStylePrompt: false,
        enabled: ttsEnabled,
      },
    });
    onComplete(updated);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card onboarding" style={{ width: 'min(620px, 100%)' }}>
        <div className="row-between">
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>Setup Open-Aira</h2>
          <span className="badge">Langkah {step} / 4</span>
        </div>

        {step === 1 && (
          <>
            <div className="card-box">
              <div className="row" style={{ fontWeight: 700 }}>
                <ShieldCheck size={18} /> Transparansi AI &amp; Privasi Lokal
              </div>
              <p style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
                • Aira adalah <strong>karakter AI</strong> (bukan manusia).<br />
                • Seluruh chat, karakter, dan memori disimpan <strong>lokal</strong> di perangkatmu (<code>aira.db</code>).<br />
                • API key disimpan terenkripsi oleh OS (<code>safeStorage</code>) dan mendukung <strong>unlimited multi-key round-robin</strong> agar bebas kena limit kuota.
              </p>
            </div>
            <label className="row" style={{ fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              Saya mengerti dan menyetujui untuk melanjutkan.
            </label>
            <div className="row-between">
              <span />
              <button className="btn btn-primary" disabled={!consent} onClick={() => setStep(2)}>
                Lanjutkan →
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="field-label">1. Pilih Otak AI (LLM)</div>
            <div className="preset-grid">
              {QUICK_PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  className={`preset-card ${provider === p.id ? 'selected' : ''}`}
                  onClick={() => handleSelectLlm(p)}
                >
                  <strong>{p.title}</strong>
                  <span>{p.desc}</span>
                </button>
              ))}
            </div>

            {selected.keyName && (
              <KeyPoolManager
                providerName={selected.keyName}
                label={selected.title}
                vault={vault}
                onChange={setVault}
              />
            )}

            <div className="field-group">
              <label className="field-label">Model LLM</label>
              <input className="input" value={model} onChange={(e) => setModel(e.target.value)} />
            </div>

            {testResult && (
              <div className={`badge ${testResult.ok ? 'ok' : 'err'}`}>{testResult.msg}</div>
            )}

            <div className="row-between">
              <button className="btn" onClick={() => setStep(1)}>← Kembali</button>
              <div className="row">
                <button className="btn" onClick={() => void handleTestLlm()} disabled={testing}>
                  {testing ? 'Menguji…' : 'Test Koneksi LLM'}
                </button>
                <button className="btn btn-primary" onClick={() => setStep(3)}>
                  Pilih Suara (TTS) →
                </button>
              </div>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="row-between">
              <span className="field-label">2. Pilih Suara Cewek Aira (TTS)</span>
              <label className="row" style={{ fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={ttsEnabled} onChange={(e) => setTtsEnabled(e.target.checked)} />
                Aktifkan Suara
              </label>
            </div>

            <div className="preset-grid">
              <button
                className={`preset-card ${ttsProvider === 'gemini' ? 'selected' : ''}`}
                onClick={() => {
                  setTtsProvider('gemini');
                  setTtsModel('gemini-3.8-flash-lite-tts');
                  setTtsVoice('Leda');
                  setTtsTestResult(null);
                }}
              >
                <strong>Gemini TTS (Rekomendasi)</strong>
                <span>Otomatis pakai pool API key Gemini kamu!</span>
              </button>
              <button
                className={`preset-card ${ttsProvider === 'elevenlabs' ? 'selected' : ''}`}
                onClick={() => {
                  setTtsProvider('elevenlabs');
                  setTtsVoice('21m00Tcm4TlvDq8ikWAM');
                  setTtsTestResult(null);
                }}
              >
                <strong>ElevenLabs</strong>
                <span>Multi-key round-robin</span>
              </button>
              <button
                className={`preset-card ${ttsProvider === 'fish' ? 'selected' : ''}`}
                onClick={() => {
                  setTtsProvider('fish');
                  setTtsVoice('');
                  setTtsTestResult(null);
                }}
              >
                <strong>Fish Audio</strong>
                <span>Suara anime ekspresif</span>
              </button>
              <button
                className={`preset-card ${ttsProvider === 'native' ? 'selected' : ''}`}
                onClick={() => {
                  setTtsProvider('native');
                  setTtsTestResult(null);
                }}
              >
                <strong>OS Native TTS</strong>
                <span>Gratis, offline, 0 setup</span>
              </button>
            </div>

            {ttsProvider === 'gemini' && (
              <div className="card-box">
                <div className="row-between">
                  <span className="field-label">Suara Cewek Gemini (Murni Dialog — Tanpa Baca Prompt)</span>
                  <span className={`badge ${vault.gemini.length > 0 ? 'ok' : 'warn'}`}>
                    {vault.gemini.length} Key Gemini Siap
                  </span>
                </div>
                <select className="select" value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)}>
                  {GEMINI_FEMALE_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>{v.label}</option>
                  ))}
                </select>
                <select className="select" value={ttsModel} onChange={(e) => setTtsModel(e.target.value)}>
                  {GEMINI_TTS_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
                {vault.gemini.length === 0 && (
                  <KeyPoolManager
                    providerName="gemini"
                    label="Gemini"
                    vault={vault}
                    onChange={setVault}
                  />
                )}
              </div>
            )}

            {ttsProvider === 'elevenlabs' && (
              <>
                <KeyPoolManager
                  providerName="elevenlabs"
                  label="ElevenLabs"
                  vault={vault}
                  onChange={setVault}
                />
                <div className="field-group">
                  <label className="field-label">ElevenLabs Voice ID</label>
                  <input className="input" value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)} />
                </div>
              </>
            )}

            {ttsProvider === 'fish' && (
              <>
                <KeyPoolManager
                  providerName="fish"
                  label="Fish Audio"
                  vault={vault}
                  onChange={setVault}
                />
                <div className="field-group">
                  <label className="field-label">Fish Reference ID</label>
                  <input className="input" value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)} />
                </div>
              </>
            )}

            {ttsTestResult && (
              <div className={`badge ${ttsTestResult.ok ? 'ok' : 'err'}`}>{ttsTestResult.msg}</div>
            )}

            <div className="row-between">
              <button className="btn" onClick={() => setStep(2)}>← Kembali</button>
              <div className="row">
                <button className="btn" onClick={() => void handleTestTts()} disabled={ttsTesting || !ttsEnabled}>
                  <Volume2 size={14} /> {ttsTesting ? 'Memuat…' : 'Tes Suara Aira'}
                </button>
                <button className="btn btn-primary" onClick={() => setStep(4)}>
                  Lanjutkan →
                </button>
              </div>
            </div>
          </>
        )}

        {step === 4 && (
          <>
            <div className="card-box" style={{ alignItems: 'center', textAlign: 'center', padding: 20 }}>
              <CheckCircle2 size={36} color="var(--success)" />
              <h3 style={{ fontSize: 16 }}>Aira Siap Menemani!</h3>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                LLM: <strong>{provider}</strong> ({model})<br />
                Suara: <strong>{ttsProvider}</strong> {ttsProvider === 'gemini' ? `— Voice ${ttsVoice}` : ''}<br />
                Tips: <strong>Klik kiri-tahan</strong> untuk angkat/geser Aira, <strong>klik kanan-tahan</strong> pada Aira untuk memutar badannya!
              </p>
            </div>
            <div className="row-between">
              <button className="btn" onClick={() => setStep(3)}>← Kembali</button>
              <button className="btn btn-primary" onClick={() => void handleFinish()}>
                <Sparkles size={15} /> Mulai Ngobrol
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
