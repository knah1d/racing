// What tells the three rivals apart when one of them is seen close up. They are the same man, but কালু hides behind dark glasses,
// the landlord has a moustache to twirl, and uncle Rahim has gone white and cannot see well. Hair grows in thin layers out of the skin, and moves with it.
import * as THREE from 'three';
import { hold } from './finery.ts';
import { createHinge } from './puppet.ts';
import { bar, bone, model, shape, type Vec } from './shapes.ts';
import { canvasTexture } from './world.ts';

/** How many layers of hair lie over each other. */
const LAYERS = 6;
const { smoothstep: over } = THREE.MathUtils;
/** 1 between two heights and 0 outside, with a soft edge. */
const band = (n: number, from: number, to: number, soft: number) => over(n, from - soft, from + soft) * (1 - over(n, to - soft, to + soft));

/** Where hair grows, 0..1, by how far from the middle of the face, how high and how far ahead a place is, in metres from the feet. */
type Growth = (aside: number, y: number, z: number) => number;
const moustache: Growth = (a, y, z) => band(y + Math.max(0, a - 0.012) * 0.42, 1.6405, 1.6515, 0.0022) * (1 - over(a, 0.034, 0.042)) * over(z, 0.085, 0.1);
const beard: Growth = (a, y, z) => {
  const top = a < 0.026 ? 1.619 : Math.min(1.69, 1.619 + (a - 0.026) * 1.5);
  return band(y, 1.572, top, 0.005) * over(z, 0.006, 0.026) * (1 - over(a, 0.069, 0.077)) * (1 - 0.45 * over(a, 0.03, 0.065));
};
/** What his gamcha leaves of the hair on his head: behind the ears, above them, and a little in front. */
const temples: Growth = (_, y, z) => (1 - over(y, 1.735, 1.75)) * Math.max(over(-z, 0.018, 0.028) * over(y, 1.622, 1.632), over(y, 1.703, 1.711) * (1 - over(z, 0.044, 0.056)), band(z, 0.012, 0.03, 0.004) * over(y, 1.668, 1.676));

interface Hair {
  grows: Growth;
  color: number;
  /** How far it stands off, and how far it hangs down, in metres. */
  off: number;
  down: number;
}

/** Lays hair over the skin of a man who stands as he was made. */
function grow(man: THREE.Object3D, skin: THREE.SkinnedMesh, hairs: readonly Hair[]): THREE.BufferGeometry {
  const { position, normal, skinIndex, skinWeight } = skin.geometry.attributes;
  const index = skin.geometry.index!;
  // His joints also undo what was done to the numbers to make the file small, so they have to say where his skin is.
  const { bones, boneInverses } = skin.skeleton;
  const there = new THREE.Matrix4().copy(man.matrixWorld).invert().multiply(bones[0].matrixWorld).multiply(boneInverses[0]).multiply(skin.bindMatrix);
  const back = there.clone().invert();
  const turned = new THREE.Matrix3().getNormalMatrix(there);
  const [at, out, color] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  const order: number[] = [];
  const made = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], skinIndex: [] as number[], skinWeight: [] as number[] };
  for (const { grows, color: shade, off, down } of hairs) {
    const thick = Array.from({ length: position.count }, (_, i) => {
      at.fromBufferAttribute(position, i).applyMatrix4(there);
      return grows(Math.abs(at.x), at.y, at.z);
    });
    color.set(shade);
    for (let layer = 1; layer <= LAYERS; layer++) {
      const far = layer / LAYERS;
      const laid = new Map<number, number>();
      for (let corner = 0; corner < index.count; corner += 3) {
        const three = [0, 1, 2].map((k) => index.getX(corner + k));
        if (three.every((i) => thick[i] < 0.02)) continue;
        for (const i of three) {
          if (!laid.has(i)) {
            laid.set(i, made.uv.length / 2);
            at.fromBufferAttribute(position, i).applyMatrix4(there);
            made.uv.push(Math.atan2(at.x, at.z) * 2.2, at.y * 9);
            out.fromBufferAttribute(normal, i).applyMatrix3(turned).normalize();
            at.addScaledVector(out, 0.0008 + off * thick[i] * far);
            at.y -= down * thick[i] * far * far;
            made.position.push(...at.applyMatrix4(back).toArray());
            made.normal.push(...out.fromBufferAttribute(normal, i).toArray());
            // Darker near the skin, thinner at the tips.
            const light = 0.55 + 0.45 * far;
            made.color.push(color.r * light, color.g * light, color.b * light, thick[i] * (1 - 0.72 * far * far));
            for (let k = 0; k < 4; k++) {
              made.skinIndex.push(skinIndex.getComponent(i, k));
              made.skinWeight.push(skinWeight.getComponent(i, k));
            }
          }
          order.push(laid.get(i)!);
        }
      }
    }
  }
  const hair = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 4], ['skinWeight', 4]] as const) hair.setAttribute(name, new THREE.Float32BufferAttribute(made[name], size));
  hair.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(made.skinIndex, 4));
  hair.setIndex(order);
  return hair;
}

/** Prepares the faces once. The returned function gives a driver the face of one of the rivals, by his number. */
export function createFaces(man: THREE.Object3D, skin: THREE.SkinnedMesh) {
  man.updateWorldMatrix(true, true);
  const [eye, other] = ['LeftSight', 'RightSight'].map((name) => createHinge(man, name).at);
  const strands = canvasTexture(128, 128, (pen) => {
    for (let i = 0; i < 620; i++) {
      const [x, y, long] = [Math.random() * 128, Math.random() * 128, 14 + Math.random() * 26];
      const tone = 190 + Math.random() * 65;
      pen.strokeStyle = `rgb(${tone} ${tone} ${tone} / ${0.35 + Math.random() * 0.6})`;
      pen.lineWidth = 0.7 + Math.random() * 0.9;
      // Once more where it runs out of the picture, so that the edges fit.
      for (const [dx, dy] of [[0, 0], [0, -128], [x > 110 ? -128 : 128, 0]]) {
        pen.beginPath();
        pen.moveTo(x + dx, y + dy);
        pen.lineTo(x + dx + Math.random() * 5 - 2.5, y + dy + long);
        pen.stroke();
      }
    }
  });
  strands.wrapS = strands.wrapT = THREE.RepeatWrapping;
  const fur = new THREE.MeshStandardMaterial({ map: strands, vertexColors: true, transparent: true, depthWrite: false, roughness: 1 });
  const brows: Growth = (a, y, z) => band(y - Math.max(0, 0.03 - a) * -0.05, eye.y + 0.0155, eye.y + 0.0245, 0.0022) * band(a, 0.014, 0.05, 0.004) * over(z, 0.06, 0.08);

  const eyes = [eye, other];
  /** From the edge of the glasses back over the ears. */
  const arms = (color: number, high: number) => [-1, 1].map((side) => bar([side * 0.058, eye.y + high, eye.z + 0.014], [side * 0.081, eye.y + high + 0.004, eye.z - 0.085], 0.0017, color));
  const dark = model([
    ...eyes.flatMap(({ x, y, z }) => [
      shape(new THREE.SphereGeometry(1, 18, 12), 0x0c0d12, { scale: [0.027, 0.0205, 0.006], turn: [0, Math.sign(x) * 0.2, 0], at: [x * 1.04, y - 0.002, z + 0.0235] }),
      // The sky in them.
      shape(new THREE.PlaneGeometry(0.006, 0.02), 0x8fa6c4, { turn: [0, 0, -0.6], at: [x * 1.04 - 0.005, y + 0.003, z + 0.0302] }),
    ]),
    bar([-0.012, eye.y + 0.005, eye.z + 0.027], [0.012, eye.y + 0.005, eye.z + 0.027], 0.0022, 0x0c0d12), ...arms(0x0c0d12, 0.005),
  ]);
  const round = model([
    ...eyes.map(({ x, y, z }) => shape(new THREE.TorusGeometry(0.0205, 0.0013, 5, 22), 0x6b5a33, { turn: [0, Math.sign(x) * 0.14, 0], at: [x * 1.02, y - 0.006, z + 0.0265] })),
    bar([-0.0115, eye.y - 0.002, eye.z + 0.029], [0.0115, eye.y - 0.002, eye.z + 0.029], 0.0014, 0x6b5a33), ...arms(0x6b5a33, -0.003),
  ]);
  const curl: Vec[] = [[0.031, 1.6385, 0.1185], [0.043, 1.6345, 0.113], [0.053, 1.637, 0.106], [0.0585, 1.6445, 0.102], [0.0575, 1.6525, 0.101]];
  const tips = model([-1, 1].flatMap((side) => curl.slice(1).map((to, i) => {
    const [from, end] = [curl[i], to].map(([x, y, z]): Vec => [x * side, y, z]);
    return bar(from, end, 0.0052 - i * 0.0011, 0x17110f, 0.0052 - (i + 1) * 0.0011);
  })));
  const head = bone(man, 'Head');
  const worn = [dark, tips, round].map((thing) => {
    thing.geometry.applyMatrix4(man.matrixWorld);
    return hold(thing, head);
  });
  const grown = [
    null,
    grow(man, skin, [{ grows: moustache, color: 0x1d1512, off: 0.0085, down: 0.003 }]),
    grow(man, skin, [{ grows: beard, color: 0xf3efe6, off: 0.013, down: 0.02 }, { grows: moustache, color: 0xf3efe6, off: 0.0065, down: 0.006 }, { grows: brows, color: 0xf3efe6, off: 0.004, down: 0 }, { grows: temples, color: 0xe4dfd4, off: 0.004, down: 0.004 }]),
  ];

  return (object: THREE.Object3D, body: THREE.SkinnedMesh, face: number) => {
    bone(object, 'Head').add(worn[face].clone());
    const hair = grown[face];
    if (!hair) return;
    const mesh = new THREE.SkinnedMesh(hair, fur);
    mesh.position.copy(body.position);
    mesh.quaternion.copy(body.quaternion);
    mesh.scale.copy(body.scale);
    body.parent!.add(mesh);
    mesh.bind(body.skeleton, body.bindMatrix);
  };
}
