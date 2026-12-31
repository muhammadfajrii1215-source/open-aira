import { getLocalDateString } from './relationship';

export type DailyMissionId = 'chat5' | 'headpat1' | 'activity1';

export interface DailyMissionDef {
  id: DailyMissionId;
  title: string;
  target: number;
  xpReward: number;
}

export const DAILY_MISSIONS: DailyMissionDef[] = [
  { id: 'chat5', title: 'Ngobrol 5× hari ini', target: 5, xpReward: 20 },
  { id: 'headpat1', title: 'Elus kepala 1× hari ini', target: 1, xpReward: 15 },
  { id: 'activity1', title: 'Main Sambung 4 / Timer Fokus 1×', target: 1, xpReward: 25 },
];

export interface DailyMissionState {
  date: string;
  progress: Record<DailyMissionId, number>;
  claimed: Record<DailyMissionId, boolean>;
}

function getStorageKey(characterId: string, date = getLocalDateString()): string {
  return `open_aira_daily_missions_v1:${characterId}:${date}`;
}

export function loadDailyMissions(characterId: string): DailyMissionState {
  const date = getLocalDateString();
  const empty: DailyMissionState = {
    date,
    progress: { chat5: 0, headpat1: 0, activity1: 0 },
    claimed: { chat5: false, headpat1: false, activity1: false },
  };
  try {
    const raw = localStorage.getItem(getStorageKey(characterId, date));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DailyMissionState>;
    if (parsed.date !== date) return empty;
    return {
      date,
      progress: { ...empty.progress, ...(parsed.progress ?? {}) },
      claimed: { ...empty.claimed, ...(parsed.claimed ?? {}) },
    };
  } catch {
    return empty;
  }
}

export function saveDailyMissions(characterId: string, state: DailyMissionState): void {
  try {
    localStorage.setItem(getStorageKey(characterId, state.date), JSON.stringify(state));
  } catch {
    /* ignore storage errors */
  }
}

export function incrementDailyMission(
  characterId: string,
  missionId: DailyMissionId,
  amount = 1
): DailyMissionState {
  const cur = loadDailyMissions(characterId);
  const def = DAILY_MISSIONS.find((m) => m.id === missionId);
  if (!def) return cur;
  const nextVal = Math.min(def.target, (cur.progress[missionId] ?? 0) + amount);
  const next: DailyMissionState = {
    ...cur,
    progress: { ...cur.progress, [missionId]: nextVal },
  };
  saveDailyMissions(characterId, next);
  return next;
}

export function claimDailyMission(
  characterId: string,
  missionId: DailyMissionId
): { state: DailyMissionState; xpAwarded: number } {
  const cur = loadDailyMissions(characterId);
  const def = DAILY_MISSIONS.find((m) => m.id === missionId);
  if (!def || cur.claimed[missionId] || (cur.progress[missionId] ?? 0) < def.target) {
    return { state: cur, xpAwarded: 0 };
  }
  const next: DailyMissionState = {
    ...cur,
    claimed: { ...cur.claimed, [missionId]: true },
  };
  saveDailyMissions(characterId, next);
  return { state: next, xpAwarded: def.xpReward };
}
