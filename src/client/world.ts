import * as THREE from 'three';
import type { Patch } from '../sim/mud.ts';
import { createInRow, type CartState } from '../sim/cart.ts';
import { fenceAt, halfAt, locate, type Track } from '../sim/track.ts';
import type { Assets } from './assets.ts';
import { acrossPattern, heightOn, HEIGHT, roughOf, SLOPE, type Rough } from './rough.ts';
import { card, farFrom, leafy, outwards, scatter, stir, type CardLook, type Spot } from './scenery.ts';
import { bar, model, shape } from './shapes.ts';
import { t } from './text.ts';
import { addPeople, FLAGS, inYard, type Places, type Yard } from './village.ts';

const HAZE = 0xe2d0b2;
const SUN = new THREE.Vector3(38, 25, -26).normalize();
const SKY_TURN = 1.229;
/** The fence stands back from the physics limit, so wheels do not clip through. */
export const FENCE_GAP = 1.3;

type Patches = ReturnType<typeof scatter>[];

/** Everything round one road, and the light it lies in. */
export interface Land {
  object: THREE.Object3D;
  /** Plants and people. Only those near the player are drawn. */
  patches: Patches;
  /** Where sounds come from. */
  places: Places;
  sky: THREE.Texture;
  /** How far the sky image is turned, to have its sun where the light comes from. */
  turn: number;
  /** The colour of the sky image at the horizon. */
  haze: number;
  /** Towards the sun. */
  sun: THREE.Vector3;
  sunlight: Light;
  /** From above, and thrown back by the ground. */
  daylight: Light & { ground: number };
  setMud?: (mud?: readonly Patch[]) => void;
  /** How high the ground is that carts go on. The village is flat. */
  heightAt?: (x: number, z: number) => number;
  /** How uneven it is on top of that. */
  rough: Rough;
  /** Night has fallen: carts light their lanterns. */
  night?: boolean;
  /** Feeds the oxen. Call once per frame with what is shown of the carts. */
  serve?: (carts: readonly CartState[], dt: number) => void;
  /** Moves what is alive or afloat. The player is at `x`, `z`. Returns where birds have just taken off. */
  update?: (dt: number, x: number, z: number) => { x: number; z: number } | null;
}

interface Light {
  color: number;
  intensity: number;
}

/** Small seeded generator, so every player sees the same scenery. */
export function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export function canvasTexture(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface Edge {
  /** Metres right of the centre line; negative is left. */
  offset: number | ((i: number) => number);
  y: number;
}

/** A strip following the track between two edges, coloured per segment. */
export function ribbon(track: Track, left: Edge, right: Edge, colorAt: (i: number) => THREE.Color | null): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const n = track.samples.length;
  const point = (i: number, { offset, y }: Edge) => {
    const s = track.samples[i % n];
    const d = outwards(track, (i % n) * track.spacing, typeof offset === 'number' ? offset : offset(i % n));
    return [s.x - s.tz * d, y, s.z + s.tx * d];
  };
  for (let i = 0; i < n; i++) {
    const color = colorAt(i);
    if (!color) continue;
    const [a, b, c, d] = [point(i, left), point(i, right), point(i + 1, right), point(i + 1, left)];
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

function addSky(scene: THREE.Scene) {
  const geometry = new THREE.SphereGeometry(900, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  // Seen from the inside, the picture would be mirrored.
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  const dome = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }),
  );
  scene.add(dome);
  return dome;
}

/** Gives a shape texture coordinates in metres, so that every surface has the same grain. */
function mapInMetres(geometry: THREE.BufferGeometry, tile: number): THREE.BufferGeometry {
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    uv.setXY(i, (position.getX(i) + y) / tile, (y - position.getZ(i)) / tile);
  }
  return geometry;
}

function addGround(scene: THREE.Object3D, images: Assets['images']): void {
  const geometry = mapInMetres(new THREE.PlaneGeometry(1000, 1000, 50, 50).rotateX(-Math.PI / 2), 3.4);
  const { position } = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  const random = seeded(3);
  const [green, dry] = [new THREE.Color(0xb3d088), new THREE.Color(0xd9d29a)];
  const tone = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const [x, z] = [position.getX(i), position.getZ(i)];
    const patch = 0.5 + 0.25 * Math.sin(x * 0.05 + Math.sin(z * 0.03) * 2) + 0.25 * Math.sin(z * 0.07 + x * 0.02);
    tone.lerpColors(green, dry, patch).multiplyScalar(0.85 + random() * 0.3).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: images.grass, vertexColors: true }));
  ground.position.y = -0.03;
  ground.receiveShadow = true;
  scene.add(ground);
}

export function addRoad(scene: THREE.Object3D, track: Track, images: Assets['images'], rough: Rough): Patches {
  const { halfWidth: w, wallDistance: wall, samples } = track;
  const n = samples.length;
  const random = seeded(11);
  /** A colour that varies a little from one stretch to the next. */
  const earth = (hex: number, variation: number) => {
    const tones = Array.from({ length: n }, () => new THREE.Color(hex).multiplyScalar(1 + (random() - 0.5) * variation));
    return (i: number) => tones[i];
  };

  // One strip of dirt. Its soft edges and wheel ruts are worked out per pixel.
  const reach = w + 1.6;
  const tile = 3.2;
  const laps = Math.round(track.length / tile);
  const [positions, uvs, edges, index]: number[][] = [[], [], [], []];
  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const along = (i / n) * track.length;
    const row = rough.points(along, reach);
    row.forEach((at, k) => {
      const inside = Math.min(1, (reach - Math.abs(at)) / 1.2);
      // Where friends line up, both edges are further out.
      const edge = halfAt(track, along, at);
      const d = Math.abs(at) > w ? at + Math.sign(at) * (edge - w) : at;
      positions.push(s.x - s.tz * d, Math.max(-0.02, heightOn(rough, track, along, d)) * inside, s.z + s.tx * d);
      uvs.push(d / tile, (i / n) * laps);
      edges.push(edge);
      const [a, b] = [i * row.length + k, (i + 1) * row.length + k];
      if (i < n && k + 1 < row.length) index.push(a, a + 1, b + 1, a, b + 1, b);
    });
  }
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  strip.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  strip.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 1));
  // The light on the ruts comes from the picture of them, which is finer.
  strip.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => Number(i % 3 === 1)), 3));
  strip.setIndex(index);
  const dirt = new THREE.MeshStandardMaterial({
    map: images.road, normalMap: images['road-normal'], roughness: 1, transparent: true, depthWrite: false,
  });
  const unevenness = { value: rough.picture() };
  dirt.onBeforeCompile = (shader) => {
    shader.uniforms.damp = damp;
    shader.uniforms.unevenness = unevenness;
    shader.vertexShader = `attribute float edge;\nvarying float vEdge;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = edge;');
    shader.fragmentShader = `uniform float damp;\nuniform sampler2D unevenness;\nvarying float vEdge;\nvec3 uneven;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `#include <map_fragment>
      {
        float across = vMapUv.x * ${tile.toFixed(2)};
        float along = vMapUv.y * ${((Math.PI * 2) / laps).toFixed(6)};
        float grain = diffuseColor.g;
        // Slopes and height, as the wheels feel them.
        uneven = (texture2D(unevenness, vec2(${acrossPattern('across')}, vMapUv.y * ${(track.length / laps / rough.tile).toFixed(6)})).xyz - 0.502) * 2.008;
        // Beside the road the ground is trodden flat.
        uneven *= 1.0 - smoothstep(${(w - 0.3).toFixed(2)}, ${(w + 0.5).toFixed(2)}, abs(across)) * smoothstep(0.2, 1.5, vEdge - ${w.toFixed(2)});
        // Ruts and hollows stay darker, and what stands out is worn pale.
        diffuseColor.rgb *= 1.0 - (0.34 + 0.24 * damp) * clamp(uneven.z * ${(-HEIGHT / 0.055).toFixed(2)}, -0.25, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.68, 0.64), damp);
        diffuseColor.rgb *= 0.94 + 0.1 * sin(along * 43.0 + across * 0.6);
        float edge = vEdge + 0.25 * sin(along * 151.0) + 0.3 * sin(along * 67.0 + sign(across) * 2.0);
        diffuseColor.a = 1.0 - smoothstep(-0.7, 0.9, abs(across) - edge + (0.42 - grain) * 3.0);
      }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(normal - (tbn[0] * uneven.x + tbn[1] * uneven.y) * ${SLOPE.toFixed(2)});`);
  };
  const road = new THREE.Mesh(strip, dirt);
  // The mud goes on top of it.
  road.renderOrder = -2;
  road.receiveShadow = true;
  scene.add(road);

  for (const side of [-1, 1]) {
    const at = side * (wall + FENCE_GAP);
    for (const y of [0.45, 0.85]) {
      const rail = ribbon(track, { offset: at, y }, { offset: at, y: y + 0.08 }, earth(0xb98a42, 0.2));
      rail.castShadow = true;
      scene.add(rail);
    }
  }
  const posts = samples.filter((_, i) => i % 2 === 0).flatMap((s, i) =>
    [-1, 1].map((side): Spot => {
      const d = outwards(track, i * 2 * track.spacing, side * (wall + FENCE_GAP));
      return { x: s.x - s.tz * d, z: s.z + s.tx * d, size: 1 };
    }));
  return [scatter(scene, model([bar([0, 0, 0], [0, 1.1, 0], 0.05, 0x9a7236)]), posts, 0, 110)];
}

/** How wet the whole road looks, 0..1. */
const damp = { value: 0 };

/** Pools of mud. The returned function lays them out for a race. */
function addMud(scene: THREE.Object3D, track: Track, images: Assets['images']) {
  const material = new THREE.MeshStandardMaterial({
    map: images.road, normalMap: images['road-normal'], transparent: true, depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec2 spot;\nvarying vec2 vSpot;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = spot;');
    shader.fragmentShader = `varying vec2 vSpot;\n${shader.fragmentShader}`
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Lumps, from the grain of the road at two sizes: about -0.6 to 0.6.
        float lumps = (diffuseColor.g - 0.33) * 1.8 + (texture2D(map, vMapUv * 0.31 + 0.4).g - 0.33) * 9.0
          + 0.3 * sin(vMapUv.x * 9.0 + vMapUv.y * 4.0) * sin(vMapUv.y * 7.0 - vMapUv.x * 3.0);
        // The same shape as mudAt, with a ragged edge.
        float deep = clamp((1.0 - vSpot.x * vSpot.x - pow(vSpot.y, 4.0)) * 2.5, 0.0, 1.0);
        float puddle = smoothstep(0.0, 0.14, deep * 0.5 - 0.62 - lumps);
        diffuseColor.rgb = mix(vec3(0.1, 0.06, 0.033) * (1.0 + lumps * 1.1), vec3(0.055, 0.04, 0.028), puddle);
        diffuseColor.a = smoothstep(0.05, 0.4, deep - 0.12 + lumps * 0.7);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.55, 0.12, puddle);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, puddle * 0.93));')
      // Standing water shows the sky, the more the flatter you look at it.
      .replace('#include <opaque_fragment>', `
        float glance = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 3.0);
        vec3 sky = vec3(${new THREE.Color(HAZE).toArray().map((c) => c.toFixed(3)).join(', ')});
        outgoingLight = mix(outgoingLight, sky, min(0.5, glance) * mix(0.1, 0.8, puddle));
        #include <opaque_fragment>`);
  };
  const pools = new THREE.Mesh(new THREE.BufferGeometry(), material);
  pools.renderOrder = -1;
  pools.receiveShadow = true;
  pools.frustumCulled = false;
  scene.add(pools);

  const tile = 3.2;
  const { samples, spacing } = track;
  return (mud: readonly Patch[] = []) => {
    const [positions, uvs, spots, index]: number[][] = [[], [], [], []];
    // Without any mud, one that cannot be seen keeps its shader ready.
    for (const patch of mud.length ? mud : [{ along: 0, side: 0, length: 0.01, width: 0 }]) {
      const rows = Math.ceil((patch.length * 2) / 0.75);
      for (let row = 0; row <= rows; row++) {
        const u = (row / rows) * 2 - 1;
        const place = (patch.along + u * patch.length) / spacing;
        const [a, b] = [samples[Math.floor(place + samples.length) % samples.length], samples[Math.floor(place + samples.length + 1) % samples.length]];
        const t = place - Math.floor(place);
        const mix = (p: number, q: number) => p + (q - p) * t;
        for (const v of [-1, 1]) {
          const d = patch.side + v * patch.width;
          if (row < rows && v < 0) index.push(...[0, 1, 3, 0, 3, 2].map((k) => positions.length / 3 + k));
          positions.push(mix(a.x - a.tz * d, b.x - b.tz * d), 0.012, mix(a.z + a.tx * d, b.z + b.tx * d));
          uvs.push(d / tile, (patch.along + u * patch.length) / tile);
          spots.push(u, v);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('spot', new THREE.Float32BufferAttribute(spots, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    pools.geometry.dispose();
    pools.geometry = geometry;
    damp.value = mud.length ? 1 : 0;
  };
}

/** Where the posts of the start gate stand, in metres right of the middle. On a narrow road they would be between a waiting cart and the camera, and among many friends in somebody's way. */
export const gateSides = (track: Track): readonly number[] =>
  [-1, 1].map((k) => k * (track.field ? fenceAt(track, 0, k) + FENCE_GAP / 2 : Math.max(track.halfWidth + 0.9, 5.3)));

/** So much higher the gate of friends hangs: the camera passes below its cloth and sees who pushes in front. */
export const gateLift = (track: Track): number => (track.field ? 1.3 : 0);

export function addStart(scene: THREE.Object3D, track: Track, rough?: Rough): void {
  const s = track.samples[0];
  const group = new THREE.Group();
  group.position.set(s.x, 0, s.z);
  group.rotation.y = Math.atan2(s.tx, s.tz);

  // Lime powder, poured by hand over ruts and lumps.
  const lime = canvasTexture(1024, 64, (c) => {
    const random = seeded(5);
    c.fillStyle = 'rgb(255 255 255 / 0.5)';
    for (let i = 0; i < 5200; i++) {
      const across = (random() + random() + random()) / 3;
      c.beginPath();
      c.arc(random() * 1024, across * 64, 1 + random() * 3.2, 0, Math.PI * 2);
      c.fill();
    }
  });
  lime.wrapS = THREE.RepeatWrapping;
  const powder = new THREE.MeshStandardMaterial({
    map: lime, color: 0xf6efe0, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  /** A line over the ground. In this group x points to the left and z ahead. */
  const pour = (points: readonly THREE.Vector2[], width: number) => {
    const rows = 4;
    const strip = new THREE.PlaneGeometry(1, 1, points.length - 1, rows);
    const { position, uv } = strip.attributes;
    for (let i = 0; i < position.count; i++) {
      const k = i % points.length;
      const [x, z] = [points[k].x, points[k].y + (0.5 - uv.getY(i)) * width];
      position.setXYZ(i, x, (rough ? heightOn(rough, track, z, -x) : 0) + 0.015, z);
      uv.setX(i, x / (track.halfWidth * 2) + 0.5);
    }
    strip.computeVertexNormals();
    const line = new THREE.Mesh(strip, powder);
    line.receiveShadow = true;
    group.add(line);
  };
  const [left, right] = [-1, 1].map((k) => -k * halfAt(track, 0, k));
  const steps = Math.round((left - right) * 7);
  pour(Array.from({ length: steps + 1 }, (_, i) => new THREE.Vector2(right + ((left - right) * i) / steps, 0)), 0.62);
  if (track.field) {
    // The bent line at which friends wait.
    const noses = track.row!.map((_, place) => {
      const { x, z, heading } = createInRow(track, place);
      const [dx, dz] = [x + Math.sin(heading) * 2.1 - s.x, z + Math.cos(heading) * 2.1 - s.z];
      return new THREE.Vector2(dx * s.tz - dz * s.tx, dx * s.tx + dz * s.tz);
    }).reverse();
    const beyond = ([a, b]: readonly THREE.Vector2[]) => a.clone().lerp(b, -0.5);
    pour(new THREE.SplineCurve([beyond(noses), ...noses, beyond(noses.slice(-2).reverse())]).getPoints(track.row!.length * 12), 0.34);
  }

  // A bamboo gate with a cloth banner. Over the wide ground of friends ropes carry it, with flags on them.
  const [first, last] = gateSides(track);
  const middle = -(first + last) / 2;
  const parts = [first, last].flatMap((side) => {
    const [x, k] = [-side, -Math.sign(side)];
    const posts = [bar([x, 0, 0], [x, track.field ? 8.5 : 6, 0], 0.09, 0xb98a42, 0.07), bar([x + k * 0.5, 0, 0], [x, 3, 0], 0.06, 0x9a7236)];
    if (!track.field) return [...posts, bar([x, 5.9, 0], [0, 5.9, 0], 0.07, 0xb98a42), bar([x, 4.5, 0], [0, 4.5, 0], 0.05, 0x9a7236)];
    const end = middle + k * 4.8;
    const many = Math.round(Math.abs(x - end) / 0.42);
    const flags = Array.from({ length: many }, (_, i) => {
      const [a, b] = [(i + 0.1) / many, (i + 0.9) / many].map((t) => new THREE.Vector3(x + (end - x) * t, 8.4 - 1.3 * t, 0));
      const flag = new THREE.BufferGeometry().setFromPoints([a, a.clone().lerp(b, 0.5).setY((a.y + b.y) / 2 - 0.36), b]);
      flag.computeVertexNormals();
      return shape(flag, FLAGS[i % FLAGS.length]);
    });
    return [...posts, ...flags, bar([x, 8.4, 0], [end, 7.1, 0], 0.025, 0x9a7236), bar([x, 6.2, 0], [end, 5.92, 0], 0.025, 0x9a7236)];
  });
  group.add(model(parts));
  const banner = canvasTexture(1024, 128, (c) => {
    c.fillStyle = '#c4201c';
    c.fillRect(0, 0, 1024, 128);
    for (const y of [0, 112]) {
      c.fillStyle = '#ffc61a';
      c.fillRect(0, y, 1024, 16);
      for (let x = 8; x < 1024; x += 16) {
        c.fillStyle = x % 32 === 8 ? '#e5187a' : '#fff3d6';
        c.beginPath();
        c.ellipse(x, y + 8, 5, 6.5, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.font = '700 82px Atma, "Noto Sans Bengali", "Bangla Sangam MN", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#1b1230';
    c.fillText(t('গরুর গাড়ি দৌড়'), 516, 73);
    c.fillStyle = '#ffc61a';
    c.fillText(t('গরুর গাড়ি দৌড়'), 512, 68);
  });
  for (const turn of [0, Math.PI]) {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.2), new THREE.MeshStandardMaterial({ map: banner, roughness: 1 }));
    cloth.position.set(middle, 5.2 + gateLift(track), turn ? -0.09 : 0.09);
    cloth.rotation.y = turn;
    cloth.castShadow = true;
    group.add(cloth);
  }
  scene.add(group);
}

/** Where families live beside the road: distance along the lap and side of the road. */
function yards(track: Track): Yard[] {
  const { samples } = track;
  return ([
    [0.05, 1], [0.12, -1], [0.18, 1], [0.25, -1], [0.33, 1], [0.41, 1], [0.47, -1],
    [0.55, -1], [0.62, 1], [0.69, 1], [0.75, -1], [0.81, -1], [0.88, 1], [0.95, 1],
  ] as const).map(([share, side]) => {
    const s = samples[Math.floor(share * samples.length)];
    const d = outwards(track, share * track.length, side * 21);
    return { x: s.x - s.tz * d, z: s.z + s.tx * d, tx: s.tx, tz: s.tz, side };
  }).filter((yard) => farFrom(track, yard.x, yard.z) > 18);
}

export function middle(track: Track): { x: number; z: number } {
  const xs = track.samples.map((s) => s.x);
  const zs = track.samples.map((s) => s.z);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
}

/** Finds places beside a road: `along` in metres of the lap, `side` to the right of its middle, or further out where friends have more ground. `turn` looks at the road. */
export const placesBeside = (track: Track) => (along: number, side: number) => {
  const { samples, length } = track;
  const n = samples.length;
  const s = samples[Math.floor((along / length) * n + n) % n];
  const d = outwards(track, along, side);
  return { x: s.x - s.tz * d, z: s.z + s.tx * d, turn: Math.atan2(Math.sign(side) * s.tz, -Math.sign(side) * s.tx) };
};

/** A patchwork of small plots: stubble, mustard in flower, and young green rice. */
function addFields(scene: THREE.Object3D, track: Track, clear: number, homes: Yard[], images: Assets['images']): Patches {
  const random = seeded(5);
  const bloom = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#8d8a2c';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = ['#e6bd17', '#f2cd2a', '#c99f12', '#5f7030'][Math.floor(random() * 4)];
      c.fillRect(random() * 256, random() * 256, 2 + random() * 3, 2 + random() * 3);
    }
  });
  bloom.wrapS = bloom.wrapT = THREE.RepeatWrapping;
  const kinds = [
    { map: images.field, tile: 3.4, color: 0xffffff, height: 0.03, share: 0.4 },
    { map: bloom, tile: 2.6, color: 0xffffff, height: 0.55, share: 0.38 },
    { map: images.grass, tile: 3.4, color: 0xb9dd80, height: 0.12, share: 0.22 },
  ];
  const [cellW, cellD] = [19, 13];
  const [w, d] = [cellW - 1.2, cellD - 1.2];
  const mid = middle(track);
  const plots: THREE.Vector2[][] = [[], [], []];
  const mustard: Spot[] = [];
  const rice: Spot[] = [];
  for (let i = -16; i <= 16; i++) {
    for (let k = -24; k <= 24; k++) {
      const x = mid.x + i * cellW;
      const z = mid.z + k * cellD + (i % 2) * 5;
      const pick = random();
      const kind = pick < kinds[0].share ? 0 : pick < kinds[0].share + kinds[1].share ? 1 : 2;
      const near = farFrom(track, x, z);
      if (near < clear + Math.hypot(cellW, cellD) / 2) continue;
      if (homes.some((home) => Math.hypot(home.x - x, home.z - z) < 24)) continue;
      plots[kind].push(new THREE.Vector2(x, z));
      // Single plants only where someone on the road can see them.
      if (!kind || near > 55) continue;
      const [spots, step] = kind === 1 ? [mustard, 0.95] : [rice, 0.8];
      for (let a = -w / 2 + 0.3; a < w / 2; a += step) {
        for (let b = -d / 2 + 0.3; b < d / 2; b += step) {
          const tone = 0.85 + random() * 0.3;
          spots.push({
            x: x + a + random() * 0.4,
            z: z + b + random() * 0.4,
            size: 0.85 + random() * 0.35,
            color: kind === 1 ? new THREE.Color(tone, tone, tone) : new THREE.Color(0.75 * tone, 1.15 * tone, 0.55 * tone),
          });
        }
      }
    }
  }
  const matrix = new THREE.Matrix4();
  const tone = new THREE.Color();
  kinds.forEach(({ map, tile, color, height }, kind) => {
    const box = new THREE.BoxGeometry(w, height, d).translate(0, height / 2 - 0.02, 0);
    // Leaves below, whatever is on top.
    const shade = Float32Array.from({ length: box.attributes.position.count * 3 }, (_, i) =>
      box.attributes.normal.getY(Math.floor(i / 3)) > 0.5 ? 1 : [0.32, 0.42, 0.25][i % 3]);
    box.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    const material = new THREE.MeshLambertMaterial({ map, vertexColors: true });
    const mesh = new THREE.InstancedMesh(mapInMetres(box, tile), material, plots[kind].length);
    plots[kind].forEach(({ x, y }, i) => {
      mesh.setMatrixAt(i, matrix.makeTranslation(x, 0, y));
      mesh.setColorAt(i, tone.set(color).multiplyScalar(0.88 + random() * 0.2));
    });
    mesh.receiveShadow = true;
    scene.add(mesh);
  });
  return [
    scatter(scene, card(images.mustard, { width: 1.35, height: 1.15, sway: 0.05, low: true }), mustard, 0, 72),
    scatter(scene, card(images.tuft, { width: 1.1, height: 0.62, sway: 0.05, low: true }), rice, 0, 60),
  ];
}

/** Grass on both verges, thickest away from the wheels. */
function addVerges(scene: THREE.Object3D, track: Track, images: Assets['images']): Patches {
  const random = seeded(23);
  const spots: Spot[] = [];
  track.samples.forEach((s, n) => {
    for (const side of [-1, 1]) {
      const inner = halfAt(track, n * track.spacing, side) - 0.1;
      const outer = fenceAt(track, n * track.spacing, side) + FENCE_GAP + 2.5;
      for (let i = 0; i < 34; i++) {
        const share = Math.sqrt(random());
        const d = side * (inner + (outer - inner) * share);
        const slide = random() * track.spacing;
        const [x, z] = [s.x - s.tz * d + s.tx * slide, s.z + s.tx * d + s.tz * slide];
        if (locate(track, x, z).distance < inner) continue;
        const tone = 0.8 + random() * 0.35;
        const dry = random() * 0.25;
        spots.push({ x, z, size: (0.5 + random() * 0.6) * (0.55 + share * 0.7), color: new THREE.Color((0.72 + dry) * tone, 0.92 * tone, 0.6 * tone) });
      }
    }
  });
  return [scatter(scene, card(images.tuft, { width: 1.15, height: 0.58, sway: 0.06, low: true }), spots, 0, 58)];
}

/** Homes with banana plants and coconut palms, trees along the road, and hazy tree lines far away. */
function addVillage(scene: THREE.Object3D, track: Track, clear: number, homes: Yard[], { models, images }: Assets): Patches {
  const random = seeded(42);
  const mid = middle(track);
  const between = (from: number, to: number) => from + random() * (to - from);
  const free = (x: number, z: number, gap: number) => farFrom(track, x, z) > clear + gap;
  const [houses, palms, bananas, jacarandas, slender, mangoes]: Spot[][] = [[], [], [], [], [], []];
  const put = (list: Spot[], x: number, z: number, gap: number, small: number, big: number) => {
    if (!free(x, z, gap)) return;
    const tone = between(0.85, 1.12);
    list.push({ x, z, size: between(small, big), turn: random() * Math.PI * 2, color: new THREE.Color(tone, tone, tone) });
  };

  for (const home of homes) {
    const at = (along: number, back: number) => inYard(home, along, back);
    const [hx, hz] = at(0, 0);
    // Doors look at the road.
    const door = Math.atan2(home.side * home.tz, -home.side * home.tx);
    if (free(hx, hz, 5)) houses.push({ x: hx, z: hz, size: 0.72, turn: door + between(-0.25, 0.25) });
    for (let i = 0; i < 9; i++) put(bananas, ...at(-17 + between(-3, 3), between(-5, 5)), 0.8, 0.8, 1.25);
    for (let i = 0; i < 4; i++) put(palms, ...at(between(-20, 20), between(9, 17)), 1.5, 1.15, 1.7);
    put(mangoes, ...at(17, -6), 2, 1.3, 1.7);
    put(mangoes, ...at(between(-8, 0), 15), 2, 1.6, 2.2);
    put(jacarandas, ...at(between(4, 14), 19), 6, 0.45, 0.6);
  }
  // Along the road, so there is always something close to pass by.
  const { samples } = track;
  for (let i = 0; i < samples.length; i += 9) {
    const s = samples[i];
    const d = outwards(track, i * track.spacing, (random() < 0.5 ? 1 : -1) * (clear + between(1.5, 9)));
    const [x, z] = [s.x - s.tz * d, s.z + s.tx * d];
    if (homes.some((home) => Math.hypot(home.x - x, home.z - z) < 13)) continue;
    const pick = random();
    if (pick < 0.35) put(palms, x, z, 1, 1.15, 1.75);
    else if (pick < 0.6) put(mangoes, x, z, 2, 1.2, 1.9);
    else if (pick < 0.85) put(slender, x, z, 1.5, 1.5, 2.3);
    else put(jacarandas, x, z, 6, 0.42, 0.6);
  }
  for (let i = 0; i < 130; i++) {
    const [x, z] = [mid.x + between(-190, 190), mid.z + between(-220, 220)];
    const [list, small, big] = ([[jacarandas, 0.45, 0.75], [slender, 1.6, 2.4], [mangoes, 1.4, 2.3], [palms, 1.2, 1.7]] as const)[i % 4];
    put(list, x, z, 9, small, big);
  }
  // The next villages.
  for (let i = 0; i < 230; i++) {
    const a = (i / 230) * Math.PI * 2;
    const distance = between(235, 330);
    const [list, small, big] = ([[jacarandas, 0.6, 1], [mangoes, 2, 3.4], [palms, 1.6, 2.2]] as const)[Math.floor(random() * 2.4)];
    put(list, mid.x + Math.cos(a) * distance, mid.z + Math.sin(a) * distance, 20, small, big);
  }

  for (const { scene: plant } of [models.palm, models.banana, models.house]) {
    plant.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      // Cheaper to light than the material in the file.
      const { map, alphaTest, side } = o.material as THREE.MeshStandardMaterial;
      o.material = new THREE.MeshLambertMaterial({ map, alphaTest, side });
      if (alphaTest) {
        o.material.color.setScalar(1.25);
        leafy(o.geometry, o.material);
      }
      o.castShadow = o.receiveShadow = true;
    });
  }
  const tree = (name: 'jacaranda' | 'small' | 'island' | 'palm' | 'banana', half: number, base: number, sway: number, shadow = true) => {
    const look: CardLook = { width: half * 2, height: half * 2, sink: half * (1 - base) + 0.05, sway, shadow };
    return card(images[`tree-${name}`], look);
  };
  // Palms and bananas are solid when close, and pictures further away.
  const close = 46;
  const all = 1000;
  return [
    scatter(scene, models.house.scene, houses, 0, 170),
    scatter(scene, models.palm.scene, palms, 0, close),
    scatter(scene, tree('palm', 3.21, 0.978, 0.05, false), palms, close, all),
    scatter(scene, models.banana.scene, bananas, 0, close),
    scatter(scene, tree('banana', 1.475, 0.978, 0.03, false), bananas, close, 200),
    scatter(scene, tree('jacaranda', 12.45, 0.782, 0.12), jacarandas, 0, all),
    scatter(scene, tree('small', 2.324, 0.98, 0.04), slender, 0, all),
    scatter(scene, tree('island', 2.564, 0.98, 0.04), mangoes, 0, all),
  ];
}

export function createVillage(track: Track, assets: Assets): Land {
  const { images } = assets;
  const object = new THREE.Group();
  const clear = track.wallDistance + FENCE_GAP;
  const homes = yards(track);
  addGround(object, images);
  const rough = roughOf(track, seeded(77));
  addStart(object, track, rough);
  const setMud = addMud(object, track, images);
  setMud();
  const people = addPeople(object, track, clear, homes, assets, seeded);
  const patches = [
    ...people.patches,
    ...addRoad(object, track, images, rough),
    ...addFields(object, track, clear, homes, images),
    ...addVerges(object, track, images),
    ...addVillage(object, track, clear, homes, assets),
  ];
  return {
    object, patches, places: people.places, setMud, rough,
    sky: images.sky, turn: SKY_TURN, haze: HAZE, sun: SUN,
    sunlight: { color: 0xffdcae, intensity: 3.6 },
    daylight: { color: 0xc3d8ee, ground: 0xa58a5c, intensity: 1.9 },
  };
}

/** Where the light comes from while the camera looks into a face, if that looks along z: nobody is seen against the sun. At night the lamps of the fair do that. */
const FRONT = new THREE.Vector3(38, 34, 54);
const LAMPS = { color: 0xffca8c, intensity: 2.6 };
const UP = new THREE.Vector3(0, 1, 0);

/** The sky and the light, shared by all roads. */
export function createWorld() {
  const scene = new THREE.Scene();
  const sky = addSky(scene);
  const haze = new THREE.Color();
  scene.background = haze;
  // Winter mist over flat land.
  scene.fog = new THREE.Fog(0, 45, 380);
  const daylight = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  const [sunOffset, front] = [new THREE.Vector3(), new THREE.Vector3()];
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 160 });
  sun.shadow.normalBias = 0.05;
  sun.shadow.bias = -0.0005;
  scene.add(daylight, sun, sun.target);
  let land: Land | undefined;

  return {
    scene,
    /** Goes to another road. Until its surroundings are here, there is nothing but mist. */
    show(next: Land | undefined) {
      if (next === land) return;
      land?.object.removeFromParent();
      land = next;
      if (!land) return;
      scene.add(land.object);
      sky.material.map = land.sky;
      sky.rotation.y = land.turn;
      haze.set(land.haze);
      scene.fog!.color.set(land.haze);
      sun.color.set(land.sunlight.color);
      sun.intensity = land.sunlight.intensity;
      sunOffset.copy(land.sun).multiplyScalar(75);
      daylight.color.set(land.daylight.color);
      daylight.groundColor.set(land.daylight.ground);
      daylight.intensity = land.daylight.intensity;
    },
    setShadows(on: boolean) {
      // Not castShadow: that rebuilds every shader, which freezes a slow phone for seconds.
      sun.shadow.autoUpdate = on;
      sun.shadow.intensity = on ? 1 : 0;
    },
    /** Keeps the shadow area, sky and nearby plants around the player. `joy` 1 when somebody has won, and `close` when the camera looks into a face. Returns where birds have just taken off. */
    follow(x: number, z: number, yaw: number, dt: number, joy = 0, close = false) {
      sun.target.position.set(x, 0, z);
      sun.position.copy(sun.target.position).add(close ? front.copy(FRONT).applyAxisAngle(UP, yaw + Math.PI) : sunOffset);
      if (land?.night) {
        const { color, intensity } = close ? LAMPS : land.sunlight;
        sun.color.set(color);
        sun.intensity = intensity;
      }
      sky.position.set(x, 0, z);
      stir(x, z, dt, joy);
      for (const patch of land?.patches ?? []) patch.follow(x, z, Math.sin(yaw), Math.cos(yaw));
      return land?.update?.(dt, x, z) ?? null;
    },
  };
}
