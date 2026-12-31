/**
 * Aira VRMA Matrix — Port penuh dari AiraActionMatrix.cs (aira-saas-android)
 * Mengatur:
 * - Sistem Idle 3 Tingkat (Action saat bicara → Contextual Idle → Default Pool)
 * - Jeda minimum 15 menit (900 dtk) untuk arm-streching-idle
 * - Frekuensi siklus jarang untuk happy-idle-6 (6), nengokkanankiri-idle-3 (8),
 *   idle-stand-lihattangan (10), lihat semua badan-idle (12)
 * - Daftar one-shot exception & play-to-completion
 */

export const IDLE_TIMEOUT_MS = 15_000;
export const ARM_STRETCH_MIN_INTERVAL_SEC = 900; // 15 menit
export const FALLBACK_IDLE = 'stand-idle-1';

export const PLAY_TO_COMPLETION = new Set<string>([
  'northen-soul-floor',
  'stand-to-sit',
  'sit-to-stand',
]);

export const ONE_SHOT_EXCEPTIONS = new Set<string>([
  'dwarf-idle',
  'dwarf-idle-2',
  'sitting-disapproval',
  'sitting-gun-motion',
  'stand-to-sit',
  'sit-to-stand',
]);

export const ACTION_MATRIX: Record<string, string[]> = {
  diam: ['stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4'],
  ngobrol: ['head-nod-yes', 'hands-forward'],
  debat: ['talking-argue-2', 'angry-1', 'angry-2', 'hands-forward'],
  sedih: ['sad-1', 'sad-2', 'sad-rejected-3'],
  kaget: ['nengokkanankiri-idle-3', 'stand-idle-1'],
  malu: ['malu-1'],
  menyerang: ['angry-2'],
  bahagia: ['laughing-1', 'tepuktangan', 'happy-idle-5'],
  marah: ['talking-argue-2', 'angry-1', 'angry-2', 'dwarf-idle', 'angry-3'],
  jahil: ['laughing-1', 'tepuktangan', 'happy-idle-6'],
  ngeledek: ['angry-2', 'laughing-1'],
  iseng: ['laughing-1', 'head-nod-yes'],
  mikir: ['mikir-dong', 'stand-idle-1', 'stand_breath-idle-4'],
  santai: ['stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4', 'neutral-idle', 'oleng-idle'],
  stretch: ['arm-streching-idle', 'stand-idle-2'],
  observing: ['nengokkanankiri-idle-3', 'stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4'],
  bored: ['oleng-idle', 'stand-idle-2', 'stand_breath-idle-4'],
  ragebait_subtle: ['laughing-1', 'angry-2', 'happy-idle-6'],
  tsundere_malu: ['malu-1', 'stand-idle-1', 'stand-idle-2', 'dwarf-idle-2'],
  provoking_question: ['mikir-dong', 'stand-idle-1', 'nengokkanankiri-idle-3'],
};

export const IDLE_MATRIX: Record<string, string[]> = {
  diam: ['stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4'],
  debat: ['angry-1', 'stand-idle-2', 'stand_breath-idle-4'],
  sedih: ['sad-idle-7', 'stand-idle-1', 'stand_breath-idle-4'],
  kaget: ['stand-idle-1', 'stand_breath-idle-4', 'nengokkanankiri-idle-3'],
  malu: ['malu-1', 'stand-idle-2', 'stand_breath-idle-4'],
  menyerang: ['stand-idle-2', 'stand_breath-idle-4'],
  bahagia: ['happy-idle-5', 'happy-idle-6', 'stand-idle-1', 'stand_breath-idle-4'],
  ngobrol: ['stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4'],
  ragebait_subtle: ['happy3-idle', 'stand-idle-2', 'stand_breath-idle-4'],
  tsundere_malu: ['malu-1', 'stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4'],
  provoking_question: ['mikir-dong', 'stand-idle-1', 'stand_breath-idle-4', 'nengokkanankiri-idle-3'],
  santai: ['stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4', 'neutral-idle'],
  mikir: ['mikir-dong', 'stand-idle-1', 'stand_breath-idle-4'],
  bored: ['stand-idle-2', 'stand_breath-idle-4', 'oleng-idle'],
  jahil: ['happy-idle-6', 'stand-idle-1', 'stand_breath-idle-4'],
  iseng: ['stand-idle-1', 'stand_breath-idle-4'],
  ngeledek: ['stand-idle-2', 'stand_breath-idle-4'],
};

/**
 * Bangun pool Tier 3 (Default Idle) untuk siklus saat ini — sama persis dengan AiraActionMatrix.cs.
 */
export function buildDefaultIdlePool(cycle: number, timeSinceLastArmStretchSec = 0): string[] {
  const pool = [
    'stand-idle-1',
    'stand-idle-2',
    'stand_breath-idle-4',
    'neutral-idle',
    'orc-idle',
  ];

  if (timeSinceLastArmStretchSec >= ARM_STRETCH_MIN_INTERVAL_SEC) {
    pool.push('arm-streching-idle');
  }

  if (cycle % 6 === 0) pool.push('happy-idle-6');
  if (cycle % 8 === 0) pool.push('nengokkanankiri-idle-3');
  if (cycle % 10 === 0) pool.push('idle-stand-lihattangan');
  if (cycle % 12 === 0) pool.push('lihat semua badan-idle');

  return pool;
}

/**
 * Mengonversi klip VRMA dengan baked root-motion (mis. happy-walk, walk-1, slow-run)
 * menjadi In-Place agar karakter tidak teleport mundur tiap siklus loop berakhir.
 * Sumbu Y (pantulan langkah vertikal) tetap dipertahankan.
 */
export function stripHorizontalRootMotion(
  clip: { tracks: Array<{ name: string; values: ArrayLike<number> & { [index: number]: number } }> },
  forceInPlace = false
): boolean {
  let stripped = false;
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.position')) continue;
    const vals = track.values;
    const count = Math.floor(vals.length / 3);
    if (count < 2) continue;

    const x0 = vals[0];
    const z0 = vals[2];
    const xLast = vals[(count - 1) * 3];
    const zLast = vals[(count - 1) * 3 + 2];
    const drift = Math.hypot(xLast - x0, zLast - z0);

    if (!forceInPlace && drift <= 0.8) continue;

    const dx = xLast - x0;
    const denom = Math.max(1, count - 1);
    for (let i = 0; i < count; i++) {
      const base = i * 3;
      vals[base] = vals[base] - dx * (i / denom);
      // Y (base + 1) dibiarkan utuh untuk bounce langkah alami
      vals[base + 2] = z0;
    }
    stripped = true;
  }
  return stripped;
}
