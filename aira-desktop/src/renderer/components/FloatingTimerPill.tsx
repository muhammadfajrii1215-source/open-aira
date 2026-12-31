import React, { useEffect, useRef, useState } from 'react';
import { IconPause, IconPlay, IconReset, IconTimer } from './CuteIcons';

interface Props {
  durationMin: number;
  secondsLeft: number;
  running: boolean;
  onToggle: () => void;
  onReset: () => void;
}

const PILL_WIDTH = 178;

const FloatingTimerPillInner: React.FC<Props> = ({
  durationMin,
  secondsLeft,
  running,
  onToggle,
  onReset,
}) => {
  const [pos, setPos] = useState(() => ({
    x: Math.max(16, window.innerWidth - PILL_WIDTH - 22),
    y: 20,
  }));
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

  useEffect(() => {
    const clamp = () => {
      setPos((p) => ({
        x: Math.max(10, Math.min(window.innerWidth - PILL_WIDTH - 10, p.x)),
        y: Math.max(10, Math.min(window.innerHeight - 52, p.y)),
      }));
    };
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current.active) return;
      const dx = ev.clientX - dragRef.current.sx;
      const dy = ev.clientY - dragRef.current.sy;
      setPos({
        x: Math.max(10, Math.min(window.innerWidth - PILL_WIDTH - 10, dragRef.current.ox + dx)),
        y: Math.max(10, Math.min(window.innerHeight - 52, dragRef.current.oy + dy)),
      });
    };
    const onUp = () => {
      dragRef.current.active = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const totalSec = Math.max(1, durationMin * 60);
  const progressPct = Math.max(0, Math.min(100, ((totalSec - secondsLeft) / totalSec) * 100));

  return (
    <div
      className={`floating-timer-pill ${running ? 'running' : 'paused'}`}
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      data-overlay-ui="true"
      onPointerDown={handlePointerDown}
      title="Geser untuk memindahkan timer"
    >
      <div className="floating-timer-row">
        <IconTimer size={16} />
        <span className="floating-timer-time">{mins}:{secs}</span>
        <div className="floating-timer-actions">
          <button
            type="button"
            className="floating-timer-btn"
            onClick={onToggle}
            title={running ? 'Jeda' : 'Lanjut'}
          >
            {running ? <IconPause size={12} /> : <IconPlay size={12} />}
          </button>
          <button
            type="button"
            className="floating-timer-btn"
            onClick={onReset}
            title="Reset"
          >
            <IconReset size={12} />
          </button>
        </div>
      </div>
      <div className="floating-timer-track">
        <div className="floating-timer-fill" style={{ width: `${progressPct}%` }} />
      </div>
    </div>
  );
};

export const FloatingTimerPill = React.memo(FloatingTimerPillInner);
