import React from 'react';
import {
  EyeOff,
  MessageSquare,
  Minus,
  Monitor,
  PanelLeft,
  Pin,
  Square,
  X,
} from 'lucide-react';
import type { CharacterProfile, ExpressionName } from '../../shared/types';

const MOOD_LABELS: Record<ExpressionName, string> = {
  neutral: 'Santai',
  happy: 'Senang',
  angry: 'Kesal',
  sad: 'Sedih',
  relaxed: 'Rileks',
  surprised: 'Kaget',
};

interface Props {
  character: CharacterProfile | null;
  mood: ExpressionName;
  sidebarOpen: boolean;
  chatOpen: boolean;
  screenVisionOn: boolean;
  incognito: boolean;
  onToggleSidebar: () => void;
  onOpenCharacters: () => void;
  onToggleScreenVision: () => void;
  onToggleIncognito: () => void;
  onEnterDesktopOverlay: () => void;
  onToggleChat: () => void;
}

export const StudioTitlebar: React.FC<Props> = ({
  character,
  mood,
  sidebarOpen,
  chatOpen,
  screenVisionOn,
  incognito,
  onToggleSidebar,
  onOpenCharacters,
  onToggleScreenVision,
  onToggleIncognito,
  onEnterDesktopOverlay,
  onToggleChat,
}) => {
  return (
    <header className="studio-titlebar">
      <div className="tb-group">
        <button
          className={`tb-icon-btn ${sidebarOpen ? 'active' : ''}`}
          onClick={onToggleSidebar}
          title="Tampilkan / Sembunyikan Daftar Obrolan"
        >
          <PanelLeft size={16} />
        </button>
        <div className="tb-brand">
          <span>Open-Aira</span>
        </div>
        <button className="char-chip" onClick={onOpenCharacters} title="Ganti / Atur Karakter">
          <span className="status-dot" />
          <span>{character?.name ?? 'Aira'}</span>
          <span className="char-mood">· {MOOD_LABELS[mood] ?? 'Santai'}</span>
        </button>
      </div>

      <div className="tb-group">
        <button
          className={`tb-btn ${incognito ? 'active' : ''}`}
          onClick={onToggleIncognito}
          title="Obrolan Incognito baru (tidak disimpan ke riwayat atau memori)"
        >
          <EyeOff size={13} />
          <span>{incognito ? 'Incognito ON' : 'Incognito'}</span>
        </button>
        <button
          className={`tb-btn ${screenVisionOn ? 'success-active' : ''}`}
          onClick={onToggleScreenVision}
          title="Lihat Layar: Aira bisa melihat layarmu saat kamu chat (tidak disimpan ke disk)"
        >
          <Monitor size={14} />
          <span>{screenVisionOn ? 'Aira melihat' : 'Lihat Layar'}</span>
        </button>
        <button
          className="tb-btn"
          onClick={onEnterDesktopOverlay}
          title="Pindah ke Mode Desktop Pet Transparan (angkat ke atas jendela untuk duduk!)"
        >
          <Pin size={14} />
          <span>Mode Desktop</span>
        </button>
        <button
          className={`tb-btn ${chatOpen ? 'active' : ''}`}
          onClick={onToggleChat}
          title="Tampilkan / Sembunyikan Panel Chat"
        >
          <MessageSquare size={14} />
          <span>Chat</span>
        </button>

        <div className="tb-divider" />

        <button className="tb-icon-btn" onClick={() => void window.airaAPI.minimize()} title="Perkecil">
          <Minus size={14} />
        </button>
        <button className="tb-icon-btn" onClick={() => void window.airaAPI.toggleMaximize()} title="Perbesar">
          <Square size={12} />
        </button>
        <button className="tb-icon-btn close" onClick={() => void window.airaAPI.close()} title="Tutup">
          <X size={14} />
        </button>
      </div>
    </header>
  );
};
