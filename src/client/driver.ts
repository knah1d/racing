// The man on the cart: a farmer in a lungi and a genji, a gamcha round his head and a biri in his mouth.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { itemOf, POT } from '../net/attire.ts';
import type { Assets } from './assets.ts';
import { createFaces } from './faces.ts';
import { createCloths, createPrizes } from './finery.ts';
import { createDrape, createHinge, createLeg, createMoves } from './puppet.ts';
import { ball, bar, bone, model, type Vec } from './shapes.ts';

const SIZE = 0.94;
/** Where the stick runs through his right fist, in the space of that hand, and which way it points. His left hand is its mirror image. */
const GRIP = new THREE.Vector3(0.0805, 0.0259, -0.0046);
const STICK_WAY = new THREE.Vector3(0.0106, -0.2159, 0.9764);
/** From his wrist to the middle of his fist, and from there to the tip of the stick, in metres. */
const FIST = GRIP.x * SIZE;
const STICK = 1.25;
/** The corner of his mouth, in the space of his head. */
const LIPS = new THREE.Vector3(0.0456, 0.1033, 0.021);
const BIRI_WAY = new THREE.Vector3(0.0219, 0.9333, 0.3584);
const BIRI = 0.075;
/** How he stands on the planks, his left foot first: how far each foot is from where he was made, and which way its knee points. */
const STANCE: readonly [foot: Vec, knee: Vec][] = [[[0.03, 0, 0.1], [0.3, 0, 1]], [[-0.03, 0, -0.07], [-0.42, 0, 1]]];
/** The same in the air, and how far his toes point down there. */
const TUCKED: readonly [foot: Vec, tip: number][] = [[[-0.01, 0.34, -0.2], 0.75], [[0.0, 0.46, 0.16], 0.25]];
/** Nobody stands on a cart with straight legs. So far his hips are down, in metres. */
const STOOP = 0.035;
/** Where the reins are tied while nobody holds them, in the space of the cart. */
const HOOK: Vec = [0, 1.02, -2.25];

/** The captured moves he has. Of those that go somewhere: how many seconds and metres two steps take. */
export type Gait = 'walk' | 'stop' | 'run' | 'stand';
export const [WALK, RUN] = [{ seconds: 1.1333, metres: 1.514 * SIZE }, { seconds: 0.7667, metres: 2.357 * SIZE }];
/** How far he still goes while he stops, in metres, for every tenth of a second. */
export const STOPPING = [0, 0.1297, 0.2695, 0.4386, 0.5841, 0.7205, 0.8432, 0.966, 1.1064, 1.1889, 1.2442, 1.2949, 1.3323, 1.3559, 1.3726, 1.3823, 1.3867, 1.3886, 1.3893, 1.3899, 1.3908].map((way) => way * SIZE);

/** What he does before the race, while he is not riding yet. Shares go from 0 to 1, angles are in radians. */
export interface Act {
  /** Where his feet are, in the space of the cart: to its left, up, and ahead. And which way he faces, to the left. */
  at: Vec;
  facing: number;
  /** The captured move he is in, and for how many seconds. */
  gait: Gait;
  since: number;
  /** His legs do something else than in that move: how far, how much they are drawn up; and how far his hips are down, in metres. */
  free: number;
  tuck: number;
  crouch: number;
  /** His body, on top of all that: forwards, and round to his left. */
  lean: number;
  twist: number;
  /** His head: round to his left, and down. */
  look: number;
  nod: number;
  /** His face: how far one eyebrow is up, his lids are down, his mouth is drawn into a smile and open, and where he looks, 1 for far to his left. */
  brow: number;
  lids: number;
  smirk: number;
  mouth: number;
  eyes: number;
  /** The stick lies on his shoulder; both his arms are up; his left hand is at his lips; it has just thrown something away. */
  carry: number;
  aloft: number;
  lips: number;
  fling: number;
  /** Where his biri is. */
  biri: 'mouth' | 'hand' | 'gone';
  /** 1 when he rides as always. */
  riding: number;
}

/** Seconds after the call: the arm is back, the stick lands, it leaves again, the arm is home. */
const [BACK, LANDS, LEAVES, HOME] = [0.09, 0.16, 0.25, 0.6];
/** From one captured move into another, in seconds. */
const SLIDE = 0.22;
/** Between two blows while the player keeps calling: at least this long, in seconds. */
const AGAIN = 1.1;

const { smoothstep, clamp } = THREE.MathUtils;
const vector = () => new THREE.Vector3();

const [now, turn, world, above] = [vector(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
/** Turns a joint so that what points along `from` points along `to`; both are directions in the world. */
function swing(joint: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  turn.setFromUnitVectors(from.normalize(), to);
  joint.getWorldQuaternion(world).premultiply(turn);
  joint.quaternion.copy(joint.parent!.getWorldQuaternion(above).invert().multiply(world));
}
/** Turns a joint so that the next one lies in the given direction. */
function aim(joint: THREE.Object3D, next: THREE.Object3D, direction: THREE.Vector3): void {
  swing(joint, next.getWorldPosition(now).sub(joint.getWorldPosition(vector())), direction);
}

/** Prepares the man once. The returned function gives every cart its own. */
export function createDriverFactory({ models, images }: Assets) {
  const man = models.driver.scene;
  man.scale.setScalar(SIZE);
  const skin = new THREE.MeshStandardMaterial({ map: images.driver, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true });
  man.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = skin;
    o.castShadow = o.receiveShadow = true;
  });
  const base = new THREE.Group();
  base.add(man);
  const cloths = createCloths();
  /** Every lungi, made when somebody first wears it. */
  const lungis: THREE.MeshStandardMaterial[] = [];
  const lungi = (item: number) => (lungis[item] ??= Object.assign(skin.clone(), { map: cloths('lungi', item) }));
  const prizes = createPrizes(base);
  const putOn = createFaces(man, base.getObjectsByProperty('isSkinnedMesh', true)[0] as THREE.SkinnedMesh);

  const pose = (names: readonly string[], ways: Vec[]) => {
    ways.forEach((way, i) => aim(bone(base, names[i]), bone(base, names[i + 1]), new THREE.Vector3(...way).normalize()));
    return names.map((name) => bone(base, name).quaternion.clone());
  };
  const right = ['RightArm', 'RightForeArm', 'RightHand'] as const;
  const left = ['LeftArm', 'LeftForeArm', 'LeftHand'] as const;
  // x is his left, y up and z ahead.
  /** The same, with the stick pointing a given way. Forearm and wrist share the twist, as they do in a real arm. */
  const poseStick = (ways: Vec[], stick: Vec) => {
    pose(right, ways);
    const [fore, hand] = [bone(base, right[1]), bone(base, right[2])];
    const axis = hand.getWorldPosition(vector()).sub(fore.getWorldPosition(vector())).normalize();
    const flat = (v: THREE.Vector3) => v.addScaledVector(axis, -v.dot(axis)).normalize();
    const wanted = new THREE.Vector3(...stick).normalize();
    const is = flat(STICK_WAY.clone().transformDirection(hand.matrixWorld));
    const angle = Math.atan2(is.clone().cross(flat(wanted.clone())).dot(axis), is.dot(flat(wanted.clone())));
    const half = new THREE.Quaternion().setFromAxisAngle(axis, angle / 2).multiply(fore.getWorldQuaternion(new THREE.Quaternion()));
    fore.quaternion.copy(fore.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(half));
    hand.updateWorldMatrix(true, false);
    swing(hand, STICK_WAY.clone().transformDirection(hand.matrixWorld), wanted);
    return right.map((name) => bone(base, name).quaternion.clone());
  };
  const raised = poseStick([[-0.75, 0.2, 0.45], [0.15, 0.95, 0.15]], [0.1, 0.55, -0.8]);
  const resting = poseStick([[-0.38, -0.85, 0.2], [0.05, 0.05, 1]], [-0.05, 0.8, 0.6]);
  const reins = {
    middle: pose(left, [[0.22, -0.9, 0.3], [-0.42, 0.12, 1]]),
    right: pose(left, [[0.05, -0.85, 0.45], [-1, 0.1, 0.35]]),
    left: pose(left, [[0.5, -0.8, -0.35], [0.12, 0.05, 1]]),
  };

  // Both arms up, swinging the stick from side to side over his head.
  const cheers = {
    right: [poseStick([[-0.5, 0.8, 0.2], [-0.2, 0.95, 0.15]], [-0.8, 0.6, 0.1]), poseStick([[-0.3, 0.9, 0.2], [0.3, 0.9, 0.15]], [0.75, 0.65, 0.1])],
    left: [pose(left, [[0.55, 0.75, 0.25], [0.3, 0.95, 0.1]]), pose(left, [[0.35, 0.9, 0.2], [-0.15, 0.95, 0.2]])],
  };

  // For the film before the race: the stick on his shoulder, and what his left hand does with the biri.
  const shouldered = poseStick([[-0.32, -0.9, 0.22], [0.2, 0.72, 0.66]], [0.12, 0.42, -0.9]);
  const flung = pose(left, [[0.62, -0.05, 0.78], [0.5, 0.42, 0.76]]);
  const tasting = (() => {
    const [upper, fore, hand] = left.map((name) => bone(base, name));
    const [from, elbow, wrist] = [upper, fore, hand].map((joint) => joint.getWorldPosition(vector()));
    const to = bone(base, 'Head').localToWorld(LIPS.clone()).add(new THREE.Vector3(0.05, -0.045, 0.045)).sub(from);
    const [long, short] = [elbow.distanceTo(from), wrist.distanceTo(elbow) + FIST];
    const far = to.length();
    to.normalize();
    const bend = (long ** 2 - short ** 2 + far ** 2) / (2 * far);
    // His elbow hangs down and a little outwards.
    const side = new THREE.Vector3(0.55, -1, 0.1);
    side.addScaledVector(to, -side.dot(to)).normalize().multiplyScalar(Math.sqrt(Math.max(0, long ** 2 - bend ** 2)));
    const joint = to.clone().multiplyScalar(bend).add(side);
    return pose(left, [joint.toArray(), to.multiplyScalar(far).sub(joint).toArray()]);
  })();

  const stick = model([bar([0, -0.13, 0], [0, STICK / SIZE, 0], 0.013, 0x9a7236, 0.007)]);
  stick.position.copy(GRIP);
  stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), STICK_WAY.normalize());
  bone(base, 'RightHand').add(stick);
  // Thin where he holds it, wide at the glowing end, and tied with a red thread.
  const biri = model([
    bar([0, -0.012, 0], [0, BIRI, 0], 0.0038, 0x8a6236, 0.0066),
    bar([0, 0.012, 0], [0, 0.018, 0], 0.0052, 0xb02a24),
    ball([0, BIRI, 0], [0.0062, 0.005, 0.0062], 0xff6a1c),
  ]);
  biri.name = 'biri';
  biri.position.copy(LIPS);
  biri.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), BIRI_WAY.normalize());
  bone(base, 'Head').add(biri);

  /** `face` is the number of a rival; without it he has his own. */
  return function createDriver(paint: number, face = -1) {
    const object = clone(base);
    const moves = createMoves(object, models.driver.animations);
    const legs = (['Left', 'Right'] as const).map((side) => createLeg(object, side));
    const [hips, chest, head, jaw] = ['Hips', 'Spine1', 'Head', 'Jaw'].map((name) => createHinge(object, name));
    const [sight, lids, brows, tails, smile] = ['Sight', 'Lid', 'Brow', 'BrowOut', 'Smile'].map((name) => ['Left', 'Right'].map((side) => createHinge(object, side + name)));
    const root = bone(object, 'Root');
    const drape = createDrape(object, legs);
    const cloth = new THREE.MeshStandardMaterial({ map: cloths('gamcha', 0), color: paint, roughness: 1, side: THREE.DoubleSide, vertexColors: true });
    const loose = bone(object, 'gamcha-end');
    for (const part of [loose, bone(object, 'gamcha')]) {
      part.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = cloth;
      });
    }
    // The man and his lungi hang on the same joints, so these are only worked out once.
    const [body, skirt] = object.getObjectsByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh[];
    skirt.bind(body.skeleton, skirt.bindMatrix);
    skirt.material = lungi(0);
    if (face >= 0) putOn(object, body, face);
    const gamcha = bone(object, 'gamcha');
    const places = prizes.map((prize) => prize && bone(object, prize[0]));
    const won = prizes.map((prize) => prize && prize[1].clone());
    const hang = loose.quaternion.clone();
    const [arm, reinArm] = [right, left].map((names) => names.map((name) => bone(object, name)));
    const ember = bone(object, 'biri');
    const [shoulder, elbow, way] = [vector(), vector(), vector()];
    const struck = arm.map(() => new THREE.Quaternion());
    const waved = new THREE.Quaternion();

    /** Seconds since the last blow began. */
    let since = Infinity;
    let wait = AGAIN;
    let calling = false;
    /** The two of them take turns. */
    let ox = 0;
    let time = Math.random() * 9;
    let steering = 0;
    let speed = 0;
    /** What he has done last, if he is not simply riding, and the captured move he comes from, when he has just changed it. */
    let acting: Act | null = null;
    let before = { gait: 'stand' as Gait, since: 0, at: -Infinity };
    /** When that was. */
    let acted = 0;
    const hook = vector();

    /** Bends the arm so that the tip of the stick is at the target. */
    function reach(target: THREE.Vector3) {
      object.updateWorldMatrix(true, true);
      const [upper, fore, hand] = arm;
      upper.getWorldPosition(shoulder);
      const long = fore.getWorldPosition(vector()).distanceTo(shoulder);
      const short = hand.getWorldPosition(vector()).distanceTo(fore.getWorldPosition(vector())) + FIST;
      way.copy(target).sub(shoulder);
      const far = clamp(way.length() - STICK, 0.25, (long + short) * 0.985);
      way.normalize();
      // The elbow points down and a little outwards.
      const bend = (long ** 2 - short ** 2 + far ** 2) / (2 * far);
      const side = new THREE.Vector3(0, -1, 0).addScaledVector(way, way.y).normalize();
      elbow.copy(way).multiplyScalar(bend).addScaledVector(side, Math.sqrt(Math.max(0, long ** 2 - bend ** 2)));
      const wrist = way.clone().multiplyScalar(far).sub(elbow).normalize();
      aim(upper, fore, elbow.normalize());
      upper.updateWorldMatrix(false, true);
      aim(fore, hand, wrist);
      fore.updateWorldMatrix(false, true);
      swing(hand, now.copy(STICK_WAY).transformDirection(hand.matrixWorld), way);
    }

    /** Puts his feet where they belong on the planks, or draws them up. */
    function stand(tuck: number, share = 1) {
      legs.forEach((leg, i) => {
        const [[foot, knee], [raised, tip]] = [STANCE[i], TUCKED[i]];
        leg.to(leg.ankle.map((at, k) => at + foot[k] + (raised[k] - foot[k]) * tuck) as Vec, knee, tip * tuck, share);
      });
    }

    /** Puts his biri between his lips, takes it into his left hand from where it is, or hides it. */
    function hold(where: Act['biri']) {
      if (where === 'hand') reinArm[2].attach(ember);
      else {
        head.joint.add(ember);
        ember.position.copy(biri.position);
        ember.quaternion.copy(biri.quaternion);
      }
      ember.visible = where !== 'gone';
    }

    // On his cart his arms and legs have their own places, and the rest of them stays like this.
    moves.play('stand', 0);

    return {
      object,
      /** Puts on a lungi, a gamcha and what the last race left. */
      dress(look: number, prize: number) {
        const wrap = itemOf(look, 'gamcha');
        skirt.material = lungi(itemOf(look, 'lungi'));
        cloth.map = cloths('gamcha', wrap);
        cloth.color.set(wrap ? 0xffffff : paint);
        won.forEach((thing, i) => {
          thing?.removeFromParent();
          if (thing && i === prize) places[i]!.add(thing);
        });
        // There is no room for both on one head.
        gamcha.visible = loose.visible = prize !== POT;
      },
      /** His left fist, in the world, once he has been drawn into place. */
      fist(out: THREE.Vector3) {
        reinArm[2].localToWorld(out.copy(GRIP).setZ(-GRIP.z));
        return acting ? out.lerp(object.parent!.localToWorld(hook.set(...HOOK)), 1 - acting.riding) : out;
      },
      /** Where the biri burns. */
      ember: (out: THREE.Vector3) => ember.localToWorld(out.set(0, BIRI, 0)),
      /**
       * `urge` is the call to gallop, `pace` the speed in m/s, `turning` -1 (left) .. 1 (right), `joy` 1 for a winner at the finish.
       * `ride` is what the planks under him do: how far they push his knees together, in metres, and how far their front is up.
       * `target` gives the place to hit on either ox. Returns which one, in the frame in which the stick lands.
       */
      update(dt: number, urge: boolean, pace: number, turning: number, joy: number, ride: { crouch: number; pitch: number }, target: (out: THREE.Vector3, ox: number) => THREE.Vector3): number | null {
        time += dt;
        const before = since;
        since += dt;
        if (urge && (!calling || since > wait)) {
          since = 0;
          // Not quite evenly, so that four drivers never beat time together.
          wait = AGAIN + Math.random() * 0.5;
          ox = 1 - ox;
        }
        calling = urge;

        steering += (turning - steering) * Math.min(1, dt * 9);
        speed = pace;
        const gallop = smoothstep(pace, 7.3, 9);
        const blow = since < LANDS ? smoothstep(since, BACK, LANDS) ** 1.6 : 1 - smoothstep(since, LEAVES, HOME);
        const beat = time * 8;
        // He never stands quite still. What the planks do goes into his hips and his knees, and his eyes stay on the road.
        moves.play('stand', time, 1, !!acting);
        const lean = 0.05 + gallop * 0.12 + blow * 0.2 + ride.pitch * 0.8 - 0.1 * joy;
        hips.more(lean * 0.55, 0, 0);
        chest.more(lean * 0.45, -steering * 0.32 + Math.sin(beat) * 0.22 * joy, 0);
        head.more(0.06 - lean * 0.6 - 0.22 * joy, -steering * 0.3, 0);
        root.position.y -= (STOOP + clamp(ride.crouch * 1.4 + gallop * 0.06, -0.02, 0.17) + 0.07 * (1 - Math.abs(Math.cos(beat))) * joy) / SIZE;
        stand(0);
        const pulled = steering < 0 ? reins.left : reins.right;
        reinArm.forEach((joint, i) => joint.quaternion.slerpQuaternions(reins.middle[i], pulled[i], Math.min(1, Math.abs(steering) * 1.15)));

        // The arm goes back first, wherever it was.
        const lift = Math.max(gallop * (0.55 + Math.sin(time * 9) * 0.12), since < LANDS ? smoothstep(since, 0, BACK) : 0);
        if (blow > 0) {
          reach(target(vector(), ox));
          arm.forEach((joint, i) => struck[i].copy(joint.quaternion));
        }
        arm.forEach((joint, i) => {
          joint.quaternion.slerpQuaternions(resting[i], raised[i], lift);
          if (blow > 0) joint.quaternion.slerp(struck[i], blow);
        });
        if (joy > 0) {
          arm.forEach((joint, i) => joint.quaternion.slerp(waved.slerpQuaternions(cheers.right[0][i], cheers.right[1][i], 0.5 + 0.5 * Math.sin(beat)), joy));
          reinArm.forEach((joint, i) => joint.quaternion.slerp(waved.slerpQuaternions(cheers.left[0][i], cheers.left[1][i], 0.5 + 0.5 * Math.cos(beat)), joy));
          // He hops on the planks.
          object.position.y += Math.abs(Math.cos(beat)) * 0.13 * joy;
        }

        // The end of the gamcha flies up behind him.
        loose.quaternion.copy(hang);
        loose.rotateX(clamp(pace / 12, 0, 1) * 0.75 + Math.sin(time * (3 + pace * 0.7)) * (0.05 + pace * 0.012));
        return before < LANDS && since >= LANDS ? ox : null;
      },
      /** Lets him act instead of ride. Call after every `update`, with null while there is nothing to act. */
      act(now: Act | null) {
        const last = acting;
        acting = now;
        if (now) {
          const share = 1 - now.riding;
          // From one captured move he slides into the next, unless the film has just been cut.
          if (last && last.gait !== now.gait) before = { gait: last.gait, since: last.since, at: Math.hypot(last.at[0] - now.at[0], last.at[2] - now.at[2]) < 0.5 ? acted : -Infinity };
          const slid = (time - before.at) / SLIDE;
          if (slid < 1) moves.play(before.gait, before.since + time - before.at, share);
          moves.play(now.gait, now.since, share * smoothstep(slid, 0, 1));
          object.position.lerp(hook.set(...now.at), share);
          object.rotation.set(0, now.facing * share, object.rotation.z * now.riding);
          hips.more(now.lean * 0.5 * share, 0, 0);
          chest.more(now.lean * 0.5 * share, now.twist * share, 0);
          head.more(now.nod, now.look, 0);
          if (now.crouch) {
            // His hips go down or up, and a foot that stands stays where it is.
            const down = (now.crouch * share) / SIZE;
            for (const leg of legs) leg.keep();
            root.position.y -= down;
            for (const leg of legs) leg.back(down);
          }
          if (now.free) stand(now.tuck, now.free);

          arm.forEach((joint, i) => joint.quaternion.slerp(shouldered[i], now.carry * share).slerp(cheers.right[0][i], now.aloft * share));
          reinArm.forEach((joint, i) => joint.quaternion.slerp(tasting[i], now.lips * share).slerp(flung[i], now.fling * share).slerp(cheers.left[0][i], now.aloft * share));

          // One eyebrow goes up, most of all its end, the other one down a little.
          brows[0].move(0, 0.005 * now.brow, 0);
          tails[0].move(0, 0.01 * now.brow, 0);
          brows[1].move(0, -0.003 * now.brow, 0.001 * now.brow);
          for (const lid of lids) lid.move(0, -0.0092 * now.lids, 0.001 * now.lids);
          smile[0].move(0.006 * now.smirk, 0.009 * now.smirk, -0.004 * now.smirk);
          jaw.turn(0.2 * now.mouth, 0, 0);
          for (const eye of sight) eye.turn(0, 0.5 * now.eyes, 0);
          // Only now is his hand where the biri is.
          if (now.biri !== (last?.biri ?? 'mouth')) hold(now.biri);
          acted = time;
        } else if (last) {
          hold('mouth');
          for (const one of [jaw, ...sight]) one.turn(0, 0, 0);
          for (const one of [...brows, ...tails, ...lids, ...smile]) one.move(0, 0, 0);
          object.rotation.y = 0;
        }
        drape(clamp(speed / 10, 0, 1), time);
      },
      dispose: () => cloth.dispose(),
    };
  };
}
