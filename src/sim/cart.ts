// Pure ox cart simulation, advanced in fixed ticks. Client and server must run the
// same code, so keep rendering, wall-clock time and randomness out of here.
import { mudAt } from './mud.ts';
import { sinkAt, slipAt, windOn } from './river.ts';
import { fenceAt, halfAt, locate, wrapAngle, type Track, type TrackPosition } from './track.ts';

export const TICK_RATE = 60;
const DT = 1 / TICK_RATE;
const CHECKPOINTS = 8;

/** Handling knobs. Units are metres and seconds. */
export const TUNING = {
  trotSpeed: 7,
  gallopSpeed: 12,
  /** Top speed while the oxen are out of breath. */
  windedSpeed: 4.5,
  reverseSpeed: 1.2,
  pull: 4,
  slowing: 2.2,
  braking: 8,
  /** Share of normal speed kept when off the road. */
  fieldPace: 0.6,

  /** Seconds of galloping in a full breath. */
  gallopTime: 7,
  /** Seconds to get a full breath back at a trot, and at a stop. */
  recoverTime: 16,
  restTime: 8,
  /** Once out of breath, the oxen refuse to gallop until they have this much back. */
  secondWind: 0.3,

  tightestRadius: 5,
  maxTurnRate: 1,
  /** Sideways grip of the hooves: higher means tighter corners at a gallop. */
  hoofGrip: 11,
  steerRate: 2.6,
  steerReturnRate: 4,

  /** From the yoke to the axle. */
  poleLength: 3.6,
  /** How firmly the cart follows the oxen. Lower swings wider. */
  cartGripSlow: 7,
  cartGripGallop: 2.5,
  /** Sideways pull at which a wheel starts to lift, and at which it is fully up. */
  tiltStart: 7.5,
  tiltFull: 12.5,
  /** Speed lost per second with a wheel fully up. */
  tiltDrag: 5,

  /** Share of speed that deep mud takes away. */
  mudDrag: 0.42,

  /** Against other carts: the heavier one gives way less. */
  weight: 1,
  /** How fast a knock dies away, per second. */
  footing: 3.4,
  /** Share of the breath a gallop costs that is saved close behind another cart. */
  lee: 0.35,
};

/** The carts to choose from. They differ in how they win, not in how often. */
export const KINDS: readonly { name: string; trait: string; tuning: Readonly<typeof TUNING> }[] = [
  { name: 'গ্রামের গাড়ি', trait: 'সব রাস্তায় চলে', tuning: TUNING },
  { name: 'দৌড়ের গাড়ি', trait: 'জোরে ছোটে, সহজে উল্টায়', tuning: { ...TUNING, gallopSpeed: 12.6, pull: 4.4, gallopTime: 6.1, tiltStart: 6.4, tiltFull: 10.8, mudDrag: 0.58, weight: 0.8 } },
  { name: 'মালের গাড়ি', trait: 'কাদা-বালিতে আটকায় না', tuning: { ...TUNING, trotSpeed: 7.6, gallopSpeed: 11.2, pull: 3.5, tiltStart: 8.6, tiltFull: 14, mudDrag: 0.14, weight: 1.7 } },
  { name: 'ছইওয়ালা গাড়ি', trait: 'গরুর দম বেশি', tuning: { ...TUNING, gallopSpeed: 11.1, gallopTime: 10, recoverTime: 15.5, weight: 1.2 } },
];
/** The oxen in front of a cart, and by what they change it: the player's own; one that was won from কালু beside one of those; and both of his. Every strength has its price, or there would be nothing to choose. */
export const TEAMS: readonly Partial<Record<keyof typeof TUNING, number>>[] = [
  {},
  { gallopSpeed: 1.0125, mudDrag: 1.4 },
  { gallopSpeed: 1.025, mudDrag: 1.8 },
];
/** More than this, and a cart would stand still in deep mud. */
const MOST_DRAG = 0.7;
const TUNINGS = KINDS.map(({ tuning }) => TEAMS.map((by) => {
  const changed = { ...tuning };
  for (const knob of Object.keys(by) as (keyof typeof TUNING)[]) changed[knob] *= by[knob]!;
  return { ...changed, mudDrag: Math.min(MOST_DRAG, changed.mudDrag) };
}));
export const tuningOf = (cart: CartState) => TUNINGS[cart.kind][cart.team];
const MAX_FOLD = 1.2;

export interface CartInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1 (left) .. 1 (right) */
  steer: number;
  /** Urge the oxen into a gallop. */
  urge: boolean;
  /** Put the cart back on the centre line this tick. */
  reset: boolean;
}

export const NO_INPUT: Readonly<CartInput> = { throttle: 0, brake: 0, steer: 0, urge: false, reset: false };

/** For `called`: not yet, and already used for the start. */
export const SILENT = -1e6;
export const AWAY = 1e6;

export interface CartState {
  /** Which of the KINDS it is. */
  kind: number;
  /** Which of the TEAMS pulls it. */
  team: number;
  /** Position of the yoke, at the oxen's shoulders. */
  x: number;
  z: number;
  /** Where the oxen face. Radians; 0 faces +z and increasing turns left. */
  heading: number;
  speed: number;
  /** How hard the oxen are turning: -1 (full left) .. 1 (full right) */
  turn: number;
  /** Where the cart behind them faces. */
  cartHeading: number;
  /** How fast the cart is swinging, in radians per second. */
  cartSpin: number;
  /** -1 .. 1: positive lifts the left wheel, negative the right. */
  tilt: number;
  /** 0 (exhausted) .. 1 (fresh) */
  stamina: number;
  winded: boolean;
  offRoad: boolean;
  /** How deep in mud, sand or water the oxen and wheels are, 0..1. */
  mud: number;
  /** How another cart is still pushing it aside, in m/s. */
  shoveX: number;
  shoveZ: number;
  /** How hard it was just hit, 0..1. */
  jolt: number;
  /** 1 when close behind another cart, where the oxen tire more slowly. */
  shelter: number;
  /** The last bundle the oxen were given at the fair, counted over all laps; and ticks until the next one is held out there. */
  ate: number;
  chew: number;
  /** When the driver called the oxen for the start, by the clock of the race; or one of the two below. */
  called: number;
  /** 0 until the start line is first crossed. */
  lap: number;
  nextCheckpoint: number;
  lapTicks: number;
  lastLapTicks: number;
  bestLapTicks: number;
}

/** Places a cart on the starting grid; slot 0 is the front row. `ahead` is a head start, in metres. */
export function createCart(track: Track, slot = 0, kind = 0, ahead = 0, team = 0): CartState {
  // Start just behind the line, so crossing it begins lap 1. Whoever starts beyond it has begun that lap.
  const { samples, spacing } = track;
  const steps = Math.floor(ahead / spacing);
  const at = steps - Math.round((4 + Math.floor(slot / 2) * 8) / spacing);
  const start = samples[(samples.length + at) % samples.length];
  const rest = ahead - steps * spacing;
  const begun = Number(at >= 0);
  const right = slot % 2 ? -2 : 2;
  const heading = Math.atan2(start.tx, start.tz);
  return {
    kind,
    team,
    x: start.x + start.tx * rest - start.tz * right,
    z: start.z + start.tz * rest + start.tx * right,
    heading,
    speed: 0,
    turn: 0,
    cartHeading: heading,
    cartSpin: 0,
    tilt: 0,
    stamina: 1,
    winded: false,
    offRoad: false,
    mud: 0,
    shoveX: 0,
    shoveZ: 0,
    jolt: 0,
    shelter: 0,
    ate: 0,
    chew: 0,
    called: SILENT,
    lap: begun,
    nextCheckpoint: begun,
    lapTicks: 0,
    lastLapTicks: 0,
    bestLapTicks: 0,
  };
}

/** From the start line back to where everybody waits, in metres. */
export const WAITING = 4.5;

/** Places a cart in the row at the start: a straight one, parallel to the start line, so that nobody is ahead but by a head start of `ahead` metres. */
export function createInRow(track: Track, place: number, kind = 0, ahead = 0, team = 0): CartState {
  const { samples, spacing } = track;
  const steps = Math.floor(ahead / spacing);
  const { x, z, tx, tz } = samples[steps];
  const [on, side] = [ahead - steps * spacing - WAITING, track.row![place]];
  const heading = Math.atan2(tx, tz);
  return { ...createCart(track, 0, kind, ahead, team), x: x + tx * on - tz * side, z: z + tz * on + tx * side, heading, cartHeading: heading };
}

/** Where the middle of the axle is, on the ground. */
export function axlePosition(cart: CartState): { x: number; z: number } {
  return {
    x: cart.x - Math.sin(cart.cartHeading) * TUNING.poleLength,
    z: cart.z - Math.cos(cart.cartHeading) * TUNING.poleLength,
  };
}

/** Puts a stuck cart back on the centre line, stationary and facing forwards. */
function resetToTrack(cart: CartState, track: Track): void {
  const at = locate(track, cart.x, cart.z);
  cart.x = at.x;
  cart.z = at.z;
  cart.heading = cart.cartHeading = Math.atan2(at.tx, at.tz);
  cart.speed = cart.turn = cart.cartSpin = cart.tilt = cart.shoveX = cart.shoveZ = 0;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const approach = (from: number, to: number, step: number) => from + clamp(to - from, -step, step);

export function stepCart(cart: CartState, input: CartInput, track: Track): void {
  if (input.reset) resetToTrack(cart, track);
  pullCart(cart, input, track);
  steerOxen(cart, input);
  cart.x += (Math.sin(cart.heading) * cart.speed + cart.shoveX) * DT;
  cart.z += (Math.cos(cart.heading) * cart.speed + cart.shoveZ) * DT;
  const steadied = 1 - TUNING.footing * DT;
  cart.shoveX *= steadied;
  cart.shoveZ *= steadied;
  cart.jolt = Math.max(0, cart.jolt - 3 * DT);
  trailCart(cart);
  stayInsideFence(cart, track);
  countLaps(cart, track);
}

/** Speed and breath. */
function pullCart(cart: CartState, input: CartInput, track: Track): void {
  const T = tuningOf(cart);
  const braking = input.brake > 0;
  const galloping = input.urge && !cart.winded && !braking;
  let pace = cart.winded ? T.windedSpeed : galloping ? T.gallopSpeed : T.trotSpeed;
  if (cart.offRoad) pace *= T.fieldPace;
  pace *= 1 - T.mudDrag * cart.mud;
  const wind = track.bank ? windOn(cart.heading, cart.shelter) : { speed: 1, breath: 1 };
  pace *= wind.speed;

  let v = cart.speed;
  if (braking) {
    v = v > 0 ? Math.max(0, v - T.braking * input.brake * DT) : approach(v, -T.reverseSpeed, 1.5 * DT);
  } else {
    const target = input.urge ? pace : pace * input.throttle;
    const slowing = (cart.offRoad ? T.slowing * 2 : T.slowing) + T.mudDrag * cart.mud * 14;
    // Getting a heavy cart moving is quick; the last bit of speed takes longer.
    const pulling = T.pull * (1 - (0.5 * Math.max(0, v)) / T.gallopSpeed);
    v = approach(v, target, (target > v ? pulling : slowing) * DT);
  }
  if (v > 0) v = Math.max(0, v - T.tiltDrag * Math.abs(cart.tilt) * DT);
  cart.speed = v;

  // Pulling a cart through mud is hard work.
  const breath = galloping ? (-(1 + 1.4 * T.mudDrag * cart.mud) * (1 - T.lee * cart.shelter) * wind.breath) / T.gallopTime : 1 / (Math.abs(v) > 1 ? T.recoverTime : T.restTime);
  cart.stamina = clamp(cart.stamina + breath * DT, 0, 1);
  if (cart.stamina === 0) cart.winded = true;
  else if (cart.stamina >= T.secondWind) cart.winded = false;
}

function steerOxen(cart: CartState, input: CartInput): void {
  const T = tuningOf(cart);
  const easing = input.steer * cart.turn < 0 || Math.abs(input.steer) < Math.abs(cart.turn);
  cart.turn = approach(cart.turn, input.steer, (easing ? T.steerReturnRate : T.steerRate) * DT);
  const pace = Math.abs(cart.speed);
  const turnRate = Math.min(pace / T.tightestRadius, T.maxTurnRate, (T.hoofGrip * (1 - 0.35 * cart.mud)) / Math.max(pace, 1));
  cart.heading = wrapAngle(cart.heading - cart.turn * turnRate * Math.sign(cart.speed) * DT);
}

/** The cart follows its pole, but has weight: it is late into a turn and swings on after it. */
function trailCart(cart: CartState): void {
  const T = tuningOf(cart);
  const v = cart.speed;
  const fold = wrapAngle(cart.heading - cart.cartHeading);
  const pulled = (v / T.poleLength) * Math.sin(fold);
  const haste = Math.min(1, Math.abs(v) / T.gallopSpeed);
  // On mud the wheels slide, and the cart swings out.
  const grip = (T.cartGripSlow + (T.cartGripGallop - T.cartGripSlow) * haste) * (1 - 0.6 * cart.mud);
  cart.cartSpin += (pulled - cart.cartSpin) * grip * DT;
  const next = wrapAngle(cart.cartHeading + cart.cartSpin * DT);
  cart.cartHeading = wrapAngle(cart.heading - clamp(wrapAngle(cart.heading - next), -MAX_FOLD, MAX_FOLD));

  const sideways = v * cart.cartSpin;
  const lift = clamp((Math.abs(sideways) - T.tiltStart) / (T.tiltFull - T.tiltStart), 0, 1);
  cart.tilt += (Math.sign(sideways) * lift - cart.tilt) * 5 * DT;
}

const sideOf = (at: TrackPosition, { x, z }: { x: number; z: number }) => (z - at.z) * at.tx - (x - at.x) * at.tz;
const depthUnder = (track: Track, at: TrackPosition, side: number) => (track.bank ? sinkAt(track, at.along, side) : mudAt(track.mud, at.along, side));
/** Whoever gets over the edge of the bridge slips off it this fast, in metres per second. */
const SLIPPING = 6;

function stayInsideFence(cart: CartState, track: Track): void {
  const at = locate(track, cart.x, cart.z);
  let side = sideOf(at, cart);
  const wall = fenceAt(track, at.along, side);
  if (at.distance > wall) {
    const outX = (cart.x - at.x) / at.distance;
    const outZ = (cart.z - at.z) / at.distance;
    cart.x = at.x + outX * wall;
    cart.z = at.z + outZ * wall;
    // The oxen shy away: they lose speed by impact angle and turn along the fence.
    const into = (Math.sin(cart.heading) * outX + Math.cos(cart.heading) * outZ) * Math.sign(cart.speed);
    if (into > 0) {
      const forwards = Math.sin(cart.heading) * at.tx + Math.cos(cart.heading) * at.tz >= 0 ? 1 : -1;
      // Where the ground narrows, the fence runs inwards.
      const inwards = (fenceAt(track, at.along + 1, side) - wall) * forwards;
      const parallel = Math.atan2(at.tx * forwards + outX * inwards, at.tz * forwards + outZ * inwards);
      cart.heading = wrapAngle(cart.heading + wrapAngle(parallel - cart.heading) * 5 * DT);
      cart.speed -= cart.speed * into * 4 * DT;
    }
  }
  cart.offRoad = at.distance > halfAt(track, at.along, side) + 0.5;
  side = sideOf(at, cart);
  if (track.bank) {
    const slip = slipAt(at.along, side, SLIPPING * DT);
    cart.x -= at.tz * slip;
    cart.z += at.tx * slip;
    side += slip;
  }

  // The cart can also swing into the fence; that turns it on its pole.
  const axle = axlePosition(cart);
  const behind = locate(track, axle.x, axle.z);
  cart.mud = (depthUnder(track, at, side) + depthUnder(track, behind, sideOf(behind, axle))) / 2;
  const wallBehind = fenceAt(track, behind.along, sideOf(behind, axle));
  if (behind.distance > wallBehind) {
    const inside = wallBehind / behind.distance;
    const x = behind.x + (axle.x - behind.x) * inside;
    const z = behind.z + (axle.z - behind.z) * inside;
    cart.cartHeading = Math.atan2(cart.x - x, cart.z - z);
    cart.cartSpin = 0;
    cart.speed -= cart.speed * DT;
  }
}

/** Checkpoints must be reached in order, so laps cannot be cut or farmed. */
function countLaps(cart: CartState, track: Track): void {
  if (cart.lap > 0) cart.lapTicks++;
  const { along } = locate(track, cart.x, cart.z);
  if (Math.floor((along / track.length) * CHECKPOINTS) !== cart.nextCheckpoint) return;
  if (cart.nextCheckpoint === 0) {
    if (cart.lap > 0) {
      cart.lastLapTicks = cart.lapTicks;
      if (!cart.bestLapTicks || cart.lapTicks < cart.bestLapTicks) cart.bestLapTicks = cart.lapTicks;
    }
    cart.lap++;
    cart.lapTicks = 0;
  }
  cart.nextCheckpoint = (cart.nextCheckpoint + 1) % CHECKPOINTS;
}
