import * as THREE from 'three';
import { fenceAt, locate, type Track } from '../sim/track.ts';

const CELL = 24;
/** Marks pictures that turn to the camera by themselves. */
const CARD = 'card';

export interface Spot {
  x: number;
  z: number;
  /** How high the ground is. */
  y?: number;
  size: number;
  /** Radians. Cards ignore it, as they always face the camera. */
  turn?: number;
  color?: THREE.Color;
}

/** Where friends have more ground at the start, whatever is beyond the fence of an ordinary road stands further out. `side` is metres to the right of its middle. */
export const outwards = (track: Track, along: number, side: number) =>
  Math.abs(side) > track.wallDistance ? side + Math.sign(side) * (fenceAt(track, along, side) - track.wallDistance) : side;

/** The other way round: how far a place would be from the middle of an ordinary road. */
export function farFrom(track: Track, x: number, z: number): number {
  const at = locate(track, x, z);
  return at.distance + track.wallDistance - fenceAt(track, at.along, (z - at.z) * at.tx - (x - at.x) * at.tz);
}

/** Shared by all plants and people, so one update moves them everywhere. */
export const wind = { value: 0 };
const player = { value: new THREE.Vector2() };
const feast = { value: 0 };
/** `joy` 1 makes everybody jump. */
export function stir(x: number, z: number, dt: number, joy: number): void {
  wind.value += dt;
  player.value.set(x, z);
  feast.value += (joy - feast.value) * Math.min(1, dt * 5);
}

/** Stands a flat picture upright and turns it to the viewer, or to the sun when drawing shadows. */
function faceViewer(material: THREE.Material, sway: number, shadow: boolean, lean = 0): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind;
    const facing = shadow
      ? 'vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2])'
      : 'vec3(cameraPosition.x - instanceMatrix[3].x, 0.0, cameraPosition.z - instanceMatrix[3].z)';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float wind;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 cardFacing = normalize(${facing});
        vec3 cardRight = vec3(cardFacing.z, 0.0, -cardFacing.x);
        // Rounded, so that a crown has a sunny and a shady side.
        vec3 objectNormal = normalize(cardRight * normal.x + vec3(0.0, normal.y, 0.0) + cardFacing * normal.z);`)
      .replace('#include <begin_vertex>', `
        ${shadow ? `vec3 cardFacing = normalize(${facing}); vec3 cardRight = vec3(cardFacing.z, 0.0, -cardFacing.x);` : ''}
        vec3 transformed = cardRight * position.x + vec3(0.0, position.y, 0.0);
        transformed.x += sin(wind * 1.7 + instanceMatrix[3].x * 0.4 + instanceMatrix[3].z * 0.3) * ${sway.toFixed(3)} * uv.y * uv.y;
        ${lean ? `transformed.z += (0.7 + 0.3 * sin(wind * 2.3 + instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * -0.34)) * ${lean.toFixed(3)} * uv.y * uv.y;` : ''}`);
  };
  material.customProgramCacheKey = () => `card ${sway} ${shadow} ${lean}`;
}

export interface CardLook {
  width: number;
  height: number;
  /** How far the picture's bottom edge is below the ground. */
  sink?: number;
  sway: number;
  /** How far a steady wind bends the top towards +z. */
  lean?: number;
  /** Lit from above like the ground it grows on, instead of like a round crown. */
  low?: boolean;
  shadow?: boolean;
}

/** A plant drawn as one picture that always faces the camera. */
export function card(map: THREE.Texture, { width, height, sink = 0, sway, lean, low, shadow }: CardLook): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(width, height, low ? 1 : 2, low ? 1 : 2).translate(0, height / 2 - sink, 0);
  const { normal, uv } = geometry.attributes;
  for (let i = 0; i < normal.count; i++) {
    if (low) normal.setXYZ(i, 0, 1, 0.25);
    else normal.setXYZ(i, (uv.getX(i) - 0.5) * 2.4, uv.getY(i) * 1.1 - 0.1, 0.75);
  }
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.35 });
  faceViewer(material, sway, false, lean);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = CARD;
  mesh.receiveShadow = !!low;
  if (shadow) {
    mesh.castShadow = true;
    const depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.35 });
    faceViewer(depth, sway, true, lean);
    mesh.customDepthMaterial = depth;
  }
  return mesh;
}

/** Leaves of a solid plant: lit softly from both sides, as light shines through them. */
export function leafy(geometry: THREE.BufferGeometry, material: THREE.Material): void {
  const { normal } = geometry.attributes;
  const n = new THREE.Vector3();
  const soft = new THREE.Float32BufferAttribute(normal.count * 3, 3);
  for (let i = 0; i < normal.count; i++) {
    n.fromBufferAttribute(normal, i);
    n.y = Math.abs(n.y) + 1;
    soft.setXYZ(i, ...n.normalize().toArray());
  }
  geometry.setAttribute('normal', soft);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `
      float faceDirection = 1.0;
      vec3 normal = normalize(vNormal);
      vec3 nonPerturbedNormal = normal;`);
  };
  material.customProgramCacheKey = () => 'leafy';
}

export interface Mood {
  /** Movements per second. */
  tempo: number;
  /** Gets excited when the player comes near. */
  lively: boolean;
}

/** A person or animal that keeps moving between the two poses in its file. */
export function figure({ geometry }: THREE.Mesh, { tempo, lively }: Mood, onlyShadow = false): THREE.Mesh {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Shadows stand still. Nobody will notice, and it saves a second set of shaders.
  if (onlyShadow) material.colorWrite = material.depthWrite = false;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind;
    shader.uniforms.player = player;
    shader.uniforms.feast = feast;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 _pose;
        uniform float wind;
        uniform vec2 player;
        uniform float feast;`)
      // The fourth colour channel says how much of a point is cloth in the wearer's own colour.
      .replace('#include <color_vertex>', 'vColor = vec4(color.rgb * mix(vec3(1.0), instanceColor, color.a), 1.0);')
      .replace('#include <begin_vertex>', `
        vec2 spot = instanceMatrix[3].xz;
        float own = fract(sin(dot(spot, vec2(12.99, 78.23))) * 437.58);
        float joy = ${lively ? '0.35 + 0.65 * (1.0 - smoothstep(9.0, 34.0, distance(spot, player)))' : '1.0'};
        float beat = sin(6.2832 * (wind * ${tempo.toFixed(2)} * (0.85 + 0.3 * own) + own));
        vec3 transformed = mix(position, _pose, 0.5 + 0.5 * beat * joy);
        ${lively ? 'transformed.y += max(0.0, beat) * (0.13 * max(0.0, joy - 0.5) * step(0.45, own) + 0.3 * feast);' : ''}`);
  };
  material.customProgramCacheKey = () => `figure ${tempo} ${lively}`;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = onlyShadow;
  mesh.receiveShadow = !onlyShadow;
  return mesh;
}

interface Block {
  x: number;
  z: number;
  matrices: Float32Array;
  colors: Float32Array;
}

/** Many copies of a model. Only those within reach of the player are sent to the graphics chip. */
export function scatter(scene: THREE.Object3D, source: THREE.Object3D, spots: Spot[], from: number, to: number) {
  const cells = new Map<string, Spot[]>();
  for (const spot of spots) {
    const key = `${Math.floor(spot.x / CELL)} ${Math.floor(spot.z / CELL)}`;
    const cell = cells.get(key);
    if (cell) cell.push(spot);
    else cells.set(key, [spot]);
  }
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const white = new THREE.Color(1, 1, 1);
  const blocks = [...cells.values()].map((cell): Block => {
    const matrices = new Float32Array(cell.length * 16);
    const colors = new Float32Array(cell.length * 3);
    cell.forEach(({ x, y = 0, z, size, turn: angle = 0, color = white }, i) => {
      turn.setFromAxisAngle(up, source.name === CARD ? 0 : angle);
      matrix.compose(new THREE.Vector3(x, y, z), turn, new THREE.Vector3(size, size, size)).toArray(matrices, i * 16);
      color.toArray(colors, i * 3);
    });
    const [first] = cell;
    return { x: (Math.floor(first.x / CELL) + 0.5) * CELL, z: (Math.floor(first.z / CELL) + 0.5) * CELL, matrices, colors };
  });

  const copies: THREE.InstancedMesh[] = [];
  source.updateMatrixWorld(true);
  source.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    // Bake in the part's own place, which small model files keep outside the geometry.
    const geometry = (part.geometry as THREE.BufferGeometry).clone();
    if (!part.matrixWorld.equals(new THREE.Matrix4())) {
      for (const name of ['position', 'normal']) {
        const old = geometry.attributes[name];
        const plain = new THREE.Float32BufferAttribute(old.count * 3, 3);
        for (let i = 0; i < old.count; i++) plain.setXYZ(i, old.getX(i), old.getY(i), old.getZ(i));
        geometry.setAttribute(name, plain);
      }
      geometry.applyMatrix4(part.matrixWorld);
    }
    const copy = new THREE.InstancedMesh(geometry, part.material, spots.length);
    copy.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 3), 3);
    copy.castShadow = part.castShadow;
    copy.receiveShadow = part.receiveShadow;
    if (part.customDepthMaterial) copy.customDepthMaterial = part.customDepthMaterial;
    copy.frustumCulled = false;
    copy.count = 0;
    copies.push(copy);
    scene.add(copy);
  });

  let shown = '';
  return {
    /** `aheadX`, `aheadZ` is the way the camera looks. Plants behind it are left out, once their shadows are too. */
    follow(x: number, z: number, aheadX: number, aheadZ: number) {
      const wanted = blocks.filter((b) => {
        const distance = Math.hypot(b.x - x, b.z - z);
        const ahead = (b.x - x) * aheadX + (b.z - z) * aheadZ;
        return distance >= from && distance < to && (distance < 1.5 * CELL || ahead > distance * 0.3);
      });
      const key = wanted.map((b) => `${b.x},${b.z}`).join(' ');
      if (key === shown) return;
      shown = key;
      for (const copy of copies) {
        let count = 0;
        for (const { matrices, colors } of wanted) {
          copy.instanceMatrix.array.set(matrices, count * 16);
          copy.instanceColor!.array.set(colors, count * 3);
          count += matrices.length / 16;
        }
        copy.count = count;
        copy.instanceMatrix.clearUpdateRanges();
        copy.instanceMatrix.addUpdateRange(0, count * 16);
        copy.instanceMatrix.needsUpdate = true;
        copy.instanceColor!.clearUpdateRanges();
        copy.instanceColor!.addUpdateRange(0, count * 3);
        copy.instanceColor!.needsUpdate = true;
      }
    },
  };
}
