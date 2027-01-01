import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Camera,
  Copy,
  Eye,
  Home,
  Image as ImageIcon,
  Mic,
  Monitor,
  Plus,
  Smile,
  Square,
} from 'lucide-react';
import type { ChatMessage, MicInputMode, TypingIndicatorStyle } from '../../shared/types';
import { StickerPicker, formatStickerMessage, parseStickerMessage, type AiraSticker } from './StickerPicker';
import { TypingIndicator } from './TypingIndicator';

interface Props {
  open: boolean;
  characterName: string;
  messages: ChatMessage[];
  subtitlePreview: string;
  externalDraftAppend?: { text: string; nonce: number } | null;
  streaming: boolean;
  typingStyle: TypingIndicatorStyle;
  micMode: MicInputMode;
  micActive: boolean;
  micSpeaking: boolean;
  micTranscribing: boolean;
  micLevel: number;
  screenVisionOn: boolean;
  attachedImage: string | null;
  focusTrigger: number;
  onSend: (overrideText?: string, opts?: { skipAttachment?: boolean }) => void;
  onStop: () => void;
  onPickImageFile: (file: File) => void;
  onCaptureWebcam: () => void;
  onToggleScreenVision: () => void;
  onRemoveAttachment: () => void;
  onToggleMic: () => void;
  onPttStart: () => void;
  onPttEnd: () => void;
  onPttSingleClickHint: () => void;
  onEnterHomeMode: () => void;
  onCopy: (text: string) => void;
}

const UnifiedChatPanelInner: React.FC<Props> = ({
  open,
  characterName,
  messages,
  subtitlePreview,
  externalDraftAppend,
  streaming,
  typingStyle,
  micMode,
  micActive,
  micSpeaking,
  micTranscribing,
  micLevel,
  screenVisionOn,
  attachedImage,
  focusTrigger,
  onSend,
  onStop,
  onPickImageFile,
  onCaptureWebcam,
  onToggleScreenVision,
  onRemoveAttachment,
  onToggleMic,
  onPttStart,
  onPttEnd,
  onPttSingleClickHint,
  onEnterHomeMode,
  onCopy,
}) => {
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!attachMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [attachMenuOpen]);

  useEffect(() => {
    if (!externalDraftAppend?.text) return;
    setDraft((prev) => (prev ? `${prev} ${externalDraftAppend.text}` : externalDraftAppend.text));
  }, [externalDraftAppend?.nonce, externalDraftAppend?.text]);

  // PTT: 2x klik & tahan di desktop/touchpad, atau sentuh & tahan langsung di layar sentuh
  const lastPttDownRef = useRef(0);
  const pttHoldingRef = useRef(false);
  const pttHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pttCleanupRef = useRef<(() => void) | null>(null);
  const [pttArmed, setPttArmed] = useState(false);

  useEffect(() => {
    return () => {
      if (pttHintTimerRef.current) clearTimeout(pttHintTimerRef.current);
      if (pttCleanupRef.current) {
        pttCleanupRef.current();
        pttCleanupRef.current = null;
      }
    };
  }, [micMode]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, messages.length, subtitlePreview, streaming]);

  useEffect(() => {
    if (focusTrigger > 0 && open) textareaRef.current?.focus();
  }, [focusTrigger, open]);

  // Auto-grow textarea ke atas sampai maks 124px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(124, Math.max(36, el.scrollHeight))}px`;
  }, [draft, open]);

  if (!open) return null;

  const submitDraft = () => {
    if (streaming) return;
    const text = draft.trim() || (attachedImage ? 'Apa yang ada di gambar ini?' : '');
    if (!text) return;
    setDraft('');
    onSend(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitDraft();
    }
  };

  const beginPttHold = () => {
    if (pttHoldingRef.current) return;
    pttHoldingRef.current = true;
    setPttArmed(false);
    if (pttHintTimerRef.current) {
      clearTimeout(pttHintTimerRef.current);
      pttHintTimerRef.current = null;
    }
    onPttStart();

    const finishHold = () => {
      if (!pttHoldingRef.current) return;
      pttHoldingRef.current = false;
      window.removeEventListener('pointerup', finishHold);
      window.removeEventListener('pointercancel', finishHold);
      window.removeEventListener('blur', finishHold);
      pttCleanupRef.current = null;
      onPttEnd();
    };
    window.addEventListener('pointerup', finishHold);
    window.addEventListener('pointercancel', finishHold);
    window.addEventListener('blur', finishHold);
    pttCleanupRef.current = () => {
      window.removeEventListener('pointerup', finishHold);
      window.removeEventListener('pointercancel', finishHold);
      window.removeEventListener('blur', finishHold);
    };
  };

  const handlePttPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (micMode !== 'ptt') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (pttHoldingRef.current) return;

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
      setPttArmed(true);
      if (pttHintTimerRef.current) clearTimeout(pttHintTimerRef.current);
      pttHintTimerRef.current = setTimeout(() => {
        setPttArmed(false);
        if (!pttHoldingRef.current) {
          onPttSingleClickHint();
        }
      }, 460);
    }
  };

  const micLabel = micTranscribing
    ? 'Memproses…'
    : micMode === 'vad'
      ? micActive
        ? micSpeaking
          ? 'Bicara…'
          : 'Mendengar…'
        : 'Suara'
      : micMode === 'toggle'
        ? micActive
          ? 'Selesai'
          : 'Rekam'
        : micActive
          ? 'Merekam…'
          : pttArmed
            ? 'Tahan…'
            : 'Tekan';

  const micTitle =
    micMode === 'vad'
      ? micActive
        ? 'Matikan mikrofon'
        : 'Bicara'
      : micMode === 'toggle'
        ? micActive
          ? 'Selesai merekam'
          : 'Rekam suara'
        : 'Tahan untuk bicara';

  const handlePickSticker = (sticker: AiraSticker) => {
    onSend(formatStickerMessage(sticker), { skipAttachment: true });
  };

  return (
    <section className="hud-chat-dock">
      {/* Transparent Top-Fade Message Stream (tanpa kotak pembatas!) */}
      <div className="hud-chat-scroll" data-overlay-ui="true">
        {messages.length === 0 && !streaming ? (
          <div className="hud-chat-empty">
            Sapa {characterName} dulu di bawah, atau coba angkat &amp; usap kepalanya ✨
          </div>
        ) : (
          messages.map((m) => {
            const sticker = parseStickerMessage(m.content);
            return (
              <div key={m.id} className={`hud-bubble-row ${m.role}`}>
                {sticker ? (
                  <div
                    className="hud-sticker-bubble"
                    style={{ background: sticker.bg }}
                    title={sticker.label}
                  >
                    <span className="hud-sticker-emoji" aria-hidden="true">{sticker.emoji}</span>
                    <span className="hud-sticker-name" style={{ color: sticker.accent }}>{sticker.label}</span>
                  </div>
                ) : (
                  <div className="hud-bubble">
                    {m.imagePreview && (
                      <img className="hud-bubble-photo" src={m.imagePreview} alt="Foto terkirim" />
                    )}
                    <span>{m.content}</span>
                    <button
                      type="button"
                      className="hud-copy-btn"
                      onClick={() => onCopy(m.content)}
                      title="Salin pesan"
                    >
                      <Copy size={11} />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}

        {streaming && (
          <div className="hud-bubble-row assistant">
            <div className="hud-bubble hud-bubble-typing">
              {subtitlePreview ? subtitlePreview : <TypingIndicator style={typingStyle} />}
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Floating Pill Composer (ala NariYume tapi responsif hybrid) */}
      <div className="hud-composer-wrap" data-overlay-ui="true">
        <StickerPicker
          open={stickerOpen}
          onSelect={handlePickSticker}
          onClose={() => setStickerOpen(false)}
        />

        {(attachedImage || screenVisionOn) && (
          <div className="hud-composer-chips">
            {screenVisionOn && (
              <span className="badge ok">
                <Monitor size={11} /> {characterName} melihat layarmu
              </span>
            )}
            {attachedImage && (
              <div className="attach-thumb">
                <img src={attachedImage} alt="Lampiran" />
                <button className="attach-remove" onClick={onRemoveAttachment} title="Hapus lampiran">×</button>
              </div>
            )}
          </div>
        )}

        <div className="hud-composer-pill">
          <div className="hud-composer-input-row" onClick={() => textareaRef.current?.focus()}>
            <textarea
              ref={textareaRef}
              className="hud-composer-textarea"
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`Tanya atau ngobrol dengan ${characterName}…`}
            />
          </div>

          <div className="hud-composer-toolbar">
            <div className="hud-toolbar-left">
              <button
                type="button"
                className="hud-tool-btn"
                onClick={onEnterHomeMode}
                title="Mode Beranda"
                aria-label="Mode Beranda"
              >
                <Home size={18} strokeWidth={2.2} />
              </button>

              <span className="hud-toolbar-sep" aria-hidden="true" />

              <div className="hud-attach-anchor" ref={attachMenuRef}>
                <button
                  type="button"
                  className={`hud-tool-btn ${attachMenuOpen ? 'open' : ''}`}
                  onClick={() => {
                    setStickerOpen(false);
                    setAttachMenuOpen((v) => !v);
                  }}
                  title="Lampirkan foto atau kamera"
                  aria-label="Lampirkan foto atau kamera"
                >
                  <Plus size={19} strokeWidth={2.4} />
                </button>

                {attachMenuOpen && (
                  <div className="composer-attach-popover" role="menu">
                    <label className="composer-attach-item" role="menuitem">
                      <ImageIcon size={15} />
                      <span>Unggah Foto</span>
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) onPickImageFile(f);
                          e.target.value = '';
                          setAttachMenuOpen(false);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="composer-attach-item"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        onCaptureWebcam();
                      }}
                    >
                      <Camera size={15} />
                      <span>Ambil dari Kamera</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                className={`hud-tool-btn ${stickerOpen ? 'active' : ''}`}
                onClick={() => {
                  setAttachMenuOpen(false);
                  setStickerOpen((v) => !v);
                }}
                title="Kirim stiker"
                aria-label="Kirim stiker"
              >
                <Smile size={18} strokeWidth={2.2} />
              </button>

              <button
                type="button"
                className={`hud-tool-btn hud-tool-vision ${screenVisionOn ? 'active' : ''}`}
                onClick={onToggleScreenVision}
                title={screenVisionOn ? 'Matikan Lihat Layar' : 'Aktifkan Lihat Layar'}
                aria-label={screenVisionOn ? 'Matikan Lihat Layar' : 'Aktifkan Lihat Layar'}
              >
                <Eye size={18} strokeWidth={2.2} />
                {screenVisionOn && <span className="hud-tool-pill-text">Layar</span>}
              </button>
            </div>

            <div className="hud-toolbar-right">
              <button
                type="button"
                className={`hud-tool-btn hud-tool-mic ${micActive ? 'active' : ''} ${micActive && micSpeaking ? 'speaking' : ''} ${pttArmed && !micActive ? 'armed' : ''}`}
                onClick={micMode === 'ptt' ? undefined : onToggleMic}
                onPointerDown={micMode === 'ptt' ? handlePttPointerDown : undefined}
                onContextMenu={micMode === 'ptt' ? (e) => e.preventDefault() : undefined}
                style={micMode === 'ptt' ? { userSelect: 'none', touchAction: 'none' } : undefined}
                disabled={micTranscribing}
                title={micTitle}
                aria-label={micTitle}
              >
                <Mic size={20} strokeWidth={2.3} />
                {(micActive || micTranscribing || pttArmed) && (
                  <span className="hud-tool-pill-text">{micLabel}</span>
                )}
                {micActive && !micTranscribing && (
                  <span className="mic-level-meter" aria-hidden="true">
                    <span
                      className="mic-level-fill"
                      style={{ width: `${Math.round(Math.min(1, Math.max(0.08, micLevel)) * 100)}%` }}
                    />
                  </span>
                )}
              </button>

              {streaming ? (
                <button
                  type="button"
                  className="hud-send-circle stop"
                  onClick={onStop}
                  title="Hentikan"
                  aria-label="Hentikan"
                >
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="hud-send-circle"
                  onClick={submitDraft}
                  disabled={!draft.trim() && !attachedImage}
                  title="Kirim"
                  aria-label="Kirim"
                >
                  <ArrowUp size={19} strokeWidth={2.5} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export const UnifiedChatPanel = React.memo(UnifiedChatPanelInner);
