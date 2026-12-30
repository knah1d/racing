import * as THREE from 'three';
import { eaterOf, type Treat } from '../sim/fair.ts';
import type { CartState } from '../sim/cart.ts';
import { wind } from './scenery.ts';
import { ball, bar, box, limb, merge, model, paintedMaterial, shape, type Vec } from './shapes.ts';
import { t } from './text.ts';
import { BAMBOO } from './village.ts';
import { canvasTexture } from './world.ts';

const [RED, YELLOW, GREEN, BLUE, PINK, WHITE] = [0xd8342b, 0xf2b21c, 0x1f8a4c, 0x2f6fc0, 0xe0418c, 0xf4ead2];
const [WOOD, STEEL, IRON] = [0x6b4a2e, 0x9aa0a6, 0x2a2624];
/** What coloured bulbs shine in. */
export const GLOWS = [0xff4a32, 0xffc040, 0x3fe07a, 0x4a9dff, 0xff5fb4];

/** What a lamp lights: a round pool, seen from above. */
interface Pool {
  x: number;
  z: number;
  color: number;
  /** Metres to where its light ends. */
  reach: number;
  /** 0..1 */
  power: number;
}

/** Metres above the ground from where the picture of all pools is thrown down. */
const HIGH = 420;

let taught = false;
/** Light that is thrown from above would leave everything upright black. Real lamps hang at all sides. */
function lightUpright() {
  if (taught) return;
  taught = true;
  const line = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(line, `${line}
    directLight.direction = normalize( directLight.direction + geometryNormal * 0.9 );`);
}

/** Glowing dots of any number for the price of one. `burn` holds the size in metres, a beat of its own, and 1 for those that blink one after the other. */
const burning = new THREE.PointsMaterial({
  size: 1, vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending,
});
burning.onBeforeCompile = (shader) => {
  shader.uniforms.wind = wind;
  shader.vertexShader = `attribute vec3 burn;\nuniform float wind;\nvarying float vBurn;\n${shader.vertexShader}`
    .replace('gl_PointSize = size;', 'gl_PointSize = burn.x;')
    .replace('#include <fog_vertex>', `
      float blink = smoothstep(0.3, 0.42, fract(burn.y - wind * 0.9)) * 0.85 + 0.15;
      vBurn = mix(0.86 + 0.14 * sin(wind * 3.0 + burn.y * 40.0), blink, burn.z);
      // Far away they stay dots, but fainter ones.
      vBurn *= pow(min(1.0, gl_PointSize / 4.0), 0.7);
      gl_PointSize = max(gl_PointSize, 4.0);`);
  shader.fragmentShader = `varying float vBurn;\n${shader.fragmentShader}`.replace('#include <map_particle_fragment>', `
    float away = length(gl_PointCoord - 0.5) * 2.0;
    float core = 1.0 - smoothstep(0.1, 0.28, away);
    diffuseColor.rgb = (mix(diffuseColor.rgb, vec3(1.0), core * 0.7) * core + diffuseColor.rgb * pow(max(0.0, 1.0 - away), 2.4) * 0.5) * vBurn;`);
};

interface Bulb {
  at: Vec;
  color: number;
  /** Metres across, with its glow. */
  size?: number;
  beat?: number;
  chase?: boolean;
}

export function glow(bulbs: Bulb[]): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  const tone = new THREE.Color();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(bulbs.flatMap(({ at }) => at), 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(bulbs.flatMap(({ color }) => tone.set(color).toArray()), 3));
  geometry.setAttribute('burn', new THREE.Float32BufferAttribute(bulbs.flatMap(({ size = 0.62, beat = 0, chase }) => [size, beat, Number(!!chase)]), 3));
  return new THREE.Points(geometry, burning);
}

/** The storm lantern that hangs behind a cart at night, and the light it throws on the road. Its middle is where the handle is tied, and where the `lamp` in it swings. */
export function createLantern(): THREE.Object3D {
  const lantern = model([
    disc([0, -0.5, 0], 0.1, 0.09, 0x9c2f24, 0.085), disc([0, -0.17, 0], 0.075, 0.07, 0x9c2f24, 0.04), disc([0, -0.33, 0], 0.062, 0.24, 0xffc871, 0.05),
    ...[-0.095, 0.095].map((x) => bar([x, -0.47, 0], [x * 0.75, -0.14, 0], 0.01, STEEL)), ring([0, -0.09, 0], 0.09, 0.008, STEEL),
    bar([0, 0, 0], [0, 0.16, 0], 0.008, 0xb9a27a),
  ]);
  const light = canvasTexture(128, 128, (c) => {
    const soft = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [stop, share] of [[0, 0.95], [0.18, 0.7], [0.45, 0.3], [0.75, 0.08], [1, 0]]) soft.addColorStop(stop, `rgba(255,255,255,${share})`);
    c.fillStyle = soft;
    c.fillRect(0, 0, 128, 128);
  });
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: light, color: 0xa8652a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  pool.name = 'pool';
  const flame = glow([{ at: [0, -0.33, 0], color: 0xffa040, size: 1.5 }]);
  const [group, lamp] = [new THREE.Group(), new THREE.Group()];
  lamp.name = 'lamp';
  lamp.add(lantern, flame);
  group.add(lamp, pool);
  return group;
}

/** Collects every lamp of the fair. */
export function createLamps() {
  const pools: Pool[] = [];
  const bulbs: Bulb[] = [];
  return {
    pool: (x: number, z: number, color: number, reach: number, power: number) => void pools.push({ x, z, color, reach, power }),
    bulb: (bulb: Bulb) => void bulbs.push(bulb),
    /** Bulbs on a wire between two points. */
    string(from: Vec, to: Vec, sag: number, every: number, colors: readonly number[], chase = false) {
      const count = Math.max(2, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / every));
      for (let i = 0; i < count; i++) {
        const k = (i + 0.5) / count;
        const [x, y, z] = from.map((a, axis) => a + (to[axis] - a) * k);
        bulbs.push({ at: [x, y - Math.sin(k * Math.PI) * sag, z], color: colors[i % colors.length], beat: i / colors.length, chase });
      }
    },
    /** One light for all pools together: a slide of them, thrown down from high above. It costs a phone as much as a single lamp. */
    shine(middle: { x: number; z: number }, reach: number): THREE.Object3D {
      lightUpright();
      const size = 1024;
      const scale = size / (reach * 2);
      const slide = canvasTexture(size, size, (c) => {
        c.fillStyle = '#000';
        c.fillRect(0, 0, size, size);
        c.globalCompositeOperation = 'lighter';
        for (const { x, z, color, reach: r, power } of pools) {
          const [u, v] = [size / 2 - (x - middle.x) * scale, size / 2 - (z - middle.z) * scale];
          const css = new THREE.Color(color).getStyle().slice(4, -1);
          const soft = c.createRadialGradient(u, v, 0, u, v, r * scale);
          for (const [stop, share] of [[0, 1], [0.25, 0.8], [0.5, 0.45], [0.75, 0.16], [1, 0]]) soft.addColorStop(stop, `rgba(${css},${(share * power).toFixed(3)})`);
          c.fillStyle = soft;
          c.fillRect(u - r * scale, v - r * scale, r * scale * 2, r * scale * 2);
        }
      });
      const light = new THREE.SpotLight(0xffffff, 5, 0, Math.atan(reach / HIGH), 0.02, 0);
      light.map = slide;
      light.position.set(middle.x, HIGH, middle.z);
      // Looking straight down has no way up; this makes it +z.
      light.shadow.camera.up.set(0, 0, 1);
      light.target.position.set(middle.x, 0, middle.z);
      const group = new THREE.Group();
      group.add(light, light.target, glow(bulbs));
      return group;
    },
  };
}
export type Lamps = ReturnType<typeof createLamps>;

// There are thousands of these, so they have few corners.
const bead = (at: Vec, radius: number, color: number) => shape(new THREE.IcosahedronGeometry(radius), color, { at });
const egg = (at: Vec, scale: Vec, color: number) => shape(new THREE.SphereGeometry(1, 8, 5), color, { at, scale });
const disc = (at: Vec, radius: number, height: number, color: number, top = radius) => shape(new THREE.CylinderGeometry(top, radius, height, 12), color, { at });
const ring = (at: Vec, radius: number, tube: number, color: number, turn: Vec = [0, 0, 0]) => shape(new THREE.TorusGeometry(radius, tube, 4, 7), color, { at, turn });

/** What each stall sells: the word on its board, the colours of its cloth, and what lies on the counter. */
const GOODS: { sign: string; board: string; cloth: [number, number]; front: number; wares: () => THREE.BufferGeometry[] }[] = [
  {
    // Syrupy spirals, fresh from the pan.
    sign: 'জিলাপি', board: '#b3261e', cloth: [RED, WHITE], front: 0x8f2a22,
    wares: () => [
      disc([-0.85, 0.55, 1.35], 0.42, 1.1, 0x9b5a34, 0.36), disc([-0.85, 1.14, 1.35], 0.3, 0.14, IRON, 0.5), disc([-0.85, 1.2, 1.35], 0.44, 0.03, 0xd98a1e),
      ...[0, 1, 2, 3].map((i) => ring([-0.85 + Math.cos(i * 1.7) * 0.22, 1.23, 1.35 + Math.sin(i * 1.7) * 0.22], 0.085, 0.03, 0xf08a1a, [Math.PI / 2, 0, 0])),
      disc([0.55, 1.03, 0.9], 0.62, 0.05, STEEL),
      ...Array.from({ length: 20 }, (_, i) => ring([0.55 + Math.cos(i * 2.4) * (0.5 - i * 0.024), 1.08 + i * 0.022, 0.9 + Math.sin(i * 2.4) * (0.5 - i * 0.024)], 0.1, 0.034, i % 3 ? 0xea7414 : 0xf59a28, [Math.PI / 2 - 0.4, i, 0])),
    ],
  },
  {
    sign: 'মিষ্টি', board: '#1d6b45', cloth: [GREEN, WHITE], front: 0x1d5f42,
    wares: () => [[-1, 0xf6efe0], [0, 0x7a3a1c], [1, 0xf0b63a]].flatMap(([x, color]) => [
      disc([x * 0.95, 1.04, 0.9], 0.44, 0.07, STEEL),
      ...Array.from({ length: 14 }, (_, i) => bead([x * 0.95 + Math.cos(i * 2.4) * (0.36 - i * 0.02), 1.12 + Math.floor(i / 5) * 0.1, 0.9 + Math.sin(i * 2.4) * (0.36 - i * 0.02)], 0.085, color)),
    ]),
  },
  {
    // Glass bangles on rods.
    sign: 'চুড়ি', board: '#8c1c5c', cloth: [PINK, 0xf6d6e2], front: 0x7d2350,
    wares: () => [1.12, 1.4, 1.68, 1.96].flatMap((y, row) => [
      bar([-1.4, y, 0.5 - row * 0.12], [1.4, y, 0.5 - row * 0.12], 0.02, WOOD),
      ...Array.from({ length: 11 }, (_, i) => shape(new THREE.CylinderGeometry(0.105, 0.105, 0.2, 7), [RED, GREEN, YELLOW, BLUE, PINK, 0x7a3fb0, 0x1f9f9f][(i * 3 + row * 2) % 7], { at: [-1.25 + i * 0.25, y, 0.5 - row * 0.12], turn: [0, 0, Math.PI / 2] })),
    ]),
  },
  {
    sign: 'খেলনা', board: '#1f4f9c', cloth: [BLUE, YELLOW], front: 0x24508f,
    wares: () => [
      ...Array.from({ length: 9 }, (_, i) => egg([-1.3 + i * 0.32, 1.13, 0.75 + (i % 2) * 0.28], [0.12, 0.12, 0.12], [RED, YELLOW, GREEN, PINK][i % 4])),
      // Paper windmills.
      ...Array.from({ length: 8 }, (_, i): THREE.BufferGeometry[] => {
        const at: Vec = [-1.35 + i * 0.38, 1.75 + (i % 2) * 0.22, 1.05];
        return [bar([at[0], 1, 0.95], at, 0.012, BAMBOO), ...[0, 1].map((k) => box([at[0], at[1], at[2] + 0.02], [0.36, 0.1, 0.015], [RED, YELLOW, GREEN, BLUE, PINK][(i + k * 2) % 5], [0, 0, 0.5 + k * Math.PI / 2]))];
      }).flat(),
    ],
  },
  {
    sign: 'গরম চা', board: '#6b3410', cloth: [0xc8742a, WHITE], front: 0x6b4426,
    wares: () => [
      ball([-0.9, 1.22, 0.9], [0.22, 0.2, 0.22], STEEL), bar([-0.7, 1.24, 0.9], [-0.46, 1.38, 0.9], 0.026, STEEL), ring([-0.9, 1.43, 0.9], 0.13, 0.016, IRON),
      ...Array.from({ length: 7 }, (_, i) => disc([-0.25 + i * 0.17, 1.06, 1.12], 0.045, 0.1, 0xb5652a, 0.055)),
      ...[0xe0b050, 0xb5462f, 0xe8dcc0, 0xd08a3a].map((color, i) => disc([0.2 + i * 0.32, 1.17, 0.7], 0.11, 0.3, color)),
      ...[-0.6, 0.6].flatMap((x) => [box([x * 1.9, 0.42, 2.35], [1.5, 0.06, 0.32], WOOD), box([x * 1.9 - 0.6, 0.2, 2.35], [0.07, 0.4, 0.26], WOOD), box([x * 1.9 + 0.6, 0.2, 2.35], [0.07, 0.4, 0.26], WOOD)]),
    ],
  },
  {
    // Three shots for five taka.
    sign: 'বেলুন ফাটাও', board: '#c2410c', cloth: [YELLOW, RED], front: 0xb0441a,
    wares: () => [
      box([0, 1.6, -0.55], [2.9, 1.7, 0.06], 0x2f4a6a),
      ...Array.from({ length: 40 }, (_, i) => egg([-1.26 + (i % 10) * 0.28, 1 + Math.floor(i / 10) * 0.38, -0.42], [0.115, 0.14, 0.11], [RED, YELLOW, GREEN, PINK, WHITE, BLUE][(i * 7 + Math.floor(i / 10)) % 6])),
      bar([-0.5, 1.08, 1.05], [0.6, 1.12, 0.8], 0.025, IRON), box([-0.62, 1.05, 1.08], [0.3, 0.1, 0.05], WOOD, [0, 0.2, 0]),
    ],
  },
  {
    sign: 'ফুচকা', board: '#7a1f1f', cloth: [WHITE, RED], front: 0xa3221f,
    wares: () => [
      box([-0.4, 1.02, 0.9], [1.5, 0.05, 0.8], WOOD),
      ...Array.from({ length: 34 }, (_, i) => bead([-0.4 + Math.cos(i * 2.4) * (0.6 - i * 0.015), 1.1 + i * 0.013, 0.9 + Math.sin(i * 2.4) * (0.34 - i * 0.008)], 0.075, i % 4 ? 0xd9a24e : 0xc98a35)),
      disc([0.85, 1.15, 0.9], 0.2, 0.32, 0x7d8a3a, 0.26), ...[0, 1, 2].map((i) => disc([1.25, 1.06 + i * 0.035, 1.05], 0.15, 0.02, WHITE)),
    ],
  },
];
export const TRADES = GOODS.length;
/** Which of them fry something. */
export const FRIES = 0;

/** The colour by which a stall is known from afar. */
export const clothOf = (trade: number) => GOODS[trade].cloth[0];

/** A stall under striped cloth, its counter towards +z. Without a trade it is one of those far away: white, to be given a colour, and nothing on the counter. */
export function stall(trade?: number): THREE.Mesh {
  const { cloth, front, wares } = trade === undefined ? { cloth: [0xffffff, 0xd8d0c0], front: 0xa09080, wares: () => [] } : GOODS[trade];
  const stripes = trade === undefined ? 5 : 9;
  const [w, slope] = [3.5 / stripes, 0.2];
  return model([
    ...([[-1.6, 1.55, 2.3], [1.6, 1.55, 2.3], [-1.6, -0.9, 2.8], [1.6, -0.9, 2.8]] as const).map(([x, z, y]) => bar([x, 0, z], [x, y, z], 0.045, BAMBOO)),
    ...Array.from({ length: stripes }, (_, i) => {
      const x = -1.75 + w * (i + 0.5);
      return [box([x, 2.56, 0.4], [w, 0.03, 3], cloth[i % 2], [slope, 0, 0]), box([x, 2.14, 1.88], [w, 0.24 + (i % 2) * 0.06, 0.025], cloth[(i + 1) % 2])];
    }).flat(),
    // The cloth behind, and the counter with its skirt.
    box([0, 1.35, -0.9], [3.2, 2.7, 0.03], front),
    box([0, 0.98, 0.85], [3.1, 0.06, 0.9], WOOD), box([0, 0.48, 1.24], [3.1, 0.95, 0.04], front), box([0, 0.8, 1.27], [3.1, 0.07, 0.03], cloth[0]),
    box([-1.53, 0.48, 0.85], [0.04, 0.95, 0.8], front), box([1.53, 0.48, 0.85], [0.04, 0.95, 0.8], front),
    ...wares(),
  ]);
}

/** Boards are painted on one sheet: those of the stalls, and these. */
const BIG = { circus: ['সার্কাস', '#7a1020'], wheel: ['নাগরদোলা', '#123a7a'], stage: ['মেলার রাত', '#8a1240'] } as const;
const SHEET = [...GOODS.map(({ sign, board }) => [sign, board] as const), ...Object.values(BIG)];

/** Every painted board of the fair as one shape. They shine a little by themselves, so that all can be read at night. */
export function createBoards() {
  const [positions, uvs]: number[][] = [[], []];
  const corner = new THREE.Vector3();
  return {
    /** Its middle is `up` metres above the ground and `ahead` in front of the place, and it looks the way `turn` says. */
    hang(what: number | keyof typeof BIG, { x, z }: { x: number; z: number }, turn: number, up: number, ahead: number, width: number, lean = 0.12) {
      const row = typeof what === 'number' ? what : GOODS.length + Object.keys(BIG).indexOf(what);
      const corners = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
      for (const [side, list] of [corners, [...corners].reverse()].entries()) {
        for (const [u, v] of list) {
          corner.set((u - 0.5) * width, (v - 0.5) * width * 0.25, (v - 0.5) * lean * width * 0.25 + ahead).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
          positions.push(x + corner.x, up + corner.y, z + corner.z);
          // From behind there is only its paint.
          uvs.push(side ? 0.045 : u, 1 - (row + 1 - (side ? 0.5 : v)) / SHEET.length);
        }
      }
    },
    done(): THREE.Mesh {
      const [w, h] = [512, 128];
      const map = canvasTexture(w, h * SHEET.length, (c) => SHEET.forEach(([sign, board], i) => {
        c.save();
        c.translate(0, i * h);
        c.fillStyle = board;
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#ffc61a';
        c.lineWidth = 7;
        c.strokeRect(9, 9, w - 18, h - 18);
        for (let x = 24; x < w; x += 31) {
          for (const y of [9, h - 9]) {
            c.fillStyle = '#fff3d6';
            c.beginPath();
            c.arc(x, y, 4.5, 0, Math.PI * 2);
            c.fill();
          }
        }
        c.font = '700 76px Atma, "Noto Sans Bengali", "Bangla Sangam MN", sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = '#1b0a12';
        c.fillText(t(sign), w / 2 + 4, h / 2 + 8, w - 70);
        c.fillStyle = '#fff0b8';
        c.fillText(t(sign), w / 2, h / 2 + 4, w - 70);
        c.restore();
      }));
      map.anisotropy = 4;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geometry.computeVertexNormals();
      return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.42 }));
    },
  };
}

const COATS = [0xc22f5a, 0x2f7fd8, 0xe0a51f, 0x2f8f5b, 0xd9541e, 0x8a3f9e];
/** Somebody sitting, small and far. */
const sitter = (x: number, y: number, z: number, coat: number) => [
  limb([x, y, z], [x, y + 0.42, z], 0.16, coat), bead([x, y + 0.72, z], 0.13, 0x7a4c30), bead([x, y + 0.77, z - 0.03], 0.13, 0x15100e),
];

/** The big wheel of every fair. Its axle runs along z; `seats` hang between two rims. */
export function wheel(radius: number, seats: number, pace: number, lit: boolean) {
  const object = new THREE.Group();
  const hub = radius + 1.6;
  const turning = new THREE.Group();
  turning.position.y = hub;
  const half = 0.85;
  const at = (i: number, r: number, z: number): Vec => [Math.sin((i / seats) * Math.PI * 2) * r, Math.cos((i / seats) * Math.PI * 2) * r, z];
  const parts: THREE.BufferGeometry[] = [bar([0, 0, -1.6], [0, 0, 1.6], 0.16, IRON)];
  for (let i = 0; i < seats; i++) {
    const paint = lit ? [RED, YELLOW, BLUE][i % 3] : WOOD;
    for (const z of [-half, half]) parts.push(bar(at(i, 0, z), at(i, radius, z), lit ? 0.055 : 0.09, paint));
    parts.push(bar(at(i, radius, -half), at(i, radius, half), 0.05, STEEL));
    if (lit) parts.push(bar(at(i, radius * 0.55, -half), at(i + 1, radius * 0.55, -half), 0.04, WHITE), bar(at(i, radius * 0.55, half), at(i + 1, radius * 0.55, half), 0.04, WHITE));
  }
  for (const z of [-half, half]) if (lit) parts.push(shape(new THREE.TorusGeometry(radius, 0.075, 6, 48), RED, { at: [0, 0, z] }));
  turning.add(model(parts));
  if (lit) {
    const bulbs: Bulb[] = [];
    for (const z of [-half - 0.1, half + 0.1]) {
      for (let i = 0; i < 60; i++) bulbs.push({ at: [Math.sin((i / 60) * Math.PI * 2) * radius, Math.cos((i / 60) * Math.PI * 2) * radius, z], color: GLOWS[Math.floor(i / 5) % 5], size: 1, beat: i / 5, chase: true });
      for (let i = 0; i < seats; i++) for (let k = 1; k < 7; k++) bulbs.push({ at: at(i, (k / 7) * radius, z), color: i % 2 ? 0xffc860 : 0xff6a9a, size: 0.8, beat: k / 7, chase: true });
    }
    turning.add(glow(bulbs));
  }
  const legs = [-1.5, 1.5].flatMap((z) => [-1, 1].map((k) => bar([k * radius * 0.52, 0, z * 1.25], [0, hub, z], 0.13, lit ? BLUE : WOOD)));
  const stand = model([...legs, ...[-1.5, 1.5].map((z) => bar([-radius * 0.27, hub * 0.48, z * 1.12], [radius * 0.27, hub * 0.48, z * 1.12], 0.07, lit ? BLUE : WOOD))]);

  const cabin = merge([
    box([0, -1.15, 0], [1.15, 0.07, 1.3], WOOD), box([0, -0.88, -0.62], [1.15, 0.5, 0.05], RED), box([0, -0.88, 0.62], [1.15, 0.5, 0.05], YELLOW),
    box([-0.55, -0.88, 0], [0.05, 0.5, 1.2], BLUE), box([0.55, -0.88, 0], [0.05, 0.5, 1.2], GREEN),
    ...[-0.5, 0.5].map((x) => bar([x, -0.7, 0], [0, 0.02, 0], 0.03, STEEL)),
    ...sitter(-0.26, -1, 0.1, COATS[0]), ...sitter(0.26, -1, -0.1, COATS[1]),
  ]);
  const cabins = new THREE.InstancedMesh(cabin, paintedMaterial, seats);
  cabins.frustumCulled = false;
  const matrix = new THREE.Matrix4();
  object.add(turning, stand, cabins);
  let angle = 0;
  return {
    object,
    update(dt: number) {
      angle += dt * pace;
      turning.rotation.z = -angle;
      for (let i = 0; i < seats; i++) {
        const a = (i / seats) * Math.PI * 2 + angle;
        // They swing a little behind.
        matrix.makeRotationZ(Math.sin(a * 2 + i) * 0.09).setPosition(Math.sin(a) * radius, hub + Math.cos(a) * radius, 0);
        cabins.setMatrixAt(i, matrix);
      }
      cabins.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Wooden horses going round under a striped roof. */
export function roundabout() {
  const object = new THREE.Group();
  const turning = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [bar([0, 0, 0], [0, 4.7, 0], 0.16, YELLOW), disc([0, 0.32, 0], 3.7, 0.12, 0x8a4a2a)];
  const slices = 16;
  for (let i = 0; i < slices; i++) {
    const roof = new THREE.ConeGeometry(4, 1.25, 1, 1, true, (i / slices) * Math.PI * 2, (Math.PI * 2) / slices);
    parts.push(shape(roof, i % 2 ? RED : YELLOW, { at: [0, 4.1, 0] }));
    const [a, b] = [i, i + 1].map((k) => (k / slices) * Math.PI * 2);
    const mid = (a + b) / 2;
    parts.push(box([Math.sin(mid) * 3.94, 3.34, Math.cos(mid) * 3.94], [1.55, 0.3, 0.03], i % 2 ? BLUE : WHITE, [0, mid, 0]));
  }
  const bulbs: Bulb[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const y = 1.35 + (i % 2) * 0.3;
    const horse = [
      ball([0, y, 0], [0.2, 0.24, 0.48], [WHITE, 0x7a4526, 0xd9a24e, 0x33302e][i % 4]),
      limb([0, y + 0.1, 0.36], [0, y + 0.5, 0.56], 0.1, [WHITE, 0x7a4526, 0xd9a24e, 0x33302e][i % 4]),
      ball([0, y + 0.55, 0.68], [0.09, 0.1, 0.2], [WHITE, 0x7a4526, 0xd9a24e, 0x33302e][i % 4]),
      ...[[-0.12, 0.3], [0.12, 0.3], [-0.12, -0.3], [0.12, -0.3]].map(([x, z]) => bar([x, y - 0.1, z], [x, y - 0.62, z * 1.35], 0.045, [WHITE, 0x7a4526, 0xd9a24e, 0x33302e][i % 4])),
      box([0, y + 0.2, -0.02], [0.44, 0.06, 0.4], RED), ...sitter(0, y + 0.3, -0.05, COATS[i % 6]),
      bar([0, 0.3, 0.2], [0, 3.6, 0.2], 0.03, STEEL),
    ];
    const place = new THREE.Matrix4().makeRotationY(a + Math.PI / 2).setPosition(Math.sin(a) * 2.9, 0, Math.cos(a) * 2.9);
    parts.push(...horse.map((part) => part.applyMatrix4(place)));
  }
  for (let i = 0; i < 40; i++) bulbs.push({ at: [Math.sin((i / 40) * Math.PI * 2) * 4.05, 3.5, Math.cos((i / 40) * Math.PI * 2) * 4.05], color: GLOWS[i % 5], size: 0.6, beat: i / 5, chase: true });
  for (let i = 0; i < 8; i++) for (let k = 1; k < 5; k++) bulbs.push({ at: [Math.sin((i / 8) * Math.PI * 2) * k * 0.95, 4.78 - k * 0.3, Math.cos((i / 8) * Math.PI * 2) * k * 0.95], color: 0xffd070, size: 0.5, beat: k / 4, chase: true });
  turning.add(model(parts), glow(bulbs));
  object.add(turning, model([disc([0, 0.12, 0], 3.9, 0.24, 0x5a3a24)]));
  return { object, update: (dt: number) => void (turning.rotation.y += dt * 0.55) };
}

/** The tent of the circus. Its entrance looks towards +z. */
export function bigTop(): THREE.Object3D {
  const slices = 28;
  const parts: THREE.BufferGeometry[] = [];
  const profile = [[10.5, 0], [10.5, 3], [6.2, 5.1], [2.2, 8.1], [0, 10.4]];
  for (let i = 0; i < slices; i++) {
    for (let k = 1; k < profile.length; k++) {
      const [[r0, y0], [r1, y1]] = [profile[k - 1], profile[k]];
      // The entrance stays open.
      if (k === 1 && (i === 0 || i === slices - 1)) continue;
      const geometry = new THREE.CylinderGeometry(r1, r0, y1 - y0, 1, 1, true, (i / slices) * Math.PI * 2, (Math.PI * 2) / slices);
      parts.push(shape(geometry, i % 2 ? 0xc42a26 : 0xf0e2c0, { at: [0, (y0 + y1) / 2, 0] }));
    }
  }
  parts.push(
    disc([0, 0.02, 0], 10.4, 0.03, 0x2a1a10), bar([0, 9, 0], [0, 12.6, 0], 0.07, WOOD), box([0.65, 12.2, 0], [1.3, 0.6, 0.03], YELLOW),
    ...[-2.5, 2.5].map((x) => bar([x, 0, 10.7], [x, 4.6, 10.7], 0.12, YELLOW)), bar([-2.5, 4.5, 10.7], [2.5, 4.5, 10.7], 0.1, YELLOW),
  );
  const bulbs: Bulb[] = [];
  for (let i = 0; i < slices; i += 2) {
    const a = (i / slices) * Math.PI * 2;
    for (let k = 0; k < 12; k++) {
      const [r, y] = [10.4 * (1 - k / 12), 3.1 + (k / 12) ** 1.12 * 7.2];
      bulbs.push({ at: [Math.sin(a) * r, y + 0.12, Math.cos(a) * r], color: i % 4 ? 0xffc85a : 0xff5a4a, size: 0.6, beat: k / 6, chase: true });
    }
  }
  for (let i = 0; i < 64; i++) bulbs.push({ at: [Math.sin((i / 64) * Math.PI * 2) * 10.6, 3.05, Math.cos((i / 64) * Math.PI * 2) * 10.6], color: GLOWS[i % 5], size: 0.6, beat: i / 5, chase: true });
  const group = new THREE.Group();
  group.add(model(parts), glow(bulbs));
  return group;
}

/** Two horns on a pole, that carry the voice of the man on the mike over the whole fair. */
export const horns = (): THREE.BufferGeometry[] => [
  bar([0, 0, 0], [0, 5.4, 0], 0.06, BAMBOO),
  ...[-0.75, 0.75].flatMap((turn) => [
    shape(new THREE.CylinderGeometry(0.34, 0.05, 0.6, 12, 1, true), 0x8fa0ae, { turn: [Math.PI / 2, 0, 0] }).applyMatrix4(new THREE.Matrix4().makeRotationY(turn).setPosition(Math.sin(turn) * 0.42, 5.1, Math.cos(turn) * 0.42)),
    shape(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 12), 0x23282d, { turn: [Math.PI / 2, 0, 0] }).applyMatrix4(new THREE.Matrix4().makeRotationY(turn).setPosition(Math.sin(turn) * 0.62, 5.1, Math.cos(turn) * 0.62)),
  ]),
];
/** The cones are open at both ends, so they are seen from inside too. */
export const hornMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

/** Where the man on the mike stands, towards +z. */
export const STAGE_TOP = 1.05;
export function stage(): THREE.Object3D {
  const group = new THREE.Group();
  const folds = 22;
  group.add(model([
    box([0, STAGE_TOP / 2, 0], [8.4, STAGE_TOP, 4.6], 0x5a3a24), box([0, STAGE_TOP + 0.02, 0], [8.4, 0.05, 4.6], 0x9a2f2a),
    ...Array.from({ length: folds }, (_, i) => box([-4.1 + (i + 0.5) * (8.2 / folds), STAGE_TOP + 1.7, -2.1 + (i % 2) * 0.07], [8.2 / folds, 3.4, 0.05], i % 2 ? 0x9c1f4a : 0xb52a58)),
    ...Array.from({ length: folds }, (_, i) => box([-4.2 + (i + 0.5) * (8.4 / folds), STAGE_TOP + 3.35 + (i % 2) * 0.05, 2.25], [8.4 / folds, 0.5, 0.04], i % 2 ? YELLOW : 0xc2261f)),
    ...Array.from({ length: folds }, (_, i) => box([-4.2 + (i + 0.5) * (8.4 / folds), 0.5, 2.33], [8.4 / folds, 0.95, 0.04], i % 2 ? YELLOW : 0x1f8a4c)),
    ...[-4.2, 4.2].flatMap((x) => [bar([x, 0, 2.3], [x, 4.7, 2.3], 0.09, YELLOW), bar([x, 0, -2.2], [x, 4.7, -2.2], 0.09, YELLOW)]),
    ...[-2.2, 2.3].map((z) => bar([-4.2, 4.65, z], [4.2, 4.65, z], 0.07, YELLOW)),
    // The mike.
    bar([0, STAGE_TOP, 1.5], [0, STAGE_TOP + 1.42, 1.5], 0.02, STEEL), ball([0, STAGE_TOP + 1.48, 1.46], [0.06, 0.06, 0.08], IRON),
    // Big boxes at both sides.
    ...[-3.6, 3.6].flatMap((x) => [box([x, STAGE_TOP + 0.75, 1.7], [0.9, 1.5, 0.7], 0x1c1a1e), ...[0.4, 1.05].map((y) => shape(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 14), 0x4a4a52, { at: [x, STAGE_TOP + y, 2.07], turn: [Math.PI / 2, 0, 0] }))]),
  ]));
  const bulbs: Bulb[] = [];
  for (let i = 0; i < 34; i++) for (const y of [4.75, STAGE_TOP]) bulbs.push({ at: [-4.2 + i * (8.4 / 33), y, 2.4], color: GLOWS[i % 5], size: 0.5, beat: i / 5, chase: true });
  // Tube lights stand behind the frill.
  for (const x of [-2.6, 0, 2.6]) for (let k = -3; k <= 3; k++) bulbs.push({ at: [x + k * 0.16, STAGE_TOP + 3.05, 1.9], color: 0xcfe6ff, size: 0.75 });
  group.add(glow(bulbs));
  return group;
}

/** Gas balloons on strings, above whoever sells them. */
export function balloons(): THREE.Mesh {
  return model(Array.from({ length: 17 }, (_, i): THREE.BufferGeometry[] => {
    const [a, r] = [i * 2.4, 0.12 + Math.sqrt(i / 17) * 0.62];
    const at: Vec = [Math.cos(a) * r + 0.3, 2.75 + Math.sin(i * 1.9) * 0.32 + (0.6 - r) * 0.7, Math.sin(a) * r];
    return [egg(at, [0.2, 0.25, 0.2], [RED, YELLOW, GREEN, PINK, BLUE, WHITE][i % 6]), bar([0.3, 1.25, 0.1], [at[0], at[1] - 0.24, at[2]], 0.006, 0xcfc6b0)];
  }).flat());
}

/** Fresh green grass, tied in the middle. It hangs by its top. */
function bundle(): THREE.Mesh {
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 44; i++) {
    const [a, r] = [i * 2.4, Math.sqrt(i / 44)];
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const color = [0x57b02c, 0x6cc838, 0x3f9423, 0x8ad94a][i % 4];
    blades.push(
      bar([x * 0.09, -0.42, z * 0.09], [x * 0.2, -0.02 + (i % 3) * 0.04, z * 0.2], 0.022, color, 0.012),
      bar([x * 0.09, -0.42, z * 0.09], [x * (0.3 + (i % 4) * 0.04), -1.05 - (i % 5) * 0.05, z * (0.3 + (i % 4) * 0.04)], 0.026, color, 0.004),
    );
  }
  return model([...blades, shape(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 12), RED, { at: [0, -0.42, 0] })]);
}

/** Those who hold out grass for the oxen, on a pole from behind the fence. */
export function createFeeders(treats: readonly Treat[], beside: (along: number, side: number) => { x: number; z: number; turn: number }, clear: number) {
  const object = new THREE.Group();
  /** From the hands at the fence to the bundle, over the heads of the oxen. */
  const [HANDS, TIP]: Vec[] = [[0, 1.35, -0.25], [0, 2.55, clear - 2.65]];
  /** How high an ox carries its mouth. */
  const MOUTH = 1.4;
  const rod = merge([bar([0, HANDS[1] - 0.25, HANDS[2] - 0.9], TIP, 0.042, BAMBOO, 0.024), bar(TIP, [0, TIP[1] - 0.2, TIP[2]], 0.012, 0xd9c9a0)]);
  const grass = bundle();
  const mouth = new THREE.Vector3();
  const feeders = treats.map(({ along, side }) => {
    const { x, z, turn } = beside(along, side * (clear + 0.35));
    const [stand, pole, food] = [new THREE.Group(), model([rod]), grass.clone()];
    stand.position.set(x, 0, z);
    stand.rotation.y = turn;
    const arm = new THREE.Group();
    // The pole is lifted from where the hands are.
    arm.position.set(...HANDS);
    pole.position.set(-HANDS[0], -HANDS[1], -HANDS[2]);
    arm.add(pole);
    stand.add(arm, food);
    object.add(stand);
    return { stand, arm, food, lift: 0, flight: 0, eater: false };
  });
  let time = 0;
  return {
    object,
    /** Call once per frame with what is shown of the carts. */
    serve(carts: readonly CartState[], dt: number) {
      time += dt;
      feeders.forEach((feeder, i) => {
        const { stand, arm, food } = feeder;
        const eater = eaterOf(treats, i, carts);
        if (eater && !feeder.eater) feeder.flight = 0.0001;
        feeder.eater = !!eater;
        // Up with the empty pole, and down again with the next bundle.
        feeder.lift += (Number(!!eater && eater.chew > 24) - feeder.lift) * (1 - Math.exp(-dt * 7));
        arm.rotation.x = -feeder.lift * 0.62 + Math.sin(time * 1.7 + i * 2) * 0.012;
        const sway = Math.sin(time * 2.1 + i) * 0.05;
        const held = [0, TIP[1] - 0.18 + feeder.lift * 2.4, TIP[2] - feeder.lift * 0.9] as const;
        if (feeder.flight && eater) {
          feeder.flight = Math.min(1, feeder.flight + dt * 3.2);
          const k = feeder.flight;
          // To the mouth of the nearer ox.
          mouth.set(eater.x + Math.sin(eater.heading) * 1.05, MOUTH, eater.z + Math.cos(eater.heading) * 1.05);
          stand.worldToLocal(mouth);
          food.position.set(mouth.x * k, held[1] + (mouth.y - held[1]) * k, TIP[2] + (mouth.z - TIP[2]) * k);
          food.rotation.set(k * 1.4, 0, k);
          food.scale.setScalar(1 - 0.45 * k);
          food.visible = k < 1;
        } else {
          feeder.flight = 0;
          food.position.set(...held);
          food.rotation.set(sway, i, sway * 0.7);
          // The next one is tied on while the pole is up.
          food.scale.setScalar(1);
          food.visible = !eater || eater.chew < 60;
        }
      });
    },
  };
}

/** Paper lanterns with a flame inside, let up into the sky one after the other. */
export function skyLanterns(from: { x: number; z: number }, count: number) {
  const object = glow(Array.from({ length: count }, (_, i) => ({ at: [0, 0, 0] as Vec, color: 0xff8a2c, size: 2.4 + (i % 3) * 0.4, beat: i * 0.37 })));
  object.frustumCulled = false;
  const { position } = object.geometry.attributes;
  let time = 400;
  return {
    object,
    update(dt: number) {
      time += dt;
      for (let i = 0; i < count; i++) {
        const age = (time + i * (260 / count)) % 260;
        const turn = i * 2.4;
        position.setXYZ(i,
          from.x + Math.cos(turn) * (8 + age * 0.35) + Math.sin(age * 0.11 + i) * 5 + age * 0.55,
          2 + age * 0.62,
          from.z + Math.sin(turn) * (8 + age * 0.35) + Math.cos(age * 0.09 + i) * 5 + age * 0.3);
      }
      position.needsUpdate = true;
    },
  };
}
