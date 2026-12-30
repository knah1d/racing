// The things themselves: what hangs on an ox, a wheel or a driver. Made once and shared by every cart.
// All of them use materials that the plain carts use too, so putting one on never builds a shader.
import * as THREE from 'three';
import type { Assets } from './assets.ts';
import { CLOTHS, HORNS, paintCloth, RAINBOW } from './items.ts';
import { ball, bar, bone, model, shape, type Vec } from './shapes.ts';

const BRASS = 0xe0a526;
const RED = 0xc81e28;
const turn = (share: number) => share * 2 * Math.PI;
/** A small ball, cheap enough to string by the dozen. */
const bead = (at: Vec, radius: Vec, color: number) => shape(new THREE.SphereGeometry(1, 7, 5), color, { at, scale: radius });

/** Moves something that was made in place, in the world, into the space of a joint. */
function hold(thing: THREE.Mesh, joint: THREE.Object3D): THREE.Mesh {
  joint.updateWorldMatrix(true, false);
  thing.geometry.applyMatrix4(joint.matrixWorld.clone().invert());
  return thing;
}

/** Where the horns are, in the model of the ox: above this, in this corner of its picture. */
const [HORN_FOOT, HORN_LENGTH] = [1.409, 0.405];
const inHornCorner = (u: number, v: number) => u > 0.745 && v < 0.335;

/** Splits the horns off as a second group of triangles, so that they can be painted. */
export function splitHorns(ox: THREE.SkinnedMesh): void {
  const geometry = (ox.geometry = ox.geometry.clone());
  const { uv, position } = geometry.attributes;
  const at = new THREE.Vector3();
  const horn = Array.from({ length: position.count }, (_, i) => {
    if (!inHornCorner(uv.getX(i), uv.getY(i))) return false;
    const { y } = ox.getVertexPosition(i, at).applyMatrix4(ox.matrixWorld);
    if (y < HORN_FOOT) return false;
    uv.setXY(i, 0.5, THREE.MathUtils.clamp((y - HORN_FOOT) / HORN_LENGTH, 0.01, 0.99));
    return true;
  });
  const [body, horns]: [number[], number[]] = [[], []];
  const index = geometry.index!;
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(i + k));
    (corners.every((c) => horn[c]) ? horns : body).push(...corners);
  }
  geometry.setIndex([...body, ...horns]);
  geometry.addGroup(0, body.length, 0);
  geometry.addGroup(body.length, horns.length, 1);
}

const canvasTexture = (width: number, height: number, paint: (pen: CanvasRenderingContext2D) => void) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
};

/** One material for each way to paint a horn. */
export const paintHorns = () => HORNS.map((bands) => new THREE.MeshStandardMaterial({
  roughness: 0.78,
  map: canvasTexture(4, 128, (pen) => {
    let from = 0;
    for (const [color, until] of bands) {
      pen.fillStyle = color;
      pen.fillRect(0, from * 128, 4, 128);
      from = until;
    }
  }),
}));

type Rect = [x: number, y: number, width: number, height: number];
/** Where the cloths are in the driver's picture of 1024 by 512. */
const LUNGI: Rect = [512, 0, 512, 352];
const GAMCHA: Rect = [640, 384, 344, 116];

/** The driver's picture with another lungi or gamcha in it. Painted when somebody first wears it. */
export function createCloths(images: Assets['images']) {
  const made = new Map<string, THREE.Texture>();
  return (part: 'lungi' | 'gamcha', item: number): THREE.Texture => {
    if (!item) return images.driver;
    const known = made.get(part + item);
    if (known) return known;
    const cloth = CLOTHS[part][item];
    const texture = canvasTexture(1024, 512, (pen) => {
      pen.drawImage(images.driver.image as CanvasImageSource, 0, 0);
      paintCloth(pen, cloth, ...(part === 'lungi' ? LUNGI : GAMCHA), cloth.flowers ? 58 : part === 'lungi' ? 42 : 23);
      if (part === 'gamcha') return;
      pen.fillStyle = cloth.hem!;
      pen.fillRect(512, 320, 512, 16);
      // The road leaves its dust along the bottom.
      const dust = pen.createLinearGradient(0, 250, 0, 352);
      dust.addColorStop(0, 'rgb(120 88 56 / 0)');
      dust.addColorStop(1, 'rgb(120 88 56 / 0.4)');
      pen.fillStyle = dust;
      pen.fillRect(...LUNGI);
    });
    made.set(part + item, texture);
    return texture;
  };
}

/** What hangs round the neck of an ox, in the order of the items. `joint` is a bone of the ox as it was loaded. */
export function createBells(joint: THREE.Object3D): (THREE.Mesh | null)[] {
  // The neck is a tall oval that leans forward.
  const middle = new THREE.Vector3(0, 1.2, 0.79);
  const up = new THREE.Vector3(0, 0.856, -0.516);
  /** `share` runs once round the neck, from its lowest point. */
  const at = (share: number, wide = 0): THREE.Vector3 =>
    middle.clone().addScaledVector(up, -(0.335 + wide) * Math.cos(turn(share))).setX((0.165 + wide) * Math.sin(turn(share)));
  const cord = (color: number, thick = 0.013) => shape(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 14 }, (_, i) => at(i / 14)), true), 28, thick, 5, true), color);
  const around = <T>(count: number, make: (at: Vec, i: number) => T) => Array.from({ length: count }, (_, i) => make(at((i + 0.5) / count, 0.014).toArray(), i));
  const [x, y, z] = at(0, 0.02).toArray();
  const bell = (size: number) => [
    shape(new THREE.LatheGeometry([[0, 0], [0.45, -0.04], [0.6, -0.35], [0.7, -0.9], [1, -1.35], [0.92, -1.35], [0.55, -0.9], [0, -0.3]].map(([r, h]) => new THREE.Vector2(r * size, h * size)), 14), BRASS, { at: [x, y, z] }),
    bead([x, y - 1.4 * size, z], [0.2 * size, 0.24 * size, 0.2 * size], 0x4a3620),
  ];
  const sets = [
    [cord(0xb9a27a, 0.016), ...bell(0.1)],
    [cord(RED), ...around(20, (p) => bead(p, [0.034, 0.034, 0.034], BRASS))],
    [cord(RED, 0.02), ...around(22, (p, i) => shape(new THREE.ConeGeometry(0.034, 0.13, 6), i % 2 ? 0xffc42e : RED, { at: [p[0], p[1] - 0.05, p[2]] })), ...bell(0.06)],
    [cord(0x3b2a1c), ...around(26, (p) => bead(p, [0.02, 0.032, 0.024], 0xfff4e0))],
  ];
  return [null, ...sets.map((parts) => hold(model(parts), joint))];
}

/** What is tied to the outside of a wheel of this radius. */
export function createWheelFinery(radius: number): (THREE.Mesh | null)[] {
  const around = (count: number, far: number, out: number) => Array.from({ length: count }, (_, i): Vec =>
    [out, Math.cos(turn(i / count)) * far * radius, Math.sin(turn(i / count)) * far * radius]);
  const petals = (count: number, far: number, size: Vec, color: number, out: number, shift = 0) => Array.from({ length: count }, (_, i) => {
    const angle = turn((i + shift) / count);
    return shape(new THREE.SphereGeometry(1, 8, 6), color, { scale: size, turn: [angle, 0, 0], at: [out, Math.cos(angle) * far, Math.sin(angle) * far] });
  });
  const disc = (far: number, thick: number, color: number, out: number, at: Vec = [0, 0, 0]) =>
    shape(new THREE.CylinderGeometry(far, far, thick, 14).rotateZ(Math.PI / 2), color, { at: [out, at[1], at[2]] });
  const sets = [
    around(26, 0.6, 0.06).map((p, i) => bead(p, [0.05, 0.056, 0.056], i % 2 ? 0xff9612 : 0xffd23a)),
    [...petals(8, 0.3, [0.02, 0.2, 0.085], 0xf0488c, 0.075), ...petals(8, 0.2, [0.022, 0.15, 0.065], 0xfff0f5, 0.1, 0.5), disc(0.085, 0.05, 0xffc42e, 0.11)],
    RAINBOW.map((color, i) => {
      const angle = turn(i / RAINBOW.length);
      const [c, s] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      return bar([0.03, c * 0.2, s * 0.2], [0.03, c * 0.86, s * 0.86], 0.046, color);
    }),
    [...around(20, 0.9, 0.05).map((p) => bead(p, [0.02, 0.032, 0.032], BRASS)), ...around(8, 0.56, 0).map((p) => disc(0.062, 0.02, 0xdff1ff, 0.06, p)),
      ...around(8, 0.56, 0).map((p) => disc(0.08, 0.02, BRASS, 0.05, p)), disc(0.17, 0.05, BRASS, 0.08)],
  ];
  return [null, ...sets.map((parts) => {
    const mesh = model(parts);
    // Lost in the shadow of the wheel anyway.
    mesh.castShadow = false;
    return mesh;
  })];
}

/** The winner's flowers and the loser's pot, in the order of the prizes, with the bone each belongs to. */
export function createPrizes(man: THREE.Object3D): (readonly [bone: string, thing: THREE.Mesh] | null)[] {
  const flowers = Array.from({ length: 40 }, (_, i) => {
    const angle = turn(i / 40);
    // From behind the neck down over the chest.
    const front = (1 + Math.cos(angle)) / 2;
    const at: Vec = [0.15 * Math.sin(angle), 1.45 - 0.42 * front ** 1.25, -0.115 + 0.28 * Math.min(1, front * 1.35)];
    return bead(at, [0.036, 0.036, 0.036], i === 0 ? RED : i % 5 === 0 ? 0xfff3d6 : i % 2 ? 0xff8c10 : 0xffc42e);
  });
  const profile = [[0.125, -0.13], [0.152, -0.135], [0.15, -0.115], [0.125, -0.09], [0.168, -0.04], [0.178, 0.02], [0.15, 0.085], [0.085, 0.125], [0, 0.135]];
  const clay = 0x2b211b;
  const lime = 0xf4eee0;
  /** A place on the belly of the pot, looking back. */
  const onPot = (aside: number, high: number, out = 0.006): Vec => {
    const wide = Math.sqrt(1 - Math.min(0.95, (high / 0.15) ** 2)) * 0.178 + out;
    return [Math.sin(aside) * wide, high, -Math.cos(aside) * wide];
  };
  // Painted like the pots that keep birds off the fields: a face for whoever drives behind.
  const face = [-1, 1].flatMap((side) => [
    ball(onPot(side * 0.42, 0.025), [0.036, 0.036, 0.012], lime),
    ball(onPot(side * 0.42, 0.018, 0.017), [0.014, 0.014, 0.008], clay),
    bar(onPot(side * 0.2, 0.07), onPot(side * 0.62, 0.082), 0.007, lime),
  ]);
  const grin = Array.from({ length: 11 }, (_, i) => (i - 5) / 5).map((k) => ball(onPot(k * 0.6, -0.055 + 0.028 * k * k, 0.004), [0.012, 0.012, 0.007], lime));
  const spots = [-1.25, 1.25, 2.1, -2.1, 3.1].map((a) => ball(onPot(a, 0.02, 0.002), [0.018, 0.018, 0.018], lime));
  const pot = model([shape(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 20), clay), ...face, ...grin, ...spots]);
  // Pushed back a little, so that he can see where he is going.
  pot.geometry.rotateX(-0.2).translate(0, 1.735, 0.005);
  return [null, ['Spine2', hold(model(flowers), bone(man, 'Spine2'))], ['Head', hold(pot, bone(man, 'Head'))]];
}
