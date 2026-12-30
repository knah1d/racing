import * as THREE from 'three';
import type { BikeState } from '../sim/bike.ts';

const WHEEL_RADIUS = 0.33;
const MAX_LEAN = 0.9;

const material = (color: number, roughness = 0.6, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** A solid cut from a side profile given as [forward, up] points. */
function profile(points: [number, number][], width: number, mat: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const bevel = Math.min(0.04, width / 4);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2,
  });
  geometry.translate(0, 0, -(width - bevel * 2) / 2);
  geometry.rotateY(-Math.PI / 2);
  return new THREE.Mesh(geometry, mat);
}

type Vec = [x: number, y: number, z: number];

function limb(from: Vec, to: Vec, radius: number, mat: THREE.Material): THREE.Mesh {
  const a = new THREE.Vector3(...from);
  const axis = new THREE.Vector3(...to).sub(a);
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, axis.length(), 4, 8), mat);
  mesh.position.copy(a).addScaledVector(axis, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  return mesh;
}

function wheel(rubber: THREE.Material, metal: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS - 0.08, 0.08, 10, 28), rubber);
  tyre.rotation.y = Math.PI / 2;
  group.add(tyre);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.05), metal);
    spoke.rotation.x = (i * Math.PI) / 3;
    group.add(spoke);
  }
  return group;
}

export function createBikeModel(paint: number) {
  const body = material(paint, 0.35, 0.1);
  const suit = material(0x2a2d3e, 0.7);
  const trim = material(0xfff6e6, 0.5);
  const rubber = material(0x17171c, 0.9);
  const metal = material(0x9aa0ab, 0.35, 0.7);
  const glass = material(0x15151c, 0.1, 0.5);

  const root = new THREE.Group();
  const leaning = new THREE.Group();
  root.add(leaning);

  const rear = wheel(rubber, metal);
  rear.position.set(0, WHEEL_RADIUS, -0.7);
  const fork = new THREE.Group();
  fork.position.set(0, WHEEL_RADIUS, 0.72);
  const front = wheel(rubber, metal);
  fork.add(front, limb([0.11, 0, 0], [0.11, 0.6, -0.26], 0.028, metal), limb([-0.11, 0, 0], [-0.11, 0.6, -0.26], 0.028, metal));
  fork.add(limb([-0.33, 0.62, -0.3], [0.33, 0.62, -0.3], 0.022, rubber));
  leaning.add(rear, fork);

  // Belly and engine, fairing, tank, seat and tail, windscreen.
  leaning.add(
    profile([[-0.38, 0.3], [0.3, 0.26], [0.42, 0.55], [0.2, 0.78], [-0.36, 0.74]], 0.26, rubber),
    profile([[-0.3, 0.32], [0.3, 0.28], [0.52, 0.62], [0.78, 0.8], [0.5, 1.02], [0.22, 0.86], [0, 0.6]], 0.36, body),
    profile([[-0.22, 0.76], [0.3, 0.78], [0.3, 0.98], [0.06, 1.02], [-0.2, 0.86]], 0.3, body),
    profile([[-0.95, 0.96], [-0.2, 0.74], [-0.16, 0.86], [-0.55, 0.92], [-0.92, 1.06]], 0.2, body),
    profile([[0.48, 1.0], [0.72, 0.84], [0.42, 1.18]], 0.24, glass),
    limb([0.17, 0.33, -0.1], [0.2, 0.52, -0.8], 0.055, metal),
    limb([0, WHEEL_RADIUS, -0.7], [0, 0.5, -0.25], 0.045, metal),
  );
  const tailLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.05, 0.03),
    new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
  );
  tailLight.position.set(0, 1.0, -0.98);
  leaning.add(tailLight);

  const rider = new THREE.Group();
  rider.add(
    limb([0, 0.99, -0.36], [0, 1.3, 0.02], 0.17, suit),
    limb([0, 1.12, -0.26], [0, 1.34, 0], 0.175, trim),
  );
  for (const side of [-1, 1]) {
    rider.add(
      limb([side * 0.13, 0.96, -0.36], [side * 0.25, 0.8, 0.08], 0.085, suit),
      limb([side * 0.25, 0.8, 0.08], [side * 0.2, 0.42, -0.26], 0.065, suit),
      limb([side * 0.19, 1.32, 0], [side * 0.32, 1.08, 0.14], 0.06, suit),
      limb([side * 0.32, 1.08, 0.14], [side * 0.28, 0.96, 0.4], 0.05, suit),
    );
  }
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 14), body);
  helmet.scale.z = 1.15;
  helmet.position.set(0, 1.52, 0.16);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI, 1.15, 0.75), glass);
  visor.scale.set(1.02, 1, 1.28);
  visor.position.copy(helmet.position);
  rider.add(helmet, visor);
  leaning.add(rider);

  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });

  let spin = 0;
  return {
    object: root,
    update(bike: BikeState, dt: number) {
      root.position.set(bike.x, 0, bike.z);
      root.rotation.y = bike.heading;
      // A bike barely leans at walking pace.
      const lean = bike.lean * Math.min(1, Math.abs(bike.speed) / 14);
      leaning.rotation.z = lean * MAX_LEAN;
      rider.position.x = -lean * 0.14;
      rider.rotation.z = lean * 0.12;
      fork.rotation.y = -bike.lean * 0.45 * Math.max(0.12, 1 - Math.abs(bike.speed) / 14);
      spin += (bike.speed * dt) / WHEEL_RADIUS;
      rear.rotation.x = front.rotation.x = spin;
    },
    /** Frees GPU memory when a rider leaves. */
    dispose() {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        o.material.dispose();
      });
    },
  };
}
