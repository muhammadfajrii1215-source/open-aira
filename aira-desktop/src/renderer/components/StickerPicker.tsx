import React from 'react';

export interface AiraSticker {
  id: string;
  label: string;
  emoji: string;
  bg: string;
  accent: string;
}

export const AIRA_STICKERS: AiraSticker[] = [
  { id: 'ngambek', label: 'Ngambek', emoji: '😤', bg: '#FFE0E8', accent: '#E84A7F' },
  { id: 'nyebelin', label: 'Nyebelin', emoji: '😜', bg: '#FFF0C4', accent: '#D48A00' },
  { id: 'peluk', label: 'Peluk', emoji: '🤗', bg: '#E3F7EB', accent: '#1F9D63' },
  { id: 'ngantuk', label: 'Ngantuk', emoji: '😴', bg: '#E5DCFF', accent: '#6B46C1' },
  { id: 'kaget', label: 'Kaget', emoji: '😳', bg: '#FFE7D1', accent: '#D95D20' },
  { id: 'keripik', label: 'Ngemil', emoji: '🌶️', bg: '#FFDCDC', accent: '#D62839' },
  { id: 'love', label: 'Sayang?', emoji: '💗', bg: '#FFD8EE', accent: '#D93B8E' },
  { id: 'mantap', label: 'Mantap', emoji: '✨', bg: '#DDF3FF', accent: '#1F78D1' },
  { id: 'nangis', label: 'Mewek', emoji: '🥺', bg: '#E6EEFF', accent: '#3B66D9' },
  { id: 'semangat', label: 'Semangat', emoji: '💪', bg: '#DFFBE3', accent: '#1D8F4E' },
  { id: 'bingung', label: 'Hah?', emoji: '🤨', bg: '#F2E4FF', accent: '#7B3FC4' },
  { id: 'bye', label: 'Dadah', emoji: '👋', bg: '#FFF4D8', accent: '#C47D00' },
];

export function formatStickerMessage(sticker: AiraSticker): string {
  return `[Stiker: ${sticker.label} ${sticker.emoji}]`;
}

export function parseStickerMessage(content: string): AiraSticker | null {
  const match = content.trim().match(/^\[Stiker:\s*([^\]\s]+)\s+([^\]]+)\]$/);
  if (!match) return null;
  const label = match[1].trim();
  const emoji = match[2].trim();
  const found = AIRA_STICKERS.find((s) => s.label.toLowerCase() === label.toLowerCase());
  return found ?? { id: 'custom', label, emoji, bg: '#FFE6F3', accent: '#D12E7A' };
}

interface Props {
  open: boolean;
  onSelect: (sticker: AiraSticker) => void;
  onClose: () => void;
}

export const StickerPicker: React.FC<Props> = ({ open, onSelect, onClose }) => {
  if (!open) return null;

  return (
    <div className="sticker-popover sticker-carousel-tray" data-overlay-ui="true">
      <div className="sticker-popover-header">
        <span>Reaksi Cepat Stiker</span>
        <button className="mini-icon-btn" onClick={onClose} title="Tutup">×</button>
      </div>
      <div className="sticker-carousel">
        {AIRA_STICKERS.map((s) => (
          <button
            key={s.id}
            type="button"
            className="sticker-carousel-card"
            style={{ background: s.bg, borderColor: 'var(--border-ink)' }}
            onClick={() => {
              onSelect(s);
              onClose();
            }}
            title={`Kirim stiker ${s.label}`}
          >
            <span className="sticker-carousel-emoji" aria-hidden="true">{s.emoji}</span>
            <span className="sticker-label" style={{ color: s.accent }}>{s.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
