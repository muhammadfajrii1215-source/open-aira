import React, { useRef, useState } from 'react';
import {
  AppWindow,
  Ghost,
  GripVertical,
  Hand,
  MessageSquare,
} from 'lucide-react';

interface Props {
  ghostMode: boolean;
  chatOpen: boolean;
  onToggleGhost: () => void;
  onToggleChat: () => void;
  onExitOverlay: () => void;
}

export const OverlayPetBar: React.FC<Props> = ({
  ghostMode,
  chatOpen,
  onToggleGhost,
  onToggleChat,
  onExitOverlay,
}) => {
  const [pos, setPos] = useState({ x: 24, y: 24 });
  const drag = useRef({ active: false, ox: 0, oy: 0 });

  const startDrag = (e: React.MouseEvent) => {
    drag.current = { active: true, ox: e.clientX - pos.x, oy: e.clientY - pos.y };
    const onMove = (ev: MouseEvent) => {
      if (!drag.current.active) return;
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 260, ev.clientX - drag.current.ox)),
        y: Math.max(8, Math.min(window.innerHeight - 52, ev.clientY - drag.current.oy)),
      });
    };
    const onUp = () => {
      drag.current.active = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      className="overlay-pet-bar"
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      data-overlay-ui="true"
    >
      <div className="overlay-drag-handle" onMouseDown={startDrag} title="Geser bar">
        <GripVertical size={14} />
      </div>
      <button
        className={`stage-pill-btn ${ghostMode ? 'active' : ''}`}
        onClick={onToggleGhost}
        title={ghostMode ? 'Ghost Hover-Fade Aktif: klik selalu tembus ke belakang' : 'Mode Interaktif: klik-tahan Aira untuk angkat / taruh di atas jendela'}
      >
        {ghostMode ? <Ghost size={13} /> : <Hand size={13} />}
        <span>{ghostMode ? 'Tembus' : 'Interaktif'}</span>
      </button>
      <button
        className={`stage-pill-btn ${chatOpen ? 'active' : ''}`}
        onClick={onToggleChat}
        title="Tampilkan / Sembunyikan Panel Chat (Alt+Space)"
      >
        <MessageSquare size={13} />
        <span>Chat</span>
      </button>
      <button
        className="stage-pill-btn"
        onClick={onExitOverlay}
        title="Kembali ke Mode Jendela Studio"
      >
        <AppWindow size={13} />
      </button>
    </div>
  );
};
