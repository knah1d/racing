import * as THREE from 'three';
import { TUNING, type CartState } from '../sim/cart.ts';
import { wrapAngle } from '../sim/track.ts';
import { ball, bar, box, limb, model, shape, type Vec } from './shapes.ts';

const WHEEL_RADIUS = 0.78;
const WHEEL_SIDE = 0.95;
const AXLE = -TUNING.poleLength;
const MAX_TILT = 0.32;
const HIP = 0.88;

const BAMBOO = 0xc79a4e;
const BAMBOO_DARK = 0x9a7236;
const WOOD = 0x6e4526;
const SKIN = 0x8a5a3a;
const MARIGOLD = 0xf59a1b;

/** One ox facing +z, with its shoulders at the origin. */
function createOx(coat: number, shade: number, paint: number) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  body.add(model([
    ball([0, 1.08, -0.68], [0.33, 0.38, 0.88], coat),
    ball([0, 1.14, -1.3], [0.29, 0.32, 0.32], coat),
    ball([0, 1.05, -0.05], [0.29, 0.36, 0.34], coat),
    // The hump of a deshi ox.
    ball([0, 1.47, -0.16], [0.14, 0.2, 0.24], shade),
    limb([0, 1.28, -1.55], [0, 0.72, -1.66], 0.025, shade),
    ball([0, 0.62, -1.67], [0.05, 0.13, 0.05], 0x2a211c),
  ]));

  const head = new THREE.Group();
  head.position.set(0, 1.22, 0.1);
  const horn = (side: number): THREE.BufferGeometry[] => [
    bar([side * 0.09, 0.4, 0.5], [side * 0.27, 0.56, 0.48], 0.04, paint, 0.034),
    bar([side * 0.27, 0.56, 0.48], [side * 0.25, 0.82, 0.55], 0.034, paint, 0.01),
    ball([side * 0.21, 0.32, 0.45], [0.13, 0.045, 0.07], shade),
    ball([side * 0.1, 0.27, 0.66], [0.022, 0.03, 0.03], 0x17110d),
  ];
  head.add(model([
    limb([0, -0.02, 0], [0, 0.22, 0.42], 0.18, coat),
    ball([0, -0.12, 0.2], [0.05, 0.24, 0.24], shade),
    limb([0, 0.3, 0.52], [0, 0.06, 0.82], 0.115, coat),
    ball([0, 0.02, 0.87], [0.1, 0.09, 0.09], 0x3b2d27),
    shape(new THREE.TorusGeometry(0.23, 0.05, 6, 14), MARIGOLD, { at: [0, 0.08, 0.16], turn: [0.35, 0, 0], scale: [1, 1.15, 1] }),
    ...horn(1),
    ...horn(-1),
  ]));
  body.add(head);

  // Order: front left, front right, hind left, hind right.
  const legs = ([[0.18, -0.02], [-0.18, -0.02], [0.18, -1.3], [-0.18, -1.3]] as const).map(([x, z]) => {
    const leg = model([
      limb([0, 0.05, 0], [0, -0.38, 0.02], 0.1, coat),
      limb([0, -0.4, 0.02], [0, -0.76, 0], 0.055, coat),
      bar([0, -HIP, 0.01], [0, -0.77, 0], 0.085, 0x2a211c, 0.065),
    ]);
    leg.position.set(x, HIP, z);
    group.add(leg);
    return leg;
  });

  return {
    group,
    animate(phase: number, speed: number, winded: boolean) {
      const pace = Math.abs(speed);
      const effort = Math.min(1, pace / 2);
      const gallop = THREE.MathUtils.smoothstep(pace, 7.5, 10);
      const swing = effort * (0.3 + (0.35 * pace) / TUNING.gallopSpeed);
      // At a trot diagonal legs move together; at a gallop, front and hind pairs do.
      const trot = [0, Math.PI, Math.PI, 0];
      const bound = [0, 0.5, 2.6, 3.1];
      legs.forEach((leg, i) => {
        leg.rotation.x = Math.sin(phase + trot[i] + (bound[i] - trot[i]) * gallop) * swing;
      });
      body.position.y = Math.abs(Math.sin(phase)) * 0.05 * effort;
      body.rotation.x = Math.sin(phase + 1) * 0.07 * gallop;
      const droop = winded ? 0.4 : 0;
      head.rotation.x += (droop + Math.sin(phase * (winded ? 0.5 : 1)) * 0.06 * effort - head.rotation.x) * 0.2;
    },
  };
}

function createWheel(paint: number): THREE.Mesh {
  const parts = [
    shape(new THREE.TorusGeometry(WHEEL_RADIUS - 0.06, 0.06, 8, 26), WOOD, { turn: [0, Math.PI / 2, 0] }),
    shape(new THREE.TorusGeometry(WHEEL_RADIUS - 0.16, 0.045, 6, 26), paint, { turn: [0, Math.PI / 2, 0] }),
    shape(new THREE.CylinderGeometry(0.13, 0.13, 0.26, 10), paint, { turn: [0, 0, Math.PI / 2] }),
  ];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = WHEEL_RADIUS - 0.15;
    parts.push(bar([0, Math.cos(a) * 0.1, Math.sin(a) * 0.1], [0, Math.cos(a) * r, Math.sin(a) * r], 0.035, WOOD));
  }
  return model(parts);
}

/** The bamboo cart, with its yoke end at the origin and its body towards -z. */
function createBed(paint: number): THREE.Mesh {
  const parts = [
    bar([0, 1.5, 0.12], [0, 1.0, -2.1], 0.05, BAMBOO, 0.075),
    bar([-WHEEL_SIDE, WHEEL_RADIUS, AXLE], [WHEEL_SIDE, WHEEL_RADIUS, AXLE], 0.06, WOOD),
    box([0, 0.9, AXLE], [1.1, 0.16, 0.16], WOOD),
  ];
  for (const side of [-1, 1]) {
    const x = side * 0.66;
    const corner: Vec = [x, 1.02, -2.75];
    parts.push(
      bar([0, 1.0, -1.9], corner, 0.055, BAMBOO),
      bar(corner, [x, 1.02, -5.05], 0.055, BAMBOO),
      bar([x, 1.42, -2.85], [x, 1.42, -5.0], 0.035, BAMBOO_DARK),
      bar([x, 1.0, -5.0], [x, 2.5, -5.08], 0.022, BAMBOO),
      // Pennant in the driver's colour.
      shape(new THREE.ConeGeometry(0.2, 0.62, 3), paint, { scale: [0.06, 1, 1], turn: [-Math.PI / 2, 0, 0], at: [x, 2.3, -5.38] }),
    );
    for (let z = -2.85; z >= -5.01; z -= 0.43) parts.push(bar([x, 1.0, z], [x, 1.42, z], 0.025, BAMBOO_DARK));
  }
  for (let z = -2.75; z >= -5.05; z -= 0.115) {
    parts.push(bar([-0.66, 1.07, z], [0.66, 1.07, z], 0.042, Math.round(z * 100) % 2 ? BAMBOO : 0xb98a42));
  }
  return model(parts);
}

function createDriver(paint: number) {
  const group = new THREE.Group();
  group.position.set(0, 1.1, -2.95);
  group.add(model([
    // Lungi, vest, head with a gamcha tied round it.
    ball([0, 0.13, 0.02], [0.3, 0.17, 0.28], 0x35528a),
    limb([0.14, 0.15, 0.1], [0.17, 0.12, 0.5], 0.09, 0x35528a),
    limb([-0.14, 0.15, 0.1], [-0.17, 0.12, 0.5], 0.09, 0x35528a),
    limb([0.17, 0.1, 0.55], [0.17, -0.18, 0.62], 0.05, SKIN),
    limb([-0.17, 0.1, 0.55], [-0.17, -0.18, 0.62], 0.05, SKIN),
    limb([0, 0.25, 0], [0, 0.58, 0.06], 0.16, 0xf3ead8),
    limb([0, 0.7, 0.07], [0, 0.78, 0.08], 0.055, SKIN),
    ball([0, 0.92, 0.1], [0.115, 0.14, 0.125], SKIN),
    shape(new THREE.TorusGeometry(0.115, 0.045, 6, 14), paint, { at: [0, 0.98, 0.1], turn: [Math.PI / 2, 0, 0] }),
    ball([0, 1.02, 0.09], [0.11, 0.07, 0.115], 0x1d1714),
    limb([-0.12, 0.95, -0.01], [-0.16, 0.74, -0.09], 0.035, paint),
    // Left arm on the reins.
    limb([0.2, 0.62, 0.06], [0.24, 0.4, 0.22], 0.045, SKIN),
    limb([0.24, 0.4, 0.22], [0.1, 0.42, 0.45], 0.04, SKIN),
  ]));
  const arm = new THREE.Group();
  arm.position.set(-0.2, 0.62, 0.06);
  arm.add(model([
    limb([0, 0, 0], [-0.06, -0.2, 0.18], 0.045, SKIN),
    limb([-0.06, -0.2, 0.18], [-0.02, -0.12, 0.42], 0.04, SKIN),
    bar([-0.02, -0.16, 0.38], [0.02, 0.42, 1.2], 0.014, BAMBOO_DARK),
  ]));
  group.add(arm);
  return { group, arm };
}

export function createCartModel(paint: number) {
  const root = new THREE.Group();

  const team = new THREE.Group();
  const oxen = [createOx(0xeee4d4, 0xb9aa98, paint), createOx(0xa9673a, 0x7a4526, paint)];
  oxen[0].group.position.x = 0.56;
  oxen[1].group.position.x = -0.56;
  const yoke = model([
    bar([-0.95, 1.52, 0.12], [0.95, 1.52, 0.12], 0.055, WOOD),
    ...[-0.82, -0.3, 0.3, 0.82].map((x) => bar([x, 1.56, 0.12], [x, 1.05, 0.16], 0.022, BAMBOO)),
  ]);
  team.add(oxen[0].group, oxen[1].group, yoke);

  const hinge = new THREE.Group();
  const tipping = new THREE.Group();
  hinge.add(tipping);
  const wheels = [1, -1].map((side) => {
    const wheel = createWheel(paint);
    wheel.position.set(side * WHEEL_SIDE, WHEEL_RADIUS, AXLE);
    return wheel;
  });
  const driver = createDriver(paint);
  tipping.add(createBed(paint), ...wheels, driver.group);
  root.add(team, hinge);

  let phase = 0;
  let spin = 0;
  return {
    object: root,
    update(cart: CartState, dt: number) {
      root.position.set(cart.x, 0, cart.z);
      const fold = wrapAngle(cart.heading - cart.cartHeading);
      // The oxen lean a little towards the cart, which keeps the pole between them.
      team.rotation.y = cart.heading - fold * 0.35;
      hinge.rotation.y = cart.cartHeading;

      // Tip over whichever wheel is still on the ground.
      const angle = cart.tilt * MAX_TILT;
      const pivot = -Math.sign(angle) * WHEEL_SIDE;
      tipping.rotation.z = angle;
      tipping.position.set(pivot * (1 - Math.cos(angle)), -pivot * Math.sin(angle), 0);

      const distance = cart.speed * dt;
      spin += distance / WHEEL_RADIUS;
      for (const wheel of wheels) wheel.rotation.x = spin;
      // Strides get longer as they speed up.
      phase += (distance * Math.PI * 2) / (1.5 + Math.abs(cart.speed) * 0.18);
      oxen[0].animate(phase, cart.speed, cart.winded);
      oxen[1].animate(phase + 0.7, cart.speed, cart.winded);

      const urging = THREE.MathUtils.smoothstep(cart.speed, 7.3, 9);
      driver.arm.rotation.x = -0.15 - urging * (0.5 + Math.sin(phase) * 0.25);
      driver.group.rotation.x = urging * 0.16;
      driver.group.rotation.z = -cart.tilt * 0.45;
    },
    /** Frees GPU memory when a driver leaves. The material is shared. */
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    },
  };
}
