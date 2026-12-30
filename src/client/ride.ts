// What shakes a cart. It has no springs: what gives is the bamboo it is built of, the ropes that tie it, and the necks that carry its yoke.
// None of this changes a race. It shows, and lets be heard, what the ground does to a cart that the rules have already moved.

/** The wheels are worked out in small, even steps, so that a slow phone shows the same ride as a fast one. */
const STEP = 1 / 240;
export const WHEEL_RADIUS = 0.78;
export const WHEEL_SIDE = 0.95;
/** A wheel in the air is pressed down by its own weight and by the bamboo above it. */
const FALL = 17;
/** Iron on earth hardly bounces. */
const BOUNCE = 0.16;
/** The hardest blow that is felt as one, in m/s. */
const HARDEST = 3.2;
/** How long the lantern under the planks is, with its handle, in metres; and how often a second it swings. */
const LAMP = 0.42;
const LAMP_SWING = Math.sqrt(9.8 / LAMP) / (Math.PI * 2);

/** How each kind of cart is built, in the order of KINDS: how often a second its body swings on the axle, and how soon that dies away. */
const BUILDS = [[3.4, 0.2], [4.2, 0.15], [2.5, 0.26], [3, 0.22]] as const;

interface Swing {
  at: number;
  speed: number;
}
/** Pulls something towards a place that moves itself. `quick` is in swings per second. */
function follow(swing: Swing, to: number, toSpeed: number, quick: number, damping: number): void {
  const stiff = quick * Math.PI * 2;
  swing.speed += ((to - swing.at) * stiff * stiff + (toSpeed - swing.speed) * 2 * damping * stiff) * STEP;
  swing.at += swing.speed * STEP;
}
const still = (): Swing => ({ at: 0, speed: 0 });

export interface Going {
  /** The speed of the axle, in m/s, and how fast the cart turns to the left, in radians per second. */
  speed: number;
  turning: number;
  /** The unevenness under the left and the right wheel, in metres. */
  ground: readonly [left: number, right: number];
  /** How far the cart is tipped over by its own swing, in radians; positive lifts the left wheel. */
  tipped: number;
  /** How far the yoke is above its place, in metres. */
  yoke: number;
  /** How fast others push the cart to its left, in m/s. */
  shoved: number;
  /** How hard the cart scratches along the fence, 0..1. */
  scraping: number;
  /** From the axle to the yoke, in metres. */
  pole: number;
}

export function createRide(kind: number) {
  const [quick, damping] = BUILDS[kind];
  const wheels = [0, 1].map(() => ({ ...still(), rest: 0, turned: 0, turns: 0 }));
  const [lift, roll, pitch, knees] = [still(), still(), still(), still()];
  const lamp = { ahead: still(), aside: still() };
  /** A wheel that the cart's own swing has lifted off the road: how high it hangs, and which one, 1 for the left. */
  const hung = { ...still(), side: 1 };
  const blows: [left: number, right: number] = [0, 0];
  let fresh = true;
  let was = 0;
  let before = 0;

  return {
    /** Left and right: how high each wheel stands on the ground under it, and how far it has turned. */
    wheels,
    /** How far the whole cart is tipped over, in radians; positive when the left wheel is up. */
    tipped: () => hung.side * Math.asin(Math.min(0.9, hung.at / (2 * WHEEL_SIDE))),
    /** The body on the axle, besides that: how high it is, how far it leans to the right, and how far its front is up. */
    lift, roll, pitch,
    /** How far the lantern swings ahead and to the left, in radians. */
    lamp,
    /** How much lower the driver is than when he stands straight. His knees take what they can. */
    crouch: () => lift.at - knees.at,
    /** How hard the left and the right wheel have just hit something, 0..1. */
    blows,
    update(dt: number, { speed, turning, ground, tipped, yoke, shoved, scraping, pole }: Going): void {
      const steps = Math.max(1, Math.round(dt / STEP));
      // A cart that has just been put down does not fall first.
      if (fresh) {
        wheels.forEach((wheel, i) => (wheel.at = wheel.rest = ground[i]));
        lift.at = knees.at = (ground[0] + ground[1]) / 2;
        fresh = false;
      }
      const held = 2 * WHEEL_SIDE * Math.sin(Math.abs(tipped));
      if (hung.at < 0.02 && tipped) hung.side = Math.sign(tipped);
      const wanted = Math.sign(tipped) === hung.side ? held : 0;
      const stood = wheels.map(({ rest }) => rest);
      blows.fill(0);
      // Being pushed throws the body over, once, not for as long as it goes on.
      roll.speed += (shoved - was) * 0.35 + (Math.random() - 0.5) * scraping * Math.sqrt(dt) * 7;
      was = shoved;
      // What hangs is left behind by whatever the cart does.
      lamp.ahead.speed -= Math.max(-0.5, Math.min(0.5, speed - before)) / LAMP;
      lamp.aside.speed -= (speed * turning * dt) / LAMP;
      before = speed;

      for (let step = 1; step <= steps; step++) {
        wheels.forEach((wheel, i) => {
          const rest = stood[i] + ((ground[i] - stood[i]) * step) / steps;
          const rising = (rest - wheel.rest) / STEP;
          wheel.rest = rest;
          wheel.speed -= FALL * STEP;
          wheel.at += wheel.speed * STEP;
          if (wheel.at > rest) return;
          const blow = rising - wheel.speed;
          wheel.at = rest;
          wheel.speed = rising + (blow > 0.5 ? blow * BOUNCE : 0);
          blows[i] = Math.max(blows[i], blow);
        });
        // The swing takes the wheel up gently, but lets it drop.
        hung.speed -= FALL * 0.6 * STEP;
        if (wanted > hung.at) hung.speed = Math.min(2, (wanted - hung.at) * 14);
        hung.at += hung.speed * STEP;
        if (hung.at <= 0) {
          if (hung.speed < -0.7) {
            const down = hung.side > 0 ? 0 : 1;
            blows[down] = Math.max(blows[down], -hung.speed);
            // The body goes on for a moment, and rocks.
            roll.speed += (hung.side * hung.speed * 0.4) / WHEEL_SIDE;
            lift.speed += hung.speed * 0.2;
          }
          hung.at = hung.speed = 0;
        }
        const [left, right] = wheels;
        follow(lift, (left.at + right.at) / 2, (left.speed + right.speed) / 2, quick, damping);
        follow(roll, (left.at - right.at) / (2 * WHEEL_SIDE), (left.speed - right.speed) / (2 * WHEEL_SIDE), quick * 1.15, damping);
        follow(pitch, (yoke - lift.at) / pole, 0, quick * 1.3, 0.5);
        follow(knees, lift.at, lift.speed, 1.5, 0.45);
        follow(lamp.ahead, 0, 0, LAMP_SWING, 0.1);
        follow(lamp.aside, 0, 0, LAMP_SWING, 0.1);
      }
      for (const i of [0, 1]) blows[i] = Math.min(1, Math.max(0, blows[i] - 0.45) / HARDEST);
      lamp.aside.speed += (blows[0] - blows[1]) * 2;
      lamp.ahead.speed += (blows[0] + blows[1]) * (lamp.ahead.at < 0 ? -1 : 1);

      wheels.forEach((wheel, i) => {
        // On the ground a wheel turns as fast as its own side of the cart goes; in the air it turns on as before.
        const rolling = (speed + turning * (i ? WHEEL_SIDE : -WHEEL_SIDE)) / WHEEL_RADIUS;
        if (wheel.at - wheel.rest < 0.012) wheel.turns += (rolling - wheel.turns) * (1 - Math.exp(-25 * dt));
        wheel.turned += wheel.turns * dt;
      });
    },
  };
}
