// Laps to race against: your own best one, kept on this phone, and a friend's, which comes in a link.
import { decodeGhost, encodeGhost, type Ghost } from '../sim/ghost.ts';
import { ROADS } from '../sim/track.ts';
import { formatTime } from './hud.ts';
import { share } from './share.ts';
import { t } from './text.ts';

/** Longer than any room code. */
const letters = location.hash.length > 40 ? location.hash.slice(1) : '';

const read = (from: string, name: string): Ghost | null => {
  const ghost = decodeGhost(from);
  return ghost && { ...ghost, name: name || ghost.name || 'তোমার বন্ধু' };
};

/** The friend's lap this page was opened with. */
export const challenge = letters ? read(letters, '') : null;
/** Somebody sent a link, but it was cut off on the way. */
export const broken = !!letters && !challenge;

/** Where something is kept for each road. The village was there first. */
export const shelf = (what: string, road: number) => (road ? `${what}-${road}` : what);
const own = ROADS.map((_, road) => read(localStorage.getItem(shelf('ghost', road)) ?? '', 'নিজের ভূত'));
/** Your best lap so far on this road while it was dry: mud makes every road a different one. */
export const ownBest = (road: number) => own[road];

/** Keeps this lap if it is the best one. */
export function keepBest(lap: Ghost): void {
  const { road } = lap;
  const best = own[road];
  if (lap.mud || (best && best.time <= lap.time)) return;
  const packed = encodeGhost(lap);
  localStorage.setItem(shelf('ghost', road), packed);
  own[road] = read(packed, 'নিজের ভূত');
}

export function sendChallenge(button: HTMLElement, lap: Ghost): void {
  const text = t('{road}, এক পাক {time}! পারবি আমার ভূতকে হারাতে?', { road: t(ROADS[lap.road].name), time: formatTime(lap.time) });
  const url = `${location.origin}${location.pathname}#${encodeGhost(lap)}`;
  void share(button, text, url, `${text} ${url}`);
}
