import type { CharacterProfile } from './types';

export function resolveCharacterAvatar(
  ch: CharacterProfile,
  builtinAvatars: { aira: string | null; akari: string | null }
): string | null {
  if (ch.id === 'aira-default') return ch.thumbnailPath || builtinAvatars.aira;
  if (ch.id === 'akari-default') return ch.thumbnailPath || builtinAvatars.akari;
  return ch.thumbnailPath || null;
}
