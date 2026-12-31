import { describe, expect, it } from 'vitest';
import {
  ARM_STRETCH_MIN_INTERVAL_SEC,
  buildDefaultIdlePool,
  stripHorizontalRootMotion,
} from '../src/renderer/stage/vrmaMatrix';

describe('vrmaMatrix (port AiraActionMatrix.cs)', () => {
  it('base pool hanya memuat animasi tenang dan menyembunyikan nengokkanankiri di siklus biasa', () => {
    const p1 = buildDefaultIdlePool(1, 0);
    expect(p1).toContain('stand-idle-1');
    expect(p1).toContain('stand-idle-2');
    expect(p1).toContain('stand_breath-idle-4');
    expect(p1).toContain('neutral-idle');
    expect(p1).not.toContain('nengokkanankiri-idle-3');
    expect(p1).not.toContain('arm-streching-idle');
  });

  it('memunculkan nengokkanankiri hanya pada kelipatan siklus 8 dan arm-streching setelah jeda 15 menit', () => {
    const p8 = buildDefaultIdlePool(8, 30);
    expect(p8).toContain('nengokkanankiri-idle-3');
    expect(p8).not.toContain('arm-streching-idle');

    const pStretch = buildDefaultIdlePool(1, ARM_STRETCH_MIN_INTERVAL_SEC);
    expect(pStretch).toContain('arm-streching-idle');

    const p12 = buildDefaultIdlePool(12, 0);
    expect(p12).toContain('happy-idle-6');
    expect(p12).toContain('lihat semua badan-idle');
  });

  it('menghapus horizontal root motion dari klip walk/run tanpa mengganggu sit-to-stand', () => {
    const walkClip = {
      tracks: [
        {
          name: 'Normalized_Hips.position',
          values: new Float32Array([
            0.01, 0.9, 0.03,
            0.02, 0.94, 0.82,
            0.01, 0.89, 1.6,
          ]),
        },
      ],
    };
    const stripped = stripHorizontalRootMotion(walkClip, true);
    expect(stripped).toBe(true);
    expect(walkClip.tracks[0].values[2]).toBeCloseTo(0.03, 4);
    expect(walkClip.tracks[0].values[5]).toBeCloseTo(0.03, 4);
    expect(walkClip.tracks[0].values[8]).toBeCloseTo(0.03, 4);
    // Pantulan vertikal Y tetap utuh
    expect(walkClip.tracks[0].values[4]).toBeCloseTo(0.94, 4);

    const sitClip = {
      tracks: [
        {
          name: 'Normalized_Hips.position',
          values: new Float32Array([
            0.0, 0.51, 0.03,
            0.01, 0.9, 0.47,
          ]),
        },
      ],
    };
    expect(stripHorizontalRootMotion(sitClip, false)).toBe(false);
    expect(sitClip.tracks[0].values[5]).toBeCloseTo(0.47, 4);
  });
});
