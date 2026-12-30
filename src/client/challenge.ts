// Laps to race against: your own best one, kept on this phone, and a friend's, which comes in a link.
import { decodeGhost, encodeGhost, type Ghost } from '../sim/ghost.ts';
import { track } from '../sim/track.ts';
import { formatTime } from './hud.ts';
import { share } from './share.ts';
import { t } from './text.ts';

/** Longer than any room code. */
const letters = location.hash.length > 40 ? location.hash.slice(1) : '';

const read = (from: string, name: string): Ghost | null => {
  const ghost = decodeGhost(from, track);
  return ghost && { ...ghost, name: name || ghost.name || 'তোমার বন্ধু' };
};

/** The friend's lap this page was opened with. */
export const challenge = letters ? read(letters, '') : null;
/** Somebody sent a link, but it was cut off on the way. */
export const broken = !!letters && !challenge;

let own = read(localStorage.getItem('ghost') ?? '', 'নিজের ভূত');
/** Your best lap so far on a dry road: mud makes every road a different one. */
export const ownBest = () => own;

/** Keeps this lap if it is the best one. */
export function keepBest(lap: Ghost): void {
  if (lap.mud || (own && own.time <= lap.time)) return;
  const packed = encodeGhost(lap);
  localStorage.setItem('ghost', packed);
  own = read(packed, 'নিজের ভূত');
}

export function sendChallenge(button: HTMLElement, lap: Ghost): void {
  const text = t('এক পাক {time}! পারবি আমার ভূতকে হারাতে?', { time: formatTime(lap.time) });
  const url = `${location.origin}${location.pathname}#${encodeGhost(lap)}`;
  void share(button, text, url, `${text} ${url}`);
}
