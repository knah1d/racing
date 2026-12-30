import * as THREE from 'three';
import { ComputerRace, nextLevel } from '../net/computerRace.ts';
import { Prediction } from '../net/prediction.ts';
import { CLOSING, SEATS } from '../net/protocol.ts';
import { TICK_RATE, TUNING, type CartInput, type CartState } from '../sim/cart.ts';
import { TOP_LEVEL } from '../sim/rivals.ts';
import { locate, track, wrapAngle } from '../sim/track.ts';
import { loadAssets } from './assets.ts';
import { createCartFactory } from './cartModel.ts';
import { connect, forgetRoom, invited, isFull, roomCode, type Connection } from './connection.ts';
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
const menu = createMenu(hud.toast, {
  computer: raceComputer,
  friends: () => void join(),
  seats: (seats) => connection?.setSeats(seats),
  name: (name) => connection?.setName(name),
});
const results = createResults({ again, menu: menu.open });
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
/** The number last called out in the countdown. */
let called = Infinity;
/** The round whose results the player has seen enough of. */
let seen = -1;
/** What the server was last told about being ready. */
let told = '';
/** What the results say about the next race against the computer. */
let outlook = '';
let cameraYaw = 0;

function lineUp() {
  if (race.self) cameraYaw = race.self.cart.heading;
  called = Infinity;
  results.hide();
}
lineUp();

function show(next: Prediction) {
  race = next;
  lineUp();
}

function again() {
  if (race instanceof ComputerRace) return raceComputer();
  seen = race.latest?.round ?? -1;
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

/** Goes to the room of friends, and back in whenever the connection drops. */
async function join() {
  const mine = ++visit;
  show(Prediction.waiting(track));
  menu.setStatus('ঘরে ঢুকছে…', false);
  while (mine === visit) {
    try {
      await stay(mine);
      if (mine !== visit) return;
      if (!race.running) show(Prediction.waiting(track));
      menu.setStatus('লাইন কেটে গেছে। আবার ঢুকছে…', false);
    } catch (error) {
      if (mine !== visit) return;
      if (!isFull(error)) console.warn('Could not join the race server', error);
      menu.setStatus(isFull(error) ? 'এই ঘর ভরা। জায়গা হলেই ঢুকবে।' : 'সার্ভার পাওয়া যাচ্ছে না। আবার চেষ্টা চলছে…', false);
    }
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
}

/** Resolves when the connection is lost. */
async function stay(mine: number) {
  let lost = () => {};
  const end = new Promise<void>((resolve) => (lost = resolve));
  let view: Prediction | null = null;
  const joined = await connect(
    roomCode(),
    { name: menu.playerName(), seats: SEATS[0] },
    (snapshot, selfId) => {
      if (mine !== visit) return;
      const round = race.latest?.round;
      view ??= new Prediction(track, selfId);
      view.receive(snapshot);
      race = view;
      if (snapshot.round === round) return;
      lineUp();
      // Whoever is still reading the menu is needed on the road now.
      if (snapshot.running) menu.close();
    },
    lost,
  );
  if (mine !== visit) return joined.leave();
  connection = joined;
  told = '';
  menu.setStatus('বন্ধুদের ডাকো!', true);
  await end;
  if (mine === visit) connection = null;
}

/** What friends are waiting for, if anything. */
function news({ latest, heat, selfId, self }: Prediction): string {
  if (!latest) return '';
  const { running, over, seats, wait, riders } = latest;
  const seconds = (ticks: number) => bangla(Math.ceil(ticks / TICK_RATE));
  if (running && !over) {
    if (heat.finished.has(selfId)) return 'বাকিরা এখনো দৌড়াচ্ছে';
    const left = Math.min(...heat.finished.values()) + CLOSING - heat.clock;
    return left < CLOSING - 3 * TICK_RATE && self ? `আর ${seconds(left)} সেকেন্ড!` : '';
  }
  const missing = seats - [...riders.values()].filter((r) => r.session).length;
  if (missing > 0) return `আরও ${bangla(missing)} জন বাকি`;
  return wait ? `${seconds(wait)} সেকেন্ডে শুরু` : 'সবাই তৈরি হলেই শুরু';
}

/** Lets the server know whether this player is waiting at the line or busy with a menu. */
function reportReady({ latest }: Prediction) {
  if (!latest || !connection) return;
  const ready = !menu.isOpen() && (!latest.running || seen === latest.round);
  const now = `${latest.round} ${ready}`;
  if (now === told) return;
  told = now;
  connection.setReady(latest.round, ready);
}

/** Calls the start, and brings up the results once the race is over for the player. */
function followRace(current: Prediction, text: string) {
  const { heat, selfId, riders, latest } = current;
  if (heat.count < called) {
    called = heat.count;
    if (called <= 3 && heat.clock < TICK_RATE) sound.beat(called === 0);
  }
  const finish = heat.finished.get(selfId);
  const home = finish !== undefined && heat.clock >= finish + AFTER_FINISH;
  if ((!home && !latest?.over) || (latest && seen === latest.round)) return;
  if (!results.isOpen()) {
    if (current instanceof ComputerRace) {
      const next = nextLevel(level, heat.order().indexOf(selfId) + 1, riders.size);
      outlook = `লেভেল ${bangla(next)}${next > level ? ': পরের দৌড় আরও কঠিন' : next < level ? ': পরের দৌড় একটু সহজ' : next === TOP_LEVEL ? ': সবচেয়ে কঠিন' : ''}`;
      level = next;
      localStorage.setItem('level', String(level));
    }
    results.show();
  }
  results.update(current, latest ? text : outlook);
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
  if (race.self) {
    // Friends keep racing while one of them reads the menu; the computer waits.
    const paused = race instanceof ComputerRace && menu.isOpen();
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
    const text = news(race);
    hud.update(race, facing < -0.3 && self.cart.speed > 1.5, text);
    if (race.running && !paused) followRace(race, text);
    menu.showRace(race, text);
    reportReady(race);
    if (self.cart.speed > 1) quality.frame(dt);
    const best = self.cart.bestLapTicks ? `সেরা পাক ${formatTime(self.cart.bestLapTicks)}` : '';
    menu.setRecord([best, quality.summary()].filter(Boolean).join(' · '));
  }
  renderer.render(world.scene, camera);
});
