import * as THREE from 'three';
import type { Deeds, Shown } from './cartModel.ts';

const { smoothstep } = THREE.MathUtils;

const PUFFS = 420;
/** Small things that fly in an arc: mud, water and crumbs of earth. */
const DROPS = 420;
const FALL = 9.8;
/** Where fallen drops lie: under any ground. */
const GONE = -1.4;

/** Whiffs from the drivers' biris. */
const WHIFFS = 90;
const LINGER = 1.6;

const WHITE = new THREE.Color(0xffffff);
const [SANDY, PALE, MUDDY, EARTHY, FOAMY, TEA] = [0xe6cda3, 0xecd3aa, 0x3a2615, 0x7a5a38, 0xe9dccb, 0x7a3410].map((hex) => new THREE.Color(hex));

/** Four clouds in one picture. Each is a heap of soft lumps, thinner towards its edge. */
function clouds(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, size, size);
  c.globalCompositeOperation = 'lighter';
  for (let cell = 0; cell < 4; cell++) {
    const [x0, y0] = [(cell % 2) * 128 + 64, Math.floor(cell / 2) * 128 + 64];
    for (let i = 0; i < 46; i++) {
      const [turn, out] = [Math.random() * 6.3, Math.sqrt(Math.random()) * 40];
      const r = 9 + Math.random() * (52 - out) * 0.45;
      const [x, y] = [x0 + Math.cos(turn) * out, y0 + Math.sin(turn) * out];
      const soft = c.createRadialGradient(x, y, 0, x, y, r);
      soft.addColorStop(0, `rgb(255 255 255 / ${0.2 + Math.random() * 0.22})`);
      soft.addColorStop(1, 'rgb(255 255 255 / 0)');
      c.fillStyle = soft;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  return new THREE.CanvasTexture(canvas);
}

/** Points that all have their own size in metres, and turn. Closer than `near` metres to the camera they fade away. Solid ones have an edge. */
function specks(count: number, map: THREE.Texture, near: number, solid = false) {
  const geometry = new THREE.BufferGeometry();
  const list = (size: number) => {
    const attribute = new THREE.BufferAttribute(new Float32Array(count * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    return attribute;
  };
  const [position, color, shape] = [list(3), list(4), list(2)];
  geometry.setAttribute('position', position).setAttribute('color', color).setAttribute('shape', shape);
  const material = new THREE.PointsMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, size: 1 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 shape;
        varying vec3 vCloud;`)
      .replace('gl_PointSize = size;', 'gl_PointSize = size * shape.x * projectionMatrix[1][1];')
      .replace('#include <logdepthbuf_vertex>', `
        // As if it were a little closer, or the ground would cut every cloud in half.
        vec4 closer = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.5, shape.x * 0.6 / max(0.1, -mvPosition.z))), 1.0);
        gl_Position.z = closer.z / closer.w * gl_Position.w;
        vCloud = vec3(shape.y, smoothstep(${(near * 0.35).toFixed(2)}, ${near.toFixed(2)}, -mvPosition.z), floor(fract(shape.y * 7.31) * 4.0));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloud;')
      .replace('#include <map_particle_fragment>', `
        vec2 spot = gl_PointCoord - 0.5;
        vec2 turned = mat2(cos(vCloud.x), -sin(vCloud.x), sin(vCloud.x), cos(vCloud.x)) * spot;
        vec2 cell = vec2(mod(vCloud.z, 2.0), floor(vCloud.z * 0.5));
        float cloud = texture2D(map, (clamp(turned + 0.5, 0.02, 0.98) + cell) * 0.5).r;
        diffuseColor.a *= vCloud.y * ${solid ? 'smoothstep(0.42, 0.62, cloud)' : 'cloud'};
        // The light comes from above.
        diffuseColor.rgb *= 1.0 - 0.42 * spot.y;`);
  };
  material.customProgramCacheKey = () => `specks ${near} ${solid}`;
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, position, color, shape, material };
}

/** Dust, mud, water and crumbs of earth, thrown up by hooves and wheels; shared by every cart. */
export function createDust() {
  const map = clouds();
  const dust = specks(PUFFS, map, 6);
  const puffs = Array.from({ length: PUFFS }, () => ({ age: 1, life: 1, from: 0, to: 0, thick: 0, up: 0, x: 0, z: 0, tone: SANDY }));
  let next = 0;

  const drops = specks(DROPS, map, 1.2, true);
  const speeds = new Float32Array(DROPS * 3);
  const flying = drops.position.array;
  flying.fill(GONE);
  let drop = 0;

  const smoke = specks(WHIFFS, map, 0.6);
  const smoked = new Float32Array(WHIFFS).fill(LINGER);
  const wide = new Float32Array(WHIFFS).fill(1);
  let whiff = 0;

  const object = new THREE.Group();
  // Behind the drops, which are darker.
  dust.points.renderOrder = 1;
  drops.points.renderOrder = smoke.points.renderOrder = 2;
  object.add(dust.points, drops.points, smoke.points);
  /** What each cart still has to throw, so that it does not matter how often a second this is drawn. */
  const owed = new WeakMap<Deeds, { trail: number; spray: number }>();
  const any = (size: number) => (Math.random() - 0.5) * size;
  const sun = new THREE.Color();

  /** A cloud that grows `from` one width `to` another. */
  function cloud(x: number, y: number, z: number, [vx, up, vz]: readonly number[], from: number, to: number, life: number, thick: number, tone: THREE.Color) {
    dust.position.setXYZ(next, x, y, z);
    dust.shape.setXY(next, from, Math.random() * 6.3);
    Object.assign(puffs[next], { age: 0, life, from, to, thick, up, x: vx, z: vz, tone });
    next = (next + 1) % PUFFS;
  }
  function throwDrop(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, tone: THREE.Color) {
    flying.set([x, y, z], drop * 3);
    speeds.set([vx, vy, vz], drop * 3);
    drops.color.setXYZW(drop, tone.r, tone.g, tone.b, 1);
    drops.shape.setXY(drop, size, Math.random() * 6.3);
    drop = (drop + 1) % DROPS;
  }

  return {
    object,
    /** Call once per cart per frame, with what its hooves and wheels have just done. After rain there is no dust. */
    kick(cart: Shown, deeds: Deeds, dt: number, damp: boolean) {
      const pace = Math.abs(cart.speed);
      const { on = 'earth', mud } = cart;
      const [wading, sand] = [on === 'water', on === 'sand'];
      const [sin, cos] = [Math.sin(cart.cartHeading), Math.cos(cart.cartHeading)];
      const wet = !sand && mud > 0.12;
      const dusty = damp || wading || on === 'planks' ? 0 : (cart.offRoad ? 0.35 : 1) * (1 - Math.min(1, sand ? 0 : mud * 2));
      const tone = sand ? PALE : SANDY;
      const hurry = smoothstep(pace, 2, 11);

      for (const { x, y, z } of deeds.steps) {
        // A hoof throws the ground backwards.
        if (dusty && pace > 1.5) {
          const back = 0.6 + hurry * 2.2;
          cloud(x, y + 0.1, z, [-sin * back + any(0.8), 0.5 + hurry * 0.9, -cos * back + any(0.8)], 0.3, 0.9 + hurry * 1.3, 0.7 + hurry * 0.9, (0.28 + 0.4 * hurry) * dusty, tone);
        }
        const crumbs = wet || wading ? 3 : hurry * dusty * Math.random() > 0.45 ? 2 : 0;
        for (let i = 0; i < crumbs; i++) {
          const back = 0.5 + Math.random() * pace * 0.35;
          throwDrop(x, y + 0.08, z, -sin * back + any(1.8), 1.4 + Math.random() * (1.4 + hurry * 1.8), -cos * back + any(1.8), wading ? 0.09 : 0.05 + Math.random() * (wet ? 0.13 : 0.06), wading ? FOAMY : wet ? MUDDY : EARTHY);
        }
      }

      let debt = owed.get(deeds);
      if (!debt) owed.set(deeds, (debt = { trail: 0, spray: 0 }));
      debt.trail += dt * Math.max(0, pace - 2) * (sand ? 1.7 + 2.4 * mud : 1.7) * dusty;
      debt.spray += wet || wading ? dt * mud * pace * 16 : 0;
      for (; debt.trail >= 1; debt.trail--) {
        const { x, y, z } = deeds.wheels[Math.random() < 0.5 ? 0 : 1];
        // Rolls along behind the wheel for a moment, then hangs over the road.
        cloud(x - sin * 0.4 + any(0.3), y + 0.16, z - cos * 0.4 + any(0.3), [sin * pace * 0.13 + any(0.7), 0.35 + hurry * 0.4, cos * pace * 0.13 + any(0.7)], 0.6, 1.8 + hurry * 2.6, 1.7 + hurry * 2.4, 0.24 + 0.32 * hurry, tone);
      }
      for (; debt.spray >= 1; debt.spray--) {
        const side = Math.random() < 0.5 ? 0 : 1;
        const { x, y, z } = deeds.wheels[side];
        // The rim lifts it at the back, and lets go of it on the way up.
        const [out, on] = [(side ? -1 : 1) * Math.random() * 1.9, pace * (Math.random() * 0.55 - 0.1)];
        throwDrop(x - sin * 0.45, y + 0.12, z - cos * 0.45, cos * out + sin * on, 1.2 + Math.random() * (1 + pace * 0.33), -sin * out + cos * on, 0.05 + Math.random() * (wading ? 0.12 : 0.15), wading ? FOAMY : MUDDY);
        if (wading && Math.random() < 0.25) cloud(x, y + 0.15, z, [any(1.6), 0.7, any(1.6)], 0.3, 1.1, 0.7, 0.3, FOAMY);
      }
      deeds.blows.forEach((force, i) => {
        if (force < 0.22 || !dusty) return;
        const { x, y, z } = deeds.wheels[i];
        for (let k = 0; k < 2 + force * 4; k++) cloud(x + any(0.4), y + 0.12, z + any(0.4), [any(3), 0.4 + Math.random() * 0.7, any(3)], 0.3, 1 + force * 1.2, 0.9 + force * 0.5, 0.36 * dusty, tone);
      });
    },
    /** A cloud beaten out of an ox's hide, or out of the wood of two carts. */
    puff({ x, y, z }: THREE.Vector3) {
      for (let i = 0; i < 3; i++) cloud(x + any(0.3), y - 0.15, z + any(0.3), [any(1.6), 0.5, any(1.6)], 0.4, 1.3, 0.85, 0.3, SANDY);
    },
    /** Something has fallen into a glass of tea. */
    splash({ x, y, z }: THREE.Vector3) {
      for (let i = 0; i < 9; i++) throwDrop(x, y, z, any(0.8), 1.2 + Math.random() * 1.1, any(0.8), 0.014 + Math.random() * 0.016, TEA);
    },
    /** A little smoke from the end of a biri. Call often. `width` makes it wider, and thinner. */
    smoke({ x, y, z }: THREE.Vector3, width = 1) {
      smoke.position.setXYZ(whiff, x, y, z);
      [smoked[whiff], wide[whiff]] = [0, width];
      whiff = (whiff + 1) % WHIFFS;
    },
    /** `breeze` is how fast the wind carries it all towards +z, in metres per second. `light` has the colour of the sun, or of the moon. */
    update(dt: number, breeze: number, light: number, night = false) {
      sun.set(light).lerp(WHITE, 0.5);
      dust.material.color.copy(sun).multiplyScalar(night ? 0.3 : 1);
      drops.material.color.copy(sun).multiplyScalar(night ? 0.45 : 1);
      smoke.material.color.setScalar(night ? 0.55 : 1);
      puffs.forEach((puff, i) => {
        if (puff.age >= puff.life) return;
        puff.age = Math.min(puff.life, puff.age + dt);
        const t = puff.age / puff.life;
        // Air stops it soon. After that only the wind moves it.
        const slowed = Math.exp(-2.4 * dt);
        puff.x *= slowed;
        puff.z *= slowed;
        puff.up = 0.16 + (puff.up - 0.16) * slowed;
        dust.position.setXYZ(i, dust.position.getX(i) + puff.x * dt, dust.position.getY(i) + puff.up * dt, dust.position.getZ(i) + (puff.z + breeze * Math.min(1, t * 3)) * dt);
        dust.shape.setX(i, puff.from + (puff.to - puff.from) * (1 - (1 - t) ** 2.2));
        dust.color.setXYZW(i, puff.tone.r, puff.tone.g, puff.tone.b, puff.thick * Math.min(1, t * 9) * (1 - t) ** 1.4);
      });
      for (let i = 0; i < DROPS * 3; i += 3) {
        // Fallen drops wait under the ground.
        if (flying[i + 1] <= GONE) continue;
        speeds[i + 1] -= FALL * dt;
        for (let k = 0; k < 3; k++) flying[i + k] += speeds[i + k] * dt;
      }
      for (let i = 0; i < WHIFFS; i++) {
        smoked[i] = Math.min(LINGER, smoked[i] + dt);
        const { position } = smoke;
        position.setXYZ(i, position.getX(i) + Math.sin(i * 2.4 + smoked[i] * 5) * 0.07 * dt, position.getY(i) + 0.34 * dt, position.getZ(i) + breeze * dt);
        // Darker than the sky, lighter than the trees.
        smoke.color.setXYZW(i, 0.55, 0.55, 0.55, (1.5 / wide[i]) * (1 - smoked[i] / LINGER) ** 1.4);
        smoke.shape.setXY(i, (0.06 + smoked[i] * 0.05) * wide[i], i * 2.4);
      }
      for (const { position, color, shape } of [dust, drops, smoke]) position.needsUpdate = color.needsUpdate = shape.needsUpdate = true;
    },
  };
}
