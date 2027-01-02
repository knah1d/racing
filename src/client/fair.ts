import * as THREE from 'three';
import { place as spotOf } from '../sim/autopilot.ts';
import { fenceAt, type Track } from '../sim/track.ts';
import { modelFile, type Assets } from './assets.ts';
import {
  balloons, bigTop, clothOf, createBoards, createFeeders, createLamps, FRIES, GLOWS, hornMaterial, horns, roundabout, skyLanterns, stage, STAGE_TOP, stall, TRADES, wheel,
} from './fairground.ts';
import { card, farFrom, outwards, scatter, type Spot } from './scenery.ts';
import { bar, merge, model } from './shapes.ts';
import { BAMBOO, createAudience, crowd, MIKE_AT, solid, tinHome, type Place } from './village.ts';
import { roughOf } from './rough.ts';
import { addRoad, addStart, FENCE_GAP, gateLift, gateSides, middle, placesBeside, seeded, type Land } from './world.ts';

const HAZE = 0x221e2e;
/** The moon in the picture of the sky. Its light comes from higher, or shadows would be too long. */
const MOON_WAY = -0.3;
const MOON = new THREE.Vector3(Math.sin(MOON_WAY - 0.5) * 0.55, 1, Math.cos(MOON_WAY - 0.5) * 0.55).normalize();
/** Up to here stalls have something to sell, in metres. */
const CLOSE = 44;
const [WARM, TUBE] = [0xffae5c, 0xd2f0ff];

/** Trodden earth where people walk, grass further out; and what they have dropped. */
function addGround(scene: THREE.Object3D, track: Track, { road, grass }: Assets['images']) {
  const mid = middle(track);
  const geometry = new THREE.PlaneGeometry(1000, 1000, 125, 125).rotateX(-Math.PI / 2).translate(mid.x, 0, mid.z);
  const { position, uv } = geometry.attributes;
  const trodden = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const [x, z] = [position.getX(i), position.getZ(i)];
    uv.setXY(i, x / 3.4, -z / 3.4);
    // All of the inside, and some way beyond the road.
    const from = Math.hypot((x - mid.x) / 78, (z - mid.z) / 68);
    trodden[i] = Math.max(1 - Math.max(0, farFrom(track, x, z) - 13) / 9, from < 0.8 ? 1 : 0);
  }
  geometry.setAttribute('trodden', new THREE.BufferAttribute(trodden, 1));
  const material = new THREE.MeshLambertMaterial({ map: road });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grass = { value: grass };
    shader.vertexShader = `attribute float trodden;\nvarying float vTrodden;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrodden = trodden;');
    shader.fragmentShader = `uniform sampler2D grass;\nvarying float vTrodden;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `
      vec3 earth = texture2D(map, vMapUv * 0.8).rgb;
      float broad = texture2D(map, vMapUv * 0.09).g - 0.33;
      vec3 green = texture2D(grass, vMapUv).rgb * vec3(0.62, 0.7, 0.42);
      diffuseColor.rgb = mix(green, earth * (0.85 + broad * 1.5), smoothstep(0.3, 0.6, vTrodden + broad * 2.0));
      // Scraps of paper and petals.
      vec2 cell = floor(vMapUv * 7.0);
      float luck = fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5);
      vec2 off = fract(vMapUv * 7.0) - 0.5 - (vec2(fract(luck * 91.0), fract(luck * 57.0)) - 0.5) * 0.6;
      float scrap = step(0.965, luck) * step(max(abs(off.x + off.y * 0.4), abs(off.y)), 0.1) * step(0.5, vTrodden);
      diffuseColor.rgb = mix(diffuseColor.rgb, 0.35 + 0.35 * cos(6.28 * (luck * 37.0 + vec3(0.0, 0.33, 0.67))), scrap);`);
  };
  const ground = new THREE.Mesh(geometry, material);
  ground.position.y = -0.03;
  ground.receiveShadow = true;
  scene.add(ground);
}

/** What stands in the open: where, and how much room it needs. */
const PLACES = {
  wheel: [24, 34, 10], stage: [15.5, -13, 7.5], circus: [75, 43, 14], roundabout: [119, 21, 7], small: [80, -9, 6],
} as const;

let loaded: Promise<THREE.Texture> | undefined;
/** Loads and builds the road through the fair. */
export async function createFair(track: Track, assets: Assets, progress: (share: number) => void): Promise<Land> {
  const { models, images } = assets;
  const sky = await (loaded ??= new THREE.TextureLoader().loadAsync(modelFile('fair-sky.webp'))).catch((error) => {
    loaded = undefined;
    throw error;
  });
  sky.colorSpace = THREE.SRGBColorSpace;
  progress(1);
  const object = new THREE.Group();
  const clear = track.wallDistance + FENCE_GAP;
  const { samples, length, treats = [] } = track;
  const n = samples.length;
  const mid = middle(track);
  const beside = placesBeside(track);
  const random = seeded(53);
  const between = (from: number, to: number) => from + random() * (to - from);
  const away = (x: number, z: number) => farFrom(track, x, z);
  const [s] = samples;
  // Whatever stands beside the start makes room for many friends.
  const GREAT = Object.fromEntries(Object.entries(PLACES).map(([name, [x, z, room]]) => {
    const { along, side } = spotOf(track, { x, z });
    const more = outwards(track, along, side) - side;
    return [name, [x - s.tz * more, z + s.tx * more, room]];
  })) as unknown as Record<keyof typeof PLACES, readonly [x: number, z: number, room: number]>;
  const lamps = createLamps();
  const boards = createBoards();

  addGround(object, track, images);
  const rough = roughOf(track, seeded(79));
  const fence = addRoad(object, track, images, rough);
  addStart(object, track, rough);

  // What can be seen from afar.
  const facing = (x: number, z: number, atX: number, atZ: number) => Math.atan2(atX - x, atZ - z);
  const stand = (what: THREE.Object3D, [x, z]: readonly number[], turn: number) => {
    what.position.set(x, 0, z);
    what.rotation.y = turn;
    object.add(what);
  };
  const [big, small, horses, platform] = [wheel(7.2, 12, 0.26, true), wheel(2.3, 4, 0.75, false), roundabout(), stage()];
  const start = beside(0, 0);
  const [bigTurn, stageTurn, circusTurn] = [
    facing(GREAT.wheel[0], GREAT.wheel[1], start.x - 2, start.z - 14), facing(GREAT.stage[0], GREAT.stage[1], 0, -8), facing(GREAT.circus[0], GREAT.circus[1], 82, 10),
  ];
  stand(big.object, GREAT.wheel, bigTurn);
  stand(platform, GREAT.stage, stageTurn);
  stand(bigTop(), GREAT.circus, circusTurn);
  stand(horses.object, GREAT.roundabout, 0);
  stand(small.object, GREAT.small, 0.5);
  const place = ([x, z]: readonly number[]) => ({ x, z });
  boards.hang('circus', place(GREAT.circus), circusTurn, 5.2, 10.8, 5.4);
  boards.hang('wheel', place(GREAT.wheel), bigTurn, 3.3, 2.6, 3.6);
  boards.hang('stage', place(GREAT.stage), stageTurn, STAGE_TOP + 4.35, 2.35, 5);
  for (const [[x, z], color, reach, power] of [
    [GREAT.wheel, 0xffb070, 17, 0.8], [GREAT.stage, 0xffd0e0, 12, 0.95], [GREAT.circus, 0xffa050, 21, 0.75], [GREAT.roundabout, 0xffb860, 12, 0.95], [GREAT.small, WARM, 9, 0.7],
  ] as const) lamps.pool(x, z, color, reach, power);

  // The road: wires with bulbs across it, each in a light of its own.
  const poles: THREE.BufferGeometry[] = [];
  const wires = 34;
  const post = (i: number, side: number, height: number): [number, number, number] => {
    const { x, z } = beside((i / wires) * length + 9, side * (clear + 0.25));
    return [x, height, z];
  };
  for (let i = 0; i < wires; i++) {
    const [left, right] = [post(i, -1, 7.7), post(i, 1, 7.7)];
    for (const [x, y, z] of [left, right]) poles.push(bar([x, 0, z], [x, y + 0.1, z], 0.06, BAMBOO, 0.04));
    const color = GLOWS[i % GLOWS.length];
    lamps.string(left, right, 0.8, 0.62, i % 3 === 2 ? [0xffc070] : GLOWS, i % 3 === 0);
    // Along both sides too, over the heads of the crowd.
    for (const side of [-1, 1]) {
      const next = i + 1;
      lamps.string(post(i, side, 5.2), post(next % wires, side, 5.2), 0.9, 0.95, [0xffc070, color]);
    }
    const { x, z } = beside((i / wires) * length + 9, 0);
    lamps.pool(x, z, color, 9, 0.17);
  }
  for (let along = 0; along < length; along += 5) {
    for (const side of [0, -clear - 1, clear + 1]) lamps.pool(beside(along, side).x, beside(along, side).z, WARM, side ? 6 : 11, side ? 0.32 : 0.15);
  }
  // The start is the best lit of all. Its gate has bulbs of its own.
  for (const along of [-9, -1]) lamps.pool(beside(along, 0).x, beside(along, 0).z, 0xffc890, 12, 0.5);
  // And as wide as it is for friends.
  for (let along = -30; track.field && along < track.field.taper; along += 6) {
    for (const side of [-1, 1]) {
      for (let d = 7; d < fenceAt(track, along, side) - 1; d += 6) {
        const near = samples[(Math.round(along / track.spacing) + n) % n];
        lamps.pool(near.x - near.tz * side * d, near.z + near.tx * side * d, 0xffc890, 9, 0.34);
      }
    }
  }
  // So that the two at the mike can be seen, on whichever side they are.
  for (const side of [-1, 1]) lamps.pool(beside(MIKE_AT.along, side * (clear + 1)).x, beside(MIKE_AT.along, side * (clear + 1)).z, WARM, 4.5, 0.8);
  const gate = gateSides(track).map((side) => [s.x - s.tz * side, s.z + s.tx * side]);
  for (const height of [4.35, 6.1].map((y) => y + gateLift(track))) lamps.string([gate[0][0], height, gate[0][1]], [gate[1][0], height, gate[1][1]], 0, 0.4, GLOWS, true);
  // Where oxen are fed, tube lights show it from afar.
  const feeders = createFeeders(treats, beside, clear);
  object.add(feeders.object);
  const holders: Spot[] = [];
  for (const { along, side } of treats) {
    const at = beside(along, side * (clear + 0.6));
    holders.push({ ...at, size: 1.04, color: new THREE.Color(0xf4ead2) });
    lamps.pool(beside(along, side * 3.2).x, beside(along, side * 3.2).z, TUBE, 7, 0.85);
    for (const k of [-1, 1]) {
      const { x, z } = beside(along + k * 1.5, side * (clear + 0.3));
      poles.push(bar([x, 0, z], [x, 3.7, z], 0.04, BAMBOO));
      for (let i = 0; i < 6; i++) lamps.bulb({ at: [x, 2.7 + i * 0.17, z], color: 0xcfeeff, size: 0.8 });
    }
  }

  // Stalls: a row along the road, and more behind it where there is room.
  const stalls: Spot[][] = Array.from({ length: TRADES }, () => []);
  const [keepers, buyers, women, sellers]: Spot[][] = [[], [], [], []];
  const pans: Place[] = [];
  const taken: [x: number, z: number, room: number][] = Object.values(GREAT).map(([x, z, room]) => [x, z, room]);
  const free = (x: number, z: number, room: number) => taken.every(([ox, oz, other]) => Math.hypot(ox - x, oz - z) > other + room);
  const shirt = () => new THREE.Color([0xf4f1e6, 0x7fa8c8, 0xc8d8b0, 0xc85a3a, 0x3f7f6a, 0xe0b050][Math.floor(random() * 6)]);
  const saree = () => new THREE.Color([0xc22f5a, 0x2f8f5b, 0xe0a51f, 0x3b6fb8, 0xd9541e, 0x8a3f9e][Math.floor(random() * 6)]);
  let trade = 0;
  const open = (x: number, z: number, turn: number, crowded: boolean) => {
    taken.push([x, z, 2.2]);
    const [ahead, aside] = [[Math.sin(turn), Math.cos(turn)], [Math.cos(turn), -Math.sin(turn)]];
    const at = (a: number, b: number) => ({ x: x + ahead[0] * a + aside[0] * b, z: z + ahead[1] * a + aside[1] * b });
    const what = trade++ % TRADES;
    stalls[what].push({ x, z, size: 1, turn, color: new THREE.Color(clothOf(what)) });
    boards.hang(what, { x, z }, turn, 2.86, 1.86, 2.7);
    keepers.push({ ...at(0.05, between(-0.3, 0.3)), size: between(0.94, 1.02), turn: turn + between(-0.3, 0.3), color: shirt() });
    if (what === FRIES) pans.push({ x, z, size: 1 });
    for (let k = crowded ? 1 + Math.floor(random() * 3) : 0; k > 0; k--) {
      const spot = at(between(2.3, 3.3), between(-1.4, 1.4));
      const child = random() < 0.25;
      (random() < 0.5 ? buyers : women).push({ ...spot, size: child ? between(0.68, 0.8) : between(0.93, 1.05), turn: turn + Math.PI + between(-0.7, 0.7), color: random() < 0.5 ? shirt() : saree() });
    }
    const front = at(1.2, 0);
    lamps.pool(front.x, front.z, what === FRIES ? 0xff9a48 : what % 3 === 1 ? 0xffe0b0 : WARM, 6, 0.85);
    for (const b of [-1.1, 0, 1.1]) lamps.bulb({ at: [at(1.3, b).x, 2.12, at(1.3, b).z], color: what % 3 === 1 ? 0xfff0d0 : 0xffc070, size: 0.62 });
  };
  // The crowd has the first straight for itself.
  const watched = (along: number) => along < 62 || along > length - 22;
  for (const back of [4.6, 12.5, 19.5]) {
    for (let along = 4; along < length; along += 4.7) {
      for (const side of [-1, 1]) {
        const { x, z, turn } = beside(along, side * (clear + back));
        if (away(x, z) < clear + back - 0.8 || !free(x, z, 2.1)) continue;
        if (back < 5 && (watched(along) || treats.some((treat) => treat.side === side && Math.abs(treat.along - along) < 4))) continue;
        // Outside of the road the fair ends sooner.
        const inside = Math.hypot((x - mid.x) / 78, (z - mid.z) / 68) < 0.86;
        if (back > 5 && !inside && random() < 0.55) continue;
        if (back > 13 && !inside) continue;
        open(x, z, turn + between(-0.12, 0.12), back > 5 || random() < 0.6);
      }
    }
  }
  for (const [along, side] of [[14, -1], [50, 1], [98, -1], [163, 1], [246, -1], [310, 1], [382, 1], [452, -1], [500, 1]] as const) sellers.push({ ...beside(along, side * (clear + 2)), size: 1 });
  keepers.push(...sellers.map((spot) => ({ ...spot, color: shirt() })), ...holders);

  // The man on the mike, and the horns that carry his voice.
  const speaker: Spot = { x: GREAT.stage[0] + Math.sin(stageTurn) * 1.05, z: GREAT.stage[1] + Math.cos(stageTurn) * 1.05, y: STAGE_TOP, size: 1.05, turn: stageTurn, color: new THREE.Color(0xf4f1e6) };
  const calls: Place[] = [];
  const speakers = ([[-12, -1], [66, 1], [150, -1], [232, -1], [318, 1], [404, -1], [470, 1]] as const).map(([along, side]): Spot => {
    const at = beside(along, side * (clear + 1.7));
    calls.push({ x: at.x, z: at.z, size: 1 });
    return { ...at, size: 1 };
  });

  const audience = createAudience(track, clear, seeded(37));
  for (const [along, side, people] of [
    [84, 1, 8], [112, 1, 7], [118, -1, 5], [146, -1, 6], [170, 1, 5], [193, 1, 8], [222, -1, 6], [262, 1, 6], [281, 1, 8], [300, 1, 7], [330, 1, 5], [343, -1, 6], [372, 1, 6], [394, 1, 6], [410, -1, 8], [440, 1, 5], [462, 1, 6], [478, -1, 6],
  ] as const) audience.group((along / length) * n, side, people);

  // Beyond the lamps: dark trees, and the homes of those who have all come here.
  const [trees, palms, huts]: Spot[][] = [[], [], []];
  for (let i = 0; i < 520; i++) {
    const way = random() * Math.PI * 2;
    const far = i < 130 ? between(1.12, 1.6) : between(1.9, 3.4);
    const [x, z] = [mid.x + Math.sin(way) * 80 * far, mid.z + Math.cos(way) * 70 * far];
    if (away(x, z) < clear + 9 || !free(x, z, 2)) continue;
    const tone = between(0.7, 1);
    (i % 3 ? trees : palms).push({ x, z, size: between(1.3, 2.4) * (i < 130 ? 1 : 1.35), color: new THREE.Color(tone, tone, tone) });
  }
  for (let i = 0; i < 9; i++) {
    const way = i * 0.7 + 0.3;
    const [x, z] = [mid.x + Math.sin(way) * 118, mid.z + Math.cos(way) * 104];
    huts.push({ x, z, size: 1, turn: way + Math.PI });
    lamps.pool(x - Math.sin(way) * 4, z - Math.cos(way) * 4, WARM, 7, 0.5);
    lamps.bulb({ at: [x - Math.sin(way) * 2.8, 2.2, z - Math.cos(way) * 2.8], color: 0xffa84a, size: 0.9 });
  }

  const lanterns = skyLanterns(place(GREAT.stage), 16);
  object.add(lamps.shine(mid, 138), boards.done(), lanterns.object, model(poles));

  const horn = new THREE.Mesh(merge(horns()), hornMaterial);
  const tree = { width: 5.13, height: 5.13, sink: 0.1, sway: 0.04 };
  const patches = [
    ...fence,
    ...stalls.map((spots, i) => scatter(object, solid(stall(i)), spots.map(({ color: _, ...spot }) => spot), 0, CLOSE)),
    scatter(object, stall(), stalls.flat(), CLOSE, 170),
    scatter(object, balloons(), sellers, 0, 130),
    scatter(object, horn, speakers, 0, 130),
    scatter(object, solid(tinHome(images.tin, images.bamboo)), huts, 0, 190),
    scatter(object, card(images['tree-island'], tree), trees, 0, 300),
    scatter(object, card(images['tree-palm'], { width: 6.42, height: 6.42, sink: 0.12, sway: 0.05 }), palms, 0, 300),
    ...audience.show(object, models),
    ...crowd(object, models, 'man-fist', [...keepers, speaker], { tempo: 0.45, lively: false }),
    ...crowd(object, models, 'man-clap', buyers, { tempo: 0.3, lively: false }),
    ...crowd(object, models, 'woman-clap', women, { tempo: 0.3, lively: false }),
  ];

  return {
    object, patches, rough, night: true,
    places: { crowds: audience.crowds, drums: [...audience.drums, { ...place(GREAT.stage), size: 1.2 }], herds: [], homes: [], pans, horns: calls },
    sky, turn: MOON_WAY - Math.PI / 2, haze: HAZE, sun: MOON,
    sunlight: { color: 0xa8bcf0, intensity: 0.9 },
    daylight: { color: 0x4a5a90, ground: 0x4a3428, intensity: 0.9 },
    serve: feeders.serve,
    update(dt) {
      big.update(dt);
      small.update(dt);
      horses.update(dt);
      lanterns.update(dt);
      return null;
    },
  };
}
