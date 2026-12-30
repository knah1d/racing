import * as THREE from 'three';
import { ComputerRace, nextLevel } from '../net/computerRace.ts';
import { Prediction } from '../net/prediction.ts';
import { TICK_RATE, TUNING, type CartInput, type CartState } from '../sim/cart.ts';
import { locate, track, wrapAngle } from '../sim/track.ts';
import { loadAssets } from './assets.ts';
import { createCartFactory } from './cartModel.ts';
import { connect, forgetRoom, invited, roomCode, type Connection } from './connection.ts';
import { createDust } from './dust.ts';
import { bangla, createHud, formatTime } from './hud.ts';
import { listenForInput, readInput } from './input.ts';
import { createMenu } from './menu.ts';
import { PAINTS } from './paint.ts';
import { createQuality } from './quality.ts';
import { createResults } from './results.ts';
import { createSound } from './sound.ts';
import { createWorld } from './world.ts';

const STEP = 1 / TICK_RATE;
/** Time to enjoy the finish before the results cover it, in ticks. */
const AFTER_FINISH = 1.4 * TICK_RATE;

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
const menu = createMenu(hud.toast, { computer: raceComputer, friends: () => void join() });
const results = createResults({ again: raceComputer, menu: menu.open });
const assets = await loadAssets(menu.setLoading).catch((error) => {
  menu.setStatus('গেমটা আসেনি। ইন্টারনেট দেখে আবার খোলো।', false);
  throw error;
});
const world = createWorld(track, assets);
const quality = createQuality(renderer, world.setShadows);
const sound = createSound(world.places);
menu.addSoundButton(sound);
const createCartModel = createCartFactory(assets);
const dust = createDust();
world.scene.add(dust.object);

const models = new Map<string, ReturnType<typeof createCartModel>>();
/** How good the computer's drivers are. Kept between visits. */
let level = nextLevel(Number(localStorage.getItem('level')) || 1, 2, 4);
// The rivals already stand on the line behind the menu.
let race: Prediction = new ComputerRace(track, level);
let connection: Connection | null = null;
/** Counts visits to rooms, so an answer that comes after leaving is ignored. */
let visit = 0;
let called = 0;
let cameraYaw = race.self!.cart.heading;

function show(next: Prediction) {
  race = next;
  cameraYaw = race.self!.cart.heading;
  results.hide();
}

function raceComputer() {
  visit++;
  connection?.leave();
  connection = null;
  forgetRoom();
  show(new ComputerRace(track, level));
  menu.setStatus(`কম্পিউটারের সাথে · লেভেল ${bangla(level)}`, false);
}

async function join() {
  const mine = ++visit;
  show(Prediction.solo(track));
  menu.setStatus('ঘরে ঢুকছে…', false);
  try {
    const joined = await connect(
      roomCode(),
      (snapshot, selfId) => {
        if (mine !== visit) return;
        if (race.selfId !== selfId) race = new Prediction(track, selfId);
        race.receive(snapshot);
      },
      () => {
        if (mine !== visit) return;
        connection = null;
        for (const id of race.riders.keys()) if (id !== race.selfId) race.riders.delete(id);
        menu.setStatus('লাইন কেটে গেছে। একা চালাচ্ছো; আবার খুললে ফিরবে।', false);
      },
    );
    if (mine !== visit) return joined.leave();
    connection = joined;
    menu.setStatus('এই ঘরে আছে', true);
  } catch (error) {
    if (mine !== visit) return;
    console.error('Could not join the race server', error);
    menu.setStatus('সার্ভার পাওয়া যাচ্ছে না। একা চালাচ্ছো; আবার খুলে দেখো।', false);
  }
}

/** Calls the start, and brings up the results once the player is home. */
function followRace({ heat, selfId, names, riders }: ComputerRace) {
  if (heat.count !== called) {
    called = heat.count;
    if (called <= 3) sound.beat(called === 0);
  }
  const finish = heat.finished.get(selfId);
  if (finish === undefined || heat.clock < finish + AFTER_FINISH) return;
  if (!results.isOpen()) {
    const next = nextLevel(level, heat.order().indexOf(selfId) + 1, riders.size);
    results.show(level, next);
    level = next;
    localStorage.setItem('level', String(level));
  }
  results.update(heat, names, riders, selfId);
}

menu.ready(invited());
if (invited()) void join();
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
function drawCarts(current: Prediction, t: number, dt: number, paused: boolean) {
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
    // The oxen stand while a race is paused, instead of running on the spot.
    if (paused) view.speed = view.turn = 0;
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
  // The invite's placeholder race may not have us in it for a moment.
  if (race.self) {
    const contest = race instanceof ComputerRace ? race : null;
    // Friends keep racing while one of them reads the menu; the computer waits.
    const paused = !!contest && menu.isOpen();
    if (!paused) pending += dt;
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
    const views = drawCarts(race, pending / STEP, dt, paused);
    const view = views.get(race.selfId)!;
    updateCamera(view, dt);
    sound.update(views, race.selfId, cameraYaw, menu.isOpen(), dt);
    world.follow(view.x, view.z, cameraYaw, dt);
    const at = locate(track, self.cart.x, self.cart.z);
    const facing = Math.sin(self.cart.heading) * at.tx + Math.cos(self.cart.heading) * at.tz;
    hud.update(race, facing < -0.3 && self.cart.speed > 1.5, contest);
    if (contest && !paused) followRace(contest);
    menu.showRiders(race.riders, race.selfId, contest?.names);
    if (self.cart.speed > 1) quality.frame(dt);
    const best = self.cart.bestLapTicks ? `সেরা পাক ${formatTime(self.cart.bestLapTicks)}` : '';
    menu.setRecord([best, quality.summary()].filter(Boolean).join(' · '));
  }
  renderer.render(world.scene, camera);
});
