import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Small coloured shapes, merged so that a whole model costs few draw calls.

export type Vec = [x: number, y: number, z: number];

interface Placement {
  at?: Vec;
  turn?: Vec;
  scale?: Vec;
}

/** Colours are stored per vertex, so every model can share this one material. */
export const paintedMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });

export function shape(source: THREE.BufferGeometry, color: number, { at, turn, scale }: Placement = {}): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  geometry.deleteAttribute('uv');
  if (scale) geometry.scale(...scale);
  if (turn) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
  if (at) geometry.translate(...at);
  const c = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** A round bar between two points. */
export function bar(from: Vec, to: Vec, radius: number, color: number, endRadius = radius): THREE.BufferGeometry {
  const a = new THREE.Vector3(...from);
  const axis = new THREE.Vector3(...to).sub(a);
  const geometry = new THREE.CylinderGeometry(endRadius, radius, axis.length(), 8);
  geometry.translate(0, axis.length() / 2, 0);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
  return shape(geometry, color, { at: from });
}

/** Like a bar, with rounded ends: limbs and necks. */
export function limb(from: Vec, to: Vec, radius: number, color: number): THREE.BufferGeometry {
  const a = new THREE.Vector3(...from);
  const axis = new THREE.Vector3(...to).sub(a);
  const geometry = new THREE.CapsuleGeometry(radius, axis.length(), 4, 8);
  geometry.translate(0, axis.length() / 2, 0);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
  return shape(geometry, color, { at: from });
}

export function ball(at: Vec, scale: Vec, color: number): THREE.BufferGeometry {
  return shape(new THREE.SphereGeometry(1, 14, 10), color, { at, scale });
}

export function box(at: Vec, size: Vec, color: number, turn?: Vec): THREE.BufferGeometry {
  return shape(new THREE.BoxGeometry(...size), color, { at, turn });
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts);
}

export function model(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(merge(parts), paintedMaterial);
  mesh.castShadow = true;
  return mesh;
}

/** The first part of a model whose name starts like this. */
export function bone(root: THREE.Object3D, start: string): THREE.Object3D {
  let found: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (!found && o.name.startsWith(start)) found = o;
  });
  if (!found) throw new Error(`The model has no bone ${start}`);
  return found;
}
