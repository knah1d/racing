import * as THREE from 'three';
import { locate, type Track } from '../sim/track.ts';
import { ball, bar, merge, model, paintedMaterial, shape } from './shapes.ts';

const HAZE = 0xe9d3ae;
/** The fence stands back from the physics limit, so wheels do not clip through. */
const FENCE_GAP = 1.3;

/** Small seeded generator, so every player sees the same scenery. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function canvasTexture(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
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
function ribbon(track: Track, left: Edge, right: Edge, colorAt: (i: number) => THREE.Color | null): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const n = track.samples.length;
  const point = (i: number, { offset, y }: Edge) => {
    const s = track.samples[i % n];
    const d = typeof offset === 'number' ? offset : offset(i % n);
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

function addSky(scene: THREE.Scene): void {
  const texture = canvasTexture(4, 512, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#7fa9c9');
    sky.addColorStop(0.2, '#9dbccd');
    sky.addColorStop(0.34, '#c6cfc6');
    sky.addColorStop(0.44, '#e2d3b3');
    sky.addColorStop(0.5, '#e9d3ae');
    c.fillStyle = sky;
    c.fillRect(0, 0, 4, 512);
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 64),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  dome.name = 'sky';
  scene.add(dome);
  // Winter mist over flat land.
  scene.fog = new THREE.Fog(HAZE, 60, 430);
}

function addRoad(scene: THREE.Scene, track: Track): void {
  const { halfWidth: w, wallDistance: wall, samples } = track;
  const n = samples.length;
  const random = seeded(11);
  /** A colour that varies a little from one stretch to the next. */
  const earth = (hex: number, variation: number) => {
    const tones = Array.from({ length: n }, () => new THREE.Color(hex).multiplyScalar(1 + (random() - 0.5) * variation));
    return (i: number) => tones[i];
  };
  /** An uneven edge that joins up after a full lap. */
  const ragged = (offset: number, amount: number) => (i: number) => {
    const a = (i / n) * Math.PI * 2;
    return offset + (Math.sin(a * 61) + Math.sin(a * 97 + 2) + Math.sin(a * 151 + offset)) * amount;
  };
  const flat = (from: Edge['offset'], to: Edge['offset'], y: number, colorAt: (i: number) => THREE.Color | null) =>
    scene.add(ribbon(track, { offset: from, y }, { offset: to, y }, colorAt));

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(880, 48),
    new THREE.MeshStandardMaterial({ color: 0xa79f5c, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  scene.add(ground);

  flat(-wall - FENCE_GAP, wall + FENCE_GAP, 0, earth(0x8d9a4c, 0.14));
  flat(ragged(-w - 0.3, 0.16), ragged(w + 0.3, 0.16), 0.02, earth(0xb59a62, 0.12));
  flat(ragged(-w + 0.3, 0.12), ragged(w - 0.3, 0.12), 0.035, earth(0xc29a68, 0.08));
  // Ruts worn by years of cart wheels.
  for (const x of [-3.1, -1.2, 0.7, 2.6]) flat(ragged(x - 0.2, 0.05), ragged(x + 0.2, 0.05), 0.05, earth(0xa67d50, 0.1));

  for (const side of [-1, 1]) {
    const at = side * (wall + FENCE_GAP);
    for (const y of [0.45, 0.85]) {
      const rail = ribbon(track, { offset: at, y }, { offset: at, y: y + 0.08 }, earth(0xb98a42, 0.2));
      rail.castShadow = true;
      scene.add(rail);
    }
  }
  const every = 2;
  const post = new THREE.InstancedMesh(bar([0, 0, 0], [0, 1.1, 0], 0.05, 0x9a7236), paintedMaterial, Math.floor(n / every) * 2);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < post.count; i++) {
    const s = samples[Math.floor(i / 2) * every];
    const d = (i % 2 ? 1 : -1) * (wall + FENCE_GAP);
    post.setMatrixAt(i, matrix.makeTranslation(s.x - s.tz * d, 0, s.z + s.tx * d));
  }
  post.castShadow = true;
  scene.add(post);
}

function addStart(scene: THREE.Scene, track: Track): void {
  const s = track.samples[0];
  const group = new THREE.Group();
  group.position.set(s.x, 0, s.z);
  group.rotation.y = Math.atan2(s.tx, s.tz);

  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(track.halfWidth * 2, 0.5),
    new THREE.MeshStandardMaterial({ color: 0xf6efe0, roughness: 1 }),
  );
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.07;
  line.receiveShadow = true;
  group.add(line);

  // A bamboo gate with a cloth banner.
  const side = track.halfWidth + 0.9;
  group.add(model([-1, 1].flatMap((k) => [
    bar([k * side, 0, 0], [k * side, 6, 0], 0.09, 0xb98a42, 0.07),
    bar([k * (side + 0.5), 0, 0], [k * side, 3, 0], 0.06, 0x9a7236),
    bar([k * side, 5.9, 0], [0, 5.9, 0], 0.07, 0xb98a42),
    bar([k * side, 4.5, 0], [0, 4.5, 0], 0.05, 0x9a7236),
  ])));
  const banner = canvasTexture(1024, 128, (c) => {
    c.fillStyle = '#c8322b';
    c.fillRect(0, 0, 1024, 128);
    c.fillStyle = '#ffd45c';
    c.fillRect(0, 0, 1024, 9);
    c.fillRect(0, 119, 1024, 9);
    c.fillStyle = '#fff4dc';
    c.font = '700 74px "Noto Sans Bengali", "Nirmala UI", "Bangla Sangam MN", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('গরুর গাড়ি দৌড়', 512, 68);
  });
  for (const turn of [0, Math.PI]) {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.2), new THREE.MeshStandardMaterial({ map: banner, roughness: 1 }));
    cloth.position.set(0, 5.2, turn ? -0.09 : 0.09);
    cloth.rotation.y = turn;
    cloth.castShadow = true;
    group.add(cloth);
  }
  scene.add(group);
}

/** A patchwork of small plots: stubble, mustard in flower, and young green rice. */
function addFields(scene: THREE.Scene, track: Track, clear: number): void {
  const random = seeded(5);
  const kinds = [
    { color: 0xc7ab63, height: 0.1, share: 0.45 },
    { color: 0xf0c81e, height: 0.75, share: 0.3 },
    { color: 0x7fa845, height: 0.3, share: 0.25 },
  ];
  const plots: { x: number; z: number; w: number; d: number; kind: number }[] = [];
  const [cellW, cellD] = [19, 13];
  const mid = middle(track);
  for (let i = -16; i <= 16; i++) {
    for (let k = -24; k <= 24; k++) {
      const x = mid.x + i * cellW;
      const z = mid.z + k * cellD + (i % 2) * 5;
      const pick = random();
      const kind = pick < kinds[0].share ? 0 : pick < kinds[0].share + kinds[1].share ? 1 : 2;
      const near = locate(track, x, z).distance;
      if (near < clear + Math.hypot(cellW, cellD) / 2) continue;
      plots.push({ x, z, w: cellW - 1.2, d: cellD - 1.2, kind });
    }
  }
  const matrix = new THREE.Matrix4();
  const tone = new THREE.Color();
  kinds.forEach(({ color, height }, kind) => {
    const own = plots.filter((p) => p.kind === kind);
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 1 }),
      own.length,
    );
    own.forEach((p, i) => {
      matrix.makeScale(p.w, height, p.d).setPosition(p.x, height / 2 - 0.05, p.z);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tone.set(color).multiplyScalar(0.92 + random() * 0.16));
    });
    mesh.receiveShadow = true;
    scene.add(mesh);
  });
}

function middle(track: Track): { x: number; z: number } {
  const xs = track.samples.map((s) => s.x);
  const zs = track.samples.map((s) => s.z);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
}

function palm(): THREE.BufferGeometry {
  const parts = [
    bar([0, 0, 0], [0.25, 3.6, 0], 0.2, 0x7d6248, 0.16),
    bar([0.25, 3.6, 0], [0.7, 7, 0.1], 0.16, 0x7d6248, 0.12),
  ];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    const rise = i % 2 ? 0.35 : 0.05;
    // Each frond is two flat leaves: out from the crown, then drooping.
    const leaf = (length: number, width: number, angle: number, out: number, up: number) => {
      const g = new THREE.ConeGeometry(width, length, 4);
      g.scale(1, 1, 0.12);
      g.rotateX(Math.PI / 2);
      return shape(g, i % 2 ? 0x5f8f3a : 0x4c7a33)
        .applyMatrix4(new THREE.Matrix4().makeRotationX(angle))
        .translate(0, up, out)
        .applyMatrix4(new THREE.Matrix4().makeRotationY(a))
        .translate(0.7, 7, 0.1);
    };
    parts.push(leaf(2.2, 0.32, -rise, 1, 0.1 + rise), leaf(1.9, 0.34, 0.75 - rise, 2.5, -0.25 + rise * 1.6));
  }
  return merge(parts);
}

function mango(): THREE.BufferGeometry {
  const leaves = (x: number, y: number, z: number, r: number, color: number) =>
    shape(new THREE.IcosahedronGeometry(r, 1), color, { at: [x, y, z], scale: [1, 0.8, 1] });
  return merge([
    bar([0, 0, 0], [0.1, 2.6, 0], 0.28, 0x5f4632, 0.2),
    leaves(0, 4.6, 0, 2.3, 0x47702f),
    leaves(1.4, 3.9, 0.6, 1.5, 0x3d6329),
    leaves(-1.3, 4.1, -0.5, 1.6, 0x527c35),
    leaves(0.1, 3.8, -1.4, 1.4, 0x426a2c),
  ]);
}

function addTrees(scene: THREE.Scene, track: Track, clear: number): void {
  const random = seeded(42);
  const mid = middle(track);
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const plant = (geometry: THREE.BufferGeometry, count: number, gap: number) => {
    const mesh = new THREE.InstancedMesh(geometry, paintedMaterial, count);
    for (let i = 0; i < count;) {
      const x = mid.x + (random() - 0.5) * 330;
      const z = mid.z + (random() - 0.5) * 400;
      if (locate(track, x, z).distance < clear + gap) continue;
      const size = 0.75 + random() * 0.55;
      turn.setFromAxisAngle(up, random() * Math.PI * 2);
      matrix.compose(new THREE.Vector3(x, 0, z), turn, new THREE.Vector3(size, size, size));
      mesh.setMatrixAt(i++, matrix);
    }
    mesh.castShadow = true;
    // Instances are spread over the whole map, so culling them as one is useless.
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  plant(palm(), 70, 2.5);
  plant(mango(), 80, 4);

  // The next villages, as hazy tree lines on the horizon.
  const far = new THREE.InstancedMesh(ball([0, 0, 0], [1, 1, 1], 0x6b8250), paintedMaterial, 260);
  for (let i = 0; i < far.count; i++) {
    const a = (i / far.count) * Math.PI * 2;
    const distance = 270 + random() * 60;
    matrix.makeScale(5 + random() * 6, 4 + random() * 4.5, 5 + random() * 6);
    matrix.setPosition(mid.x + Math.cos(a) * distance, 0, mid.z + Math.sin(a) * distance);
    far.setMatrixAt(i, matrix);
  }
  far.frustumCulled = false;
  scene.add(far);
}

export function createWorld(track: Track) {
  const scene = new THREE.Scene();
  const clear = track.wallDistance + FENCE_GAP;
  addSky(scene);
  addRoad(scene, track);
  addStart(scene, track);
  addFields(scene, track, clear);
  addTrees(scene, track, clear);

  scene.add(new THREE.HemisphereLight(0xdfe8ee, 0x9a8450, 1.7));
  const sun = new THREE.DirectionalLight(0xffdfb0, 2.7);
  const sunOffset = new THREE.Vector3(38, 42, -26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 140 });
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const sky = scene.getObjectByName('sky')!;

  return {
    scene,
    /** Keeps the shadow area and sky dome centred on the player. */
    follow(x: number, z: number) {
      sun.target.position.set(x, 0, z);
      sun.position.copy(sun.target.position).add(sunOffset);
      sky.position.set(x, 0, z);
    },
  };
}
