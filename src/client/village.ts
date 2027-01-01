import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Track } from '../sim/track.ts';
import type { Assets } from './assets.ts';
import { farFrom, figure, outwards, scatter, type Mood, type Spot } from './scenery.ts';
import { ball, bar, box, merge, model, paintedMaterial, shape } from './shapes.ts';

type Patches = ReturnType<typeof scatter>[];

/** A family's yard beside the road. */
export interface Yard {
  x: number;
  z: number;
  /** The way the road runs here. */
  tx: number;
  tz: number;
  side: number;
}

/** Something that can be heard. `size` is roughly how many people or animals there are. */
export interface Place {
  x: number;
  z: number;
  size: number;
}

const WOOD = 0x5f4029;
export const BAMBOO = 0xb08a4a;
const MUD = 0xb9976b;

/** Metres along the road from a yard, and further away from the road. */
export const inYard = ({ x, z, tx, tz, side }: Yard, along: number, back: number) =>
  [x + tx * along - tz * side * back, z + tz * along + tx * side * back] as const;

/** Wraps a building material round a wall or roof, upright and at its real size. */
function clad(geometry: THREE.BufferGeometry, tile: number): THREE.BufferGeometry {
  const { position, normal, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const across = Math.abs(normal.getX(i)) > 0.7 ? position.getZ(i) : position.getX(i);
    const up = Math.abs(normal.getY(i)) > 0.5 ? position.getZ(i) : position.getY(i);
    uv.setXY(i, across / tile, up / tile);
  }
  return geometry;
}

/** A one-room home with a tin roof, its door towards +z. */
export function tinHome(roof: THREE.Texture, walls: THREE.Texture): THREE.Group {
  const [w, h, d] = [6.2, 2.3, 3.9];
  const base = 0.45;
  const slope = 0.5;
  const sheet = (k: number) => {
    const g = new THREE.BoxGeometry(w + 0.9, 0.05, (d / 2 + 0.75) / Math.cos(slope));
    g.rotateX(k * slope);
    return clad(g.translate(0, base + h + 0.5, k * (d / 4 + 0.3)), 2.2);
  };
  const gable = (x: number) => {
    const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, 1.02)]);
    return clad(new THREE.ShapeGeometry(s).rotateY(Math.PI / 2).translate(x, base + h, 0), 1.8).toNonIndexed();
  };
  const group = new THREE.Group();
  const wall = new THREE.MeshLambertMaterial({ map: walls, side: THREE.DoubleSide });
  const body = clad(new THREE.BoxGeometry(w, h, d).translate(0, base + h / 2, 0), 1.8).toNonIndexed();
  group.add(
    new THREE.Mesh(mergeGeometries([body, gable(-w / 2), gable(w / 2)]), wall),
    new THREE.Mesh(mergeGeometries([sheet(1), sheet(-1)]), new THREE.MeshLambertMaterial({ map: roof })),
    model([
      box([0, base / 2, 0.25], [w + 0.9, base, d + 1.3], MUD),
      box([0, 0.11, d / 2 + 1.05], [1.3, 0.22, 0.5], MUD),
      box([0, base + 0.95, d / 2 + 0.02], [1.05, 1.9, 0.08], WOOD),
      box([0, base + 0.95, d / 2 + 0.05], [0.04, 1.8, 0.08], 0x33231a),
      ...[-1.95, 1.95].flatMap((x) => [
        box([x, base + 1.3, d / 2 + 0.02], [0.9, 0.85, 0.08], WOOD),
        ...[-0.24, 0, 0.24].map((k) => bar([x + k, base + 0.9, d / 2 + 0.07], [x + k, base + 1.7, d / 2 + 0.07], 0.015, 0x1e1a18)),
      ]),
      // The porch.
      ...[-3.2, -1.1, 1.1, 3.2].map((x) => bar([x, base, d / 2 + 0.65], [x, base + h - 0.08, d / 2 + 0.65], 0.05, BAMBOO)),
      bar([-3.4, base + h - 0.06, d / 2 + 0.65], [3.4, base + h - 0.06, d / 2 + 0.65], 0.045, BAMBOO),
    ]),
  );
  return group;
}

/** Rice straw stacked round a pole. */
export function haystack(straw: THREE.Texture): THREE.Group {
  const profile = [[1.5, 0], [1.85, 0.7], [1.95, 1.3], [1.6, 2], [0.95, 2.6], [0.2, 3], [0, 3.05]].map(([r, y]) => new THREE.Vector2(r, y));
  const stack = new THREE.LatheGeometry(profile, 14);
  const { uv } = stack.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 1.4);
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(stack, new THREE.MeshLambertMaterial({ map: straw, color: 0xf0cf86 })),
    model([bar([0, 2.6, 0], [0.05, 3.7, 0], 0.05, BAMBOO)]),
  );
  return group;
}

/** Washing drying between two poles. */
export function washing(): THREE.Mesh {
  const cloth = (x: number, w: number, h: number, color: number) => box([x, 1.95 - h / 2, 0], [w, h, 0.025], color, [0.06, 0, 0]);
  return model([
    bar([-2.7, 0, 0], [-2.7, 2.1, 0], 0.045, BAMBOO),
    bar([2.7, 0, 0], [2.7, 2.1, 0], 0.045, BAMBOO),
    bar([-2.7, 1.98, 0], [2.7, 1.98, 0], 0.012, 0xd8cba8),
    cloth(-1.75, 1.3, 1.25, 0xc22f5a),
    cloth(-0.45, 0.95, 1.1, 0x2f8f5b),
    cloth(0.6, 0.75, 0.7, 0xf2ead8),
    cloth(1.75, 1.2, 1.2, 0x3b6fb8),
  ]);
}

/** The tea stall where the men of the village sit. */
export function teaStall(roof: THREE.Texture, walls: THREE.Texture): THREE.Group {
  const group = new THREE.Group();
  const sheet = clad(new THREE.BoxGeometry(4.2, 0.05, 3.4).rotateX(0.16).translate(0, 2.45, 0.1), 2.2);
  const back = clad(new THREE.BoxGeometry(3.6, 2.1, 0.05).translate(0, 1.15, -1.2), 1.8);
  const jar = (x: number, color: number) => ball([x, 1.12, 0.45], [0.1, 0.14, 0.1], color);
  group.add(
    new THREE.Mesh(sheet, new THREE.MeshLambertMaterial({ map: roof })),
    new THREE.Mesh(back, new THREE.MeshLambertMaterial({ map: walls })),
    model([
      ...([[-1.8, 1.2], [1.8, 1.2], [-1.8, -1.2], [1.8, -1.2]] as const).map(([x, z]) => bar([x, 0, z], [x, z > 0 ? 2.25 : 2.65, z], 0.055, BAMBOO)),
      box([0, 0.5, 0.45], [3.2, 0.95, 0.6], 0x2f6f74),
      box([0, 1, 0.45], [3.4, 0.06, 0.75], WOOD),
      jar(-1.3, 0xd9a441), jar(-1.02, 0xb5462f), jar(-0.74, 0xe8dcc0), jar(1.2, 0xd9a441),
      ball([0.35, 1.16, 0.45], [0.17, 0.15, 0.17], 0x9a9ea2),
      bar([0.5, 1.17, 0.45], [0.68, 1.27, 0.45], 0.02, 0x9a9ea2),
      // Bananas hanging from the roof.
      ...[-0.6, -0.45, 1.45].map((x) => ball([x, 1.95, 0.95], [0.06, 0.17, 0.08], 0xe6c02e)),
      ...[-2.4, 2.4].flatMap((x) => [
        box([x, 0.45, 1.9], [1.7, 0.06, 0.34], WOOD),
        ...[-0.7, 0.7].map((k) => box([x + k, 0.22, 1.9], [0.07, 0.44, 0.28], WOOD)),
      ]),
    ]),
  );
  return group;
}

/** A village pond: still water inside a grassy bank. */
function pond(grass: THREE.Texture, sky: THREE.Texture): THREE.Group {
  const wave = (a: number) => 1 + Math.sin(a * 2 + 1) * 0.12 + Math.sin(a * 3) * 0.07;
  const reshape = (g: THREE.BufferGeometry) => {
    const { position } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const k = wave(Math.atan2(position.getZ(i), position.getX(i)));
      position.setXYZ(i, position.getX(i) * k * 1.35, position.getY(i), position.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const bank = reshape(new THREE.LatheGeometry([[8.6, 0], [7.4, 0.42], [6.9, 0.4], [5.9, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 28));
  const { uv } = bank.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i));
  const water = reshape(new THREE.CircleGeometry(6.6, 28).rotateX(-Math.PI / 2).translate(0, 0.1, 0));
  // The low sky, upside down, as still water shows it.
  const place = water.attributes;
  for (let i = 0; i < place.position.count; i++) place.uv.setXY(i, 0.18 + place.position.getX(i) * 0.012, 0.3 + place.position.getZ(i) * 0.03);
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(bank, new THREE.MeshLambertMaterial({ map: grass, color: 0xb9c48a, side: THREE.DoubleSide })),
    new THREE.Mesh(water, new THREE.MeshBasicMaterial({ map: sky, color: 0x8b9c8c })),
  );
  return group;
}

/** Swept earth round a home, fading into the grass. */
function sweptYard(earth: THREE.Texture): THREE.Mesh {
  const geometry = new THREE.RingGeometry(0.01, 11, 26, 4).rotateX(-Math.PI / 2);
  const { position, uv } = geometry.attributes;
  const colors = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const r = Math.hypot(position.getX(i), position.getZ(i));
    colors.set([1, 0.97, 0.9, r < 6 ? 1 : r < 9 ? 0.75 : 0], i * 4);
    uv.setXY(i, position.getX(i) / 3.2, position.getZ(i) / 3.2);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: earth, vertexColors: true, transparent: true, depthWrite: false }));
  mesh.receiveShadow = true;
  return mesh;
}

export const FLAGS = [0xd8342b, 0xf2b21c, 0x1f8a4c, 0xf4ead2, 0x2f6fc0];

/** Paper flags on strings beside the start, and across the road. */
function bunting(track: Track, clear: number): THREE.Mesh {
  const { samples } = track;
  const n = samples.length;
  const parts: THREE.BufferGeometry[] = [];
  const string = (from: THREE.Vector3, to: THREE.Vector3, sag: number) => {
    const length = from.distanceTo(to);
    const count = Math.round(length / 0.42);
    const at = (t: number) => from.clone().lerp(to, t).setY(from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * sag);
    for (let i = 0; i < count; i++) {
      const [a, b] = [at((i + 0.1) / count), at((i + 0.9) / count)];
      const tip = a.clone().add(b).multiplyScalar(0.5).setY((a.y + b.y) / 2 - 0.36);
      const flag = new THREE.BufferGeometry().setFromPoints([a, tip, b, a, b, tip]);
      flag.computeVertexNormals();
      parts.push(shape(flag, FLAGS[i % FLAGS.length]));
    }
  };
  const pole = (i: number, side: number, height = 4.3) => {
    const s = samples[(i + n) % n];
    const d = outwards(track, i * track.spacing, side * (clear - 0.4));
    return new THREE.Vector3(s.x - s.tz * d, height, s.z + s.tx * d);
  };
  const stops = [-14, -7, 7, 14, 21, 28];
  for (const side of [-1, 1]) {
    stops.forEach((i, k) => {
      const p = pole(i, side);
      parts.push(bar([p.x, 0, p.z], [p.x, 4.5, p.z], 0.05, BAMBOO));
      if (k) string(pole(stops[k - 1], side), p, 0.7);
    });
  }
  // Those across the road hang above the camera.
  for (const i of [-14, 14, 28]) {
    const [left, right] = [pole(i, -1, 7.4), pole(i, 1, 7.4)];
    for (const p of [left, right]) parts.push(bar([p.x, 0, p.z], [p.x, 7.6, p.z], 0.07, BAMBOO));
    string(left, right, 0.9);
  }
  const mesh = new THREE.Mesh(merge(parts), paintedMaterial);
  mesh.castShadow = true;
  return mesh;
}

const SAREES = [0xc22f5a, 0x2f8f5b, 0xe0a51f, 0x3b6fb8, 0xd9541e, 0x8a3f9e, 0xbd2a2a, 0x1f8f95, 0xe8d9c0];
const SHIRTS = [0xffffff, 0xffffff, 0xcfe0ee, 0xe9dcb8, 0xbcd3b0, 0xe6c3b2];
const KURTAS = [0x2f7fd8, 0x2f8f5b, 0xf0e6d0, 0xd8432f, 0xf2b21c, 0x6a4fa3, 0xe8e2d6];
/** Who comes to watch, how they move, and what they wear. Tempo is in movements per second. */
const PEOPLE = [
  { name: 'woman-wave', tempo: 1.3, colors: SAREES },
  { name: 'woman-clap', tempo: 2.3, colors: SAREES },
  { name: 'man-cheer', tempo: 1.6, colors: SHIRTS },
  { name: 'man-clap', tempo: 2.5, colors: SHIRTS },
  { name: 'man-fist', tempo: 1.8, colors: KURTAS },
] as const;

/** Throws a shadow, and takes those of others. */
export function solid(object: THREE.Object3D): THREE.Object3D {
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return object;
}

/** People or animals, detailed when close, simple when far. The simple ones make the shadows for both. */
export function crowd(scene: THREE.Object3D, { people }: Assets['models'], name: string, spots: Spot[], mood: Mood): Patches {
  const [near, far] = ['near', 'far'].map((how) => people.scene.getObjectByName(`${name}-${how}`) as THREE.Mesh);
  return [
    scatter(scene, figure(near, mood), spots, 0, 27),
    scatter(scene, figure(far, mood), spots, 27, 130),
    scatter(scene, figure(far, mood, true), spots, 0, 40),
  ];
}

/** The stage of the two at the mike: metres past the start line, behind the fence, and how much room it takes along the road. */
export const MIKE_AT = { along: -4.3, back: 1.6, room: 4.4 };

/** Tells whether a place is needed for that stage, on either side of a road whose fences stand `clear` metres from its middle. `wide` is how far something reaches. */
export const stageRoom = (track: Track, clear: number) => (x: number, z: number, wide = 0) => {
  const [{ x: x0, z: z0, tx, tz }] = track.samples;
  return Math.abs((x - x0) * tx + (z - z0) * tz - MIKE_AT.along) < MIKE_AT.room / 2 + wide && farFrom(track, x, z) < clear + MIKE_AT.back * 2 + wide;
};

/** Those who watch the race from behind the fence, which stands `clear` metres from the middle of the road. */
export function createAudience(track: Track, clear: number, random: () => number, heightAt?: (x: number, z: number) => number) {
  const between = (from: number, to: number) => from + random() * (to - from);
  const { samples } = track;
  const n = samples.length;
  const crowds: Place[] = [];
  const drums: Place[] = [];
  const watchers = PEOPLE.map((): Spot[] => []);
  const drummers: Spot[] = [];
  const taken = stageRoom(track, clear);

  /** Someone at the fence, facing the road. `i` counts track samples. */
  const watch = (i: number, side: number, back: number) => {
    const s = samples[(Math.round(i) + n) % n];
    const slide = between(-0.6, 0.6);
    const d = outwards(track, i * track.spacing, side * (clear + back));
    const [x, z] = [s.x - s.tz * d + s.tx * slide, s.z + s.tx * d + s.tz * slide];
    // On the inside of a bend, the next stretch of road may be in the way.
    if (farFrom(track, x, z) <= clear + 0.3) return;
    const who = Math.floor(random() * PEOPLE.length);
    const { colors } = PEOPLE[who];
    const watcher = {
      x, z, y: heightAt?.(x, z),
      // Some are youngsters.
      size: random() < 0.22 ? between(0.72, 0.86) : between(0.93, 1.06),
      turn: Math.atan2(side * s.tz, -side * s.tx) + between(-0.5, 0.5),
      color: new THREE.Color(colors[Math.floor(random() * colors.length)]),
    };
    if (!taken(x, z)) watchers[who].push(watcher);
  };
  const group = (i: number, side: number, people: number) => {
    const s = samples[(Math.round(i) + n) % n];
    const d = outwards(track, i * track.spacing, side * (clear + 1.2));
    crowds.push({ x: s.x - s.tz * d, z: s.z + s.tx * d, size: people });
    for (let k = 0; k < people; k++) watch(i + between(-people, people) * 0.22, side, between(0.5, 2.4));
  };

  // Most of the village stands along the first straight.
  for (const side of [-1, 1]) {
    for (let i = -10; i < 30; i += 0.72) watch(i, side, 0.55 + (random() < 0.4 ? between(0.9, 1.9) : between(0, 0.4)));
    for (const i of [-5, 8, 22]) {
      const s = samples[(i + n) % n];
      const d = outwards(track, i * track.spacing, side * (clear + 1));
      crowds.push({ x: s.x - s.tz * d, z: s.z + s.tx * d, size: 18 });
    }
    const s = samples[4];
    const out = outwards(track, 4 * track.spacing, side * clear);
    for (const k of [0, 1.5]) {
      const d = out - side * 0.7;
      const [x, z] = [s.x - s.tz * d + s.tx * k, s.z + s.tx * d + s.tz * k];
      drummers.push({ x, z, size: 1.03, turn: Math.atan2(side * s.tz, -side * s.tx) - side * 0.3, color: new THREE.Color(k ? 0xf2b21c : 0xd8432f) });
    }
    drums.push({ x: s.x - s.tz * out, z: s.z + s.tx * out, size: 1 });
  }

  return {
    crowds, drums,
    /** A few people together. */
    group,
    show: (scene: THREE.Object3D, models: Assets['models']): Patches => [
      ...PEOPLE.flatMap(({ name, tempo }, i) => crowd(scene, models, name, watchers[i], { tempo, lively: true })),
      ...crowd(scene, models, 'drummer', drummers, { tempo: 4.4, lively: false }),
    ],
  };
}

/** Everything people built and everyone who lives here. */
export function addPeople(scene: THREE.Object3D, track: Track, clear: number, homes: Yard[], assets: Assets, seeded: (seed: number) => () => number) {
  const { models, images } = assets;
  const random = seeded(77);
  const between = (from: number, to: number) => from + random() * (to - from);
  const { samples } = track;
  const n = samples.length;
  const herds: Place[] = [];
  const [bamboo, tin, stacks, lines, ponds, yards, stalls, white, brown]: Spot[][] = Array.from({ length: 9 }, () => []);
  const free = (x: number, z: number, gap: number) => farFrom(track, x, z) > clear + gap;

  const audience = createAudience(track, clear, random);
  for (let i = 48; i < n - 24; i += 17) audience.group(i + between(-4, 4), random() < 0.5 ? -1 : 1, Math.round(between(3, 7)));

  homes.forEach((home, i) => {
    const facing = Math.atan2(home.side * home.tz, -home.side * home.tx);
    const put = (list: Spot[], along: number, back: number, gap: number, size = 1, turn = facing + between(-0.15, 0.15)) => {
      const [x, z] = inYard(home, along, back);
      if (free(x, z, gap)) list.push({ x, z, size, turn });
      return [x, z] as const;
    };
    put(yards, 4, 1, -2);
    put(i % 2 ? tin : bamboo, i % 2 ? 11 : -11, 2, 4.5);
    if (i % 3 !== 1) put(i % 2 ? bamboo : tin, 3, 11, 5, 0.95, facing + (i % 2 ? 1.2 : -1.1));
    put(stacks, i % 2 ? -7 : 8, -2.5, 2, between(0.8, 1.1));
    put(stacks, i % 2 ? -10 : 11, 0.5, 2, between(0.65, 0.9));
    put(lines, i % 2 ? 5 : -5, -4, 0.8, 1, facing + 0.25);
    if (i % 3 === 0) put(ponds, i % 2 ? -24 : 24, 1, 10);
    const [x, z] = put(i % 2 ? white : brown, i % 2 ? -4 : 5, -5.5, 1.6, 0.95, random() * 6.3);
    herds.push({ x, z, size: 1 });
  });
  // Tea stalls: one by the start, one half way round.
  for (const [i, side] of [[34, 1], [Math.floor(n * 0.5), -1]] as const) {
    const s = samples[i];
    const d = outwards(track, i * track.spacing, side * (clear + 4.2));
    stalls.push({ x: s.x - s.tz * d, z: s.z + s.tx * d, size: 1, turn: Math.atan2(side * s.tz, -side * s.tx) });
  }
  // Cows grazing in the open.
  for (let i = 0; i < 26; i++) {
    const at = Math.floor(random() * n);
    const s = samples[at];
    const d = outwards(track, at * track.spacing, (random() < 0.5 ? -1 : 1) * (clear + between(6, 22)));
    const [x, z] = [s.x - s.tz * d, s.z + s.tx * d];
    if (!free(x, z, 4) || homes.some((home) => Math.hypot(home.x - x, home.z - z) < 18)) continue;
    (random() < 0.5 ? white : brown).push({ x, z, size: between(0.8, 1.05), turn: random() * Math.PI * 2 });
    herds.push({ x, z, size: 1 });
  }

  scene.add(bunting(track, clear));

  const patches = [
    scatter(scene, sweptYard(images.road), yards, 0, 150),
    scatter(scene, solid(tinHome(images.tin, images.bamboo)), bamboo, 0, 190),
    scatter(scene, solid(tinHome(images.tin, images.tin)), tin, 0, 190),
    scatter(scene, solid(haystack(images.field)), stacks, 0, 170),
    scatter(scene, solid(washing()), lines, 0, 110),
    scatter(scene, solid(teaStall(images.tin, images.bamboo)), stalls, 0, 150),
    scatter(scene, pond(images.grass, images.sky), ponds, 0, 190),
    ...audience.show(scene, models),
    ...crowd(scene, models, 'cow-white', white, { tempo: 0.13, lively: false }),
    ...crowd(scene, models, 'cow-brown', brown, { tempo: 0.11, lively: false }),
  ];
  const { crowds, drums } = audience;
  return { patches, places: { crowds, drums, herds, homes: homes.map(({ x, z }): Place => ({ x, z, size: 1 })) } };
}

export interface Places {
  crowds: Place[];
  drums: Place[];
  herds: Place[];
  homes: Place[];
  /** Where water laps. */
  shores?: Place[];
  /** Where something fries in oil. */
  pans?: Place[];
  /** Horns that carry the voice of the man on the mike. */
  horns?: Place[];
}
