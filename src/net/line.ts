// Friends start side by side on one line: where each of them stands, and how wide the ground is for them.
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
/** The row is bent, like that of runners in a long race: for each road and for 2, 3, 4 … carts, how many metres the first and the last stand further forward than the middle. Measured in simulated races, so that every place wins about equally often. */
const ENDS: readonly (readonly (readonly [left: number, right: number])[])[] = [
  [[-2.5, 2.5], [-3.9, 3.9], [0, 5.1], [1.5, 5.9], [2.9, 6.7], [4.1, 7.5], [5.3, 8.2], [6.5, 9], [7.7, 9.7]],
  [[1.1, -1.1], [4.6, 4], [5.6, 5.8], [6.7, 7.2], [7.7, 8.6], [7.5, 8.7], [7.3, 8.8], [7.1, 9], [6.9, 9.1]],
  [[-0.9, 0.9], [-1.1, 2.1], [2.4, 5.9], [2.2, 6], [2.1, 6], [3.8, 7], [5.5, 8], [6.5, 8.4], [7.5, 8.8]],
];

/** The road for a race among friends. Three and more get wide ground to start from. */
export function friendsTrack(road: number, mud: number, places: number): Track {
  const track = withMud(ROADS[road].track, mud);
  const { hold, taper, firmTaper, left } = GROUNDS[road];
  const half = ((places - 1) / 2) * GAP;
  const [first, last] = ENDS[road][places - 2];
  const row = Array.from({ length: places }, (_, i) => {
    const from = (i * GAP) / half - 1;
    return { back: Math.max(first, last) - ((first + last) / 2) * from ** 2 - ((last - first) / 2) * from, side: (from - left) * half };
  });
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

/** For 2, 3, 4 … carts the places from left to right, best first, as the same races showed: among few those outside get away best, among many the third from the left, with the straight way to the inside of the first bend. */
const WORTH = ['01', '012', '0312', '41023', '250134', '2361045', '21370465', '231487056', '2413895067'];
export const byWorth = (places: number) => [...WORTH[places - 2]].map(Number);
