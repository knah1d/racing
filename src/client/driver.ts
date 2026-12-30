// The man on the cart: a farmer in a lungi and a genji, a gamcha round his head and a biri in his mouth.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { itemOf, POT } from '../net/attire.ts';
import type { Assets } from './assets.ts';
import { createCloths, createPrizes } from './finery.ts';
import { ball, bar, bone, model, type Vec } from './shapes.ts';

const SIZE = 0.92;
/** Where the stick runs through his right fist, in the space of that hand, and which way it points. */
const GRIP = new THREE.Vector3(0.0117, 0.068, 0.021);
const STICK_WAY = new THREE.Vector3(0.9695, -0.0968, -0.2251);
/** From his fist to the tip, in metres. */
const STICK = 1.25;
/** The corner of his mouth, in the space of his head. */
const LIPS = new THREE.Vector3(0.017, 0.037, 0.126);
const BIRI_WAY = new THREE.Vector3(0.358, -0.113, 0.927);
const BIRI = 0.075;

/** Seconds after the call: the arm is back, the stick lands, it leaves again, the arm is home. */
const [BACK, LANDS, LEAVES, HOME] = [0.09, 0.16, 0.25, 0.6];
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
  man.rotation.y = Math.PI / 2;
  man.scale.setScalar(SIZE);
  const skin = new THREE.MeshStandardMaterial({ map: images.driver, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true });
  man.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = skin;
    o.castShadow = o.receiveShadow = true;
  });
  const base = new THREE.Group();
  base.add(man);
  const cloths = createCloths(images);
  /** The man in each lungi, made when somebody first wears it. */
  const skins = [skin];
  const prizes = createPrizes(base);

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

  return function createDriver(paint: number) {
    const object = clone(base);
    const cloth = new THREE.MeshStandardMaterial({ map: images.driver, color: paint, roughness: 1, side: THREE.DoubleSide, vertexColors: true });
    const loose = bone(object, 'gamcha-end');
    for (const part of [loose, bone(object, 'gamcha')]) {
      part.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = cloth;
      });
    }
    const body: THREE.SkinnedMesh[] = [];
    object.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) body.push(o);
    });
    const gamcha = bone(object, 'gamcha');
    const places = prizes.map((prize) => prize && bone(object, prize[0]));
    const won = prizes.map((prize) => prize && prize[1].clone());
    const hang = loose.quaternion.clone();
    const [arm, reinArm] = [right, left].map((names) => names.map((name) => bone(object, name)));
    const [chest, head] = ['Spine1', 'Head'].map((name) => {
      const joint = bone(object, name);
      return { joint, straight: joint.quaternion.clone() };
    });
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
    let time = 0;
    let steering = 0;

    /** Bends the arm so that the tip of the stick is at the target. */
    function reach(target: THREE.Vector3) {
      object.updateWorldMatrix(true, true);
      const [upper, fore, hand] = arm;
      upper.getWorldPosition(shoulder);
      const long = fore.getWorldPosition(vector()).distanceTo(shoulder);
      const short = hand.getWorldPosition(vector()).distanceTo(fore.getWorldPosition(vector())) + GRIP.y * SIZE;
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

    return {
      object,
      /** Puts on a lungi, a gamcha and what the last race left. */
      dress(look: number, prize: number) {
        const [lungi, wrap] = [itemOf(look, 'lungi'), itemOf(look, 'gamcha')];
        skins[lungi] ??= Object.assign(skin.clone(), { map: cloths('lungi', lungi) });
        for (const mesh of body) mesh.material = skins[lungi];
        cloth.map = cloths('gamcha', wrap);
        cloth.color.set(wrap ? 0xffffff : paint);
        won.forEach((thing, i) => {
          thing?.removeFromParent();
          if (thing && i === prize) places[i]!.add(thing);
        });
        // There is no room for both on one head.
        gamcha.visible = prize !== POT;
      },
      /** His left fist, in the world, once he has been drawn into place. */
      fist: (out: THREE.Vector3) => reinArm[2].localToWorld(out.copy(GRIP).setX(-GRIP.x)),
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
        chest.joint.quaternion.copy(chest.straight);
        chest.joint.rotateY(-steering * 0.32);
        head.joint.quaternion.copy(head.straight);
        head.joint.rotateY(-steering * 0.3);
        head.joint.rotateX(0.06 + Math.sin(time * 1.7) * 0.03);
        const pulled = steering < 0 ? reins.left : reins.right;
        reinArm.forEach((joint, i) => joint.quaternion.slerpQuaternions(reins.middle[i], pulled[i], Math.min(1, Math.abs(steering) * 1.15)));

        const gallop = smoothstep(pace, 7.3, 9);
        const blow = since < LANDS ? smoothstep(since, BACK, LANDS) ** 1.6 : 1 - smoothstep(since, LEAVES, HOME);
        object.rotation.x = 0.05 + gallop * 0.12 + blow * 0.2 + ride.pitch * 0.8;
        // His knees bend, at a gallop always a little. The lungi hides how.
        object.scale.y = 1 - clamp(ride.crouch * 0.8 + gallop * 0.035, -0.02, 0.1);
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
          const beat = time * 8;
          arm.forEach((joint, i) => joint.quaternion.slerp(waved.slerpQuaternions(cheers.right[0][i], cheers.right[1][i], 0.5 + 0.5 * Math.sin(beat)), joy));
          reinArm.forEach((joint, i) => joint.quaternion.slerp(waved.slerpQuaternions(cheers.left[0][i], cheers.left[1][i], 0.5 + 0.5 * Math.cos(beat)), joy));
          chest.joint.rotateY(Math.sin(beat) * 0.22 * joy);
          head.joint.rotateX(-0.22 * joy);
          object.rotation.x -= 0.1 * joy;
          // He hops on the planks.
          object.position.y += Math.abs(Math.cos(beat)) * 0.13 * joy;
        }

        // The end of the gamcha flies up behind him.
        loose.quaternion.copy(hang);
        loose.rotateZ(-clamp(pace / 12, 0, 1) * 0.75 - Math.sin(time * (3 + pace * 0.7)) * (0.05 + pace * 0.012));
        return before < LANDS && since >= LANDS ? ox : null;
      },
      dispose: () => cloth.dispose(),
    };
  };
}
