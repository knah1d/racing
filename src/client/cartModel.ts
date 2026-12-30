import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { TUNING, type CartState } from '../sim/cart.ts';
import { wrapAngle } from '../sim/track.ts';
import type { Assets } from './assets.ts';
import { ball, bar, model, shape, type Vec } from './shapes.ts';

const WHEEL_RADIUS = 0.78;
const WHEEL_SIDE = 0.95;
const AXLE = -TUNING.poleLength;
const MAX_TILT = 0.32;
/** Where the driver's feet are, on the front planks. */
const STAND: Vec = [0, 1.02, -2.95];

/** Speeds in m/s at which the hooves of each recorded gait stay put on the ground. */
const WALK_PACE = 1.2;
const TROT_PACE = 3.3;

const ROPE = 0xb9a27a;
const STICK = 0x9a7236;
const MUD = new THREE.Color(0x4a3423);

const { smoothstep, clamp } = THREE.MathUtils;

const shadows = (root: THREE.Object3D) =>
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });

function bone(root: THREE.Object3D, start: string): THREE.Object3D {
  let found: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (!found && o.name.startsWith(start)) found = o;
  });
  if (!found) throw new Error(`The model has no bone ${start}`);
  return found;
}

/** Turns a bone so that the next one lies in the given direction. */
function aim(root: THREE.Object3D, from: string, to: string, direction: Vec): void {
  root.updateMatrixWorld(true);
  const joint = bone(root, from);
  const now = bone(root, to).getWorldPosition(new THREE.Vector3()).sub(joint.getWorldPosition(new THREE.Vector3()));
  const turn = new THREE.Quaternion().setFromUnitVectors(now.normalize(), new THREE.Vector3(...direction).normalize());
  const world = joint.getWorldQuaternion(new THREE.Quaternion()).premultiply(turn);
  joint.quaternion.copy(joint.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
}

/** Prepares the shared parts once. The returned function builds one cart per driver. */
export function createCartFactory({ models, images }: Assets) {
  const coats = [images['ox-white'], images['ox-brown']].map(
    (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.78 }),
  );
  models.ox.scene.rotation.y = -Math.PI / 2;
  shadows(models.ox.scene);

  shadows(models.cart.scene);
  const [bed, yoke, wheel] = ['bed', 'yoke', 'wheel'].map((name) => models.cart.scene.getObjectByName(name)!);

  // The driver stands, reins in the left hand and a stick in the right.
  const driver = new THREE.Group();
  const man = models.driver.scene;
  man.rotation.y = Math.PI / 2;
  man.scale.setScalar(0.92);
  man.traverse((o) => {
    if (o instanceof THREE.Mesh) o.material = new THREE.MeshStandardMaterial({ map: images.driver, roughness: 0.9, side: THREE.DoubleSide });
  });
  shadows(man);
  driver.add(man);
  aim(driver, 'LeftArm', 'LeftForeArm', [0.25, -0.8, 0.5]);
  aim(driver, 'LeftForeArm', 'LeftHand', [-0.35, 0.05, 1]);
  const arm = ['RightArm', 'RightForeArm'] as const;
  const pose = (upper: Vec, lower: Vec) => {
    aim(driver, 'RightArm', 'RightForeArm', upper);
    aim(driver, 'RightForeArm', 'RightHand', lower);
    return arm.map((name) => bone(driver, name).quaternion.clone());
  };
  const raised = pose([-0.55, 0.25, 0.7], [0.1, 0.9, 0.5]);
  const resting = pose([-0.3, -0.75, 0.5], [0.1, 0.15, 1]);
  driver.updateMatrixWorld(true);
  const hand = bone(driver, 'RightHand');
  const grip = hand.getWorldPosition(new THREE.Vector3());
  const stick = model([bar([0, -0.12, -0.12], [0.05, 0.75, 0.85], 0.012, STICK, 0.007)]);
  stick.position.copy(grip).add(new THREE.Vector3(0, 0, 0.07));
  driver.add(stick);
  stick.updateMatrixWorld(true);
  hand.attach(stick);
  const head = bone(driver, 'Head_');
  const crown = head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.15, 0.01));
  // Its white parts are tinted in the driver's colour.
  const turban = model([
    shape(new THREE.TorusGeometry(0.098, 0.036, 7, 18), 0xffffff, { turn: [Math.PI / 2 - 0.12, 0, 0], scale: [1, 1.12, 1] }),
    shape(new THREE.TorusGeometry(0.09, 0.034, 7, 18), 0xe0e0e0, { turn: [Math.PI / 2 + 0.16, 0, 0.05], scale: [0.98, 1.1, 1], at: [0, 0.035, 0] }),
    ball([0, 0.035, 0], [0.09, 0.055, 0.1], 0xd0d0d0),
  ]);
  turban.name = 'turban';
  turban.position.copy(crown);
  driver.add(turban);
  turban.updateMatrixWorld(true);
  head.attach(turban);

  const ropes = model([
    ...[-0.92, -0.32, 0.32, 0.92].map((x) => bar([x, 1.42, 0.2], [x * 0.98, 0.98, 0.24], 0.018, STICK)),
    ...[-0.62, 0.62].map((x) => bar([x - 0.28, 0.99, 0.24], [x + 0.28, 0.99, 0.24], 0.016, ROPE)),
  ]);
  const reinHand = bone(driver, 'LeftHand').getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(...STAND));
  const reins = model([-1, 1].map((k) => bar([reinHand.x, reinHand.y, reinHand.z + 0.06], [k * 0.62, 1.5, 0.35], 0.008, ROPE)));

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

  return function createCartModel(paint: number, kind: number) {
    const root = new THREE.Group();
    const color = new THREE.Color(paint);

    const team = new THREE.Group();
    const oxen = coats.map((coat, i) => {
      const body = clone(models.ox.scene);
      body.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = coat;
      });
      const group = new THREE.Group();
      group.add(body);
      group.position.set(i ? -0.62 : 0.62, 0, -0.42);
      team.add(group);
      const mixer = new THREE.AnimationMixer(body);
      const [idle, walk, trot] = ['idle', 'walk', 'trot'].map((name) => {
        const action = mixer.clipAction(THREE.AnimationClip.findByName(models.ox.animations, name)!);
        action.play();
        // Two oxen in perfect step look like toys.
        action.time = i * 0.13;
        return action;
      });
      // The bones before these also carry the front legs.
      const neck = ['DEF-spine009', 'DEF-spine010'].map((name) => {
        const joint = bone(body, name);
        return { joint, raised: joint.quaternion.clone() };
      });
      return { group, mixer, idle, walk, trot, neck };
    });
    team.add(yoke.clone(), ropes.clone());

    const hinge = new THREE.Group();
    const tipping = new THREE.Group();
    hinge.add(tipping);
    const painted = new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide });
    const cloth = new THREE.MeshStandardMaterial({ color, roughness: 1, vertexColors: true });
    const wheels = [1, -1].map((side) => {
      const copy = wheel.clone();
      copy.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material.name === 'paint') o.material = painted;
      });
      // Mirrored, so that the painted face is on the outside of both wheels.
      const holder = new THREE.Group();
      holder.position.set(side * WHEEL_SIDE, WHEEL_RADIUS, AXLE);
      holder.scale.x = side;
      holder.add(copy);
      return holder;
    });
    const person = clone(driver);
    person.position.set(...STAND);
    (person.getObjectByName('turban') as THREE.Mesh).material = cloth;
    const joints = arm.map((name) => bone(person, name));
    tipping.add(bed.clone(), reins.clone(), ...wheels, person);
    const extra = extras[kind];
    if (extra) tipping.add(extra.clone());
    if (extra === racing) {
      const flags = new THREE.Mesh(bright, painted);
      flags.castShadow = true;
      tipping.add(flags);
    }
    root.add(team, hinge);

    let spin = 0;
    let beat = 0;
    let droop = 0;
    let dirt = 0;
    return {
      object: root,
      kind,
      update(cart: CartState, dt: number) {
        // Hooves and wheels sink in, and come out brown.
        root.position.set(cart.x, -0.09 * cart.mud, cart.z);
        dirt = clamp(dirt + dt * (cart.mud * 0.9 - 0.02), 0, 0.8);
        painted.color.copy(color).lerp(MUD, dirt);
        const fold = wrapAngle(cart.heading - cart.cartHeading);
        // The oxen lean a little towards the cart, which keeps the pole between them.
        team.rotation.y = cart.heading - fold * 0.35;
        hinge.rotation.y = cart.cartHeading;

        // Tip over whichever wheel is still on the ground.
        const angle = cart.tilt * MAX_TILT;
        const pivot = -Math.sign(angle) * WHEEL_SIDE;
        tipping.rotation.z = angle;
        tipping.position.set(pivot * (1 - Math.cos(angle)), -pivot * Math.sin(angle), 0);

        spin += (cart.speed * dt) / WHEEL_RADIUS;
        for (const w of wheels) w.rotation.x = spin;

        const pace = Math.abs(cart.speed);
        const way = Math.sign(cart.speed) || 1;
        const standing = 1 - smoothstep(pace, 0.1, 0.8);
        const trotting = smoothstep(pace, 1.6, 3);
        // Faster than the recorded trot, strides get longer too, so the legs speed up less.
        const hurry = pace < TROT_PACE ? pace / TROT_PACE : 1 + (pace - TROT_PACE) * 0.13;
        const gallop = smoothstep(pace, 7.5, 10);
        droop += ((cart.winded ? 0.26 : 0) - droop) * Math.min(1, dt * 4);
        beat += dt * hurry * 10;
        oxen.forEach((ox, i) => {
          ox.idle.setEffectiveWeight(standing);
          ox.walk.setEffectiveWeight((1 - standing) * (1 - trotting));
          ox.trot.setEffectiveWeight(trotting);
          ox.walk.timeScale = way * clamp(pace / WALK_PACE, 0.4, 2.2);
          ox.trot.timeScale = way * Math.max(0.6, hurry * (i ? 1.03 : 1));
          // The mixer skips bones that did not move, so last frame's droop has to be taken off first.
          for (const { joint, raised } of ox.neck) joint.quaternion.copy(raised);
          ox.mixer.update(dt);
          for (const { joint, raised } of ox.neck) {
            raised.copy(joint.quaternion);
            joint.rotateX(droop);
          }
          // Galloping oxen rock from hind legs to front legs.
          ox.group.rotation.x = Math.sin(beat + i) * 0.07 * gallop;
          ox.group.position.y = Math.abs(Math.sin(beat + i)) * 0.07 * gallop;
        });

        const urging = smoothstep(cart.speed, 7.3, 9);
        const lift = urging * (0.75 + Math.sin(beat) * 0.25);
        joints.forEach((joint, i) => joint.quaternion.slerpQuaternions(resting[i], raised[i], lift));
        person.rotation.x = 0.04 + urging * 0.14;
        person.rotation.z = -angle * 0.8;
        person.position.y = STAND[1] + Math.sin(beat * 1.3) * 0.012 * Math.min(1, pace / 4);
      },
      /** Frees what belongs to this cart alone. Shapes and coats are shared. */
      dispose() {
        root.traverse((o) => {
          if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
        });
        painted.dispose();
        cloth.dispose();
      },
    };
  };
}
