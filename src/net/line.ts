// Everybody starts side by side on one line: where each of them stands, and how wide the ground is for them.
import { withMud } from '../sim/mud.ts';
import { ROADS, type Track } from '../sim/track.ts';

/** From the middle of one cart to the next, in metres. */
const GAP = 3;
/** For each road: how far the wide ground goes on past the line, over how many metres it narrows, and the firm part of it in sand. `left` is how far the middle of the row lies to the left, as a share of half its length. */
const GROUNDS = [
  { hold: 5, taper: 100, firmTaper: 100, left: 0.4 },
  { hold: 10, taper: 140, firmTaper: 290, left: 0.1 },
  { hold: 0, taper: 58, firmTaper: 58, left: 0.3 },
] as const;

/** So many places there are in a race against the computer. */
export const USUAL = 4;

/** The road for so many carts. Three and more get wide ground to start from. */
export function friendsTrack(road: number, mud: number, places: number): Track {
  const track = withMud(ROADS[road].track, mud);
  const { hold, taper, firmTaper, left } = GROUNDS[road];
  const half = ((places - 1) / 2) * GAP;
  const row = Array.from({ length: places }, (_, i) => i * GAP - (1 + left) * half);
  if (places < 3) return { ...track, row };
  // To the middle of whoever stands outermost, then to the edge of what is trodden and to the fence.
  const beyond = (width: number) => [1 + left, 1 - left].map((share) => Math.max(0, half * share + 1.6 - width)) as [number, number];
  return {
    ...track, row,
    field: { more: beyond(track.wallDistance - 1.4), firm: beyond(1.8), hold, taper, firmTaper },
    // No mud where the carts squeeze together.
    mud: track.mud?.filter(({ along, length }) => along - length > hold + taper + 5),
  };
}

/** For 2, 3, 4 … carts the places from left to right, best first, as simulated races showed: on a straight line those in the middle have the shortest way into the road. */
const WORTH = ['01', '102', '1203', '12304', '213405', '3245160', '34256170', '453621780', '4563729810'];
/** Of two carts the right one does better by the river, the left one elsewhere. */
export const byWorth = (places: number, road = 0) => [...(places === 2 && road === 1 ? '10' : WORTH[places - 2])].map(Number);
