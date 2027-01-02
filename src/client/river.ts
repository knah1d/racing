import * as THREE from 'three';
import { place } from '../sim/autopilot.ts';
import { FIRM, firmAt, firmLine, FORD, onBridge, smooth } from '../sim/river.ts';
import { fenceAt, type Track } from '../sim/track.ts';
import { modelFile, type Assets } from './assets.ts';
import { boats, bridge, createBirds, dryingNet, flags, liftNet, melon, WATER } from './riverside.ts';
import { roughOf } from './rough.ts';
import { card, farFrom, outwards, scatter, wind, type Spot } from './scenery.ts';
import { bar, model, paintedMaterial, shape } from './shapes.ts';
import { BAMBOO, createAudience, crowd, haystack, solid, stageRoom, teaStall, tinHome, washing, type Place } from './village.ts';
import { addStart, FENCE_GAP, middle, placesBeside, ribbon, seeded, type Land } from './world.ts';

const HAZE = 0xe9b080;
const towards = (way: number, height: number) => new THREE.Vector3(Math.sin(way) * Math.cos(height), Math.sin(height), Math.cos(way) * Math.cos(height));
/** The sun in the picture of the sky. The light comes from a little higher, or shadows would be too long, and more from the side. */
const SUN_WAY = 2.6;
const SUN = towards(SUN_WAY, 0.183);
const LIGHT = towards(SUN_WAY - 0.2, 0.35);
/** Turns the picture, whose sun is in its middle. */
const SKY_TURN = SUN_WAY - Math.PI / 2;
/** How far the bed of the channel lies below the road, and the bridge above it. */
const DEPTH = 0.85;
const DECK = 0.19;
/** Metres between two points of the ground. */
const CELL = 2.5;

const PICTURES = ['sky', 'sand', 'track', 'kash'] as const;
type Pictures = Record<(typeof PICTURES)[number], THREE.Texture>;

async function loadPictures(progress: (share: number) => void): Promise<Pictures> {
  const loader = new THREE.TextureLoader();
  let done = 0;
  const pairs = PICTURES.map(async (name) => {
    const texture = await loader.loadAsync(modelFile(`river-${name}.webp`));
    // The other two hold slopes, not colours.
    if (name === 'sky' || name === 'kash') texture.colorSpace = THREE.SRGBColorSpace;
    else texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    progress(++done / PICTURES.length);
    return [name, texture] as const;
  });
  return Object.fromEntries(await Promise.all(pairs)) as Pictures;
}

/** The bed of the channel where the road goes through it. */
const channel = (along: number) => -DEPTH * smooth((11.6 - Math.abs(along - FORD.along)) / 7.2);

/** Two small islands in the lagoon: where, and how far they reach. */
const ISLETS = [[82, 118, 15, 27], [98, -46, 13, 31]] as const;

/** The lie of the land: flat along the road, low dunes beside it, then a beach that runs out into the water. */
function lieOf(track: Track) {
  return (x: number, z: number) => {
    const { along, side } = place(track, { x, z });
    // Beside the wide ground on which friends line up, all of this lies further out.
    const distance = Math.abs(side) + track.wallDistance - fenceAt(track, along, side);
    const shore = side > 0
      ? 37 + 5 * Math.sin(x * 0.031 + 1.2) + 5 * Math.sin(z * 0.043) - 8 * smooth((x - 110) / 40)
      : 27 + 4 * Math.sin(z * 0.05 + 2) + 3 * Math.sin(x * 0.09);
    const inland = shore - distance;
    const hills = 0.5 + 0.5 * Math.sin(x * 0.13 + Math.sin(z * 0.07) * 1.7) * Math.sin(z * 0.11 + 1 + Math.sin(x * 0.05));
    const wild = inland > 0
      ? 1.1 * hills * smooth(inland / 14) + WATER * (1 - smooth(inland / 9))
      : Math.max(-2.4, WATER + inland * 0.11);
    let y = wild * smooth((distance - 15.5) / 5);
    for (const [ix, iz, w, d] of ISLETS) y = Math.max(y, 0.75 + 0.5 * hills - 1.5 * Math.sqrt(((x - ix) / w) ** 2 + ((z - iz) / d) ** 2) ** 1.6 - 0.1 * Math.sin(x * 0.4 + z * 0.23));
    // The channel comes from the river, crosses the road and ends in the lagoon.
    const away = Math.abs(along - FORD.along);
    if (distance < 80) {
      const wide = 11.6 + Math.max(0, distance - 15) * 0.22;
      y += (Math.min(y, -DEPTH - Math.max(0, distance - 15) * 0.02) - y) * smooth((wide - away) / 7.2);
    }
    const off = side - firmLine(track, along);
    return { y, across: Math.sign(off) * Math.max(0, Math.abs(off) + FIRM - firmAt(track, along, side)) };
  };
}

/** Sand and water, as one net of points: each square is dry, wet, or both at the shore. */
function addGround(scene: THREE.Object3D, track: Track, pictures: Pictures) {
  const lie = lieOf(track);
  const xs = track.samples.map((s) => s.x);
  const zs = track.samples.map((s) => s.z);
  const margin = 62;
  const [x0, z0] = [Math.min(...xs) - margin, Math.min(...zs) - margin];
  const columns = Math.ceil((Math.max(...xs) + margin - x0) / CELL);
  const rows = Math.ceil((Math.max(...zs) + margin - z0) / CELL);
  const places = Array.from({ length: (columns + 1) * (rows + 1) }, (_, i) =>
    lie(x0 + (i % (columns + 1)) * CELL, z0 + Math.floor(i / (columns + 1)) * CELL));

  /** The squares in which some corner fits. */
  const net = (fits: (y: number) => boolean, height: (y: number) => number, extra: [name: string, of: (place: (typeof places)[number]) => number]) => {
    const kept = new Map<number, number>();
    const [positions, values, index]: number[][] = [[], [], []];
    const point = (i: number) => {
      let k = kept.get(i);
      if (k === undefined) {
        kept.set(i, (k = kept.size));
        positions.push(x0 + (i % (columns + 1)) * CELL, height(places[i].y), z0 + Math.floor(i / (columns + 1)) * CELL);
        values.push(extra[1](places[i]));
      }
      return k;
    };
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = row * (columns + 1) + column;
        const corners = [a, a + columns + 1, a + columns + 2, a + 1];
        if (!corners.some((i) => fits(places[i].y))) continue;
        const [p, q, r, s] = corners.map(point);
        index.push(p, q, r, p, r, s);
      }
    }
    return { positions, values, index, name: extra[0] };
  };
  const build = ({ positions, values, index, name }: ReturnType<typeof net>) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };

  // Deep down the water hides everything.
  const sand = new THREE.Mesh(build(net((y) => y > WATER - 0.9, (y) => y, ['across', (p) => p.across])), sandy(pictures));
  sand.receiveShadow = true;

  const wet = net((y) => y < WATER + 0.08, () => WATER, ['deep', (p) => WATER - p.y]);
  // The river goes on to the horizon.
  const far = 1100;
  const [x1, z1] = [x0 + columns * CELL, z0 + rows * CELL];
  const [across, down] = [[-far, x0, x1, far], [-far, z0, z1, far]];
  for (let i = 0; i < 9; i++) {
    if (i === 4) continue;
    const [a, b, c, d] = [across[i % 3], across[(i % 3) + 1], down[Math.floor(i / 3)], down[Math.floor(i / 3) + 1]];
    wet.index.push(...[0, 1, 2, 0, 2, 3].map((k) => wet.values.length + k));
    wet.positions.push(a, WATER, c, a, WATER, d, b, WATER, d, b, WATER, c);
    wet.values.push(2, 2, 2, 2);
  }
  const water = new THREE.Mesh(build(wet), rippling(pictures));
  // Before everything else that lets light through.
  water.renderOrder = -1;
  scene.add(sand, water);
  return lie;
}

/** Pale sand in ripples, and the firm track through it: darker, damp, and worn by wheels and hooves. */
function sandy({ sand, track }: Pictures): THREE.Material {
  const material = new THREE.MeshStandardMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { sand: { value: sand }, trodden: { value: track }, wind });
    shader.vertexShader = `attribute float across;\nvarying float vAcross;\nvarying vec3 vPlace;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAcross = across;\nvPlace = position;');
    shader.fragmentShader = `uniform sampler2D sand;\nuniform sampler2D trodden;\nuniform float wind;\nvarying float vAcross;\nvarying vec3 vPlace;\n${shader.fragmentShader}`
      .replace('#include <map_fragment>', `
        vec2 spot = vPlace.xz;
        vec3 ripple = texture2D(sand, spot / 8.0).rgb;
        vec3 trod = texture2D(trodden, spot / 3.6).rgb;
        float broad = texture2D(sand, spot / 67.0 + 0.3).b - 0.5;
        float off = abs(vAcross + broad * 1.6);
        float firm = 1.0 - smoothstep(${(FIRM - 0.35).toFixed(2)}, ${(FIRM + 0.75).toFixed(2)}, off + (trod.b - 0.5) * 1.4);
        // Ruts worn by the wheels of many carts, each a little beside the last.
        float wander = 0.2 * sin(spot.y * 0.19 + spot.x * 0.13) + 0.12 * sin(spot.y * 0.43 - spot.x * 0.31 + 2.0);
        float ruts = 1.0 - smoothstep(0.06, 0.24, abs(abs(vAcross - wander) - 0.95));
        ruts += 0.7 * (1.0 - smoothstep(0.05, 0.22, abs(abs(vAcross + wander * 1.7 - 0.35) - 0.95)));
        ruts = min(1.0, ruts) * firm;
        float wet = 1.0 - smoothstep(${(WATER + 0.02).toFixed(2)}, ${(WATER + 0.26).toFixed(2)}, vPlace.y + broad * 0.2);
        vec3 loose = vec3(0.7, 0.55, 0.335) * (0.94 + (ripple.b - 0.5) * 0.5 + (ripple.g - 0.5) * 0.7 + broad * 0.5);
        vec3 packed = vec3(0.36, 0.275, 0.185) * (1.0 + (trod.b - 0.5) * 0.9 + broad * 0.4) * (1.0 - 0.38 * ruts);
        diffuseColor.rgb = mix(loose, packed, firm);
        // The wind chases loose grains over the ground.
        float gust = texture2D(sand, vec2(spot.x / 6.0, spot.y / 46.0 - wind * 0.15)).b * texture2D(sand, vec2(spot.x / 19.0 + 0.4, spot.y / 90.0 - wind * 0.085)).b;
        float chased = smoothstep(0.29, 0.45, gust) * (1.0 - wet);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.65, 0.47), chased * 0.45);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.46, 0.42), wet);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(1.0, 0.82, firm), 0.42, wet);')
      .replace('#include <normal_fragment_maps>', `
        vec2 slope = mix((ripple.rg - 0.5) * 2.6 * (1.0 - chased * 0.6), (trod.rg - 0.5) * 2.3, firm) * (1.0 - 0.75 * wet);
        normal = normalize(normal + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y));`);
  };
  return material;
}

/** River water: brown where it is shallow, and at flat angles a mirror of the sky, broken by ripples that run with the wind. */
function rippling({ sand, sky }: Pictures): THREE.Material {
  const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { ripples: { value: sand }, heaven: { value: sky }, sun: { value: SUN }, wind });
    shader.vertexShader = `attribute float deep;\nvarying float vDeep;\nvarying vec3 vPlace;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = deep;\nvPlace = position;');
    shader.fragmentShader = `uniform sampler2D ripples;\nuniform sampler2D heaven;\nuniform vec3 sun;\nuniform float wind;\nvarying float vDeep;\nvarying vec3 vPlace;\n${shader.fragmentShader}`
      .replace('#include <map_fragment>', `
        vec3 look = normalize(vPlace - cameraPosition);
        vec2 spot = vPlace.xz;
        vec2 swell = texture2D(ripples, spot / 23.0 - vec2(0.004, 0.034) * wind).rg + texture2D(ripples, spot / 9.0 - vec2(-0.012, 0.075) * wind).rg - 1.0;
        vec3 face = normalize(vec3(swell.x * 0.32, 1.0, swell.y * 0.32));
        vec3 thrown = reflect(look, face);
        thrown.y = abs(thrown.y);
        float way = fract(1.0 - (atan(thrown.z, -thrown.x) - ${SKY_TURN.toFixed(4)}) / 6.28318531);
        vec3 mirrored = textureLod(heaven, vec2(way, asin(min(1.0, thrown.y)) / 1.5707963), 2.5).rgb;
        float glance = 0.04 + 0.96 * pow(1.0 - max(dot(-look, face), 0.0), 4.0);
        vec3 murky = mix(vec3(0.3, 0.235, 0.15), vec3(0.075, 0.095, 0.09), smoothstep(0.1, 1.3, vDeep));
        // Little waves lap at the shore.
        float lap = vDeep + 0.035 * sin(wind * 1.3 + spot.x * 0.31 + sin(spot.y * 0.23) * 2.0) + swell.y * 0.05;
        float foam = smoothstep(0.0, 0.03, lap) * (1.0 - smoothstep(0.03, 0.1, lap)) * 0.6;
        diffuseColor.rgb = mix(murky, mirrored, glance);
        float glitter = pow(max(dot(thrown, sun), 0.0), 420.0);
        diffuseColor.rgb += vec3(1.0, 0.72, 0.36) * glitter * 2.2;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.7, 0.56), foam);
        diffuseColor.a = max(smoothstep(0.0, 0.04, lap) * max(mix(0.45, 1.0, smoothstep(0.1, 0.8, vDeep)), glance), min(1.0, glitter));`);
  };
  return material;
}

/** Stretches with kash behind the rope: metres along the lap from and to, the side, and how thick it stands. */
const WALLS = [
  [4, 126, 1, 2], [58, 142, -1, 2.4], [196, 224, -1, 1.5], [262, 322, -1, 2.6], [288, 322, 1, 1.6], [402, 466, 1, 2.2], [508, 540, -1, 1.6],
  [642, 742, -1, 2.6], [664, 764, 1, 2.4], [826, 852, 1, 1.6], [838, 868, -1, 1.8], [876, 1008, 1, 2.4], [930, 1000, -1, 2],
] as const;
const KASH = [1.8, 1.6, 1.3] as const;
/** Groups who watch, and how many they are. Most come to see who falls off the bridge. */
const CROWDS = [
  [572, 1, 9], [574, -1, 8], [628, 1, 9], [631, -1, 7], [330, 1, 5], [384, 1, 6], [236, 1, 6], [476, 1, 4], [700, -1, 4], [794, 1, 7], [880, -1, 5], [946, 1, 6],
] as const;

let loaded: Promise<Pictures> | undefined;
/** Loads and builds the road over the river bank. */
export async function createRiver(track: Track, assets: Assets, progress: (share: number) => void): Promise<Land> {
  const { models, images } = assets;
  const pictures = await (loaded ??= loadPictures(progress)).catch((error) => {
    loaded = undefined;
    throw error;
  });
  const object = new THREE.Group();
  const clear = track.wallDistance + FENCE_GAP;
  const { samples, length } = track;
  const n = samples.length;
  const lie = addGround(object, track, pictures);
  const heightAt = (x: number, z: number) => lie(x, z).y;
  const random = seeded(19);
  const between = (from: number, to: number) => from + random() * (to - from);
  const beside = placesBeside(track);
  /** Outwards from the road to where the water is this deep. */
  const shore = (along: number, way: 1 | -1, deep: number) => {
    let side = clear;
    while (side < 60 && heightAt(beside(along, way * side).x, beside(along, way * side).z) > WATER - deep) side += 0.5;
    return { ...beside(along, way * side), side: way * side };
  };

  addStart(object, track);
  object.add(bridge(beside), flags(track, clear), liftNet(beside(FORD.along - 12, 31)));
  for (const [along, side] of [[351, 19], [512, 18.5], [521, 19.5], [116, -18]] as const) object.add(dryingNet(beside(along, side)));

  const rope = [-1, 1].map((k) => ribbon(track, { offset: k * clear, y: 0.86 }, { offset: k * clear, y: 0.92 }, () => new THREE.Color(0xd9c9a0)));
  object.add(...rope);
  const posts = samples.filter((_, i) => i % 4 === 0).flatMap((s, i) => [-1, 1].map((k): Spot => {
    const d = outwards(track, i * 4 * track.spacing, k * clear);
    return { x: s.x - s.tz * d, z: s.z + s.tx * d, size: 1 };
  }));

  const [kash, tufts, melons]: Spot[][] = [[], [], []];
  const taken = stageRoom(track, clear);
  const grow = (list: Spot[], x: number, z: number, small: number, big: number, [r, g, b]: Readonly<[number, number, number]>, sunk = 0.05) => {
    const y = heightAt(x, z);
    if (y < -0.2) return;
    const tone = between(0.92, 1.15);
    const spot = { x, z, y: y - sunk, size: between(small, big), color: new THREE.Color(r * tone, g * tone, b * tone) };
    if (!taken(x, z, 1)) list.push(spot);
  };
  // Kash grass stands like a wall behind the rope, with wide gaps that show the water.
  for (const [start, end, way, rows] of WALLS) {
    for (let i = 0; i < (end - start) * rows; i++) {
      const along = between(start, end);
      const back = between(1.4, 2.5 + 2.2 * rows * (0.75 + 0.25 * Math.sin(along * 0.17)));
      const crowded = along < 50 ? back < 4.4 : CROWDS.some(([at, side]) => side === way && Math.abs(at - along) < 7) && back < 4;
      const { x, z } = beside(along, way * (clear + back));
      if (!crowded && farFrom(track, x, z) > clear + 1) grow(kash, x, z, 0.75, 1.25, KASH);
    }
  }
  for (const [ix, iz, w, d] of ISLETS) for (let i = 0; i < 130; i++) grow(kash, ix + between(-0.75, 0.75) * w, iz + between(-0.75, 0.75) * d, 0.8, 1.35, KASH);
  for (let i = 0; i < 2600; i++) {
    const side = (random() < 0.55 ? 1 : -1) * (9.3 + random() ** 1.3 * 24);
    const along = random() * length;
    const { x, z } = beside(along, side);
    const here = farFrom(track, x, z);
    // Within the rope only a blade here and there.
    if (Math.abs(along - FORD.along) > 24 && here > 9 && (here > clear || random() < 0.3)) grow(tufts, x, z, 0.35, 0.95, [1.5, 1.3, 0.68]);
  }
  // Water melons: what these sands are planted with in winter.
  for (const [along, side] of [[168, 1], [500, -1], [884, -1]] as const) {
    for (let row = 0; row < 6; row++) {
      for (let i = 0; i < 24; i++) {
        const at = beside(along + (i - 12) * 1.5 + between(-0.5, 0.5), side * (clear + 2.2 + row * 1.5 + between(-0.2, 0.2)));
        grow(tufts, at.x, at.z, 0.55, 0.8, [0.85, 1.15, 0.5]);
        if (random() < 0.5) grow(melons, at.x + between(-0.5, 0.5), at.z + between(-0.4, 0.4), 0.75, 1.2, [1, 1, 1], -0.06);
      }
    }
  }

  // Low banks far away over the water, open towards the sun.
  const mid = middle(track);
  const [far, palms, islands]: Spot[][] = [[], [], []];
  const open = 0.62;
  const bank = new THREE.RingGeometry(1, 1.7, 90, 1, SUN_WAY - Math.PI / 2 + open, 2 * (Math.PI - open)).rotateX(-Math.PI / 2).scale(262, 1, 340).translate(mid.x, 0.1, mid.z);
  object.add(new THREE.Mesh(shape(bank, 0x7d7a4a), paintedMaterial));
  for (let i = 0; i < 900; i++) {
    const way = SUN_WAY + open + 0.02 + (i / 900) * (2 * (Math.PI - open) - 0.04);
    const back = 1.012 + random() ** 2 * 0.2;
    const tone = between(0.75, 1);
    // Villages between fields.
    const wood = 0.5 + 0.5 * Math.sin(way * 9) * Math.sin(way * 23 + 1);
    [far, islands, palms][Math.floor(random() * 2.35)].push({
      x: mid.x + Math.sin(way) * 262 * back, z: mid.z + Math.cos(way) * 340 * back, size: between(0.5, 0.9) + wood * between(0.2, 0.9),
      color: new THREE.Color(tone, tone * 0.92, tone * 0.8),
    });
  }

  // Two families live here until the river takes the land back.
  const [huts, stacks, lines, bananas, stalls, white, brown]: Spot[][] = [[], [], [], [], [], [], []];
  const homes: Place[] = [];
  for (const [along, side] of [[222, 25], [246, 27], [782, 26], [804, 24]] as const) {
    const { x, z, turn } = beside(along, side);
    const y = heightAt(x, z) - 0.15;
    huts.push({ x, z, y, size: 0.86, turn: turn + between(-0.3, 0.3) });
    homes.push({ x, z, size: 1 });
    for (let i = 0; i < 6; i++) {
      const at = beside(along + between(7, 11), side + between(-4, 5));
      bananas.push({ x: at.x, z: at.z, y: heightAt(at.x, at.z), size: between(0.7, 1.1), turn: random() * 6.3 });
    }
    const [stack, line] = [beside(along - 7, side + 1), beside(along + 1, side - 5.5)];
    stacks.push({ x: stack.x, z: stack.z, y: heightAt(stack.x, stack.z) - 0.1, size: 0.8 });
    lines.push({ x: line.x, z: line.z, y: heightAt(line.x, line.z) - 0.05, size: 1, turn: line.turn + 0.2 });
  }
  const stall = beside(52, clear + 5);
  stalls.push({ ...stall, y: heightAt(stall.x, stall.z) - 0.05, size: 1 });

  const herds: Place[] = [];
  for (const [along, way, count] of [[150, -1, 4], [430, -1, 3], [700, 1, 5], [905, 1, 4]] as const) {
    for (let i = 0; i < count; i++) {
      const at = beside(along + between(-9, 9), way * (clear + between(4, 12)));
      (random() < 0.5 ? white : brown).push({ x: at.x, z: at.z, y: heightAt(at.x, at.z), size: between(0.8, 1.05), turn: random() * 6.3 });
    }
    herds.push({ ...beside(along, way * (clear + 8)), size: count });
  }
  // Some have waded in to drink.
  for (const along of [452, 459, 463]) {
    const at = shore(along, -1, 0.3);
    brown.push({ x: at.x, z: at.z, y: WATER - 0.35, size: 1, turn: at.turn + between(1.8, 3.4) });
  }

  const audience = createAudience(track, clear, seeded(31), heightAt);
  for (const [along, side, people] of CROWDS) audience.group((along / length) * n, side, people);

  const afloat = boats(images.bamboo, [
    shore(338, 1, 0.45), shore(372, 1, 0.5), shore(380, 1, 0.42), shore(498, 1, 0.45), shore(528, 1, 0.5), shore(858, 1, 0.45), shore(118, -1, 0.45),
  ], [beside(362, 21), beside(531, 19)]);
  const birds = createBirds([96, 300, 452, 668, 842].map((along) => ({
    x: beside(along, 0).x, z: beside(along, 0).z, homes: [shore(along + 6, 1, 0.02), shore(along + 6, -1, 0.02)],
  })), mid);
  object.add(afloat.object, birds.object);

  const shores: Place[] = [{ ...beside(FORD.along, 0), size: 2 }];
  for (let along = 20; along < length; along += 40) shores.push({ ...shore(along, 1, 0.1), size: 1 }, { ...shore(along, -1, 0.1), size: 1 });

  const palm = { width: 6.42, height: 6.42, sink: 0.12, sway: 0.05 };
  const patches = [
    scatter(object, model([bar([0, -1.2, 0], [0, 1.15, 0], 0.045, BAMBOO)]), posts, 0, 130),
    scatter(object, card(pictures.kash, { width: 2.5, height: 2.5, sway: 0.05, lean: 0.55, low: true }), kash, 0, 210),
    scatter(object, card(images.tuft, { width: 1.15, height: 0.58, sway: 0.06, low: true }), tufts, 0, 90),
    scatter(object, melon(), melons, 0, 70),
    scatter(object, card(images['tree-island'], { width: 5.13, height: 5.13, sink: 0.1, sway: 0.04 }), [...far, ...islands], 0, 1000),
    scatter(object, card(images['tree-palm'], palm), palms, 0, 1000),
    scatter(object, solid(tinHome(images.field, images.bamboo)), huts, 0, 190),
    scatter(object, solid(haystack(images.field)), stacks, 0, 170),
    scatter(object, solid(washing()), lines, 0, 110),
    scatter(object, solid(teaStall(images.tin, images.bamboo)), stalls, 0, 150),
    scatter(object, card(images['tree-banana'], { width: 2.95, height: 2.95, sink: 0.08, sway: 0.03 }), bananas, 0, 200),
    ...audience.show(object, models),
    ...crowd(object, models, 'cow-white', white, { tempo: 0.13, lively: false }),
    ...crowd(object, models, 'cow-brown', brown, { tempo: 0.11, lively: false }),
  ];

  return {
    object, patches, rough: roughOf(track, seeded(78)),
    places: { crowds: audience.crowds, drums: audience.drums, herds, homes, shores },
    sky: pictures.sky, turn: SKY_TURN, haze: HAZE, sun: LIGHT,
    sunlight: { color: 0xffb46a, intensity: 5 },
    daylight: { color: 0xc4c8dc, ground: 0xc4924e, intensity: 1.8 },
    heightAt(x, z) {
      const { along, side } = place(track, { x, z });
      return onBridge(along, side) ? DECK : channel(along);
    },
    update(dt, x, z) {
      afloat.update(dt);
      return birds.update(dt, x, z);
    },
  };
}
