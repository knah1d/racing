import * as THREE from 'three';
import { Prediction } from '../net/prediction.ts';
import { NO_INPUT, TICK_RATE, TUNING, type CartInput, type CartState } from '../sim/cart.ts';
import { locate, track, wrapAngle } from '../sim/track.ts';
import { createCartModel } from './cartModel.ts';
import { connect, roomCode, type Connection } from './connection.ts';
import { createHud, createRoomPanel } from './hud.ts';
import { listenForKeys, readInput } from './input.ts';
import { PAINTS } from './paint.ts';
import { createWorld } from './world.ts';

const STEP = 1 / TICK_RATE;

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2500);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const world = createWorld(track);
const updateHud = createHud(track);
const panel = createRoomPanel();
listenForKeys();

let race: Prediction | null = null;
let connection: Connection | null = null;
const models = new Map<string, ReturnType<typeof createCartModel>>();
const start = track.samples[track.samples.length - 4];
let cameraYaw = Math.atan2(start.tx, start.tz);

async function join() {
  try {
    connection = await connect(
      roomCode(),
      (snapshot, selfId) => {
        if (race?.selfId !== selfId) race = new Prediction(track, selfId);
        race.receive(snapshot);
      },
      () => {
        connection = null;
        for (const id of race?.riders.keys() ?? []) if (id !== race!.selfId) race!.riders.delete(id);
        panel.setStatus('Connection lost. Riding solo; reload to rejoin.', false);
      },
    );
    panel.setStatus('In this room', true);
  } catch (error) {
    console.error('Could not join the race server', error);
    race = Prediction.solo(track);
    panel.setStatus('Race server unavailable. Riding solo; reload to retry.', false);
  }
}
void join();
// Opening another invite link in this tab only changes the hash.
addEventListener('hashchange', () => location.reload());

function updateCamera(view: CartState, dt: number) {
  cameraYaw += wrapAngle(view.heading - cameraYaw) * (1 - Math.exp(-7 * dt));
  const pace = Math.min(1, Math.abs(view.speed) / TUNING.topSpeed);
  const back = 4.4 + pace * 1.1;
  const shake = view.offRoad ? Math.sin(performance.now() * 0.06) * 0.04 * Math.min(1, Math.abs(view.speed) / 10) : 0;
  camera.position.set(view.x - Math.sin(cameraYaw) * back, 2.15 + shake, view.z - Math.cos(cameraYaw) * back);
  camera.lookAt(view.x + Math.sin(cameraYaw) * 6, 1.15, view.z + Math.cos(cameraYaw) * 6);
  camera.rotateZ(-view.lean * pace * 0.22);
  camera.fov = 58 + pace * pace * 24;
  camera.updateProjectionMatrix();
}

/** Adds, removes and moves cart models to match the race. */
function drawCarts(current: Prediction, t: number, dt: number) {
  for (const [id, model] of models) {
    if (current.riders.has(id)) continue;
    world.scene.remove(model.object);
    model.dispose();
    models.delete(id);
  }
  for (const [id, rider] of current.riders) {
    let model = models.get(id);
    if (!model) {
      model = createCartModel(PAINTS[rider.slot % PAINTS.length]);
      models.set(id, model);
      world.scene.add(model.object);
    }
    model.update(current.view(rider, t), dt);
  }
}

let lastFrame = performance.now();
let pending = 0;
renderer.setAnimationLoop((now: number) => {
  // Cap the catch-up so returning to a background tab does not fast-forward.
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (race?.self) {
    pending += dt;
    const inputs: CartInput[] = [];
    while (pending >= STEP) {
      const input = readInput();
      race.tick(input);
      inputs.push(input);
      pending -= STEP;
    }
    if (inputs.length) connection?.send(inputs);
    race.smooth(dt);

    const { self } = race;
    const view = race.view(self, pending / STEP);
    drawCarts(race, pending / STEP, dt);
    world.follow(view.x, view.z);
    updateCamera(view, dt);
    const at = locate(track, self.cart.x, self.cart.z);
    const facing = Math.sin(self.cart.heading) * at.tx + Math.cos(self.cart.heading) * at.tz;
    updateHud(self.cart, inputs.at(-1) ?? NO_INPUT, facing < -0.3 && self.cart.speed > 3, race.riders, race.selfId);
    panel.showRiders(race.riders, race.selfId);
  } else {
    // Show the starting grid while connecting.
    world.follow(start.x, start.z);
    updateCamera({ x: start.x, z: start.z, heading: cameraYaw, speed: 0, lean: 0, offRoad: false } as CartState, dt);
  }
  renderer.render(world.scene, camera);
});
