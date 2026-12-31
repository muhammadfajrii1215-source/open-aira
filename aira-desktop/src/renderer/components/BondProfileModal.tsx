import React, { useEffect, useState } from 'react';
import { Flower2, Heart, Settings, X } from 'lucide-react';
import type { CharacterProfile, MemoryItem } from '../../shared/types';
import { computeRelationshipInfo } from '../../shared/relationship';
import {
  DAILY_MISSIONS,
  claimDailyMission,
  loadDailyMissions,
  type DailyMissionId,
  type DailyMissionState,
} from '../../shared/dailyMissions';
import { IconAiraLogo } from './CuteIcons';

const FLOWERS = ['🌸', '🌷', '🌺', '🌻', '🌹', '💐', '🌼', '🪷'];

interface Props {
  open: boolean;
  initialTab: 'profile' | 'flowers';
  character: CharacterProfile | null;
  avatarUrl: string | null;
  totalMessages: number;
  onClose: () => void;
  onOpenSettings: () => void;
  onClaimMissionXp?: (xpReward: number, missionTitle: string) => void;
}

export const BondProfileModal: React.FC<Props> = ({
  open,
  initialTab,
  character,
  avatarUrl,
  totalMessages,
  onClose,
  onOpenSettings,
  onClaimMissionXp,
}) => {
  const [tab, setTab] = useState<'profile' | 'flowers'>(initialTab);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [missions, setMissions] = useState<DailyMissionState | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open || !character) return;
    void window.airaAPI.listMemories(character.id).then(setMemories);
    setMissions(loadDailyMissions(character.id));
  }, [open, character]);

  if (!open || !character) return null;

  const handleClaim = (missionId: DailyMissionId, title: string) => {
    const res = claimDailyMission(character.id, missionId);
    setMissions(res.state);
    if (res.xpAwarded > 0) {
      onClaimMissionXp?.(res.xpAwarded, title);
    }
  };

  const rel = computeRelationshipInfo(character.bondXp ?? 0, character.streakDays ?? 0);
  const bloomCount = Math.floor(rel.streakDays / 5);
  const bloomProgress = rel.streakDays % 5;

  return (
    <div className="modal-backdrop" onClick={onClose} data-overlay-ui="true">
      <div className="modal-card bond-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="row" style={{ gap: 8 }}>
            <h2>{tab === 'profile' ? `Hubungan dengan ${character.name}` : `Album Bunga ${character.name}`}</h2>
          </div>
          <button className="tb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="wardrobe-tabs">
          <button
            type="button"
            className={`wardrobe-tab ${tab === 'profile' ? 'active' : ''}`}
            onClick={() => setTab('profile')}
          >
            <Heart size={14} /> Profil &amp; Hubungan
          </button>
          <button
            type="button"
            className={`wardrobe-tab ${tab === 'flowers' ? 'active' : ''}`}
            onClick={() => setTab('flowers')}
          >
            <Flower2 size={14} /> Album Bunga
          </button>
        </div>

        <div className="settings-content" style={{ gap: 14 }}>
          {tab === 'profile' ? (
            <>
              <div className="bond-hero-card">
                <div className="roster-avatar" style={{ borderColor: character.accentColor || '#ff8bc2', width: 68, height: 68 }}>
                  {avatarUrl ? <img src={avatarUrl} alt={character.name} /> : <IconAiraLogo size={46} />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 17 }}>{character.name}</strong>
                    <span className="hud-level-tag">Lv.{rel.level}</span>
                    <span className="badge ok">{rel.stageName}</span>
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.45 }}>
                    {rel.stageHintId}
                  </p>
                  <div className="hud-xp-track" style={{ marginTop: 8, height: 8 }}>
                    <div className="hud-xp-fill" style={{ width: `${rel.progressPct}%` }} />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                    {rel.xp} XP {rel.nextLevelXp ? `/ ${rel.nextLevelXp} XP ke level berikutnya` : '(Level Maksimal!)'}
                  </div>
                </div>
              </div>

              <div className="bond-stats-grid">
                <div className="bond-stat-box">
                  <strong>{rel.streakDays}</strong>
                  <span>Hari Beruntun</span>
                </div>
                <div className="bond-stat-box">
                  <strong>{totalMessages}</strong>
                  <span>Pesan Tercatat</span>
                </div>
                <div className="bond-stat-box">
                  <strong>{memories.length}</strong>
                  <span>Memori {character.name}</span>
                </div>
              </div>

              {missions && (
                <div className="card-box">
                  <div className="row-between">
                    <span className="field-label">Misi Harian</span>
                    <span className="badge">
                      {DAILY_MISSIONS.filter((m) => missions.claimed[m.id]).length}/{DAILY_MISSIONS.length} selesai
                    </span>
                  </div>
                  <div className="daily-mission-list">
                    {DAILY_MISSIONS.map((m) => {
                      const prog = missions.progress[m.id] ?? 0;
                      const done = prog >= m.target;
                      const claimed = Boolean(missions.claimed[m.id]);
                      return (
                        <div key={m.id} className={`daily-mission-row ${done ? 'done' : ''}`}>
                          <div className="daily-mission-meta">
                            <strong>{m.title}</strong>
                            <small>{Math.min(prog, m.target)}/{m.target} · +{m.xpReward} XP</small>
                          </div>
                          {claimed ? (
                            <span className="badge ok">Diambil</span>
                          ) : done ? (
                            <button
                              type="button"
                              className="btn primary"
                              style={{ padding: '4px 10px', fontSize: 11.5 }}
                              onClick={() => handleClaim(m.id, m.title)}
                            >
                              Klaim
                            </button>
                          ) : (
                            <span className="badge">{Math.min(prog, m.target)}/{m.target}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="card-box">
                <div className="row-between">
                  <span className="field-label">Kenangan Tentangmu</span>
                  <span className="badge">{memories.length} tersimpan</span>
                </div>
                {memories.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Belum ada kenangan yang disimpan {character.name}. Terus ngobrol supaya dia makin mengenalmu!
                  </div>
                ) : (
                  <div className="bond-memory-list">
                    {memories.slice(0, 6).map((m) => (
                      <div key={m.id} className="bond-memory-item">
                        <span className="badge">{m.kind === 'episode' ? 'Momen' : 'Fakta'}</span>
                        <span>{m.content}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="row-between">
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Suara: <strong>{character.voiceConfig.voiceId || 'Leda'}</strong> · Bahasa: <strong>{character.language.toUpperCase()}</strong>
                </span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                >
                  <Settings size={13} /> Buka Pengaturan Lengkap
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="card-box" style={{ textAlign: 'center', alignItems: 'center' }}>
                <div style={{ fontSize: 40 }}>{FLOWERS[bloomCount % FLOWERS.length]}</div>
                <strong style={{ fontSize: 15 }}>
                  {bloomProgress} / 5 hari hingga bunga berikutnya mekar!
                </strong>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Sapa {character.name} setiap hari untuk merawat streak ({rel.streakDays} hari beruntun).
                </span>
                <div className="flower-dots">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <div key={idx} className={`flower-dot ${idx < bloomProgress ? 'filled' : ''}`}>
                      {idx < bloomProgress ? '🌸' : idx + 1}
                    </div>
                  ))}
                </div>
              </div>

              <div className="card-box">
                <span className="field-label">Koleksi Bunga Mekar ({bloomCount})</span>
                {bloomCount === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Capai streak 5 hari pertamamu untuk memanen bunga pertama di album {character.name}.
                  </div>
                ) : (
                  <div className="flower-album-grid">
                    {Array.from({ length: Math.min(bloomCount, 12) }).map((_, i) => (
                      <div key={i} className="flower-album-item">
                        <span>{FLOWERS[i % FLOWERS.length]}</span>
                        <small>Hari {(i + 1) * 5}</small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
