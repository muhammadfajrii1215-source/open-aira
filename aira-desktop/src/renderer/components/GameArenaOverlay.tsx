import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Clock, Grid3x3, RotateCcw, Sparkles, Swords } from 'lucide-react';
import { getLocalDateString } from '../../shared/relationship';
import { TypingIndicator } from './TypingIndicator';
import type { TypingIndicatorStyle } from '../../shared/types';

export type GameArenaTab = 'connect4' | 'rps' | 'fortune' | 'timer';

// ── Subtle WebAudio UI chimes (0 asset files needed!) ───────
let sfxCtx: AudioContext | null = null;
function playTone(freq: number, dur = 0.08, type: OscillatorType = 'sine', gainPeak = 0.055): void {
  try {
    sfxCtx = sfxCtx ?? new AudioContext();
    if (sfxCtx.state === 'suspended') void sfxCtx.resume();
    const t = sfxCtx.currentTime;
    const osc = sfxCtx.createOscillator();
    const g = sfxCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(gainPeak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(sfxCtx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    /* ignore WebAudio errors */
  }
}

function playCoinDropSfx(): void {
  playTone(540, 0.075, 'triangle', 0.05);
}

function playWinSfx(): void {
  playTone(523.25, 0.12, 'sine', 0.05);
  setTimeout(() => playTone(659.25, 0.12, 'sine', 0.05), 90);
  setTimeout(() => playTone(783.99, 0.22, 'sine', 0.055), 180);
}

function playLoseSfx(): void {
  playTone(392, 0.14, 'triangle', 0.045);
  setTimeout(() => playTone(311.13, 0.24, 'triangle', 0.045), 110);
}

// ── Sambung 4 (Connect 4) 6x7 helpers ───────────────────────
const C4_ROWS = 6;
const C4_COLS = 7;
type C4Cell = 0 | 1 | 2; // 1 = user, 2 = AI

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

function findC4Winner(board: C4Cell[][]): { winner: C4Cell | 'draw' | 0; cells: Array<[number, number]> } {
  const dirs: Array<[number, number]> = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const p = board[r][c];
      if (!p) continue;
      for (const [dr, dc] of dirs) {
        const line: Array<[number, number]> = [[r, c]];
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS || board[nr][nc] !== p) break;
          line.push([nr, nc]);
        }
        if (line.length === 4) return { winner: p, cells: line };
      }
    }
  }
  if (board[0].every((cell) => cell !== 0)) return { winner: 'draw', cells: [] };
  return { winner: 0, cells: [] };
}

function scoreBoardWindow(window: C4Cell[], player: C4Cell): number {
  const opp: C4Cell = player === 1 ? 2 : 1;
  const pCount = window.filter((c) => c === player).length;
  const oCount = window.filter((c) => c === opp).length;
  const eCount = window.filter((c) => c === 0).length;
  if (pCount === 4) return 1000;
  if (pCount === 3 && eCount === 1) return 12;
  if (pCount === 2 && eCount === 2) return 3;
  if (oCount === 3 && eCount === 1) return -16;
  return 0;
}

function evalBoard(board: C4Cell[][], player: C4Cell): number {
  let score = 0;
  for (let r = 0; r < C4_ROWS; r++) {
    if (board[r][3] === player) score += 3;
  }
  const dirs: Array<[number, number]> = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      for (const [dr, dc] of dirs) {
        const win: C4Cell[] = [];
        for (let k = 0; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS) break;
          win.push(board[nr][nc]);
        }
        if (win.length === 4) score += scoreBoardWindow(win, player);
      }
    }
  }
  return score;
}

function chooseAiColumn(board: C4Cell[][], hard: boolean): number {
  const valid: number[] = [];
  for (let c = 0; c < C4_COLS; c++) if (board[0][c] === 0) valid.push(c);
  if (valid.length === 0) return -1;

  // 1. Immediate win
  for (const c of valid) {
    const drop = dropInCol(board, c, 2);
    if (drop && findC4Winner(drop.next).winner === 2) return c;
  }
  // 2. Immediate block
  for (const c of valid) {
    const drop = dropInCol(board, c, 1);
    if (drop && findC4Winner(drop.next).winner === 1) return c;
  }

  if (!hard) {
    const centerBias = [3, 2, 4, 1, 5, 0, 6].filter((c) => valid.includes(c));
    return centerBias[Math.random() < 0.65 ? 0 : Math.min(centerBias.length - 1, Math.floor(Math.random() * 3))];
  }

  // 2-ply lookahead for "Pintar" mode
  let bestCol = valid[0];
  let bestScore = -Infinity;
  for (const c of valid) {
    const drop = dropInCol(board, c, 2)!;
    let worst = evalBoard(drop.next, 2);
    const pValid = Array.from({ length: C4_COLS }, (_, idx) => idx).filter((pc) => drop.next[0][pc] === 0);
    for (const pc of pValid) {
      const pDrop = dropInCol(drop.next, pc, 1)!;
      if (findC4Winner(pDrop.next).winner === 1) {
        worst = -999;
        break;
      }
      const ev = evalBoard(pDrop.next, 2);
      if (ev < worst) worst = ev;
    }
    if (worst > bestScore || (worst === bestScore && Math.abs(c - 3) < Math.abs(bestCol - 3))) {
      bestScore = worst;
      bestCol = c;
    }
  }
  return bestCol;
}

// ── Suit (Batu · Gunting · Kertas) ──────────────────────────
type RpsMove = 'rock' | 'scissors' | 'paper';
const RPS_META: Record<RpsMove, { emoji: string; label: string; beats: RpsMove }> = {
  rock: { emoji: '✊', label: 'Batu', beats: 'scissors' },
  scissors: { emoji: '✌️', label: 'Gunting', beats: 'paper' },
  paper: { emoji: '✋', label: 'Kertas', beats: 'rock' },
};
const RPS_KEYS: RpsMove[] = ['rock', 'scissors', 'paper'];

// ── Fortune Harian ──────────────────────────────────────────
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

interface Props {
  open: boolean;
  initialTab: GameArenaTab;
  characterName: string;
  accentColor: string;
  reactionText: string;
  reactionLoading: boolean;
  typingStyle: TypingIndicatorStyle;
  timerDurationMin: number;
  timerSecondsLeft: number;
  timerRunning: boolean;
  onSelectTimerDuration: (min: number) => void;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onClose: () => void;
  onGameEventReaction: (prompt: string, xpReward: number, toastMsg?: string, source?: 'game' | 'activity') => void;
}

const GameArenaOverlayInner: React.FC<Props> = ({
  open,
  initialTab,
  characterName,
  accentColor,
  reactionText,
  reactionLoading,
  typingStyle,
  timerDurationMin,
  timerSecondsLeft,
  timerRunning,
  onSelectTimerDuration,
  onToggleTimer,
  onResetTimer,
  onClose,
  onGameEventReaction,
}) => {
  const [tab, setTab] = useState<GameArenaTab>(initialTab);

  // Sambung 4 state
  const [c4Board, setC4Board] = useState<C4Cell[][]>(() => emptyC4Board());
  const [c4Status, setC4Status] = useState<'playing' | 'win' | 'lose' | 'draw'>('playing');
  const [c4HoverCol, setC4HoverCol] = useState<number | null>(null);
  const [c4LastDrop, setC4LastDrop] = useState<{ row: number; col: number } | null>(null);
  const [c4WinCells, setC4WinCells] = useState<Array<[number, number]>>([]);
  const [c4Hard, setC4Hard] = useState(true);
  const [c4Score, setC4Score] = useState({ user: 0, ai: 0, draw: 0 });
  const [c4AiThinking, setC4AiThinking] = useState(false);
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Suit (RPS Best-of-5) state
  const [rpsUserMove, setRpsUserMove] = useState<RpsMove | null>(null);
  const [rpsAiMove, setRpsAiMove] = useState<RpsMove | null>(null);
  const [rpsOutcome, setRpsOutcome] = useState<'idle' | 'win' | 'lose' | 'draw'>('idle');
  const [rpsScore, setRpsScore] = useState({ user: 0, ai: 0 });
  const [rpsHistory, setRpsHistory] = useState<Array<'win' | 'lose' | 'draw'>>([]);

  // Fortune state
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

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    return () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    };
  }, []);

  if (!open) return null;

  const isWinCell = (r: number, c: number) =>
    c4WinCells.some(([wr, wc]) => wr === r && wc === c);

  const resetC4 = () => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    setC4Board(emptyC4Board());
    setC4Status('playing');
    setC4WinCells([]);
    setC4LastDrop(null);
    setC4AiThinking(false);
  };

  const handleC4Click = (col: number) => {
    if (c4Status !== 'playing' || c4AiThinking) return;
    const playerDrop = dropInCol(c4Board, col, 1);
    if (!playerDrop) return;

    playCoinDropSfx();
    setC4Board(playerDrop.next);
    setC4LastDrop({ row: playerDrop.row, col });

    const r1 = findC4Winner(playerDrop.next);
    if (r1.winner === 1) {
      playWinSfx();
      setC4Status('win');
      setC4WinCells(r1.cells);
      setC4Score((s) => ({ ...s, user: s.user + 1 }));
      onGameEventReaction(
        `User baru saja MENANG main Sambung 4 mengalahkan kamu (skor ${c4Score.user + 1}-${c4Score.ai}). Bereaksi kaget/gengsi atau akui secara natural sesuai karaktermu!`,
        20,
        'Kamu menang Sambung 4! +20 XP',
        'game'
      );
      return;
    }
    if (r1.winner === 'draw') {
      setC4Status('draw');
      setC4Score((s) => ({ ...s, draw: s.draw + 1 }));
      onGameEventReaction(
        `Permainan Sambung 4 baru saja berakhir SERI. Ajak rematch secara natural sesuai karaktermu!`,
        12,
        'Seri Sambung 4! +12 XP',
        'game'
      );
      return;
    }

    setC4AiThinking(true);
    aiTimerRef.current = setTimeout(() => {
      const aiCol = chooseAiColumn(playerDrop.next, c4Hard);
      const aiDrop = aiCol >= 0 ? dropInCol(playerDrop.next, aiCol, 2) : null;
      const nextBoard = aiDrop ? aiDrop.next : playerDrop.next;
      if (aiDrop) {
        playCoinDropSfx();
        setC4LastDrop({ row: aiDrop.row, col: aiCol });
      }
      setC4Board(nextBoard);
      setC4AiThinking(false);

      const r2 = findC4Winner(nextBoard);
      if (r2.winner === 2) {
        playLoseSfx();
        setC4Status('lose');
        setC4WinCells(r2.cells);
        setC4Score((s) => ({ ...s, ai: s.ai + 1 }));
        onGameEventReaction(
          `Kamu baru saja MENANG main Sambung 4 mengalahkan user (skor ${c4Score.user}-${c4Score.ai + 1}). Ledek atau goda user dengan lucu sesuai karaktermu!`,
          15,
          `${characterName} menang! +15 XP`,
          'game'
        );
      } else if (r2.winner === 'draw') {
        setC4Status('draw');
        setC4Score((s) => ({ ...s, draw: s.draw + 1 }));
        onGameEventReaction(
          `Permainan Sambung 4 berakhir SERI. Tantang rematch sesuai karaktermu!`,
          12,
          'Seri Sambung 4! +12 XP',
          'game'
        );
      }
    }, 380);
  };

  const resetRps = () => {
    setRpsUserMove(null);
    setRpsAiMove(null);
    setRpsOutcome('idle');
    setRpsScore({ user: 0, ai: 0 });
    setRpsHistory([]);
  };

  const handleRpsPlay = (move: RpsMove) => {
    const matchOver = rpsScore.user >= 3 || rpsScore.ai >= 3;
    const baseScore = matchOver ? { user: 0, ai: 0 } : rpsScore;
    const baseHist = matchOver ? [] : rpsHistory;

    const aiMove = RPS_KEYS[Math.floor(Math.random() * RPS_KEYS.length)];
    let outcome: 'win' | 'lose' | 'draw' = 'draw';
    if (move === aiMove) outcome = 'draw';
    else if (RPS_META[move].beats === aiMove) outcome = 'win';
    else outcome = 'lose';

    const nextScore = {
      user: baseScore.user + (outcome === 'win' ? 1 : 0),
      ai: baseScore.ai + (outcome === 'lose' ? 1 : 0),
    };
    setRpsUserMove(move);
    setRpsAiMove(aiMove);
    setRpsOutcome(outcome);
    setRpsScore(nextScore);
    setRpsHistory([...baseHist.slice(-4), outcome]);

    if (nextScore.user >= 3) {
      playWinSfx();
      onGameEventReaction(
        `User baru saja MENANG telak Suit (Batu-Gunting-Kertas) Best-of-5 dengan skor ${nextScore.user}-${nextScore.ai}! Bereaksi sesuai karaktermu.`,
        18,
        'Menang Suit Best-of-5! +18 XP',
        'game'
      );
    } else if (nextScore.ai >= 3) {
      playLoseSfx();
      onGameEventReaction(
        `Kamu baru saja MENANG Suit (Batu-Gunting-Kertas) Best-of-5 melawan user dengan skor ${nextScore.user}-${nextScore.ai}! Ledek dengan gemas sesuai karaktermu.`,
        15,
        `${characterName} menang Suit! +15 XP`,
        'game'
      );
    } else if (outcome === 'win') {
      playCoinDropSfx();
    } else if (outcome === 'lose') {
      playTone(360, 0.08, 'triangle', 0.04);
    } else {
      playTone(460, 0.06, 'sine', 0.035);
    }
  };

  const handleDrawFortune = () => {
    const today = getLocalDateString();
    if (fortune && fortune.date === today) {
      onGameEventReaction(
        `User membuka ulang ramalan hari ini "${fortune.tier}" (${fortune.message}, barang hoki: ${fortune.luckyItem}). Komentari singkat & lucu!`,
        0,
        'Meminta komentar baru…',
        'activity'
      );
      return;
    }
    const pick = FORTUNE_POOL[Math.floor(Math.random() * FORTUNE_POOL.length)];
    const saved: FortuneResult = { ...pick, date: today };
    setFortune(saved);
    playWinSfx();
    try {
      localStorage.setItem(FORTUNE_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      /* ignore */
    }
    onGameEventReaction(
      `User baru saja membuka Keberuntungan Harian dan dapat "${saved.tier}" (${saved.message}). Barang hoki: ${saved.luckyItem}. Komentari dengan gayamu yang khas!`,
      15,
      'Ramalan dibuka! +15 XP',
      'activity'
    );
  };

  const mins = String(Math.floor(timerSecondsLeft / 60)).padStart(2, '0');
  const secs = String(timerSecondsLeft % 60).padStart(2, '0');
  const totalSec = Math.max(1, timerDurationMin * 60);
  const timerPct = Math.max(0, Math.min(100, ((totalSec - timerSecondsLeft) / totalSec) * 100));

  const rpsMatchOver = rpsScore.user >= 3 || rpsScore.ai >= 3;

  return (
    <div className="game-arena-overlay" data-overlay-ui="true">
      {/* Top Minimal Game Navigation Bar */}
      <header className="game-arena-topbar">
        <button type="button" className="game-exit-btn" onClick={onClose}>
          <ArrowLeft size={16} />
          <span>Keluar Game</span>
        </button>

        <nav className="game-tab-bar" aria-label="Pilih permainan">
          <button
            type="button"
            className={`game-tab-pill ${tab === 'connect4' ? 'active' : ''}`}
            onClick={() => setTab('connect4')}
          >
            <Grid3x3 size={14} /> Sambung 4
          </button>
          <button
            type="button"
            className={`game-tab-pill ${tab === 'rps' ? 'active' : ''}`}
            onClick={() => setTab('rps')}
          >
            <Swords size={14} /> Suit
          </button>
          <button
            type="button"
            className={`game-tab-pill ${tab === 'fortune' ? 'active' : ''}`}
            onClick={() => setTab('fortune')}
          >
            <Sparkles size={14} /> Ramalan
          </button>
          <button
            type="button"
            className={`game-tab-pill ${tab === 'timer' ? 'active' : ''}`}
            onClick={() => setTab('timer')}
          >
            <Clock size={14} /> Timer
          </button>
        </nav>

        <div className="game-score-pill" style={{ borderColor: accentColor }}>
          {tab === 'connect4' && (
            <span>Kamu <strong>{c4Score.user}</strong> – <strong>{c4Score.ai}</strong> {characterName}</span>
          )}
          {tab === 'rps' && (
            <span>BO5: <strong>{rpsScore.user}</strong> – <strong>{rpsScore.ai}</strong></span>
          )}
          {tab === 'fortune' && <span>Harian</span>}
          {tab === 'timer' && <span>{mins}:{secs}</span>}
        </div>
      </header>

      {/* Main Split Arena: Left = Aira 3D + Reaction Bubble | Right = Game Board Card */}
      <div className="game-arena-stage-grid">
        <div className="game-arena-character-lane">
          <div className="game-reaction-bubble">
            <span className="game-reaction-name" style={{ color: accentColor }}>{characterName}</span>
            {reactionLoading ? (
              <TypingIndicator style={typingStyle} />
            ) : (
              <p>{reactionText || (tab === 'connect4' ? 'Hmph, berani juga nantang aku main Sambung 4!' : tab === 'rps' ? 'Ayo suit Best-of-5! Jangan mewek kalau kalah ya~' : tab === 'fortune' ? 'Penasaran hokimu hari ini? Coba buka!' : 'Siap fokus bareng? Aku tungguin di sini.')}</p>
            )}
          </div>
        </div>

        <div className="game-arena-board-pane">
          {tab === 'connect4' && (
            <div className="game-card-panel">
              <div className="row-between" style={{ width: '100%' }}>
                <div>
                  <h3 className="game-card-title">Sambung 4</h3>
                  <span className="game-card-sub">
                    {c4Status === 'playing'
                      ? c4AiThinking
                        ? `${characterName} sedang mikir…`
                        : 'Giliranmu — pilih kolom!'
                      : c4Status === 'win'
                        ? '🎉 Kamu menang!'
                        : c4Status === 'lose'
                          ? `💢 ${characterName} menang!`
                          : '🤝 Seri!'}
                  </span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`game-diff-pill ${!c4Hard ? 'active' : ''}`}
                    onClick={() => setC4Hard(false)}
                  >
                    Santai
                  </button>
                  <button
                    type="button"
                    className={`game-diff-pill ${c4Hard ? 'active' : ''}`}
                    onClick={() => setC4Hard(true)}
                  >
                    Pintar
                  </button>
                  <button type="button" className="game-icon-reset" onClick={resetC4} title="Ulang ronde">
                    <RotateCcw size={14} />
                  </button>
                </div>
              </div>

              {/* Column hover drop indicator */}
              <div className="c4-preview-row" aria-hidden="true">
                {Array.from({ length: C4_COLS }).map((_, cIdx) => (
                  <div key={cIdx} className="c4-preview-slot">
                    {c4Status === 'playing' && !c4AiThinking && c4HoverCol === cIdx && c4Board[0][cIdx] === 0 && (
                      <span className="c4-preview-coin" />
                    )}
                  </div>
                ))}
              </div>

              <div className="c4-board-lg" onMouseLeave={() => setC4HoverCol(null)}>
                {c4Board.map((row, rIdx) =>
                  row.map((cell, cIdx) => {
                    const isLast = c4LastDrop?.row === rIdx && c4LastDrop?.col === cIdx;
                    const win = isWinCell(rIdx, cIdx);
                    return (
                      <button
                        key={`${rIdx}-${cIdx}`}
                        type="button"
                        className={`c4-cell-lg ${cell === 1 ? 'p1' : cell === 2 ? 'p2' : ''} ${isLast ? 'drop' : ''} ${win ? 'win' : ''}`}
                        onMouseEnter={() => setC4HoverCol(cIdx)}
                        onClick={() => handleC4Click(cIdx)}
                        disabled={c4Status !== 'playing' || c4AiThinking}
                        aria-label={`Kolom ${cIdx + 1}`}
                      />
                    );
                  })
                )}
              </div>

              {c4Status !== 'playing' && (
                <button type="button" className="btn-candy btn-candy-pink" onClick={resetC4}>
                  Main Lagi
                </button>
              )}
            </div>
          )}

          {tab === 'rps' && (
            <div className="game-card-panel">
              <div className="row-between" style={{ width: '100%' }}>
                <div>
                  <h3 className="game-card-title">Suit (Best-of-5)</h3>
                  <span className="game-card-sub">
                    {rpsMatchOver
                      ? rpsScore.user >= 3
                        ? '🎉 Kamu juara ronde ini!'
                        : `💢 ${characterName} juara ronde ini!`
                      : 'Pilih Batu, Gunting, atau Kertas!'}
                  </span>
                </div>
                <button type="button" className="game-icon-reset" onClick={resetRps} title="Reset skor">
                  <RotateCcw size={14} />
                </button>
              </div>

              <div className="rps-arena">
                <div className="rps-fighter">
                  <span className="rps-label">Kamu</span>
                  <div className={`rps-display ${rpsOutcome === 'win' ? 'win' : ''}`}>
                    {rpsUserMove ? RPS_META[rpsUserMove].emoji : '❔'}
                  </div>
                </div>
                <span className="rps-vs">VS</span>
                <div className="rps-fighter">
                  <span className="rps-label">{characterName}</span>
                  <div className={`rps-display ${rpsOutcome === 'lose' ? 'win' : ''}`}>
                    {rpsAiMove ? RPS_META[rpsAiMove].emoji : '❔'}
                  </div>
                </div>
              </div>

              <div className="rps-dots" aria-label="Riwayat ronde">
                {rpsHistory.map((h, i) => (
                  <span key={i} className={`rps-dot ${h}`}>
                    {h === 'win' ? 'M' : h === 'lose' ? 'K' : 'S'}
                  </span>
                ))}
              </div>

              <div className="rps-actions">
                {RPS_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="rps-btn"
                    onClick={() => handleRpsPlay(key)}
                  >
                    <span className="rps-btn-emoji">{RPS_META[key].emoji}</span>
                    <span>{RPS_META[key].label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'fortune' && (
            <div className="game-card-panel">
              <h3 className="game-card-title">Keberuntungan Harian</h3>
              {fortune ? (
                <div className="fortune-card-lg" style={{ borderColor: fortune.accent }}>
                  <strong style={{ color: fortune.accent, fontSize: 19 }}>{fortune.tier}</strong>
                  <p style={{ fontSize: 14, lineHeight: 1.5, margin: '6px 0' }}>{fortune.message}</p>
                  <span className="badge">Barang hoki: {fortune.luckyItem}</span>
                </div>
              ) : (
                <div className="fortune-card-lg" style={{ opacity: 0.78 }}>
                  <span style={{ fontSize: 38 }}>🔮</span>
                  <p style={{ fontSize: 13.5, margin: '6px 0' }}>
                    Buka ramalan harianmu — {characterName} akan langsung berkomentar!
                  </p>
                </div>
              )}
              <button type="button" className="btn-candy btn-candy-blue" onClick={handleDrawFortune}>
                {fortune ? `Minta Komentar ${characterName}` : 'Buka Ramalan Hari Ini'}
              </button>
            </div>
          )}

          {tab === 'timer' && (
            <div className="game-card-panel">
              <h3 className="game-card-title">Timer Fokus</h3>
              <span className="game-card-sub">
                Tetap aktif meski kamu keluar dari layar ini atau masuk Mode Transparan.
              </span>
              <div className="timer-big-display">{mins}:{secs}</div>
              <div className="game-timer-bar">
                <div className="game-timer-bar-fill" style={{ width: `${timerPct}%` }} />
              </div>
              <div className="row" style={{ gap: 8 }}>
                {[5, 15, 25, 45].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`game-diff-pill ${timerDurationMin === m ? 'active' : ''}`}
                    onClick={() => onSelectTimerDuration(m)}
                    disabled={timerRunning}
                  >
                    {m}m
                  </button>
                ))}
              </div>
              <div className="row" style={{ gap: 10 }}>
                <button type="button" className="btn-candy btn-candy-pink" onClick={onToggleTimer}>
                  {timerRunning ? 'Jeda' : 'Mulai'}
                </button>
                <button type="button" className="btn-candy" onClick={onResetTimer}>
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const GameArenaOverlay = React.memo(GameArenaOverlayInner);
