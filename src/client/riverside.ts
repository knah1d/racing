import * as THREE from 'three';
import { BRIDGE, FORD } from '../sim/river.ts';
import type { Track } from '../sim/track.ts';
import { outwards, wind } from './scenery.ts';
import { ball, bar, box, limb, merge, model, paintedMaterial, shape, type Vec } from './shapes.ts';
import { BAMBOO, FLAGS, stageRoom } from './village.ts';

/** The height of still water. */
export const WATER = -0.42;
const TARRED = 0x33271e;
const PLANK = 0x84613c;
const ROPE = 0xd9c9a0;

interface Spot {
  x: number;
  z: number;
  /** Looks at the road. */
  turn: number;
}

/** Cloth in the wind. `loose` is how far a point is from where it is tied, in metres, and which flag it belongs to. */
const cloth = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
cloth.onBeforeCompile = (shader) => {
  shader.uniforms.wind = wind;
  shader.vertexShader = `attribute vec2 loose;\nuniform float wind;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
    float flap = sin(wind * 10.0 - loose.x * 5.0 + loose.y * 2.4) + 0.4 * sin(wind * 17.0 - loose.x * 9.0 + loose.y);
    transformed.x += flap * 0.17 * loose.x;
    transformed.y += (0.5 * sin(wind * 3.1 + loose.y) - 0.6) * 0.12 * loose.x;`);
};

/** Collects cloth into one mesh. */
function sewing() {
  const [positions, colors, loose]: number[][] = [[], [], []];
  return {
    piece(points: Vec[], color: number, free: number[], which: number) {
      const c = new THREE.Color(color);
      points.forEach((p, i) => {
        positions.push(...p);
        colors.push(c.r, c.g, c.b);
        loose.push(free[i], which);
      });
    },
    done() {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.setAttribute('loose', new THREE.Float32BufferAttribute(loose, 2));
      geometry.computeVertexNormals();
      return new THREE.Mesh(geometry, cloth);
    },
  };
}

/** A pennant on every post of the fence, all streaming the way the wind blows, and strings of flags over the start. */
export function flags(track: Track, clear: number): THREE.Object3D {
  const { samples } = track;
  const n = samples.length;
  const { piece, done } = sewing();
  const poles: THREE.BufferGeometry[] = [];
  let which = 0;
  const pennant = (x: number, y: number, z: number, length: number, height: number) => {
    const parts = 5;
    const color = FLAGS[which % FLAGS.length];
    for (let k = 0; k < parts; k++) {
      const [a, b] = [k / parts, (k + 1) / parts];
      const [p, q, r, s]: Vec[] = [
        [x, y - (height / 2) * a, z + length * a], [x, y - height + (height / 2) * a, z + length * a],
        [x, y - height + (height / 2) * b, z + length * b], [x, y - (height / 2) * b, z + length * b],
      ];
      piece([p, q, r, p, r, s], color, [a, a, b, a, b, b].map((f) => f * length), which);
    }
    which++;
  };
  const stand = (i: number, side: number, height: number): Vec => {
    const s = samples[(i + n) % n];
    const d = outwards(track, i * track.spacing, side * clear);
    return [s.x - s.tz * d, height, s.z + s.tx * d];
  };
  const taken = stageRoom(track, clear);
  for (let i = 0; i < n; i += 4) {
    for (const side of [-1, 1]) {
      const [x, , z] = stand(i, side, 0);
      const tall = i % 24 === (side > 0 ? 0 : 12) && !taken(x, z);
      if (tall) poles.push(bar([x, 0, z], [x, 3.3, z], 0.045, BAMBOO, 0.03));
      pennant(x, tall ? 3.25 : 1.12, z, tall ? 1.7 : 0.62, tall ? 0.6 : 0.26);
    }
  }
  // Over the road at the start, above the camera.
  for (const i of [-14, 14, 28]) {
    const [left, right] = [stand(i, -1, 7.6), stand(i, 1, 7.6)];
    for (const [x, y, z] of [left, right]) poles.push(bar([x, 0, z], [x, y, z], 0.07, BAMBOO));
    const count = 58;
    const at = (t: number): Vec => [left[0] + (right[0] - left[0]) * t, 7.5 - Math.sin(t * Math.PI) * 0.9, left[2] + (right[2] - left[2]) * t];
    for (let k = 0; k < count; k++, which++) {
      const [a, b] = [at((k + 0.1) / count), at((k + 0.9) / count)];
      // They hang aslant in the wind.
      piece([a, [(a[0] + b[0]) / 2, a[1] - 0.24, a[2] + 0.3], b], FLAGS[k % FLAGS.length], [0, 0.4, 0], k);
    }
  }
  const pole = new THREE.Mesh(merge(poles), paintedMaterial);
  pole.castShadow = true;
  const group = new THREE.Group();
  group.add(done(), pole);
  return group;
}

/** Round bamboo laid side by side over the channel, on crossed poles, and nothing to hold on to. */
export function bridge(beside: (along: number, side: number) => Spot): THREE.Mesh {
  const { side, reach } = BRIDGE;
  const half = 1.95;
  const at = (along: number, across: number, y: number): Vec => {
    const { x, z } = beside(FORD.along + along, side + across);
    return [x, y, z];
  };
  // Where the road bends a little, `beside` goes in steps. Two straight edges are truer.
  const corners = [-1, 1].map((end) => [-1, 1].map((k) => at(end * reach, k * half, 0)));
  const edge = (t: number, k: 0 | 1, y: number, out = 0): Vec => {
    const [a, b] = [corners[0][k], corners[1][k]];
    const [other, twin] = [corners[0][1 - k], corners[1][1 - k]];
    const mix = (p: number, q: number) => p + (q - p) * t;
    const [x, z, ox, oz] = [mix(a[0], b[0]), mix(a[2], b[2]), mix(other[0], twin[0]), mix(other[2], twin[2])];
    return [x + (x - ox) * out, y, z + (z - oz) * out];
  };
  const count = 112;
  const tones = [0xb58d4c, 0xa57c40, 0xc39b5a, 0x96703a, 0xae8748];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    // Its ends lie on the sand.
    const y = 0.1 - 0.1 * Math.max(0, 1 - Math.min(t, 1 - t) * 22);
    parts.push(bar(edge(t, 0, y, 0.02 + ((i * 7) % 5) * 0.007), edge(t, 1, y + ((i * 3) % 4) * 0.008, 0.02 + ((i * 11) % 6) * 0.007), 0.095, tones[(i * 13) % 5]));
  }
  for (const k of [0, 1] as const) {
    for (let i = 0; i < 6; i++) {
      const [a, b] = [i / 6, (i + 1) / 6];
      parts.push(bar(edge(a, k, 0.22, -0.03), edge(b, k, 0.22, -0.03), 0.06, tones[i % 5]), bar(edge(a, k, -0.08, -0.08), edge(b, k, -0.08, -0.08), 0.1, 0x7d5d33));
    }
  }
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    parts.push(
      bar(edge(t, 0, -1.3, 0.12), edge(t, 0, 0.12, -0.02), 0.07, 0x8f6b38), bar(edge(t, 1, -1.3, 0.12), edge(t, 1, 0.12, -0.02), 0.07, 0x8f6b38),
      bar(edge(t, 0, -1.2, -0.05), edge(t, 1, -0.05, -0.05), 0.045, 0x9f7a40), bar(edge(t, 1, -1.2, -0.05), edge(t, 0, -0.05, -0.05), 0.045, 0x9f7a40),
    );
  }
  // A red rag on each corner shows from afar where to aim.
  for (const t of [0.01, 0.99]) {
    for (const k of [0, 1] as const) {
      const foot = edge(t, k, -0.4, 0.09);
      parts.push(bar(foot, [foot[0], 2.5, foot[2]], 0.05, BAMBOO, 0.035), box([foot[0], 2.3, foot[2] + 0.34], [0.03, 0.36, 0.66], 0xd8342b, [0.12, 0.1, 0]));
    }
  }
  const mesh = model(parts);
  mesh.receiveShadow = true;
  return mesh;
}

/** A country boat, black with tar, its bow towards +z. */
function hull(length: number, beam: number, depth: number, rise: number): THREE.BufferGeometry[] {
  const [rows, ribs] = [18, 8];
  const width = (r: number) => (beam / 2) * (1 - Math.abs(r) ** 2.4) ** 0.8;
  const rim = (r: number) => depth * 0.5 + rise * Math.abs(r) ** 3 * (r > 0 ? 1.25 : 1);
  const keel = (r: number) => -depth * 0.5 * (1 - r ** 4) + rise * 0.92 * Math.abs(r) ** 3 * (r > 0 ? 1.25 : 1);
  const outer: number[] = [];
  const inner: number[] = [];
  const skin = (r: number, k: number): Vec => {
    const a = (k / ribs) * Math.PI;
    return [-Math.cos(a) * width(r), rim(r) - (rim(r) - keel(r)) * Math.sin(a) ** 0.7, (r * length) / 2];
  };
  const deck = (r: number, k: number): Vec => [k * width(r) * 0.9, rim(r) - 0.14, (r * length) / 2];
  for (let i = 0; i < rows; i++) {
    const [r, s] = [(i / rows) * 2 - 1, ((i + 1) / rows) * 2 - 1];
    for (let k = 0; k < ribs; k++) {
      const [a, b, c, d] = [skin(r, k), skin(s, k), skin(s, k + 1), skin(r, k + 1)];
      outer.push(...a, ...d, ...c, ...a, ...c, ...b);
    }
    inner.push(...deck(r, -1), ...deck(s, -1), ...deck(s, 1), ...deck(r, -1), ...deck(s, 1), ...deck(r, 1));
    for (const k of [-1, 1]) {
      const [a, b, c, d]: Vec[] = [[k * width(r), rim(r), (r * length) / 2], [k * width(s), rim(s), (s * length) / 2], deck(s, k), deck(r, k)];
      inner.push(...(k < 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).flat());
    }
  }
  return [[outer, TARRED], [inner, PLANK]].map(([points, color]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points as number[], 3));
    geometry.computeVertexNormals();
    return shape(geometry, color as number);
  });
}

/** A man in a lungi, one hand on a pole or an oar. */
const boatman = (at: Vec, lungi: number, pole: [from: Vec, to: Vec]): THREE.BufferGeometry[] => {
  const place = ([x, y, z]: Vec): Vec => [at[0] + x, at[1] + y, at[2] + z];
  return [
    shape(new THREE.CylinderGeometry(0.15, 0.2, 0.75, 9), lungi, { at: place([0, 0.5, 0]) }),
    ...[-0.09, 0.09].map((x) => bar(place([x, 0, 0]), place([x, 0.2, 0]), 0.045, 0x5d3a24)),
    limb(place([0, 0.9, 0]), place([0, 1.28, 0.03]), 0.15, 0x6d452b),
    ball(place([0, 1.58, 0.05]), [0.1, 0.13, 0.11], 0x6d452b),
    ball(place([0, 1.64, 0.02]), [0.13, 0.09, 0.14], 0xb5312a),
    limb(place([-0.18, 1.3, 0]), place([-0.14, 1.05, 0.3]), 0.045, 0x6d452b),
    limb(place([0.18, 1.3, 0]), place([0.08, 1.12, 0.33]), 0.045, 0x6d452b),
    bar(...pole, 0.03, BAMBOO),
  ];
};

/** The roof of matting under which a boat's people sleep. */
function shelter(weave: THREE.Texture, radius: number, length: number): THREE.Mesh {
  const arch = new THREE.CylinderGeometry(radius, radius, length, 14, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
  const map = weave.clone();
  map.repeat.set(2.4, length);
  return new THREE.Mesh(arch, new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
}

/** Big boats running before the wind under patched sails, and small ones lying at the shore. */
export function boats(weave: THREE.Texture, moored: Spot[], ashore: Spot[]) {
  const object = new THREE.Group();
  const patchwork = [0xb4552f, 0xc98a35, 0xd9c49a, 0x8f3b28, 0xb4552f, 0x5f7285];
  const sailing = [[236, -120, 1.9, 0], [262, 40, 1.5, 2], [226, 210, 1.7, 4], [-96, 60, 1.6, 1]].map(([x, z, pace, first]) => {
    const boat = new THREE.Group();
    const { piece, done } = sewing();
    // The sail bellies out in front of the mast.
    const [w, h, parts] = [5.4, 5.8, 7];
    const at = (u: number, v: number): Vec => [(u - 0.5) * w * (0.86 + 0.14 * v), 2 + v * h, 1 + 1.25 * Math.sin(u * Math.PI) ** 0.8 * Math.sin((0.12 + v * 0.8) * Math.PI)];
    for (let i = 0; i < parts; i++) {
      for (let k = 0; k < parts; k++) {
        const [a, b, c, d] = [at(i / parts, k / parts), at((i + 1) / parts, k / parts), at((i + 1) / parts, (k + 1) / parts), at(i / parts, (k + 1) / parts)];
        const patch = patchwork[(first + Math.floor(i / 2.4) + Math.floor(k / 2) * 2) % patchwork.length];
        piece([a, b, c, a, c, d], patch, [0.06, 0.06, 0.06, 0.06, 0.06, 0.06], first);
      }
    }
    const roof = shelter(weave, 1.05, 3.4);
    roof.position.set(0, 0.45, -2.4);
    boat.add(done(), roof, model([
      ...hull(12.5, 2.7, 1.5, 1.5),
      bar([0, 0.4, 0.9], [0, 8.4, 0.9], 0.085, 0x7d5d33, 0.05),
      bar([-2.75, 7.8, 1], [2.75, 7.8, 1], 0.05, BAMBOO), bar([-2.4, 2, 1], [2.4, 2, 1], 0.045, BAMBOO),
      bar([-2.7, 7.8, 1], [-1.2, 0.8, -3.6], 0.014, ROPE), bar([2.7, 7.8, 1], [1.2, 0.8, -3.6], 0.014, ROPE),
      ...boatman([0.1, 1.15, -4.9], 0x3b5f8f, [[0.2, 2.25, -4.6], [0.9, -0.6, -7.2]]),
    ]));
    boat.position.set(x, WATER, z);
    object.add(boat);
    return { boat, pace, first };
  });

  const [hulls, roofs]: THREE.BufferGeometry[][] = [[], []];
  moored.forEach(({ x, z, turn }, i) => {
    const matrix = new THREE.Matrix4().makeRotationY(turn + Math.PI / 2 + (i % 2 ? 0.5 : -0.35) + (i % 3) * 0.2).setPosition(x, WATER + 0.08, z);
    const covered = i % 3 !== 1;
    const parts = [
      ...hull(covered ? 7.6 : 6, covered ? 1.7 : 1.35, 0.85, covered ? 0.85 : 0.7),
      bar([0.9, -0.9, -2.2], [0.75, 2.6, -2.1], 0.035, BAMBOO),
      ...(i % 3 ? [] : boatman([0, 0.42, 2.4], 0x7a2f3a, [[0.05, 1.55, 2.75], [1.2, -0.9, 3.4]])),
    ];
    hulls.push(...parts.map((part) => part.applyMatrix4(matrix)));
    if (covered) roofs.push(shelter(weave, 0.72, 2.6).geometry.translate(0, 0.26, -0.5).applyMatrix4(matrix));
  });
  // Those turned over are getting a new coat of tar.
  for (const { x, z, turn } of ashore) {
    const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, turn + 1.2, Math.PI, 'YXZ')).setPosition(x, 0.75, z);
    hulls.push(...hull(6.4, 1.5, 0.9, 0.6).map((part) => part.applyMatrix4(matrix)));
    const [ahead, aside] = [Math.sin(turn), Math.cos(turn)];
    for (const k of [-1.6, 1.6]) hulls.push(bar([x + aside * k - ahead * 0.8, 0.08, z - ahead * k - aside * 0.8], [x + aside * k + ahead * 0.8, 0.08, z - ahead * k + aside * 0.8], 0.09, 0x7d5d33));
    hulls.push(...boatman([x + ahead * 1.5, 0.05, z + aside * 1.5], 0x3b5f8f, [[x + ahead * 1.3, 1.3, z + aside * 1.3], [x + ahead * 0.7, 0.75, z + aside * 0.7]]));
  }
  const covers = new THREE.Mesh(merge(roofs), shelter(weave, 1, 2.6).material);
  const lying = model(hulls);
  lying.receiveShadow = covers.castShadow = true;
  object.add(lying, covers);

  let time = 0;
  return {
    object,
    update(dt: number) {
      time += dt;
      for (const { boat, pace, first } of sailing) {
        boat.position.z += pace * dt;
        // Out of sight in the haze, it starts again.
        if (boat.position.z > 340) boat.position.z = -260;
        boat.rotation.set(Math.sin(time * 0.7 + first) * 0.02, 0.05 * Math.sin(time * 0.13 + first), Math.sin(time * 0.9 + first * 2) * 0.035);
        boat.position.y = WATER + Math.sin(time * 1.1 + first) * 0.05;
      }
    },
  };
}
const netting = new THREE.MeshLambertMaterial({ color: 0xe8e2cf, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });

/** A net hung up to dry between poles. */
export function dryingNet({ x, z, turn }: Spot): THREE.Object3D {
  const group = new THREE.Group();
  const net = new THREE.PlaneGeometry(7.6, 1.7, 16, 4).translate(0, 1.2, 0);
  const { position } = net.attributes;
  for (let i = 0; i < position.count; i++) {
    const [across, up] = [position.getX(i), position.getY(i) / 2.05];
    position.setY(i, up * (2.05 - 0.4 * Math.sin((((across / 7.6 + 0.5) * 3) % 1) * Math.PI)));
    position.setZ(i, Math.sin(across * 2.1) * 0.13 * (1.2 - up));
  }
  net.computeVertexNormals();
  group.add(new THREE.Mesh(net, netting), model([-3.8, -1.27, 1.27, 3.8].map((k) => bar([k, 0, 0], [k + 0.06, 2.3, 0], 0.045, BAMBOO))));
  group.position.set(x, 0, z);
  group.rotation.y = turn + 0.15;
  return group;
}

/** A water melon, striped from end to end. */
export function melon(): THREE.Mesh {
  const geometry = shape(new THREE.SphereGeometry(0.19, 12, 7).rotateZ(1.35).scale(1.2, 1, 1), 0x24471f);
  const { color } = geometry.attributes;
  const light = new THREE.Color(0x7fa04a);
  // Every other slice; each is six corners long.
  for (let i = 0; i < color.count; i++) if (Math.floor(i / 6) % 2) color.setXYZ(i, light.r, light.g, light.b);
  const fruit = new THREE.Mesh(geometry, paintedMaterial);
  fruit.castShadow = true;
  return fruit;
}

/** The great dipping net of the river fishers, wings spread over the water. */
export function liftNet({ x, z, turn }: Spot): THREE.Object3D {
  const group = new THREE.Group();
  const [left, right, foot]: Vec[] = [[-4.4, 2.7, 9.2], [4.4, 2.7, 9.2], [0, 1.5, 0]];
  const net = new THREE.BufferGeometry();
  const parts = 8;
  const at = (u: number, v: number): Vec => {
    const wide = (u - 0.5) * 2 * 4.4 * v;
    return [wide, 1.5 + 1.2 * v - 1.5 * Math.sin(v * Math.PI) ** 0.8 * Math.sin(u * Math.PI), 9.2 * v];
  };
  const points: number[] = [];
  for (let i = 0; i < parts; i++) {
    for (let k = 0; k < parts; k++) {
      const [a, b, c, d] = [at(i / parts, k / parts), at((i + 1) / parts, k / parts), at((i + 1) / parts, (k + 1) / parts), at(i / parts, (k + 1) / parts)];
      points.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  net.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  net.computeVertexNormals();
  group.add(
    model([
      bar(foot, left, 0.075, BAMBOO, 0.04), bar(foot, right, 0.075, BAMBOO, 0.04), bar(left, right, 0.045, BAMBOO),
      bar([0, 1.5, 0], [0, 4.6, -3.8], 0.07, BAMBOO), bar([0, 4.6, -3.8], left, 0.012, ROPE), bar([0, 4.6, -3.8], right, 0.012, ROPE),
      ...[-1, 1].flatMap((k) => [
        bar([k * 1.3, -1.6, 0.5], [k * 0.12, 2, 0], 0.06, 0x8f6b38), bar([k * 1.1, -1.6, -3.4], [k * 1.1, 0.9, -3.4], 0.055, 0x8f6b38),
        bar([k * 1.1, 0.5, 0.4], [k * 1.1, 0.5, -3.6], 0.05, BAMBOO),
      ]),
      ...Array.from({ length: 11 }, (_, i) => bar([-1.25, 0.56, -3.5 + i * 0.36], [1.25, 0.56, -3.5 + i * 0.36], 0.045, i % 3 ? 0xa57c40 : 0xb58d4c)),
      ...boatman([0.3, 0.6, -2.6], 0x2f6f5a, [[0.35, 1.75, -2.3], [0, 4.4, -3.6]]),
    ]),
    new THREE.Mesh(net, netting),
  );
  group.position.set(x, 0, z);
  // Away from the road.
  group.rotation.y = turn + Math.PI;
  return group;
}

/** White egrets. They stand at the water, and fly over the road to the other shore when a cart comes near. */
export function createBirds(flocks: { x: number; z: number; homes: { x: number; z: number }[] }[], middle: { x: number; z: number }) {
  const [WHITE, BILL, LEG] = [0xf6f3ea, 0xe0a030, 0x2c2a28];
  /** Every part twice, standing and in the air, and how far out on a wing it is. */
  const parts: [stands: THREE.BufferGeometry, flies: THREE.BufferGeometry, wing: boolean][] = [
    [shape(new THREE.SphereGeometry(1, 9, 7), WHITE, { scale: [0.09, 0.1, 0.23], turn: [-0.55, 0, 0], at: [0, 0.5, 0] }), shape(new THREE.SphereGeometry(1, 9, 7), WHITE, { scale: [0.09, 0.08, 0.26] }), false],
    [limb([0, 0.62, 0.15], [0, 0.86, 0.13], 0.035, WHITE), limb([0, 0.03, 0.2], [0, 0.1, 0.33], 0.04, WHITE), false],
    [ball([0, 0.9, 0.17], [0.04, 0.04, 0.07], WHITE), ball([0, 0.12, 0.4], [0.04, 0.04, 0.07], WHITE), false],
    [bar([0, 0.9, 0.22], [0, 0.87, 0.36], 0.014, BILL, 0.004), bar([0, 0.12, 0.45], [0, 0.1, 0.6], 0.014, BILL, 0.004), false],
    ...[-0.04, 0.04].map((x): (typeof parts)[number] => [bar([x, 0, -0.02], [x, 0.44, -0.02], 0.011, LEG), bar([x, -0.03, -0.62], [x, -0.02, -0.2], 0.011, LEG), false]),
    ...[-1, 1].map((k): (typeof parts)[number] => {
      const wing = (points: Vec[]) => {
        const [a, b, c, d, e, f] = points;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d, d, c, e, d, e, f].flat(), 3));
        geometry.computeVertexNormals();
        return shape(geometry, WHITE);
      };
      return [
        wing([[k * 0.09, 0.62, 0.1], [k * 0.1, 0.5, 0.06], [k * 0.1, 0.4, -0.12], [k * 0.09, 0.52, -0.1], [k * 0.05, 0.34, -0.3], [k * 0.05, 0.38, -0.3]]),
        wing([[k * 0.06, 0.03, 0.14], [k * 0.06, 0.03, -0.14], [k * 0.42, 0.06, -0.13], [k * 0.42, 0.06, 0.15], [k * 0.88, 0.03, -0.1], [k * 0.84, 0.03, 0.02]]),
        true,
      ];
    }),
  ];
  const geometry = merge(parts.map(([stands]) => stands));
  const flying = merge(parts.map(([, flies]) => flies));
  geometry.setAttribute('aloft', flying.attributes.position);
  geometry.setAttribute('wing', new THREE.Float32BufferAttribute(parts.flatMap(([, flies, wing]) =>
    Array.from({ length: flies.attributes.position.count }, (_, i) => (wing ? Math.abs(flies.attributes.position.getX(i)) : 0))), 1));

  const EACH = 5;
  const HIGH = 9;
  const count = flocks.length * EACH + HIGH;
  /** 0 standing .. 1 flying, for each bird. */
  const lift = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1);
  geometry.setAttribute('lift', lift);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x4a3c30 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind;
    shader.vertexShader = `attribute vec3 aloft;\nattribute float wing;\nattribute float lift;\nuniform float wind;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `
      vec3 transformed = mix(position, aloft, lift);
      float stroke = sin(wind * 13.0 + float(gl_InstanceID) * 1.9);
      transformed.y += lift * (stroke * wing * 0.75 - stroke * 0.05);
      transformed.x *= 1.0 - lift * wing * 0.22 * abs(stroke);`);
  };
  const object = new THREE.InstancedMesh(geometry, material, count);
  object.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const spot = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const place = (i: number, x: number, y: number, z: number, way: number, lifted: number) => {
    object.setMatrixAt(i, matrix.compose(spot.set(x, y, z), turn.setFromAxisAngle(up, way), one));
    lift.setX(i, lifted);
  };
  const { smoothstep } = THREE.MathUtils;
  /** Seconds from shore to shore. */
  const CROSSING = 7;
  // `flown` counts seconds since they took off; `at` is the shore they left, or stand on.
  const states = flocks.map((flock) => ({ ...flock, at: 0, flown: Infinity }));
  let time = 0;
  return {
    object,
    /** Returns the shore from which a flock has just taken off, if any. */
    update(dt: number, x: number, z: number) {
      time += dt;
      let startled: { x: number; z: number } | null = null;
      states.forEach((flock, f) => {
        const near = Math.hypot(flock.x - x, flock.z - z);
        if (flock.flown === Infinity && near < 46) {
          flock.flown = 0;
          startled = flock.homes[flock.at];
        }
        flock.flown += dt;
        // Nobody is disturbed twice by the same cart.
        if (flock.flown > CROSSING + 2 && flock.flown < Infinity && near > 70) {
          flock.flown = Infinity;
          flock.at = 1 - flock.at;
        }
        const [from, to] = [flock.homes[flock.at], flock.homes[1 - flock.at]];
        const [dx, dz] = [to.x - from.x, to.z - from.z];
        const [far, way] = [Math.hypot(dx, dz), Math.atan2(dx, dz)];
        for (let k = 0; k < EACH; k++) {
          const own = k * 2.4;
          const t = flock.flown === Infinity ? 0 : Math.min(1, Math.max(0, flock.flown - k * 0.22) / (CROSSING + (k % 3) * 0.3));
          const go = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
          const [aside, ahead] = [Math.sin(own) * (1.4 + k * 0.7), Math.cos(own) * 1.8];
          const high = Math.sin(Math.PI * t) ** 0.7 * (7.5 + Math.sin(own * 3) * 1.6);
          const lifted = smoothstep(t, 0, 0.06) * (1 - smoothstep(t, 0.95, 1));
          place(f * EACH + k,
            from.x + dx * go + (aside * dz + ahead * dx) / far, WATER + high, from.z + dz * go + (ahead * dz - aside * dx) / far,
            lifted > 0 ? way : own * 1.7 + t * 3, lifted);
        }
      });
      // Others are on their way home, high over the river.
      const round = time * 0.045;
      for (let k = 0; k < HIGH; k++) {
        const [row, side] = [Math.ceil(k / 2), k % 2 ? 1 : -1];
        const a = round - row * 0.016;
        const reach = 150 + side * row * 2.1;
        place(flocks.length * EACH + k, middle.x + Math.sin(a) * reach, 34 + Math.sin(time * 0.6 + k) * 0.5, middle.z + Math.cos(a) * reach, a + Math.PI / 2, 1);
      }
      object.instanceMatrix.needsUpdate = lift.needsUpdate = true;
      return startled;
    },
  };
}
