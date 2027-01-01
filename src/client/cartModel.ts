import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { axlePosition, TUNING, type CartState } from '../sim/cart.ts';
import type { Ground } from '../sim/river.ts';
import { wrapAngle } from '../sim/track.ts';
import type { Assets } from './assets.ts';
import { GARLAND, itemOf } from '../net/attire.ts';
import { createDriverFactory, type Act } from './driver.ts';
import { createLantern } from './fairground.ts';
import { createNeckwear, createTrophies, createWheelFinery, paintHorns, splitHorns } from './finery.ts';
import { createNameBoard } from './nameBoard.ts';
import { createOx, HOOVES } from './ox.ts';
import { createRide, WHEEL_RADIUS, WHEEL_SIDE } from './ride.ts';
import type { Underfoot } from './rough.ts';
import { ball, bar, bone, model, paintedMaterial, shape, type Vec } from './shapes.ts';
import { canvasTexture } from './world.ts';

const AXLE = -TUNING.poleLength;
const MAX_TILT = 0.32;
/** Where the driver's feet are, on the front planks. */
export const STAND: Vec = [0, 1.02, -2.95];
const BESIDE_HIM: Vec = [-0.47, 1.02, -3.12];

/** A cart as it is shown, with what is under it. */
export interface Shown extends CartState {
  on?: Ground;
  /** How fast its body goes up and down, in m/s. */
  shaking?: number;
}

/** What the moving parts of a cart have just done to the ground, and to an ox. */
export interface Deeds {
  /** Where the stick has just landed. */
  crack: THREE.Vector3 | null;
  /** Where hooves have just come down. */
  steps: THREE.Vector3[];
  /** How hard the left and the right wheel have just hit something, 0..1, and where the wheels stand. */
  blows: readonly [left: number, right: number];
  wheels: readonly [left: THREE.Vector3, right: THREE.Vector3];
  /** How hard it scratches along the fence, 0..1. */
  scraping: number;
  /** How far the body is thrown up, in metres, and how fast, in m/s. */
  bounce: number;
  shaking: number;
  /** 1 when an ox has just breathed out, -1 in; and how worn out they are, 0..1. */
  air: number;
  tired: number;
}

export type Trophy = 'fridge' | 'calf' | 'bicycle' | 'television';
/** What each kind of cart can bring home, and where it stands: on the planks beside the driver, on the straw, or on the roof. */
const PLANKS = { at: [-0.42, 1.06, -3.9], things: ['fridge', 'calf', 'bicycle'] } as const;
const WINNINGS: readonly { at: Readonly<Vec>; things: readonly Trophy[] }[] = [
  PLANKS, PLANKS, { at: [0, 2.2, -4.15], things: ['television', 'bicycle'] }, { at: [0, 2.34, -4.2], things: ['television', 'bicycle'] },
];
/** `draw` is any whole number. */
export const trophyOf = (kind: number, draw: number): Trophy => WINNINGS[kind].things[draw % WINNINGS[kind].things.length];

/** The top of an ox's rump, from the middle of its team; and its mouth, from the bone in its head. */
const RUMP: Vec = [0.62, 1.4, -1.14];
const MOUTH = 0.16;
/** How high the lantern is tied under the end of the planks. */
const HOOK = 0.98;
/** Where the name hangs: on the end of the planks, above the lantern. */
const BOARD: Vec = [0, 1.3, -5.12];

/** From the pole to the middle of each ox, in metres; and how far that is behind the yoke. */
const BESIDE = 0.62;
const BEHIND = -0.42;
/** The coat of every ox, and how light it is. */
const COATS = {
  dhola: ['ox-white', 0xffffff], lalu: ['ox-brown', 0xffffff],
  tufan: ['ox-brown', 0x443735], jhor: ['ox-brown', 0x7a4c33], bura: ['ox-white', 0xb7ae9f], dhusor: ['ox-white', 0x989186],
  white: ['ox-white', 0xffffff], cream: ['ox-white', 0xc9c4bd], dark: ['ox-brown', 0x7d6a62], pale: ['ox-white', 0xe6dccb],
} as const;
export type Coat = keyof typeof COATS;
/** The two oxen in front of each cart, by its place on the grid: no two teams look the same. */
const YOKED: readonly (readonly [Coat, Coat])[] = [['tufan', 'jhor'], ['white', 'cream'], ['dark', 'pale'], ['dhola', 'lalu']];

const LEVEL: Underfoot = { wheels: [0, 0], oxen: [0, 0], fence: 1 };

const ROPE = 0xb9a27a;
const STICK = 0x9a7236;
const MUD = new THREE.Color(0x4a3423);

const { clamp } = THREE.MathUtils;

/** Soft shade on the ground right under a body, where light comes in from no side. Each blot is [x, z, half its width, half its length, how dark]. */
function createShade(width: number, length: number, blots: readonly (readonly number[])[]): THREE.Mesh {
  const map = canvasTexture(128, 128, (c) => {
    c.scale(128 / width, 128 / length);
    c.translate(width / 2, length / 2);
    for (const [x, z, w, l, dark] of blots) {
      c.save();
      c.translate(x, z);
      c.scale(w, l);
      const soft = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const [stop, share] of [[0, 1], [0.35, 0.82], [0.7, 0.28], [1, 0]]) soft.addColorStop(stop, `rgb(255 255 255 / ${share * dark})`);
      c.fillStyle = soft;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    }
  });
  // Above the lumps of the road, and drawn as if it lay on them.
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2).translate(0, 0.12, 0),
    new THREE.MeshBasicMaterial({ map, color: 0x1c120a, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
}

const shadows = (root: THREE.Object3D) =>
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });

const freeBones = (root: THREE.Object3D) =>
  root.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
  });

/** Prepares the shared parts once. The returned function builds one cart per driver. */
export function createCartFactory(assets: Assets) {
  const { models, images } = assets;
  const coats = Object.fromEntries(Object.entries(COATS).map(([name, [map, color]]) => [name, new THREE.MeshStandardMaterial({ map: images[map], color, roughness: 0.78 })])) as Record<Coat, THREE.MeshStandardMaterial>;
  models.ox.scene.rotation.y = -Math.PI / 2;
  shadows(models.ox.scene);
  models.ox.scene.updateMatrixWorld(true);
  models.ox.scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) splitHorns(o);
  });
  const horns = paintHorns();
  const NECK = 'DEF-spine010';
  const { bells, garland } = createNeckwear(bone(models.ox.scene, NECK));
  const trophies = createTrophies();
  /** A young bull. It looks about, like the oxen when they stand. */
  const createCalf = () => {
    const body = clone(models.ox.scene);
    body.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = [coats.lalu, horns[0]];
    });
    const calf = new THREE.Group();
    calf.add(body);
    calf.scale.setScalar(0.66);
    calf.rotation.y = -0.3;
    const mixer = new THREE.AnimationMixer(body);
    mixer.clipAction(THREE.AnimationClip.findByName(models.ox.animations, 'idle')!).play();
    return { calf, mixer };
  };

  shadows(models.cart.scene);
  const wheelFinery = createWheelFinery(WHEEL_RADIUS);
  const [bed, yoke, wheel] = ['bed', 'yoke', 'wheel'].map((name) => models.cart.scene.getObjectByName(name)!);

  const createDriver = createDriverFactory(assets);

  const ropes = model([
    ...[-0.92, -0.32, 0.32, 0.92].map((x) => bar([x, 1.42, 0.2], [x * 0.98, 0.98, 0.24], 0.018, STICK)),
    ...[-0.62, 0.62].map((x) => bar([x - 0.28, 0.99, 0.24], [x + 0.28, 0.99, 0.24], 0.016, ROPE)),
  ]);
  // Each rein is a thin tube, laid anew in every frame.
  const REIN = 9;
  const reinShape = () => {
    const tube = new THREE.CylinderGeometry(0.008, 0.008, 1, 4, REIN - 1, true).toNonIndexed();
    return shape(tube, ROPE);
  };
  const along = reinShape().attributes.position.array.filter((_, i) => i % 3 === 1).map((y) => Math.round((0.5 - y) * (REIN - 1)) / (REIN - 1));
  const round = reinShape().attributes.position.array.slice();

  // What makes each kind of cart look like itself, in the order of KINDS.
  const flag = new THREE.Shape([[0, 0], [-0.85, 0.2], [0, 0.42]].map(([x, y]) => new THREE.Vector2(x, y)));
  const colored = [-1, 1].flatMap((k) => [
    new THREE.ShapeGeometry(flag).rotateY(-Math.PI / 2).translate(k * 0.82, 2.72, -4.75),
    new THREE.BoxGeometry(0.05, 0.16, 2.1).translate(k * 0.86, 1.2, -3.75),
  ].map((part) => part.toNonIndexed()));
  const racing = model([-1, 1].flatMap((k) => [
    bar([k * 0.82, 1.1, -4.75], [k * 0.82, 3.2, -4.75], 0.022, STICK, 0.014),
    // Marigolds along both sides.
    ...Array.from({ length: 15 }, (_, i) => {
      const swag = Math.abs(((i / 14) * 2) % 1 - 0.5) * 0.5;
      return ball([k * 0.9, 1.32 + swag, -4.7 + i * 0.14], [0.065, 0.065, 0.065], i % 3 ? 0xf59a12 : 0xffd23a);
    }),
  ]));
  const sack = (at: Vec, turn: number, tone: number) => [
    shape(new THREE.SphereGeometry(1, 12, 9), tone, { scale: [0.52, 0.2, 0.3], turn: [0, turn, 0], at }),
    ball([at[0] + Math.cos(turn) * 0.52, at[1], at[2] - Math.sin(turn) * 0.52], [0.07, 0.07, 0.06], 0x8d7443),
  ];
  const load = model([
    ...[-4.65, -4.1, -3.6].flatMap((z, i) => [...sack([-0.42, 1.36, z], 0.1 - i * 0.12, 0xc2a26a), ...sack([0.45, 1.36, z + 0.05], Math.PI - 0.1 + i * 0.1, 0xb8965c)]),
    ...[-4.4, -3.85].flatMap((z, i) => sack([i ? 0.12 : -0.1, 1.68, z], i ? 0.25 : Math.PI - 0.2, 0xccae78)),
  ]);
  // Straw on top, for the oxen on the way.
  const straw = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.42, 1.1, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.62, 1.15).translate(0, 1.98, -4.15),
    new THREE.MeshLambertMaterial({ map: images.field, color: 0xf0cf86 }),
  );
  straw.castShadow = true;
  load.add(straw, model([-0.4, 0.4].map((x) => shape(new THREE.TorusGeometry(0.43, 0.018, 5, 20), ROPE, { turn: [0, Math.PI / 2, 0], scale: [1, 0.64, 1.15], at: [x, 1.98, -4.15] }))));
  const hood = new THREE.Group();
  const arch = new THREE.CylinderGeometry(1, 1, 1.75, 18, 1, true, -Math.PI / 2, Math.PI);
  const weave = images.bamboo.clone();
  weave.repeat.set(3, 2);
  hood.add(
    new THREE.Mesh(arch.rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: weave, roughness: 1, side: THREE.DoubleSide })),
    model([-0.87, 0, 0.87].map((z) => shape(new THREE.TorusGeometry(1.01, 0.035, 6, 18, Math.PI), STICK, { at: [0, 0, z] }))),
  );
  hood.scale.y = 1.12;
  hood.position.set(0, 1.2, -4.2);
  shadows(hood);
  const extras: readonly (THREE.Object3D | null)[] = [null, racing, load, hood];
  const bright = mergeGeometries(colored);
  const lantern = createLantern();
  const underOxen = createShade(3.4, 4, [-BESIDE, BESIDE].map((x) => [x, 0, 0.62, 1.35, 0.55]));
  underOxen.position.z = BEHIND + 0.5;
  const underCart = createShade(3, 5, [[0, 0, 1.15, 2.3, 0.5], ...[-WHEEL_SIDE, WHEEL_SIDE].map((x) => [x, 0, 0.17, 0.55, 0.5])]);
  underCart.position.z = AXLE;

  const [from, to] = [new THREE.Vector3(), new THREE.Vector3()];
  /** Hangs a rein between two points, `slack` metres lower in the middle. */
  function hang(rein: THREE.Mesh, slack: number): void {
    const { array } = rein.geometry.attributes.position;
    for (let i = 0; i < along.length; i++) {
      const t = along[i];
      const drop = slack * 4 * t * (1 - t);
      array[i * 3] = from.x + (to.x - from.x) * t + round[i * 3];
      // The ring stands upright, which is close enough for something as thin as a rope.
      array[i * 3 + 1] = from.y + (to.y - from.y) * t - drop + round[i * 3 + 2];
      array[i * 3 + 2] = from.z + (to.z - from.z) * t;
    }
    rein.geometry.attributes.position.needsUpdate = true;
  }

  // One pale thing from nose to tail. There is never more than one ghost, so it can all share this.
  const mist = new THREE.MeshLambertMaterial({
    color: 0xd8ecff, emissive: 0x5f9fd6, emissiveIntensity: 0.45, transparent: true, opacity: 0.45, side: THREE.DoubleSide, forceSinglePass: true,
  });

  /** `slot` is the place on the grid, which decides about the oxen. `ghostly` makes it see-through, and `face` is the number of the rival who drives it. */
  return function createCartModel(paint: number, kind: number, slot = 3, ghostly = false, face = -1) {
    const root = new THREE.Group();
    const color = new THREE.Color(paint);

    const team = new THREE.Group();
    const oxen = YOKED[slot % YOKED.length].map((name, i) => {
      const coat = coats[name];
      const body = clone(models.ox.scene);
      body.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = [coat, horns[0]];
      });
      const ox = createOx(body, models.ox.animations, !!i);
      ox.object.position.set(i ? -BESIDE : BESIDE, 0, BEHIND);
      team.add(ox.object);
      return { ox, body, coat, bell: null as THREE.Mesh | null, flowers: garland.clone() };
    });
    /** Lies on their shoulders, and goes up and down with them. */
    const beam = new THREE.Group();
    beam.add(yoke.clone(), ropes.clone());
    team.add(beam);

    const hinge = new THREE.Group();
    const [axle, frame, tipping] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    // The body swings about the axle.
    tipping.position.set(0, -WHEEL_RADIUS, -AXLE);
    frame.add(tipping);
    hinge.add(axle, frame);
    const painted = new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide });
    const wheels = [1, -1].map((side) => {
      const copy = wheel.clone();
      copy.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material.name === 'paint') o.material = painted;
      });
      // Mirrored, so that the painted face is on the outside of both wheels.
      const holder = new THREE.Group();
      holder.position.x = side * WHEEL_SIDE;
      holder.scale.x = side;
      holder.add(copy);
      return holder;
    });
    const driver = createDriver(paint, face);
    driver.object.position.set(...STAND);
    const reins = oxen.map(() => {
      const rein = new THREE.Mesh(reinShape(), paintedMaterial);
      rein.frustumCulled = false;
      root.add(rein);
      return rein;
    });
    axle.add(...wheels);
    tipping.add(bed.clone(), driver.object);
    const extra = extras[kind];
    if (extra) tipping.add(extra.clone());
    if (extra === racing) {
      const flags = new THREE.Mesh(bright, painted);
      flags.castShadow = true;
      tipping.add(flags);
    }
    const board = createNameBoard(paint);
    board.object.position.set(...BOARD);
    const seat = new THREE.Group();
    seat.position.set(...BESIDE_HIM);
    tipping.add(board.object, seat);
    root.add(team, hinge);
    const lamp = lantern.clone();
    lamp.position.set(0, HOOK, -4.95);
    lamp.visible = false;
    const [swinging, pool] = ['lamp', 'pool'].map((name) => lamp.getObjectByName(name)!);
    hinge.add(lamp);
    if (ghostly) {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.material = mist;
        o.castShadow = o.receiveShadow = false;
      });
    } else {
      team.add(underOxen.clone());
      hinge.add(underCart.clone());
    }

    const tied: (THREE.Mesh | null)[] = [null, null];
    let trophy: THREE.Object3D | null = null;
    let calf: THREE.AnimationMixer | null = null;
    let dressed = '';
    let glad = 0;
    let dirt = 0;
    const ride = createRide(kind);
    let act: Act | null = null;
    let was: CartState | null = null;
    let plain = false;
    /** The height of the ground under the oxen and under the axle. */
    let ground: [front: number, back: number] | null = null;
    const across = new THREE.Vector3();
    const shoulders = oxen.map(({ ox }) => team.worldToLocal(ox.withers(new THREE.Vector3())).y);
    const deeds: Deeds = { crack: null, steps: [], blows: ride.blows, wheels: [new THREE.Vector3(), new THREE.Vector3()], scraping: 0, bounce: 0, shaking: 0, air: 0, tired: 0 };
    const rump = (out: THREE.Vector3, ox: number) => team.localToWorld(out.set(ox ? -RUMP[0] : RUMP[0], RUMP[1], RUMP[2]));
    return {
      object: root,
      kind,
      /** The planks to the right of the driver, for somebody who rides along. */
      seat,
      /** Only for a ghost: 0 (gone) .. 1. */
      fade: (strength: number) => (mist.opacity = 0.45 * strength),
      /** Lights the lantern when it is dark. */
      light(night: boolean) {
        lamp.visible = night && !ghostly;
        board.light(night);
      },
      /** Puts other oxen in front of the cart. Cheap to call when they are there already. */
      yoke(pair: readonly [Coat, Coat]) {
        oxen.forEach((one, i) => {
          if (one.coat !== coats[pair[i]]) [one.coat, dressed] = [coats[pair[i]], ''];
        });
      },
      /** Writes the driver's name on the back of the cart. */
      sign: board.write,
      /** Puts on what the driver has chosen, and what the last race left. `won` picks what the cart carries home, if anything. Cheap to call when nothing changes. */
      dress(look: number, prize: number, won: number | null = null) {
        const now = `${look} ${prize} ${won}`;
        if (now === dressed) return;
        dressed = now;
        for (const one of oxen) {
          one.body.traverse((o) => {
            if (o instanceof THREE.SkinnedMesh) o.material = [one.coat, horns[itemOf(look, 'horns')]];
          });
          one.bell?.removeFromParent();
          one.bell = bells[itemOf(look, 'bells')]?.clone() ?? null;
          if (one.bell) one.ox.neck.add(one.bell);
          if (prize === GARLAND) one.ox.neck.add(one.flowers);
          else one.flowers.removeFromParent();
        }
        if (trophy) {
          freeBones(trophy);
          trophy.removeFromParent();
          trophy = calf = null;
        }
        if (won !== null) {
          const name = trophyOf(kind, won);
          if (name === 'calf') ({ calf: trophy, mixer: calf } = createCalf());
          else trophy = trophies[name].clone();
          trophy.position.set(...WINNINGS[kind].at);
          tipping.add(trophy);
        }
        wheels.forEach((w, i) => {
          tied[i]?.removeFromParent();
          tied[i] = wheelFinery[itemOf(look, 'wheels')]?.clone() ?? null;
          if (tied[i]) w.add(tied[i]!);
        });
        driver.dress(look, prize);
      },
      /** Where the smoke of the driver's biri rises. */
      ember: driver.ember,
      /** Whether he has a biri in his mouth or his hand. */
      smokes: () => act?.biri !== 'gone',
      /** Lets the driver do something else than ride, for as long as it is not null. */
      play: (next: Act | null) => void (act = next),
      /** Somebody has jumped onto the cart from its left, or from its right for -1. */
      board(side: number) {
        ride.lift.speed -= 1.5;
        ride.roll.speed -= side * 0.8;
        for (const { ox } of oxen) ox.kick = 1;
      },
      /** Above the driver's head. */
      crown: (out: THREE.Vector3) => driver.object.localToWorld(out.set(0, 1.85, 0)),
      /**
       * `heightAt` tells how high the ground is where it is not flat, `under` how uneven it is, `urge` is the call to gallop,
       * `joy` 1 for a winner at the finish. Returns what has just happened; it is used again next time.
       */
      update(cart: Shown, dt: number, heightAt?: (x: number, z: number) => number, under: Underfoot = LEVEL, urge = false, joy = 0): Deeds {
        const back = axlePosition(cart);
        const now = [cart, back].map(({ x, z }) => heightAt?.(x, z) ?? 0) as [number, number];
        // Not at once, or carts would jump where the bridge begins.
        const settled = 1 - Math.exp(-13 * dt);
        ground = ground ? [ground[0] + (now[0] - ground[0]) * settled, ground[1] + (now[1] - ground[1]) * settled] : now;
        // Hooves and wheels sink in, and come out of mud brown. The river washes them.
        root.position.set(cart.x, ground[0] - 0.09 * cart.mud, cart.z);
        root.quaternion.setFromAxisAngle(across.set(Math.cos(cart.cartHeading), 0, -Math.sin(cart.cartHeading)), Math.asin((ground[1] - ground[0]) / -AXLE));
        dirt = clamp(dirt + dt * (cart.on === 'earth' ? cart.mud * 0.9 - 0.02 : -0.4 * cart.mud), 0, 0.8);
        painted.color.copy(color).lerp(MUD, dirt);
        const fold = wrapAngle(cart.heading - cart.cartHeading);
        // The oxen lean a little towards the cart, which keeps the pole between them.
        team.rotation.y = cart.heading - fold * 0.35;
        hinge.rotation.y = cart.cartHeading;

        glad += (joy - glad) * Math.min(1, dt * 7);
        calf?.update(dt);
        const change = (one: number, other = one) => (was && dt > 0 ? (one - other) / dt : 0);
        const push = change(cart.speed, was?.speed);
        /** To the left, in radians per second. */
        const swing = clamp(change(wrapAngle(cart.heading - (was?.heading ?? cart.heading)), 0), -1.6, 1.6);
        const aside = (heading: number) => cart.shoveX * Math.cos(heading) - cart.shoveZ * Math.sin(heading);
        const calling = urge && !cart.winded;
        deeds.steps.length = 0;
        deeds.scraping = under.fence < 0.04 ? Math.min(1, Math.abs(cart.speed) / 9) : 0;
        oxen.forEach(({ ox }, i) => {
          // The outer one of the two has further to go.
          const pace = cart.speed && cart.speed - swing * (i ? -BESIDE : BESIDE);
          const landed = ox.update(dt, { pace, push, turn: cart.turn, urge: calling, winded: cart.winded, stamina: cart.stamina, mud: cart.mud, shoved: aside(cart.heading), joy: glad, floor: under.oxen[i] });
          for (const hoof of landed) deeds.steps.push(ox.object.localToWorld(new THREE.Vector3(HOOVES[hoof][0], 0, HOOVES[hoof][1])));
        });
        // The yoke lies on their shoulders, and the cart hangs on the yoke.
        const [left, right] = oxen.map(({ ox }, i) => team.worldToLocal(ox.withers(across)).y - shoulders[i]);
        beam.position.y = (left + right) / 2;
        beam.rotation.z = Math.atan((left - right) / (2 * BESIDE));

        ride.update(dt, { speed: cart.speed * Math.cos(fold), turning: cart.cartSpin, ground: under.wheels, tipped: cart.tilt * MAX_TILT, yoke: beam.position.y, shoved: aside(cart.cartHeading), scraping: deeds.scraping, pole: -AXLE });
        const [one, other] = ride.wheels;
        Object.assign(deeds, { bounce: ride.crouch(), shaking: Math.abs(ride.lift.speed), air: oxen[0].ox.air, tired: oxen[0].ox.tired });
        const tip = ride.tipped();
        const lean = tip + (one.at - other.at) / (2 * WHEEL_SIDE);
        // It tips over the rim of whichever wheel is still on the ground.
        const over = -WHEEL_RADIUS * Math.sin(tip) - Math.sign(tip) * WHEEL_SIDE * (1 - Math.cos(tip));
        const high = WHEEL_RADIUS * Math.cos(tip) + WHEEL_SIDE * Math.sin(Math.abs(tip));
        axle.position.set(over, high + (one.at + other.at) / 2, AXLE);
        axle.rotation.z = lean;
        // Wooden wheels never sit quite straight on their axle.
        wheels.forEach((w, i) => w.rotation.set(ride.wheels[i].turned, 0, 0.016));
        frame.position.set(over, high + ride.lift.at, AXLE);
        frame.rotation.set(-ride.pitch.at, 0, tip + ride.roll.at);
        board.rattle(ride.lift.speed);
        if (lamp.visible) {
          const { ahead, aside } = ride.lamp;
          lamp.position.y = HOOK + ride.lift.at;
          swinging.rotation.set(-ahead.at, 0, aside.at);
          // Its light stays flat on the road.
          pool.position.set(aside.at * 0.5, 0.11 - lamp.position.y, ahead.at * 0.5);
        }
        wheels.forEach((w, i) => w.getWorldPosition(deeds.wheels[i]).setY(root.position.y + ride.wheels[i].at));

        // He stays upright, whatever the planks under him do.
        driver.object.rotation.z = -frame.rotation.z * 0.8;
        driver.object.position.set(...STAND);
        const landed = driver.update(dt, calling, Math.abs(cart.speed), cart.turn, glad, { crouch: ride.crouch(), pitch: ride.pitch.at }, rump);
        if (landed !== null) oxen[landed].ox.kick = 1;
        driver.act(act);
        deeds.crack = landed === null ? null : rump(new THREE.Vector3(), landed);
        was = { ...cart };

        reins.forEach((rein, i) => {
          const side = i ? -1 : 1;
          root.worldToLocal(driver.fist(from));
          root.worldToLocal(oxen[i].ox.muzzle.getWorldPosition(to));
          to.x += side * MOUTH * Math.cos(team.rotation.y);
          to.z -= side * MOUTH * Math.sin(team.rotation.y);
          // Pulling one way tightens that rein and lets the other hang.
          hang(rein, 0.05 + Math.max(0, side * cart.turn) * 0.32);
        });
        return deeds;
      },
      /** For whoever is not among the nearest: no shadow but the dark ground under them, and no reins. */
      simplify(on: boolean, far: boolean) {
        for (const rein of reins) rein.visible = !far;
        if (on === plain) return;
        plain = on;
        root.traverse((o) => {
          if (!(o instanceof THREE.Mesh) || !(o.castShadow || o.userData.casts)) return;
          o.userData.casts = true;
          o.castShadow = !on;
        });
      },
      /** Only moves it along, between two updates. */
      glide(cart: Shown) {
        root.position.x = cart.x;
        root.position.z = cart.z;
        team.rotation.y = cart.heading - wrapAngle(cart.heading - cart.cartHeading) * 0.35;
        hinge.rotation.y = cart.cartHeading;
      },
      /** Frees what belongs to this cart alone. Shapes and coats are shared. */
      dispose() {
        freeBones(root);
        painted.dispose();
        board.dispose();
        for (const rein of reins) rein.geometry.dispose();
        driver.dispose();
      },
    };
  };
}
