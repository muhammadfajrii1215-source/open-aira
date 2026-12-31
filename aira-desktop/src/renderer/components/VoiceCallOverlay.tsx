import React from 'react';
import { Mic, MicOff, PhoneOff } from 'lucide-react';
import { TypingIndicator } from './TypingIndicator';
import type { TypingIndicatorStyle } from '../../shared/types';

interface Props {
  open: boolean;
  characterName: string;
  accentColor: string;
  micActive: boolean;
  micSpeaking: boolean;
  micTranscribing: boolean;
  aiSpeaking: boolean;
  streaming: boolean;
  subtitle: string;
  typingStyle: TypingIndicatorStyle;
  onToggleMic: () => void;
  onEndCall: () => void;
}

export const VoiceCallOverlay: React.FC<Props> = ({
  open,
  characterName,
  accentColor,
  micActive,
  micSpeaking,
  micTranscribing,
  aiSpeaking,
  streaming,
  subtitle,
  typingStyle,
  onToggleMic,
  onEndCall,
}) => {
  if (!open) return null;

  const statusText = aiSpeaking
    ? `${characterName} sedang bicara…`
    : streaming
      ? `${characterName} berpikir…`
      : micTranscribing
        ? 'Memproses suaramu…'
        : micSpeaking
          ? 'Mendengarkan suaramu…'
          : micActive
            ? `Terhubung · bicara aja`
            : 'Mikrofon dijeda';

  return (
    <div className="voice-call-layer" data-overlay-ui="true">
      <div className="voice-call-status" style={{ borderColor: accentColor }}>
        <span
          className={`voice-call-dot ${aiSpeaking || micSpeaking ? 'live' : ''}`}
          style={{ background: aiSpeaking ? accentColor : micSpeaking ? '#21b86d' : '#ff85b3' }}
        />
        <strong>{characterName}</strong>
        <span className="voice-call-state">{statusText}</span>
      </div>

      {(subtitle || streaming) && (
        <div className="voice-call-subtitle">
          {streaming && !subtitle ? (
            <TypingIndicator style={typingStyle} />
          ) : (
            <span>{subtitle}</span>
          )}
        </div>
      )}

      <div className="voice-call-controls">
        <button
          type="button"
          className={`voice-call-btn mic ${micActive ? 'active' : ''}`}
          onClick={onToggleMic}
          title={micActive ? 'Jeda mikrofon' : 'Aktifkan mikrofon'}
        >
          {micActive ? <Mic size={22} /> : <MicOff size={22} />}
        </button>
        <button
          type="button"
          className="voice-call-btn end"
          onClick={onEndCall}
          title="Akhiri panggilan"
        >
          <PhoneOff size={22} />
          <span>Akhiri</span>
        </button>
      </div>
    </div>
  );
};
