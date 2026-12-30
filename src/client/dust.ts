import * as THREE from 'three';
import { axlePosition, type CartState } from '../sim/cart.ts';

const PUFFS = 220;
const LIFE = 1.3;

/** Dust kicked up by hooves and wheels, shared by every cart. */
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

  return {
    object: points,
    /** Call once per cart per frame. More speed makes more dust. */
    kick(cart: CartState, dt: number) {
      const pace = Math.abs(cart.speed);
      if (pace < 3) return;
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
    update(dt: number) {
      for (let i = 0; i < PUFFS; i++) {
        age[i] = Math.min(LIFE, age[i] + dt);
        positions[i * 3] += drift[i * 2] * dt;
        positions[i * 3 + 1] += 0.55 * dt;
        positions[i * 3 + 2] += drift[i * 2 + 1] * dt;
        const t = age[i] / LIFE;
        colors.set([tint.r, tint.g, tint.b, 0.32 * (1 - t) ** 1.5], i * 4);
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}
