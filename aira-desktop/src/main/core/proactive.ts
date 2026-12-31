export type ProactiveKind = 'opening' | 'silence_break' | 'random_thought';

const SILENCE_BREAK_MIN_MS = 270_000; // 4.5 menit
const SILENCE_BREAK_MAX_MS = 450_000; // 7.5 menit
const RANDOM_THOUGHT_MIN_MS = 630_000; // 10.5 menit
const RANDOM_THOUGHT_MAX_MS = 1_080_000; // 18 menit
const COOLDOWN_MS = 135_000;
const OPENING_DELAY_MS = 6_000;
const MAX_IGNORED = 3;

function randBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Proactive Manager (Port TypeScript bersih dari proactive_manager.py):
 * - Memberi Aira inisiatif menyapa duluan saat app dibuka atau user lama diam.
 * - Menggunakan `inputEpoch` agar sapaan yang keburu basi batal otomatis bila user
 *   mengetik/berbicara duluan.
 * - Berhenti otomatis setelah 3x diabaikan (tidak mengganggu/spam).
 */
export class ProactiveManager {
  private timer: ReturnType<typeof setInterval> | null = null;
  private openingTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private startedAt = 0;
  private lastUserActivityAt = 0;
  private lastPlaybackDoneAt = 0;
  private lastProactiveAt = 0;
  private userHasSpoken = false;
  private openingFired = false;
  private ignoredCount = 0;
  private inputEpoch = 0;
  private nextSilenceMs = randBetween(SILENCE_BREAK_MIN_MS, SILENCE_BREAK_MAX_MS);
  private nextThoughtMs = randBetween(RANDOM_THOUGHT_MIN_MS, RANDOM_THOUGHT_MAX_MS);

  constructor(
    private readonly isEnabled: () => boolean,
    private readonly isBusy: () => boolean,
    private readonly trigger: (kind: ProactiveKind, epoch: number) => void
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    const now = Date.now();
    this.startedAt = now;
    this.lastUserActivityAt = now;
    this.lastPlaybackDoneAt = now;

    this.openingTimer = setTimeout(() => {
      if (!this.running || this.openingFired || this.userHasSpoken || !this.isEnabled() || this.isBusy()) return;
      this.openingFired = true;
      this.lastProactiveAt = Date.now();
      this.ignoredCount++;
      this.trigger('opening', this.inputEpoch);
    }, OPENING_DELAY_MS);

    this.timer = setInterval(() => this.tick(), 15_000);
  }

  stop(): void {
    this.running = false;
    if (this.openingTimer) {
      clearTimeout(this.openingTimer);
      this.openingTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getInputEpoch(): number {
    return this.inputEpoch;
  }

  notifyUserInput(): void {
    this.inputEpoch++;
    this.userHasSpoken = true;
    this.ignoredCount = 0;
    const now = Date.now();
    this.lastUserActivityAt = now;
    this.lastPlaybackDoneAt = now;
    this.nextSilenceMs = randBetween(SILENCE_BREAK_MIN_MS, SILENCE_BREAK_MAX_MS);
    this.nextThoughtMs = randBetween(RANDOM_THOUGHT_MIN_MS, RANDOM_THOUGHT_MAX_MS);
  }

  notifyPlaybackDone(): void {
    this.lastPlaybackDoneAt = Date.now();
  }

  private tick(): void {
    if (!this.running || !this.isEnabled() || this.isBusy()) return;
    if (this.ignoredCount >= MAX_IGNORED) return;

    const now = Date.now();
    if (now - this.startedAt < 30_000) return;
    if (now - this.lastProactiveAt < COOLDOWN_MS) return;

    const quietSince = Math.max(this.lastUserActivityAt, this.lastPlaybackDoneAt);
    const quietMs = now - quietSince;

    if (quietMs >= this.nextThoughtMs) {
      this.lastProactiveAt = now;
      this.ignoredCount++;
      this.nextThoughtMs = randBetween(RANDOM_THOUGHT_MIN_MS, RANDOM_THOUGHT_MAX_MS);
      this.nextSilenceMs = randBetween(SILENCE_BREAK_MIN_MS, SILENCE_BREAK_MAX_MS);
      this.trigger('random_thought', this.inputEpoch);
    } else if (quietMs >= this.nextSilenceMs) {
      this.lastProactiveAt = now;
      this.ignoredCount++;
      this.nextSilenceMs = randBetween(SILENCE_BREAK_MIN_MS, SILENCE_BREAK_MAX_MS);
      this.trigger('silence_break', this.inputEpoch);
    }
  }
}
