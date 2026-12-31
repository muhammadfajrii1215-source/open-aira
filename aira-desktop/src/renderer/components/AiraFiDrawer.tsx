import React, { useEffect, useState } from 'react';
import { Clock, Grid3x3, HelpCircle, Mail, Sparkles, X } from 'lucide-react';
import { getLocalDateString } from '../../shared/relationship';

export type ActivityTab = 'menu' | 'timer' | 'fortune' | 'letter' | 'connect4';

interface FortuneResult {
  date: string;
  tier: string;
  message: string;
  luckyItem: string;
  accent: string;
}

const FORTUNE_POOL: Array<Omit<FortuneResult, 'date'>> = [
  { tier: 'Hoki Dewa ✨', message: 'Hari ini peluangmu lagi bagus banget. Jangan disia-siain ya!', luckyItem: 'Minuman manis hangat', accent: '#E59A00' },
  { tier: 'Lumayan Cerah 🌸', message: 'Mood cukup aman buat produktif. Masih aman dari omelan hari ini.', luckyItem: 'Pulpen favorit', accent: '#D12E7A' },
  { tier: 'Waspada Kena Omel 💢', message: 'Hati-hati suka nunda tugas. Bisa-bisa diceramahin seharian!', luckyItem: 'Keripik pedas', accent: '#D41C47' },
  { tier: 'Santai Tapi Fokus 🍃', message: 'Nggak usah buru-buru, kerjain satu per satu biar nggak berantakan.', luckyItem: 'Playlist lo-fi', accent: '#147A4E' },
  { tier: 'Plot Twist Lucu 🎲', message: 'Ada hal receh tak terduga yang bakal bikin kamu senyum sendiri.', luckyItem: 'Kaus kaki warna cerah', accent: '#6A3FA8' },
];

const FORTUNE_STORAGE_KEY = 'open_aira_daily_fortune_v1';

// ── Sambung 4 (Connect 4) 6x7 helpers ───────────────────────
const C4_ROWS = 6;
const C4_COLS = 7;
type C4Cell = 0 | 1 | 2; // 1 = user, 2 = companion AI

function emptyC4Board(): C4Cell[][] {
  return Array.from({ length: C4_ROWS }, () => Array<C4Cell>(C4_COLS).fill(0));
}

function dropInCol(board: C4Cell[][], col: number, player: C4Cell): { next: C4Cell[][]; row: number } | null {
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (board[r][col] === 0) {
      const next = board.map((row) => [...row]);
      next[r][col] = player;
      return { next, row: r };
    }
  }
  return null;
}

function checkC4Winner(board: C4Cell[][]): C4Cell | 'draw' | 0 {
  const dirs: Array<[number, number]> = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const p = board[r][c];
      if (!p) continue;
      for (const [dr, dc] of dirs) {
        let ok = true;
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS || board[nr][nc] !== p) {
            ok = false;
            break;
          }
        }
        if (ok) return p;
      }
    }
  }
  if (board[0].every((cell) => cell !== 0)) return 'draw';
  return 0;
}

function chooseAiColumn(board: C4Cell[][]): number {
  const valid: number[] = [];
  for (let c = 0; c < C4_COLS; c++) if (board[0][c] === 0) valid.push(c);
  if (valid.length === 0) return -1;
  // 1. Menang langsung
  for (const c of valid) {
    const drop = dropInCol(board, c, 2);
    if (drop && checkC4Winner(drop.next) === 2) return c;
  }
  // 2. Blok kemenangan user
  for (const c of valid) {
    const drop = dropInCol(board, c, 1);
    if (drop && checkC4Winner(drop.next) === 1) return c;
  }
  // 3. Prioritaskan tengah
  const centerBias = [3, 2, 4, 1, 5, 0, 6].filter((c) => valid.includes(c));
  return centerBias[Math.random() < 0.72 ? 0 : Math.min(centerBias.length - 1, 1)];
}

interface Props {
  open: boolean;
  initialTab?: ActivityTab;
  characterName: string;
  timerDurationMin: number;
  timerSecondsLeft: number;
  timerRunning: boolean;
  onSelectTimerDuration: (min: number) => void;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onClose: () => void;
  onSendActivityPrompt: (prompt: string, xpReward: number, toastMsg?: string) => void;
}

const AiraFiDrawerInner: React.FC<Props> = ({
  open,
  initialTab = 'menu',
  characterName,
  timerDurationMin,
  timerSecondsLeft,
  timerRunning,
  onSelectTimerDuration,
  onToggleTimer,
  onResetTimer,
  onClose,
  onSendActivityPrompt,
}) => {
  const [tab, setTab] = useState<ActivityTab>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Fortune Harian
  const [fortune, setFortune] = useState<FortuneResult | null>(() => {
    try {
      const raw = localStorage.getItem(FORTUNE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as FortuneResult;
      return parsed.date === getLocalDateString() ? parsed : null;
    } catch {
      return null;
    }
  });

  // Catatan Mini
  const [letterText, setLetterText] = useState('');

  // Sambung 4 (Connect 4)
  const [c4Board, setC4Board] = useState<C4Cell[][]>(() => emptyC4Board());
  const [c4Status, setC4Status] = useState<'playing' | 'win' | 'lose' | 'draw'>('playing');

  if (!open) return null;

  const mins = String(Math.floor(timerSecondsLeft / 60)).padStart(2, '0');
  const secs = String(timerSecondsLeft % 60).padStart(2, '0');

  const handleDrawFortune = () => {
    const today = getLocalDateString();
    if (fortune && fortune.date === today) {
      onSendActivityPrompt(
        `Ramalan harianku tadi "${fortune.tier}" (${fortune.message}). Menurut kamu gimana?`,
        0
      );
      return;
    }
    const pick = FORTUNE_POOL[Math.floor(Math.random() * FORTUNE_POOL.length)];
    const saved: FortuneResult = { ...pick, date: today };
    setFortune(saved);
    try {
      localStorage.setItem(FORTUNE_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      /* ignore storage errors */
    }
    onSendActivityPrompt(
      `Aku baru buka Keberuntungan Harian dan dapat "${saved.tier}". Barang hoki: ${saved.luckyItem}. Komentari dengan gayamu yang khas ya!`,
      15,
      'Ramalan dibuka! +15 Bond XP'
    );
  };

  const handleSendLetter = () => {
    const clean = letterText.trim();
    if (!clean) return;
    setLetterText('');
    onSendActivityPrompt(`[Surat Mini untuk ${characterName}]: ${clean}`, 12, 'Surat terkirim! +12 Bond XP');
    setTab('menu');
    onClose();
  };

  const handleC4Click = (col: number) => {
    if (c4Status !== 'playing') return;
    const playerDrop = dropInCol(c4Board, col, 1);
    if (!playerDrop) return;
    const w1 = checkC4Winner(playerDrop.next);
    if (w1 === 1) {
      setC4Board(playerDrop.next);
      setC4Status('win');
      onSendActivityPrompt(
        `Aku baru saja MENANG main Sambung 4 melawan kamu! Reaksi sesuai karaktermu ya.`,
        20,
        'Kamu menang Sambung 4! +20 Bond XP'
      );
      return;
    }
    if (w1 === 'draw') {
      setC4Board(playerDrop.next);
      setC4Status('draw');
      onSendActivityPrompt(`Kita seri main Sambung 4! Seru banget ya.`, 12, 'Seri Sambung 4! +12 Bond XP');
      return;
    }

    const aiCol = chooseAiColumn(playerDrop.next);
    const aiDrop = aiCol >= 0 ? dropInCol(playerDrop.next, aiCol, 2) : null;
    const boardAfter = aiDrop ? aiDrop.next : playerDrop.next;
    setC4Board(boardAfter);
    const w2 = checkC4Winner(boardAfter);
    if (w2 === 2) {
      setC4Status('lose');
      onSendActivityPrompt(
        `Kamu baru saja MENANG main Sambung 4 mengalahkan aku! Ledek atau goda aku sesuai karaktermu ya.`,
        15,
        `${characterName} menang! +15 Bond XP`
      );
    } else if (w2 === 'draw') {
      setC4Status('draw');
      onSendActivityPrompt(`Kita seri main Sambung 4! Mau rematch?`, 12, 'Seri Sambung 4! +12 Bond XP');
    }
  };

  return (
    <div className="airafi-drawer" data-overlay-ui="true">
      <div className="airafi-header">
        <div className="row" style={{ gap: 6 }}>
          {tab !== 'menu' && (
            <button className="mini-icon-btn" onClick={() => setTab('menu')} title="Kembali">←</button>
          )}
          <span className="airafi-title">Aktivitas</span>
        </div>
        <button className="mini-icon-btn" onClick={onClose} title="Tutup">
          <X size={15} />
        </button>
      </div>

      {tab === 'menu' && (
        <div className="airafi-grid">
          <button type="button" className="airafi-tile tile-blue" style={{ gridColumn: 'span 2' }} onClick={() => setTab('connect4')}>
            <Grid3x3 size={22} />
            <strong>Sambung 4</strong>
            <span>Main melawan {characterName}</span>
          </button>
          <button type="button" className="airafi-tile tile-gold" onClick={() => setTab('timer')}>
            <Clock size={22} />
            <strong>Timer Fokus</strong>
            <span>Fokus bareng</span>
          </button>
          <button type="button" className="airafi-tile tile-mint" onClick={() => setTab('fortune')}>
            <Sparkles size={22} />
            <strong>Ramalan</strong>
            <span>Harian</span>
          </button>
          <button
            type="button"
            className="airafi-tile tile-lavender"
            onClick={() => {
              onSendActivityPrompt(
                `Ayo main Kuis Cepat! Kasih aku 1 pertanyaan teka-teki atau trivia seru yang singkat, biar aku jawab.`,
                10,
                'Kuis dimulai!'
              );
              onClose();
            }}
          >
            <HelpCircle size={22} />
            <strong>Kuis</strong>
            <span>Trivia singkat</span>
          </button>
          <button type="button" className="airafi-tile tile-pink" onClick={() => setTab('letter')}>
            <Mail size={22} />
            <strong>Catatan</strong>
            <span>Kirim pesan</span>
          </button>
        </div>
      )}

      {tab === 'connect4' && (
        <div className="airafi-pane">
          <div className="row-between" style={{ fontSize: 11.5 }}>
            <strong>
              {c4Status === 'playing' && `Giliranmu (pink) vs ${characterName}`}
              {c4Status === 'win' && 'Kamu menang! 🎉'}
              {c4Status === 'lose' && `${characterName} menang! 😜`}
              {c4Status === 'draw' && 'Seri! 🤝'}
            </strong>
            <button
              type="button"
              className="pill-choice"
              onClick={() => {
                setC4Board(emptyC4Board());
                setC4Status('playing');
              }}
            >
              Reset
            </button>
          </div>
          <div className="c4-board">
            {c4Board.map((row, r) =>
              row.map((cell, c) => (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  className={`c4-cell p${cell}`}
                  onClick={() => handleC4Click(c)}
                  disabled={c4Status !== 'playing'}
                  aria-label={`Kolom ${c + 1}`}
                />
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'timer' && (
        <div className="airafi-pane">
          <div className="airafi-timer-display">{mins}:{secs}</div>
          <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
            {[5, 15, 25].map((m) => (
              <button
                key={m}
                type="button"
                className={`pill-choice ${timerDurationMin === m ? 'active' : ''}`}
                disabled={timerRunning}
                onClick={() => onSelectTimerDuration(m)}
              >
                {m}m
              </button>
            ))}
          </div>
          <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn-candy btn-candy-green"
              onClick={onToggleTimer}
            >
              {timerRunning ? 'Jeda' : 'Mulai'}
            </button>
            <button
              type="button"
              className="btn-candy btn-candy-soft"
              onClick={onResetTimer}
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {tab === 'fortune' && (
        <div className="airafi-pane">
          {fortune ? (
            <div className="fortune-card">
              <strong style={{ color: fortune.accent, fontSize: 15 }}>{fortune.tier}</strong>
              <p>{fortune.message}</p>
              <span className="fortune-lucky">Lucky item: {fortune.luckyItem}</span>
            </div>
          ) : (
            <p className="fortune-empty">Belum buka ramalan hari ini. Siap terima takdir dari {characterName}?</p>
          )}
          <button type="button" className="btn-candy btn-candy-blue" onClick={handleDrawFortune}>
            {fortune ? `Tanya Komentar ${characterName}` : 'Buka Ramalan Hari Ini'}
          </button>
        </div>
      )}

      {tab === 'letter' && (
        <div className="airafi-pane">
          <textarea
            className="textarea"
            rows={3}
            value={letterText}
            onChange={(e) => setLetterText(e.target.value)}
            placeholder={`Tulis catatan manis atau usil buat ${characterName}…`}
          />
          <button
            type="button"
            className="btn-candy btn-candy-pink"
            disabled={!letterText.trim()}
            onClick={handleSendLetter}
          >
            Kirim Catatan
          </button>
        </div>
      )}
    </div>
  );
};

export const AiraFiDrawer = React.memo(AiraFiDrawerInner);
