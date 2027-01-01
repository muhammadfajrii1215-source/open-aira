import React, { useEffect, useRef, useState } from 'react';
import { AppWindow, Ghost, Hand, MoreHorizontal, Send, Settings, Square } from 'lucide-react';
import type { MicInputMode } from '../../shared/types';
import { IconAiraLogo, IconPhoneMic, IconPhoto, IconScreenVision, IconSticker, IconTimer } from './CuteIcons';
import { StickerPicker, formatStickerMessage, type AiraSticker } from './StickerPicker';

interface Props {
  characterName: string;
  inputValue: string;
  streaming: boolean;
  ghostMode: boolean;
  screenVisionOn: boolean;
  micMode: MicInputMode;
  micActive: boolean;
  micSpeaking: boolean;
  micTranscribing: boolean;
  micLevel: number;
  attachedImage: string | null;
  expandTrigger: number;
  userEchoText: string | null;
  timerRunning: boolean;
  timerLabel: string;
  onInputChange: (val: string) => void;
  onSend: (overrideText?: string) => void;
  onStop: () => void;
  onPickImageFile: (file: File) => void;
  onRemoveAttachment: () => void;
  onToggleMic: () => void;
  onPttStart: () => void;
  onPttEnd: () => void;
  onPttSingleClickHint: () => void;
  onToggleGhost: () => void;
  onToggleScreenVision: () => void;
  onToggleTimer: () => void;
  onOpenSettings: () => void;
  onExitOverlay: () => void;
}

const AUTO_COLLAPSE_MS = 10_000;
const ORB_SIZE = 48;
const PILL_WIDTH = 342;

const OverlayMiniDockInner: React.FC<Props> = ({
  characterName,
  inputValue,
  streaming,
  ghostMode,
  screenVisionOn,
  micMode,
  micActive,
  micSpeaking,
  micTranscribing,
  micLevel,
  attachedImage,
  expandTrigger,
  userEchoText,
  timerRunning,
  timerLabel,
  onInputChange,
  onSend,
  onStop,
  onPickImageFile,
  onRemoveAttachment,
  onToggleMic,
  onPttStart,
  onPttEnd,
  onPttSingleClickHint,
  onToggleGhost,
  onToggleScreenVision,
  onToggleTimer,
  onOpenSettings,
  onExitOverlay,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pos, setPos] = useState(() => ({
    x: Math.max(16, window.innerWidth - ORB_SIZE - 26),
    y: Math.max(16, window.innerHeight - ORB_SIZE - 26),
  }));

  const inputRef = useRef<HTMLInputElement>(null);
  const lastActivityRef = useRef(Date.now());
  const dragRef = useRef<{ active: boolean; moved: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    moved: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

  // PTT state (2x klik & tahan di desktop/touchpad, atau sentuh & tahan di touchscreen)
  const lastPttDownRef = useRef(0);
  const pttHoldingRef = useRef(false);
  const pttHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pttCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (pttHintTimerRef.current) clearTimeout(pttHintTimerRef.current);
      pttCleanupRef.current?.();
    };
  }, [micMode]);

  // Clamp posisi agar selalu aman saat resolusi berubah
  useEffect(() => {
    const clampPos = () => {
      const maxX = Math.max(10, window.innerWidth - (expanded ? PILL_WIDTH : ORB_SIZE) - 10);
      const maxY = Math.max(10, window.innerHeight - 64);
      setPos((p) => ({
        x: Math.min(Math.max(10, p.x), maxX),
        y: Math.min(Math.max(10, p.y), maxY),
      }));
    };
    clampPos();
    window.addEventListener('resize', clampPos);
    return () => window.removeEventListener('resize', clampPos);
  }, [expanded]);

  // Quick-summon Alt+Space -> langsung buka Mini Input Pill dan fokus
  useEffect(() => {
    if (expandTrigger <= 0) return;
    setExpanded(true);
    lastActivityRef.current = Date.now();
    setTimeout(() => inputRef.current?.focus(), 40);
  }, [expandTrigger]);

  // Smart 10s Auto-Collapse kembali jadi 1 lingkaran Orb
  useEffect(() => {
    if (!expanded) return;
    const id = window.setInterval(() => {
      const busy =
        hovered ||
        menuOpen ||
        stickerOpen ||
        micActive ||
        micTranscribing ||
        Boolean(attachedImage) ||
        inputValue.trim().length > 0 ||
        (focused && inputValue.trim().length > 0);
      if (busy) {
        lastActivityRef.current = Date.now();
        return;
      }
      if (Date.now() - lastActivityRef.current >= AUTO_COLLAPSE_MS) {
        setExpanded(false);
        setMenuOpen(false);
        setStickerOpen(false);
      }
    }, 600);
    return () => window.clearInterval(id);
  }, [expanded, hovered, menuOpen, stickerOpen, micActive, micTranscribing, attachedImage, inputValue, focused]);

  const touchActivity = () => {
    lastActivityRef.current = Date.now();
  };

  const startDrag = (e: React.PointerEvent, onClick?: () => void) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragRef.current = {
      active: true,
      moved: false,
      sx: e.clientX,
      sy: e.clientY,
      ox: pos.x,
      oy: pos.y,
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current.active) return;
      const dx = ev.clientX - dragRef.current.sx;
      const dy = ev.clientY - dragRef.current.sy;
      if (!dragRef.current.moved && Math.hypot(dx, dy) > 5) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        const w = expanded ? PILL_WIDTH : ORB_SIZE;
        setPos({
          x: Math.max(10, Math.min(window.innerWidth - w - 10, dragRef.current.ox + dx)),
          y: Math.max(10, Math.min(window.innerHeight - 64, dragRef.current.oy + dy)),
        });
      }
    };

    const onUp = () => {
      const wasMoved = dragRef.current.moved;
      dragRef.current.active = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!wasMoved) onClick?.();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const beginPttHold = () => {
    if (pttHoldingRef.current) return;
    pttHoldingRef.current = true;
    onPttStart();
    const finish = () => {
      if (!pttHoldingRef.current) return;
      pttHoldingRef.current = false;
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      pttCleanupRef.current = null;
      onPttEnd();
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', finish);
    pttCleanupRef.current = () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
    };
  };

  const handlePttPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (micMode !== 'ptt') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    touchActivity();
    if (e.pointerType === 'touch') {
      beginPttHold();
      return;
    }
    const now = performance.now();
    if (now - lastPttDownRef.current <= 450) {
      lastPttDownRef.current = 0;
      beginPttHold();
    } else {
      lastPttDownRef.current = now;
      if (pttHintTimerRef.current) clearTimeout(pttHintTimerRef.current);
      pttHintTimerRef.current = setTimeout(() => {
        if (!pttHoldingRef.current) onPttSingleClickHint();
      }, 460);
    }
  };

  const statusDotColor = micActive
    ? '#ff3b6b'
    : screenVisionOn
      ? '#21b86d'
      : ghostMode
        ? '#9d6bff'
        : null;

  const isNearRight = pos.x + (expanded ? PILL_WIDTH : ORB_SIZE) / 2 > window.innerWidth / 2;

  const handleSendLocal = () => {
    if (!inputValue.trim() && !attachedImage) return;
    onSend();
    touchActivity();
    inputRef.current?.blur();
  };

  const handlePickSticker = (sticker: AiraSticker) => {
    onSend(formatStickerMessage(sticker));
    touchActivity();
  };

  return (
    <div
      className="overlay-mini-dock"
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      data-overlay-ui="true"
      onMouseEnter={() => {
        setHovered(true);
        touchActivity();
      }}
      onMouseLeave={() => {
        setHovered(false);
        touchActivity();
      }}
    >
      {/* 3-Second User Confirmation Echo Chip */}
      {userEchoText && (
        <div
          className="mini-user-echo"
          style={isNearRight ? { right: 0 } : { left: 0 }}
        >
          {userEchoText}
        </div>
      )}

      {/* Sticker Picker (bila dibuka dari Quick Menu) */}
      {stickerOpen && (
        <div
          className="mini-sticker-anchor"
          style={isNearRight ? { right: 0 } : { left: 0 }}
        >
          <StickerPicker
            open={stickerOpen}
            onSelect={handlePickSticker}
            onClose={() => setStickerOpen(false)}
          />
        </div>
      )}

      {/* Quick Menu (klik kanan Orb atau tombol ⋯) */}
      {menuOpen && (
        <div
          className="mini-quick-menu"
          style={isNearRight ? { right: 0 } : { left: 0 }}
          data-overlay-ui="true"
        >
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onExitOverlay();
            }}
          >
            <AppWindow size={14} /> <span>Kembali ke Jendela</span>
          </button>
          <button
            type="button"
            className={ghostMode ? 'active' : ''}
            onClick={() => {
              onToggleGhost();
              touchActivity();
            }}
          >
            {ghostMode ? <Ghost size={14} /> : <Hand size={14} />}
            <span>{ghostMode ? 'Tembus Klik: Aktif' : 'Tembus Klik'}</span>
          </button>
          <button
            type="button"
            className={screenVisionOn ? 'active-green' : ''}
            onClick={() => {
              onToggleScreenVision();
              touchActivity();
            }}
          >
            <IconScreenVision size={15} active={screenVisionOn} />
            <span>{screenVisionOn ? 'Bagikan Layar: Aktif' : 'Bagikan Layar'}</span>
          </button>
          <button
            type="button"
            className={timerRunning ? 'active' : ''}
            onClick={() => {
              onToggleTimer();
              setMenuOpen(false);
              touchActivity();
            }}
          >
            <IconTimer size={15} />
            <span>{timerRunning ? `Jeda Timer (${timerLabel})` : `Timer Fokus (${timerLabel})`}</span>
          </button>
          <div className="mini-menu-row">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setStickerOpen(true);
              }}
            >
              <IconSticker size={14} /> <span>Stiker</span>
            </button>
            <label className="mini-menu-file-btn">
              <IconPhoto size={14} /> <span>Foto</span>
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    onPickImageFile(f);
                    setExpanded(true);
                    setMenuOpen(false);
                  }
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenSettings();
            }}
          >
            <Settings size={14} /> <span>Pengaturan</span>
          </button>
        </div>
      )}

      {/* Lampiran foto kecil bila ada */}
      {expanded && attachedImage && (
        <div className="mini-attach-preview">
          <div className="attach-thumb">
            <img src={attachedImage} alt="Lampiran" />
            <button className="attach-remove" onClick={onRemoveAttachment} title="Hapus lampiran">×</button>
          </div>
        </div>
      )}

      {!expanded ? (
        <button
          type="button"
          className={`mini-orb-btn ${micActive ? 'mic-on' : ''}`}
          onPointerDown={(e) =>
            startDrag(e, () => {
              setMenuOpen(false);
              setExpanded(true);
              touchActivity();
              setTimeout(() => inputRef.current?.focus(), 40);
            })
          }
          onContextMenu={(e) => {
            e.preventDefault();
            setMenuOpen((v) => !v);
            touchActivity();
          }}
          title={`Klik untuk ngobrol dengan ${characterName} · Klik kanan untuk menu · Geser untuk pindah`}
        >
          <IconAiraLogo size={28} />
          {statusDotColor && (
            <span
              className={`mini-orb-dot ${micActive && micSpeaking ? 'pulse' : ''}`}
              style={{ background: statusDotColor }}
            />
          )}
        </button>
      ) : (
        <div className="mini-pill-bar">
          <button
            type="button"
            className="mini-pill-orb-handle"
            onPointerDown={(e) =>
              startDrag(e, () => {
                setExpanded(false);
                setMenuOpen(false);
                setStickerOpen(false);
              })
            }
            title="Klik untuk kecilkan ke lingkaran · Geser untuk pindah"
          >
            <IconAiraLogo size={22} />
            {statusDotColor && (
              <span className="mini-orb-dot small" style={{ background: statusDotColor }} />
            )}
          </button>

          <button
            type="button"
            className={`mini-pill-icon-btn ${micActive ? 'active' : ''} ${micActive && micSpeaking ? 'speaking' : ''}`}
            onClick={micMode === 'ptt' ? undefined : () => { onToggleMic(); touchActivity(); }}
            onPointerDown={micMode === 'ptt' ? handlePttPointerDown : undefined}
            onContextMenu={micMode === 'ptt' ? (e) => e.preventDefault() : undefined}
            disabled={micTranscribing}
            title={
              micActive
                ? `Mic aktif (${Math.round(micLevel * 100)}%) — klik untuk mati`
                : `Bicara ke ${characterName}`
            }
          >
            <IconPhoneMic size={19} active={micActive} />
          </button>

          <input
            ref={inputRef}
            type="text"
            className="mini-pill-input"
            value={inputValue}
            onFocus={() => {
              setFocused(true);
              touchActivity();
            }}
            onBlur={() => {
              setFocused(false);
              touchActivity();
            }}
            onChange={(e) => {
              onInputChange(e.target.value);
              touchActivity();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSendLocal();
              } else if (e.key === 'Escape') {
                setExpanded(false);
                setMenuOpen(false);
                setStickerOpen(false);
              }
            }}
            placeholder={`ngobrol ke ${characterName}…`}
          />

          {streaming ? (
            <button
              type="button"
              className="mini-pill-send stop"
              onClick={onStop}
              title="Hentikan respons"
            >
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="mini-pill-send"
              onClick={handleSendLocal}
              disabled={!inputValue.trim() && !attachedImage}
              title="Kirim pesan"
            >
              <Send size={13} />
            </button>
          )}

          <button
            type="button"
            className={`mini-pill-icon-btn ${menuOpen ? 'active' : ''}`}
            onClick={() => {
              setStickerOpen(false);
              setMenuOpen((v) => !v);
              touchActivity();
            }}
            title="Menu cepat"
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
      )}
    </div>
  );
};

export const OverlayMiniDock = React.memo(OverlayMiniDockInner);
