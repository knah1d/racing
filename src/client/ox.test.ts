import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createOx, type Drive, GAITS, gaitsAt } from './ox.ts';

// The loader looks for the window of a browser.
Object.assign(globalThis, { self: globalThis });
const { buffer, byteOffset, byteLength } = readFileSync(new URL('../../public/models/ox.glb', import.meta.url));
const { scene, animations } = await new Promise<GLTF>((done, failed) =>
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '', done, failed));
scene.rotation.y = -Math.PI / 2;

const EASY: Drive = { pace: 0, push: 0, turn: 0, urge: false, winded: false, stamina: 1, mud: 0, shoved: 0, joy: 0, floor: 0 };
const DT = 1 / 60;

test('every gait has a recording, and at every speed their shares add up to one', () => {
  for (const name of Object.keys(GAITS)) assert.ok(THREE.AnimationClip.findByName(animations, name), `${name} is missing`);
  for (let pace = 0; pace < 14; pace += 0.25) {
    for (const running of [false, true]) {
      const sum = Object.values(gaitsAt(pace, running)).reduce((a, b) => a + b);
      assert.ok(Math.abs(sum - 1) < 1e-9, `${sum} at ${pace} m/s`);
    }
  }
});

test('a hoof that has come down stays where it is, from a walk to a gallop', () => {
  const ox = createOx(scene, animations, false);
  const toes = ['DEF-toeL', 'DEF-toeR', 'DEF-front_toeL', 'DEF-front_toeR'].map((start) => {
    let toe: THREE.Object3D | undefined;
    scene.traverse((o) => { if (o.name.startsWith(start)) toe ??= o; });
    return toe!;
  });
  for (const [pace, urge, most] of [[1, false, 0.1], [4.6, false, 0.1], [6.9, false, 0.12], [12.1, true, 0.16]] as const) {
    let landings = 0;
    const down = new Map<number, { z: number; left: number }>();
    for (let time = 0; time < 5; time += DT) {
      const landed = ox.update(DT, { ...EASY, pace, urge });
      ox.object.position.z += pace * DT;
      ox.object.updateMatrixWorld(true);
      if (time < 2) continue;
      for (const hoof of landed) {
        landings++;
        // The first half of the time it is certainly on the ground.
        down.set(hoof, { z: toes[hoof].getWorldPosition(new THREE.Vector3()).z, left: 0.5 / pace });
      }
      for (const [hoof, step] of down) {
        const slid = Math.abs(toes[hoof].getWorldPosition(new THREE.Vector3()).z - step.z);
        assert.ok(slid < most, `hoof ${hoof} slid ${(slid * 100).toFixed(0)} cm at ${pace} m/s`);
        if ((step.left -= DT) < 0) down.delete(hoof);
      }
    }
    assert.ok(landings >= 8, `only ${landings} hooves came down at ${pace} m/s`);
  }
});

test('an ox does not fall into a gallop and out of it again all the time', () => {
  const ox = createOx(scene, animations, false);
  const airs: number[] = [];
  for (let i = 0; i < 600; i++) {
    // Around the speed at which it changes its step.
    ox.update(DT, { ...EASY, pace: 5.5 + 0.25 * Math.sin(i / 7) });
    airs.push(ox.object.position.y);
  }
  assert.ok(airs.every(Number.isFinite));
  assert.ok(Math.max(...airs) - Math.min(...airs) < 0.05);
});
