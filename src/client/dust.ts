import * as THREE from 'three';
import { axlePosition, type CartState } from '../sim/cart.ts';

const PUFFS = 220;
const LIFE = 1.3;

const DROPS = 220;

/** Whiffs from the drivers' biris. */
const WHIFFS = 90;
const LINGER = 1.6;
const FALL = 9;

/** Dust, and splashes of mud, kicked up by hooves and wheels; shared by every cart. */
export function createDust() {
  const positions = new Float32Array(PUFFS * 3);
  const colors = new Float32Array(PUFFS * 4);
  const age = new Float32Array(PUFFS).fill(LIFE);
  const drift = new Float32Array(PUFFS * 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const soft = c.createRadialGradient(32, 32, 2, 32, 32, 31);
  soft.addColorStop(0, 'rgb(255 255 255 / 0.9)');
  soft.addColorStop(1, 'rgb(255 255 255 / 0)');
  c.fillStyle = soft;
  c.fillRect(0, 0, 64, 64);

  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    map: new THREE.CanvasTexture(canvas), size: 1.4, vertexColors: true, transparent: true, depthWrite: false,
  }));
  points.frustumCulled = false;
  const tint = new THREE.Color(0xd9b88a);
  let next = 0;
  let owed = 0;

  const flying = new Float32Array(DROPS * 3).fill(-1);
  const speeds = new Float32Array(DROPS * 3);
  const spray = new THREE.BufferGeometry();
  spray.setAttribute('position', new THREE.BufferAttribute(flying, 3));
  const drops = new THREE.Points(spray, new THREE.PointsMaterial({
    map: points.material.map, size: 0.36, color: 0x3a2615, transparent: true, depthWrite: false,
  }));
  drops.frustumCulled = false;
  const whiffs = new Float32Array(WHIFFS * 3);
  // Darker than the sky, lighter than the trees.
  const greys = new Float32Array(WHIFFS * 4).fill(0.55);
  const smoked = new Float32Array(WHIFFS).fill(LINGER);
  const haze = new THREE.BufferGeometry();
  haze.setAttribute('position', new THREE.BufferAttribute(whiffs, 3));
  haze.setAttribute('color', new THREE.BufferAttribute(greys, 4));
  const smoke = new THREE.Points(haze, new THREE.PointsMaterial({
    map: points.material.map, size: 0.17, vertexColors: true, transparent: true, depthWrite: false,
  }));
  smoke.frustumCulled = false;
  let whiff = 0;

  const object = new THREE.Group();
  object.add(points, drops, smoke);
  let drop = 0;
  let splashing = 0;

  /** Throws mud up behind the wheels and hooves. */
  function splash(cart: CartState, dt: number) {
    splashing += dt * cart.mud * Math.abs(cart.speed) * 14;
    const axle = axlePosition(cart);
    for (; splashing >= 1; splashing--) {
      const at = Math.random() < 0.65 ? axle : cart;
      const side = Math.random() < 0.5 ? -0.95 : 0.95;
      const [right, ahead] = [Math.cos(cart.cartHeading), Math.sin(cart.cartHeading)];
      const out = side * (0.4 + Math.random() * 1.6);
      const on = cart.speed * (0.2 + Math.random() * 0.5);
      flying.set([at.x + right * side, 0.15, at.z - ahead * side], drop * 3);
      speeds.set([right * out + ahead * on, 1.5 + Math.random() * 2.6, -ahead * out + right * on], drop * 3);
      drop = (drop + 1) % DROPS;
    }
  }

  return {
    object,
    /** Call once per cart per frame. More speed makes more dust; after rain there is none. */
    kick(cart: CartState, dt: number, damp: boolean) {
      if (cart.mud > 0.1) splash(cart, dt);
      const pace = Math.abs(cart.speed);
      if (pace < 3 || damp) return;
      owed += dt * (pace - 2) * 3.2;
      const axle = axlePosition(cart);
      for (; owed >= 1; owed--) {
        const side = Math.random() < 0.5 ? -0.95 : 0.95;
        const i = next;
        next = (next + 1) % PUFFS;
        positions[i * 3] = axle.x + Math.cos(cart.cartHeading) * side + (Math.random() - 0.5) * 0.4;
        // High enough that the ground does not slice the puff in half.
        positions[i * 3 + 1] = 0.6;
        positions[i * 3 + 2] = axle.z - Math.sin(cart.cartHeading) * side + (Math.random() - 0.5) * 0.4;
        drift[i * 2] = (Math.random() - 0.5) * 0.9;
        drift[i * 2 + 1] = (Math.random() - 0.5) * 0.9;
        age[i] = 0;
      }
    },
    /** A cloud beaten out of an ox's hide. */
    puff({ x, y, z }: THREE.Vector3) {
      for (let i = 0; i < 3; i++) {
        positions.set([x + (Math.random() - 0.5) * 0.3, y - 0.15, z + (Math.random() - 0.5) * 0.3], next * 3);
        drift.set([(Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6], next * 2);
        age[next] = LIFE * 0.35;
        next = (next + 1) % PUFFS;
      }
    },
    /** A little smoke from the end of a biri. Call often. */
    smoke({ x, y, z }: THREE.Vector3) {
      whiffs.set([x, y, z], whiff * 3);
      smoked[whiff] = 0;
      whiff = (whiff + 1) % WHIFFS;
    },
    update(dt: number) {
      for (let i = 0; i < WHIFFS; i++) {
        smoked[i] = Math.min(LINGER, smoked[i] + dt);
        whiffs[i * 3] += Math.sin(i * 2.4 + smoked[i] * 5) * 0.07 * dt;
        whiffs[i * 3 + 1] += 0.34 * dt;
        greys[i * 4 + 3] = 0.9 * (1 - smoked[i] / LINGER) ** 1.4;
      }
      haze.attributes.position.needsUpdate = true;
      haze.attributes.color.needsUpdate = true;
      for (let i = 0; i < PUFFS; i++) {
        age[i] = Math.min(LIFE, age[i] + dt);
        positions[i * 3] += drift[i * 2] * dt;
        positions[i * 3 + 1] += 0.55 * dt;
        positions[i * 3 + 2] += drift[i * 2 + 1] * dt;
        const t = age[i] / LIFE;
        colors.set([tint.r, tint.g, tint.b, 0.32 * (1 - t) ** 1.5], i * 4);
      }
      for (let i = 0; i < DROPS * 3; i += 3) {
        // Fallen drops wait under the ground.
        if (flying[i + 1] < 0) continue;
        speeds[i + 1] -= FALL * dt;
        for (let k = 0; k < 3; k++) flying[i + k] += speeds[i + k] * dt;
      }
      spray.attributes.position.needsUpdate = true;
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}
