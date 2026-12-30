import * as THREE from 'three';
import { locate, type Track } from '../sim/track.ts';

const HORIZON = 0xf3b887;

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
  offset: number;
  y: number;
}

/** A strip following the track between two edges, coloured per segment. */
function ribbon(track: Track, left: Edge, right: Edge, colorAt: (i: number) => number | null): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const n = track.samples.length;
  const point = (i: number, e: Edge) => {
    const s = track.samples[i % n];
    return [s.x - s.tz * e.offset, e.y, s.z + s.tx * e.offset];
  };
  for (let i = 0; i < n; i++) {
    const hex = colorAt(i);
    if (hex === null) continue;
    const [a, b, c, d] = [point(i, left), point(i, right), point(i + 1, right), point(i + 1, left)];
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    color.set(hex);
    for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

function addSky(scene: THREE.Scene): void {
  const texture = canvasTexture(4, 512, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#4f7fb8');
    sky.addColorStop(0.2, '#7197bf');
    sky.addColorStop(0.32, '#a3b4c0');
    sky.addColorStop(0.39, '#cdc3b3');
    sky.addColorStop(0.45, '#ebcba4');
    sky.addColorStop(0.5, '#f3b887');
    c.fillStyle = sky;
    c.fillRect(0, 0, 4, 512);
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1800, 32, 64),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  dome.name = 'sky';
  scene.add(dome);
  scene.fog = new THREE.Fog(HORIZON, 180, 1100);
}

function addRoad(scene: THREE.Scene, track: Track): void {
  const { halfWidth: w, wallDistance: wall, samples } = track;
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(1700, 48),
    new THREE.MeshStandardMaterial({ color: 0x6f8f48, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  scene.add(ground);

  const flat = (from: number, to: number, y: number, colorAt: (i: number) => number | null) =>
    scene.add(ribbon(track, { offset: from, y }, { offset: to, y }, colorAt));

  // Alternating bands of grass and asphalt give a sense of speed.
  flat(-wall, wall, 0, (i) => (Math.floor(i / 4) % 2 ? 0x86a653 : 0x7a9a4b));
  flat(-w, w, 0.03, (i) => (Math.floor(i / 6) % 2 ? 0x474753 : 0x43434f));
  flat(-0.1, 0.1, 0.05, (i) => (i % 4 < 2 ? 0xe9dfcb : null));
  for (const side of [-1, 1]) {
    const inner = side * (w - 0.45);
    const outer = side * (w - 0.25);
    flat(Math.min(inner, outer), Math.max(inner, outer), 0.05, () => 0xfff6e6);
    const curbIn = side * (w - 0.1);
    const curbOut = side * (w + 1);
    const isCorner = (i: number) => [-6, 0, 6].some((k) =>
      Math.abs(samples[(i + k + samples.length) % samples.length].curvature) > 1 / 95);
    flat(Math.min(curbIn, curbOut), Math.max(curbIn, curbOut), 0.06, (i) =>
      isCorner(i) ? (i % 2 ? 0xd8432f : 0xfff6e6) : null);

    // Set back from the physics limit so a leaning rider does not clip through.
    const face = side * (wall + 1.5);
    const barrier = ribbon(track, { offset: face, y: 0 }, { offset: face, y: 0.95 }, (i) =>
      Math.floor(i / 3) % 2 ? 0xf4ead6 : 0x3e6ea8);
    barrier.castShadow = true;
    scene.add(barrier);
  }
}

function addStart(scene: THREE.Scene, track: Track): void {
  const s = track.samples[0];
  const group = new THREE.Group();
  group.position.set(s.x, 0, s.z);
  group.rotation.y = Math.atan2(s.tx, s.tz);

  const checks = canvasTexture(256, 32, (c) => {
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 2; y++) {
        c.fillStyle = (x + y) % 2 ? '#1c1828' : '#fff6e6';
        c.fillRect(x * 16, y * 16, 16, 16);
      }
    }
  });
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(track.halfWidth * 2, 1.8),
    new THREE.MeshStandardMaterial({ map: checks, roughness: 0.9 }),
  );
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.07;
  line.receiveShadow = true;
  group.add(line);

  const banner = canvasTexture(1024, 96, (c) => {
    c.fillStyle = '#d8432f';
    c.fillRect(0, 0, 1024, 96);
    c.fillStyle = '#fff6e6';
    c.font = 'italic 700 74px "Arial Narrow", sans-serif';
    c.textAlign = 'center';
    c.fillText('START  /  FINISH', 512, 74);
  });
  const post = new THREE.MeshStandardMaterial({ color: 0x2a2d3e });
  const sign = new THREE.MeshStandardMaterial({ map: banner });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(19, 1.7, 0.6), [post, post, post, post, sign, sign]);
  beam.position.y = 6.6;
  group.add(beam);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.4, 0.6), post);
    leg.position.set(side * 9.4, 3.7, 0);
    group.add(leg);
  }

  // Grandstand with a crowd beside the straight.
  const random = seeded(7);
  const stepMaterial = new THREE.MeshStandardMaterial({ color: 0xcfc4b2, roughness: 1 });
  const crowd = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.26, 0.5, 2, 6),
    new THREE.MeshStandardMaterial({ roughness: 1 }),
    6 * 60,
  );
  const shirts = [0xd8432f, 0x3e6ea8, 0xffc83d, 0xfff6e6, 0x2a2d3e, 0x5f9e8f];
  const matrix = new THREE.Matrix4();
  let person = 0;
  for (let row = 0; row < 6; row++) {
    const x = track.wallDistance + 5 + row * 1.6;
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1 + row * 0.8, 62), stepMaterial);
    step.position.set(x, (1 + row * 0.8) / 2, 25);
    group.add(step);
    for (let seat = 0; seat < 60; seat++) {
      if (random() < 0.22) continue;
      matrix.setPosition(x, 1.5 + row * 0.8 + random() * 0.12, 25 - 30 + seat + random() * 0.4);
      crowd.setMatrixAt(person, matrix);
      crowd.setColorAt(person++, new THREE.Color(shirts[Math.floor(random() * shirts.length)]));
    }
  }
  crowd.count = person;
  group.add(crowd);
  group.traverse((o) => {
    if (o instanceof THREE.Mesh && o !== line) o.castShadow = true;
  });
  scene.add(group);
}

/** Chevron boards on the outside of tight corners, pointing into the turn. */
function addCornerBoards(scene: THREE.Scene, track: Track): void {
  const chevron = canvasTexture(256, 128, (c) => {
    c.fillStyle = '#ffc83d';
    c.fillRect(0, 0, 256, 128);
    c.strokeStyle = '#1c1828';
    c.lineWidth = 26;
    for (const x of [50, 145]) {
      c.beginPath();
      c.moveTo(x, 14);
      c.lineTo(x + 50, 64);
      c.lineTo(x, 114);
      c.stroke();
    }
  });
  const pointsRight = new THREE.MeshStandardMaterial({ map: chevron });
  const flipped = chevron.clone();
  flipped.wrapS = THREE.RepeatWrapping;
  flipped.repeat.x = -1;
  const pointsLeft = new THREE.MeshStandardMaterial({ map: flipped });
  const board = new THREE.PlaneGeometry(3.6, 1.8);
  track.samples.forEach((s, i) => {
    if (i % 5 || Math.abs(s.curvature) < 1 / 60) return;
    const outside = Math.sign(s.curvature) * (track.wallDistance + 2.1);
    const mesh = new THREE.Mesh(board, s.curvature > 0 ? pointsLeft : pointsRight);
    mesh.position.set(s.x - s.tz * outside, 1.9, s.z + s.tx * outside);
    // Face the riders coming towards it.
    mesh.lookAt(mesh.position.x - s.tx * 10 + s.tz * outside * 0.5, 1.9, mesh.position.z - s.tz * 10 - s.tx * outside * 0.5);
    scene.add(mesh);
  });
}

function addScenery(scene: THREE.Scene, track: Track): void {
  const random = seeded(42);
  const spots: { x: number; z: number; size: number }[] = [];
  const xs = track.samples.map((s) => s.x);
  const zs = track.samples.map((s) => s.z);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const start = track.samples[0];
  while (spots.length < 420) {
    const x = minX - 110 + random() * (maxX - minX + 220);
    const z = minZ - 110 + random() * (maxZ - minZ + 220);
    const size = 0.8 + random() * 0.9;
    const byGrandstand = Math.hypot(x - start.x, z - start.z - 25) < 48;
    if (byGrandstand || locate(track, x, z).distance < track.wallDistance + 6) continue;
    spots.push({ x, z, size });
  }

  const matrix = new THREE.Matrix4();
  const parts: [THREE.BufferGeometry, number, number][] = [
    [new THREE.CylinderGeometry(0.25, 0.35, 2.4, 6), 1.2, 0x6b4a35],
    [new THREE.ConeGeometry(2.3, 4.4, 7), 4, 0x3f6b45],
    [new THREE.ConeGeometry(1.6, 3.6, 7), 6.3, 0x4f7f4b],
  ];
  for (const [geometry, y, color] of parts) {
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }),
      spots.length,
    );
    spots.forEach((s, i) => {
      matrix.makeScale(s.size, s.size, s.size).setPosition(s.x, y * s.size, s.z);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.castShadow = true;
    scene.add(mesh);
  }

  const hills = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 2),
    new THREE.MeshStandardMaterial({ color: 0x7d8f5c, roughness: 1, flatShading: true }),
    26,
  );
  const [midX, midZ] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  for (let i = 0; i < hills.count; i++) {
    const angle = (i / hills.count) * Math.PI * 2;
    const far = 640 + random() * 200;
    const width = 130 + random() * 90;
    matrix.makeScale(width, 45 + random() * 85, width);
    matrix.setPosition(midX + Math.cos(angle) * far, -8, midZ + Math.sin(angle) * far);
    hills.setMatrixAt(i, matrix);
  }
  scene.add(hills);
}

export function createWorld(track: Track) {
  const scene = new THREE.Scene();
  addSky(scene);
  addRoad(scene, track);
  addStart(scene, track);
  addCornerBoards(scene, track);
  addScenery(scene, track);

  scene.add(new THREE.HemisphereLight(0xcfe0f5, 0x8a7a4a, 1.5));
  const sun = new THREE.DirectionalLight(0xffdcae, 3);
  const sunOffset = new THREE.Vector3(70, 75, -45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 260 });
  sun.shadow.normalBias = 0.05;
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
