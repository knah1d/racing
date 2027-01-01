// The road over the river bank: one firm track winds through deep sand, a narrow bridge crosses
// a channel, and the wind never rests. All of it is the same in every race, so best laps compare.
import { fieldAt, type Track } from './track.ts';

/** The heading the wind blows towards, and the share of speed it gives or takes. */
export const WIND = 0;
const GUST = 0.16;
/** Share of the breath a gallop costs that the wind adds or saves. */
const TOIL = 0.35;
/** How much of a head wind another cart keeps off. */
const COVER = 0.85;

/** The firm track is this wide to either side. Beyond that the sand gets deep within the next bit. */
export const FIRM = 2.4;
const SHOULDER = 1.2;
const SAND = 0.55;
/** How far the firm track swings to either side of the road, and how often in a lap. */
const SWING = 3.6;
const SWINGS = 8;

/** The channel: metres along the lap to its middle, and half its width. */
export const FORD = { along: 601, half: 8 } as const;
/** The bridge over it. The firm track leads there. `half` is half of what carts can use of it, `reach` half its length. */
export const BRIDGE = { side: -SWING, half: 1, reach: 13 } as const;
/** From the middle of the bridge to a cart that wades beside it. */
const BESIDE = 2.9;

export const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** 1 on the bridge, and less and less on the way there. */
export const nearBridge = (along: number) => smooth((BRIDGE.reach + 14 - Math.abs(along - FORD.along)) / 14);

/** Where the firm track runs, in metres right of the middle of the road. It starts and ends in the middle, and runs straight over the bridge. */
export function firmLine({ length }: Track, along: number): number {
  const lap = (2 * Math.PI) / length;
  // Some swings are longer than others.
  const winding = SWING * Math.sin(SWINGS * lap * along - 0.8 * Math.sin(3 * lap * (along - FORD.along)));
  const near = nearBridge(along);
  return (winding * (1 - near) + BRIDGE.side * near) * smooth(along / 60) * smooth((length - along) / 60);
}

/** Whether a place is on the bridge. */
export const onBridge = (along: number, side: number) => Math.abs(along - FORD.along) < BRIDGE.reach && Math.abs(side - BRIDGE.side) <= BRIDGE.half;

/** How deep the water is, 0..1. */
const waterAt = (along: number, side: number) => (onBridge(along, side) ? 0 : smooth((FORD.half + 1 - Math.abs(along - FORD.along)) / 2));

/** What carts drive on. */
export type Ground = 'earth' | 'sand' | 'water' | 'planks';
export const groundAt = ({ bank }: Track, along: number, side: number): Ground =>
  !bank ? 'earth' : onBridge(along, side) ? 'planks' : waterAt(along, side) > 0.3 ? 'water' : 'sand';

/** How far the firm ground reaches to one side of that line: further where friends line up. */
export const firmAt = (track: Track, along: number, side: number) =>
  FIRM + (track.field ? track.field.firm[side < 0 ? 0 : 1] * fieldAt(track, along, track.field.firmTaper) : 0);

/** How deep hooves and wheels sink in, 0 (firm) .. 1. */
export function sinkAt(track: Track, along: number, side: number): number {
  if (onBridge(along, side)) return 0;
  return Math.max(waterAt(along, side), SAND * smooth((Math.abs(side - firmLine(track, along)) - firmAt(track, along, side)) / SHOULDER));
}

/** How far a cart slips aside at once, in metres to the right: off the edge of the bridge, or away from its posts. */
export function slipAt(along: number, side: number, most: number): number {
  const over = side - BRIDGE.side;
  if (Math.abs(along - FORD.along) >= BRIDGE.reach || Math.abs(over) <= BRIDGE.half || Math.abs(over) >= BESIDE) return 0;
  return Math.sign(over) * Math.min(most, BESIDE - Math.abs(over));
}

/** What the wind does to a cart with this heading, `shelter` 1 being close behind another: factors for its speed, and for the breath a gallop costs. */
export function windOn(heading: number, shelter: number): { speed: number; breath: number } {
  const behind = Math.cos(heading - WIND);
  const felt = behind < 0 ? behind * (1 - COVER * shelter) : behind;
  return { speed: 1 + GUST * felt, breath: 1 - TOIL * felt };
}
