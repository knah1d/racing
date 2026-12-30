import * as THREE from 'three';
import { Prediction } from '../net/prediction.ts';
import { createCart, NO_INPUT, TICK_RATE, TUNING, type CartInput, type CartState } from '../sim/cart.ts';
import { locate, track, wrapAngle } from '../sim/track.ts';
import { createCartModel } from './cartModel.ts';
import { connect, roomCode, type Connection } from './connection.ts';
import { createDust } from './dust.ts';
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

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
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
const dust = createDust();
world.scene.add(dust.object);

let race: Prediction | null = null;
let connection: Connection | null = null;
const models = new Map<string, ReturnType<typeof createCartModel>>();
/** What to look at while connecting. */
const empty = createCart(track);
let cameraYaw = empty.heading;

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
  // Look mostly where the oxen are going, but swing with the cart a little.
  const facing = view.cartHeading + wrapAngle(view.heading - view.cartHeading) * 0.6;
  cameraYaw += wrapAngle(facing - cameraYaw) * (1 - Math.exp(-4.5 * dt));
  const pace = Math.min(1, Math.abs(view.speed) / TUNING.gallopSpeed);
  const jolt = Math.sin(performance.now() * 0.021) * 0.05 * pace * (view.offRoad ? 2.5 : 1);
  const back = 9.6 + pace * 0.8;
  camera.position.set(view.x - Math.sin(cameraYaw) * back, 4.1 + jolt, view.z - Math.cos(cameraYaw) * back);
  camera.lookAt(view.x + Math.sin(cameraYaw) * 5, 1.1, view.z + Math.cos(cameraYaw) * 5);
  camera.rotateZ(-view.tilt * 0.06);
  camera.fov = 52 + pace * pace * 16;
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
    const view = current.view(rider, t);
    model.update(view, dt);
    dust.kick(view, dt);
  }
  dust.update(dt);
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
    updateHud(self.cart, inputs.at(-1) ?? NO_INPUT, facing < -0.3 && self.cart.speed > 1.5, race.riders, race.selfId);
    panel.showRiders(race.riders, race.selfId);
  } else {
    // Show the starting grid while connecting.
    world.follow(empty.x, empty.z);
    updateCamera(empty, dt);
  }
  renderer.render(world.scene, camera);
});
