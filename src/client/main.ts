import * as THREE from 'three';
import { Prediction } from '../net/prediction.ts';
import { createCart, TICK_RATE, TUNING, type CartInput, type CartState } from '../sim/cart.ts';
import { locate, track, wrapAngle } from '../sim/track.ts';
import { loadAssets } from './assets.ts';
import { createCartFactory } from './cartModel.ts';
import { connect, roomCode, type Connection } from './connection.ts';
import { createDust } from './dust.ts';
import { createHud, formatTime } from './hud.ts';
import { listenForInput, readInput } from './input.ts';
import { createMenu } from './menu.ts';
import { PAINTS } from './paint.ts';
import { createQuality } from './quality.ts';
import { createSound } from './sound.ts';
import { createWorld } from './world.ts';

const STEP = 1 / TICK_RATE;

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
// Watching the canvas itself also catches phones that settle late after turning.
new ResizeObserver(() => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  camera.aspect = canvas.clientWidth / canvas.clientHeight;
  camera.updateProjectionMatrix();
}).observe(canvas);

listenForInput();
const hud = createHud(track);
const menu = createMenu(hud.toast);
const assets = await loadAssets(menu.setLoading).catch((error) => {
  menu.setStatus('The game could not load. Check your connection and reload.', false);
  throw error;
});
const world = createWorld(track, assets);
const quality = createQuality(renderer, world.setShadows);
const sound = createSound(world.places);
menu.addSoundButton(sound);
const createCartModel = createCartFactory(assets);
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
        menu.setStatus('Connection lost. Driving alone; reload to rejoin.', false);
      },
    );
    menu.setStatus('In this room', true);
  } catch (error) {
    console.error('Could not join the race server', error);
    race = Prediction.solo(track);
    menu.setStatus('No race server. Driving alone; reload to retry.', false);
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
  const back = 9.4 + pace * 0.8;
  camera.position.set(view.x - Math.sin(cameraYaw) * back, 5.1 + jolt, view.z - Math.cos(cameraYaw) * back);
  camera.lookAt(view.x + Math.sin(cameraYaw) * 5, 1.2, view.z + Math.cos(cameraYaw) * 5);
  camera.rotateZ(-view.tilt * 0.06);
  camera.fov = 52 + pace * pace * 16;
  camera.updateProjectionMatrix();
}

/** Adds, removes and moves cart models to match the race. Returns what is shown of each cart. */
function drawCarts(current: Prediction, t: number, dt: number) {
  const views = new Map<string, CartState>();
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
    views.set(id, view);
    model.update(view, dt);
    dust.kick(view, dt);
  }
  dust.update(dt);
  return views;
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
    const views = drawCarts(race, pending / STEP, dt);
    updateCamera(view, dt);
    sound.update(views, race.selfId, cameraYaw, menu.isOpen(), dt);
    world.follow(view.x, view.z, cameraYaw, dt);
    const at = locate(track, self.cart.x, self.cart.z);
    const facing = Math.sin(self.cart.heading) * at.tx + Math.cos(self.cart.heading) * at.tz;
    hud.update(self.cart, facing < -0.3 && self.cart.speed > 1.5, race.riders, race.selfId);
    menu.showRiders(race.riders, race.selfId);
    if (self.cart.speed > 1) quality.frame(dt);
    const best = self.cart.bestLapTicks ? `Best lap ${formatTime(self.cart.bestLapTicks)}` : '';
    menu.setRecord([best, quality.summary()].filter(Boolean).join(' · '));
  } else {
    // Show the starting grid while connecting.
    updateCamera(empty, dt);
    world.follow(empty.x, empty.z, cameraYaw, dt);
  }
  renderer.render(world.scene, camera);
});
