import * as THREE from 'three';
import { GARLAND, prizeNow, prizes, teamOf, withTeam } from '../net/attire.ts';
import { ComputerRace, nextLevel } from '../net/computerRace.ts';
import { friendsTrack, USUAL } from '../net/line.ts';
import { Prediction } from '../net/prediction.ts';
import { CLOSING } from '../net/protocol.ts';
import { broken, challenge, keepBest, ownBest, sendChallenge, shelf } from './challenge.ts';
import { AWAY, axlePosition, createCart, KINDS, NO_INPUT, TICK_RATE, TUNING, type CartInput, type CartState } from '../sim/cart.ts';
import { place } from '../sim/autopilot.ts';
import { haunt, type Ghost, type Setting } from '../sim/ghost.ts';
import { leap } from '../sim/heat.ts';
import { pickWeather, staysDry } from '../sim/mud.ts';
import { CHARACTERS, headStart, TOP_LEVEL } from '../sim/rivals.ts';
import { groundAt } from '../sim/river.ts';
import { fenceAt, locate, ROADS, wrapAngle, type Track } from '../sim/track.ts';
import { createAnnouncer, today } from './announcer.ts';
import { loadAssets } from './assets.ts';
import { createCartFactory, trophyOf, type Deeds, type Shown, type Trophy } from './cartModel.ts';
import { createCloset, purse } from './closet.ts';
import { createCoach } from './coach.ts';
import { connect, enterCode, forgetRoom, invited, isFull, isMissing, isTaken, roomNumber, wakeServer, type Connection, type Way } from './connection.ts';
import { count } from './counts.ts';
import { createDust } from './dust.ts';
import { createEntry, type Film } from './entry.ts';
import { createFair } from './fair.ts';
import { createFinale } from './finale.ts';
import { createHosts } from './hosts.ts';
import { createHud, formatGap, formatPlace, formatTime } from './hud.ts';
import { createIdentity } from './identity.ts';
import { listenForInput, readInput, usingAuto, usingTouch } from './input.ts';
import { createInstall } from './install.ts';
import { createMenu } from './menu.ts';
import { PAINTS } from './paint.ts';
import { createQuality } from './quality.ts';
import { createResults, NEAR, type Words } from './results.ts';
import { createRevenge } from './revenge.ts';
import { createHerd, YOKES, type Stake } from './herd.ts';
import { createRiver } from './river.ts';
import { PRICE, wages } from './purse.ts';
import { paintSigns } from './signs.ts';
import { underfoot } from './rough.ts';
import { createSound } from './sound.ts';
import { steady } from './steady.ts';
import { createStuck } from './stuck.ts';
import { createTaunt } from './taunt.ts';
import { digits, t, translatePage } from './text.ts';
import { createToll } from './toll.ts';
import { createVoices } from './voices.ts';
import { createVillage, createWorld, type Land } from './world.ts';

const STEP = 1 / TICK_RATE;
/** How fast the wind on the river carries dust and smoke, in metres per second. */
const BREEZE = 2.6;
/** How long a winner waves to the crowd, in ticks. */
const WAVING = 6 * TICK_RATE;
const TROPHIES: Record<Trophy, string> = { fridge: 'একটা ফ্রিজ', calf: 'একটা বাছুর', bicycle: 'একটা সাইকেল', television: 'একটা টেলিভিশন' };

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
translatePage();
const stuck = createStuck();
const renderer = (() => {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (error) {
    stuck.show();
    throw error;
  }
})();
canvas.addEventListener('webglcontextlost', () => {
  menu.open();
  stuck.show();
});
canvas.addEventListener('webglcontextrestored', stuck.hide);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
// Watching the canvas itself also catches phones that settle late after turning.
new ResizeObserver(() => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  camera.aspect = canvas.clientWidth / canvas.clientHeight;
  camera.updateProjectionMatrix();
}).observe(canvas);

paintSigns();
listenForInput();
const hud = createHud();
const menu = createMenu(hud.toast, {
  computer: raceComputer,
  challenge: raceChallenge,
  friends: (code) => void join(code),
  home: goHome,
  seats: (seats) => connection?.setSeats(seats),
  laps: (laps) => connection?.setLaps(laps),
  road: chooseRoad,
  name: (name) => connection?.setName(name),
  named: () => mama.named(),
  kind: chooseCart,
  oxen: swapOxen,
});
const closet = createCloset({
  worn: () => connection?.setLook(ownLook()),
  bought: () => {
    sound.applaud();
    voices.boast();
  },
});
const { signOf, nameOf } = createIdentity(menu.playerName, menu.isNaming);
const results = createResults({ again, menu: toMenu, choose: closet.choose, send });
const coach = createCoach();
wakeServer();
/** The road to show first, and the share of the first loading that its surroundings take. */
const first = challenge?.road ?? menu.road();
const extra = first ? 0.08 : 0;
const assets = await loadAssets((share) => menu.setLoading(share * (1 - extra))).catch((error) => {
  menu.setFailed(t('গেমটা আসেনি। ইন্টারনেট দেখে আবার খোলো।'));
  throw error;
});
// The banner over the road is painted once, so its lettering has to be here first.
await document.fonts.load('700 74px Atma', t('গরুর গাড়ি দৌড়')).catch(() => {});
const world = createWorld();
/** For another number of carts at the start a road looks different. */
const landKey = (road: number, places = USUAL) => `${road}/${places}`;
/** The surroundings of each road, once they are here; and how much of them has been downloaded. */
const lands = new Map([[landKey(0), createVillage(friendsTrack(0, 0, USUAL), assets)]]);
/** Until the right one is here, any other of the same road. */
const landOf = ({ road, row }: Track) => lands.get(landKey(road, row?.length)) ?? [...lands].find(([key]) => key.startsWith(`${road}`))?.[1];
const arrived = ROADS.map(() => 0);
const fetching = new Set<number>();
const quality = createQuality(renderer, world.setShadows);
const sound = createSound();
const voices = createVoices(sound);
const mama = createAnnouncer(sound, voices, menu.playerName);
const install = createInstall({
  isHome: menu.isHome,
  say: mama.advise,
  movedIn() {
    if (purse.full()) return;
    purse.earn(PRICE);
    closet.present();
  },
});
menu.addSwitch('teasing', () => t(mama.isOn() ? 'মামা ও ফুলি: আছে' : 'মামা ও ফুলি: চুপ'), mama.toggle);
menu.addSwitch('sound', () => t(sound.isOn() ? 'শব্দ: আছে' : 'শব্দ: নেই'), sound.toggle);
let helping = localStorage.getItem('help') !== 'off';
menu.addSwitch('steady', () => t(helping ? 'সাহায্য: আছে' : 'সাহায্য: নেই'), () => {
  helping = !helping;
  localStorage.setItem('help', helping ? 'on' : 'off');
});
const createCartModel = createCartFactory(assets);
const dust = createDust();
const finale = createFinale();
const hosts = createHosts(assets);
const entry = createEntry({ sound, dust, voices, mama, hosts, landed });
const taunt = createTaunt(voices);
world.scene.add(dust.object, finale.object, hosts.object, entry.object);

// Draws every kind of cart once: building their shaders in a race would stop a slow phone for a
// moment. They are kept, because shaders that nothing uses are thrown away.
const samples = [...KINDS.map((_, kind) => createCartModel(PAINTS[0], kind, 3, false, CHARACTERS[kind] ? kind : -1)), createCartModel(PAINTS[0], 0, 3, true)];
for (const { object, update, sign } of samples) {
  sign('ক');
  update(createCart(ROADS[0].track), 0);
  world.scene.add(object);
}
/** The same for the surroundings of a road. */
function rehearse(track: Track, land: Land) {
  const [start] = track.samples;
  world.show(land);
  hosts.settle(track, -1, land.heightAt, land.night);
  world.follow(start.x, start.z, 0, 0);
  camera.position.set(start.x + 1, 30, start.z);
  camera.lookAt(start.x, 0, start.z);
  // Shadows are drawn by the lamps of the picture before, so where there are others it takes two.
  for (let i = land.night ? 0 : 1; i < 2; i++) renderer.render(world.scene, camera);
  // And some need another shader when what is drawn before them, like the stage, is out of sight.
  hosts.object.visible = false;
  renderer.render(world.scene, camera);
}
rehearse(friendsTrack(0, 0, USUAL), lands.get(landKey(0))!);
for (const { object } of samples) world.scene.remove(object);
await fetchLand(first);

const models = new Map<string, ReturnType<typeof createCartModel>>();
/** How good the computer's drivers are on each road. Kept between visits. */
const levels = ROADS.map((_, road) => Math.max(1, parseInt(localStorage.getItem(shelf('level', road)) ?? '') || 1));
const levelText = (road: number, n: number) => (headStart(road, n) ? t('লেভেল {n}: ওরা {m} মিটার আগে', { n, m: headStart(road, n) }) : t('লেভেল {n}', { n }));
/** The mud of the next race against the computer. Known beforehand, to choose a cart for it; the very first race is dry. */
let weather = localStorage.getItem('taught') ? pickWeather(Math.random) : 0;
/** The lost races that the player may have again. */
const revenge = createRevenge(localStorage.getItem('revenge'), (text) => localStorage.setItem('revenge', text));
/** What has been won from the rivals. */
const herd = createHerd(localStorage.getItem('herd'), (text) => localStorage.setItem('herd', text), today);
/** The race for an ox that comes next on a road, and what it is about. */
const stakeOn = (road: number) => herd.stake(road, levels[road]);
const about = ({ owner, ox, ahead }: Pick<Stake, 'owner' | 'ox'> & { ahead?: number }) => ({ name: rivalName(owner.rival), ox: t(owner.oxen[ox].name), m: ahead ?? 0 });
/** What the race against the computer that is on is about, if it is for an ox. */
let staked: Stake | null = null;
const rivalName = (id: string) => t(CHARACTERS.find((character) => character.id === id)!.name);
const dareOn = (road: number) => {
  const stake = stakeOn(road);
  if (stake) return t(stake.defended ? '{name} {ox}কে ফেরত চায়!' : '{ox}কে জিতে নাও!', about(stake));
  return revenge.debt(road) && t('{name}কে হারিয়ে শোধ নাও!', { name: rivalName(revenge.debt(road)!.to) });
};
/** He only comes when it is dry. */
const mudOn = (road: number) => stakeOn(road) ? 0 : revenge.debt(road)?.mud ?? (staysDry(ROADS[road].track) ? 0 : weather);
let race: Prediction = Prediction.waiting(menu.road(), menu.playerKind(), mudOn(menu.road()));
/** The road now on show. */
let laid: Track | null = null;
let land: Land | undefined;
let connection: Connection | null = null;
/** Counts visits to rooms, so an answer that comes after leaving is ignored. */
let visit = 0;
/** The number last called out in the countdown. */
let called = Infinity;
/** The round whose results the player has seen enough of. */
let seen = -1;
/** What the server was last told about being ready, and about being here. */
let told = '';
let toldHere = '';
/** What the results say about the next race against the computer. */
let outlook = '';
/** The lap just driven against the computer. */
let lap: Ghost | null = null;
/** What costs the player time in this race. */
let toll = createToll();
/** Whether the player's arrival has been shown. */
let filmed = false;
/** Picks what the winner of a race against the computer gets. */
let raffle = 0;
/** 1 when the player's cart waits to the left of the middle of the road, -1 to the right. */
let lane = 1;
/** What the last race against the computer left everybody with. */
let won: ReadonlyMap<string, number> = new Map();
let cameraYaw = 0;
/** Whether the player has won a race since they were last at home. */
let triumph = false;
/** When the results of a lost race came up. */
let lostAt = -Infinity;
/** Races finished since the page was opened. */
let raced = 0;
/** How high the ground is for the camera, which rides over the worst. */
let floor = 0;
/** 1 while the camera shows the cart from the front, beside the menu or the results; 0 while driving. */
let pose = 1;
/** How high the camera looks from the front, on an upright phone. */
let low = -0.1;
/** 1 while the camera shows the back of the cart, where the player's name is being written. */
let writing = 0;
/** 1 while the camera goes round the cart at the finish, then soon back to 0. */
let film = 0;
/** Where on its way round it is, in radians from behind the cart; and which way it goes, 1 or -1. */
let orbit = 0;
let sweep = 1;

/** `comes` when the player's driver still has to get onto his cart. */
function lineUp(comes = false) {
  if (race.self) cameraYaw = race.self.cart.heading;
  called = Infinity;
  filmed = false;
  finale.end();
  entry.end();
  taunt.end();
  toll = createToll();
  raffle = Math.floor(Math.random() * 1000);
  results.hide();
  closet.close();
  coach.hush();
  if (race.running && !comes) greetRace(false);
}
lineUp();

/** Tells the player and the two at the mike that a race begins. `introduced` when everybody has just heard who the player is. */
function greetRace(introduced: boolean) {
  mama.begin(!localStorage.getItem('taught'), !introduced && performance.now() - lostAt < 7000, introduced);
  const score = tally(race);
  const dare = isOwn(race) && dareOn(race.setting.road);
  if (score) hud.toast(score);
  else if (dare) hud.toast(dare);
  else if (race.ghost) hud.toast(t('{name}: {time}', { name: t(race.ghost.name), time: formatTime(race.ghost.time) }));
  else if (race.track.mud) hud.toast(t('বৃষ্টি হয়ে গেছে, কাদা এড়িয়ে চলো!'));
  else if (race.track.bank) hud.toast(t('গাঢ় বালি ধরে চলো, ওটাই শক্ত!'));
  else if (race.track.treats) hud.toast(t('বাঁশের আগার ঘাস ধরো, গরুর দম বাড়বে!'));
}

/** He has landed on the cart. */
function landed(side: number, film: Film) {
  const model = models.get(race.selfId);
  if (!model || !race.self) return;
  model.board(side);
  const { x, z } = race.self.cart;
  sound.thump({ x, z }, 1, true);
  sound.applaud();
  sound.moo();
  dust.puff(model.crown(ember).setY(1.25));
  // In a countdown there is no time for more words.
  if (film === 'quick') return;
  if (race.running) greetRace(true);
  mama.introduce(film === 'whole');
}

/** The score in a room of friends: "লাবু ৩ – ২ রহিম" between two. Empty before anybody has won. */
function tally(race: Prediction): string {
  const { latest, selfId } = race;
  const riders = [...(latest?.riders ?? [])].sort(([a, one], [b, other]) => Number(b === selfId) - Number(a === selfId) || other.wins - one.wins);
  if (!riders.some(([, { wins }]) => wins)) return '';
  // In a big room only oneself and the two best, or it would hide the road.
  const told = riders.length > 4 ? riders.filter(([id, { wins }]) => id === selfId || wins).slice(0, 3) : riders;
  const score = told.map(([id, { wins }]) => [nameOf(race, id), digits(wins)]);
  if (score.length === 2) return `${score[0].join(' ')} – ${score[1].reverse().join(' ')}`;
  return score.map((s) => s.join(' ')).join(' · ');
}

function show(next: Prediction, comes = false) {
  if (race instanceof ComputerRace && race.heat.finished.has(race.selfId)) won = prizes(race.heat);
  race = next;
  lineUp(comes);
  if (comes) entry.begin();
}

/** The road and the number of carts of the race now on, and of the next one as far as the friends in this room have decided. */
const starts = ({ track, latest }: Prediction): [road: number, places?: number][] =>
  [[track.road, track.row?.length], ...(latest && (!latest.running || latest.over) ? [[latest.nextRoad, latest.seats] as [number, number]] : [])];
const isNeeded = (key: string) => starts(race).some((start) => landKey(...start) === key);

/** Fetches the surroundings of a road when it is needed for the first time. */
async function fetchLand(road: number, places = USUAL) {
  const key = landKey(road, places);
  if (lands.has(key) || fetching.has(road)) return;
  fetching.add(road);
  try {
    if (places !== USUAL) {
      // The host may still be pressing the button for more.
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (!isNeeded(key)) return;
    }
    const track = friendsTrack(road, 0, places);
    const land = await [createVillage, createRiver, createFair][road](track, assets, (share) => {
      arrived[road] = share;
      menu.setLoading(1 - extra + extra * share);
    });
    // Under other lamps the carts need other shaders too.
    const carts = samples.map(({ object }) => object);
    land.object.add(...carts);
    await renderer.compileAsync(land.object, camera, world.scene);
    rehearse(track, land);
    land.object.remove(...carts);
    lands.set(key, land);
  } catch (error) {
    console.warn('Could not fetch the road', error);
    // Tried again as long as somebody wants to go there.
    await new Promise((resolve) => setTimeout(resolve, 2500));
  } finally {
    fetching.delete(road);
  }
}

/** How much of a road has been downloaded, 0..1, or null when it is all here, with room for all at the start. */
const arriving = (road: number) => (lands.has(landKey(road, race.latest?.seats)) ? null : arrived[road]);

/** The road for the next race. In a room the server has the last word. */
function chooseRoad(road: number) {
  showLevel();
  if (connection) connection.setRoad(road);
  else if (menu.isHome()) show(Prediction.waiting(road, menu.playerKind(), mudOn(road)));
}

/** What there is to win next on a road, and how soon. */
function goalOn(road: number): string {
  const next = herd.next(road);
  if (!next) return '';
  const facts = { n: next.level, whose: t(next.owner.whose), ox: t(next.ox.name) };
  return t(levels[road] >= next.level - 1 ? 'আর এক জয়, তারপর {whose} {ox}!' : '{n}-এ {whose} {ox}!', facts);
}

function showLevel() {
  const road = menu.road();
  const [n, debt, stake, next] = [levels[road], revenge.debt(road), stakeOn(road), herd.next(road)];
  if (stake) return menu.setLevel(`${dareOn(road)} ${t(!stake.ahead ? 'শুধু {name} আর তুমি' : stake.defended ? 'সে {m} মিটার আগে' : '{name} {m} মিটার আগে', about(stake))}`, stake.owner.oxen[stake.ox].coat);
  // Above the top the number is something to be proud of.
  const facts = debt ? [n > TOP_LEVEL && t('লেভেল {n}', { n }), t('শোধ বাকি: {name}', { name: rivalName(debt.to) })] : next ? [t('লেভেল {n}', { n }), goalOn(road)] : [levelText(road, n)];
  menu.setLevel([...facts, mudOn(road) > 0 && t('কাদার দৌড়')].filter(Boolean).join(' · '), next?.ox.coat);
}
showLevel();

/** What the player wears, and the oxen they show. */
function ownLook() {
  return withTeam(purse.look(), herd.team());
}

/** Which of the TEAMS somebody's cart has in front of it. Among friends it is only for show. */
function teamOn({ riders, selfId, latest, ghost }: Prediction, id: string): number {
  if (latest && id !== selfId) return teamOf(latest.riders.get(id)?.look ?? 0);
  if (race instanceof ComputerRace) return riders.get(id)?.cart.team ?? 0;
  return ghost && ghost === challenge ? ghost.team : herd.team();
}

function swapOxen() {
  herd.swap();
  if (race instanceof ComputerRace && race.self) race.self.cart.team = herd.team();
  connection?.setLook(ownLook());
}

/** For the next race. In a room the server passes it on to everybody. */
function chooseCart(kind: number) {
  if (connection) connection.setKind(kind);
  else if (race.self) race.self.cart.kind = kind;
}

function again() {
  count(lostAt > -Infinity ? 'again_after_loss' : 'again_after_win');
  if (race instanceof ComputerRace) return race.ghost && race.ghost === challenge ? raceChallenge() : raceComputer();
  seen = race.latest?.round ?? -1;
  results.hide();
}

/** From the results. Against the computer everything there is to choose hangs at home. */
function toMenu() {
  if (isOwn(race)) menu.goHome();
  else menu.open();
}

function leaveRoom() {
  visit++;
  connection?.leave();
  connection = null;
  forgetRoom();
}

function goHome() {
  if (race.running && race.heat.started && race.self && race.self.cart.lap <= race.heat.laps && !race.latest?.over) mama.left();
  leaveRoom();
  const road = menu.road();
  show(Prediction.waiting(road, menu.playerKind(), mudOn(road)));
  install.arrive(triumph);
  triumph = false;
}

function raceComputer() {
  // Whoever starts over in the middle of a race, or wants another one, wants it now.
  const comes = !(race instanceof ComputerRace);
  leaveRoom();
  const road = menu.road();
  const stake = (staked = stakeOn(road));
  const setting: Setting = { road, level: levels[road], form: (stake ?? revenge.debt(road))?.form ?? Math.floor(Math.random() * 65536), mud: mudOn(road) };
  show(new ComputerRace(setting, menu.playerKind(), setting.mud || stake ? null : ownBest(road), herd.team(), stake), comes);
  menu.setStatus(dareOn(road) || levelText(road, setting.level), false);
}

/** The same road, mud and rivals as the friend had, with the friend's ghost among them. */
function raceChallenge() {
  if (challenge) show(new ComputerRace(challenge, menu.playerKind(), challenge, challenge.team), !(race instanceof ComputerRace));
}

/** Sends the lap just driven to a friend. */
function send(button: HTMLElement) {
  if (lap) sendChallenge(button, { ...lap, name: menu.playerName() });
}

/** How the lap compares with the ghost. */
function compare(ghost: Ghost | null, time: number): Words {
  const words: Words = { send: t('চ্যালেঞ্জ পাঠাও') };
  if (!ghost) return words;
  const won = ghost.time - time;
  const about = { name: t(ghost.name), gap: formatGap(Math.abs(won)) };
  if (ghost === challenge) {
    words.verdict = t(won > 0 ? '{name}কে হারিয়েছো!' : '{name} জিতে গেছে', about);
    words.margin = t(won > 0 ? '{gap} সেকেন্ড আগে পৌঁছেছো!' : won > -NEAR ? 'আর {gap} সেকেন্ড হলেই {name}কে ধরতে!' : '{name} {gap} সেকেন্ড আগে পৌঁছেছে', about);
    words.send = t('পাল্টা চ্যালেঞ্জ');
  } else if (won > 0) words.margin = t('নতুন রেকর্ড! আগের চেয়ে {gap} সেকেন্ড কম!', about);
  else if (won > -3 * TICK_RATE) words.margin = t('তোমার সেরা থেকে মাত্র {gap} সেকেন্ড দূরে!', about);
  return words;
}

/** Goes to the room of friends, and back in whenever the connection drops. `code` is one that a friend has told. */
async function join(code?: string) {
  const mine = ++visit;
  let way: Way = code ? 'typed' : invited() ? 'again' : 'made';
  if (way !== 'again') enterCode(code);
  show(Prediction.waiting(menu.road(), menu.playerKind()));
  menu.setStatus(t('ঘরে ঢুকছে…'), false);
  while (mine === visit) {
    try {
      await stay(mine, way);
      if (mine !== visit) return;
      way = 'again';
      if (!race.running) show(Prediction.waiting(menu.road(), menu.playerKind()));
      menu.setStatus(t('লাইন কেটে গেছে। আবার ঢুকছে…'), false);
    } catch (error) {
      if (mine !== visit) return;
      if (isTaken(error)) {
        enterCode();
        continue;
      }
      if (isMissing(error)) {
        leaveRoom();
        return menu.meet(t('এই কোডে কোনো ঘর নেই। আবার দেখো।'));
      }
      if (!isFull(error)) console.warn('Could not join the race server', error);
      menu.setStatus(t(isFull(error) ? 'এই ঘর ভরা। জায়গা হলেই ঢুকবে।' : 'সার্ভার পাওয়া যাচ্ছে না। আবার চেষ্টা চলছে…'), false);
    }
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
}

/** Resolves when the connection is lost. */
async function stay(mine: number, way: Way) {
  let lost = () => {};
  const end = new Promise<void>((resolve) => (lost = resolve));
  let view: Prediction | null = null;
  const joined = await connect(
    way,
    { name: menu.playerName(), ...menu.choices(), kind: menu.playerKind(), look: ownLook() },
    (snapshot, selfId) => {
      if (mine !== visit) return;
      const { round, over } = race.latest ?? {};
      view ??= new Prediction(ROADS[snapshot.road].track, selfId);
      view.receive(snapshot);
      race = view;
      if (snapshot.round === round) return;
      const walking = entry.holds();
      lineUp();
      // Whoever is still reading the menu is needed on the road now, and whoever is still beside the cart has to leap.
      if (snapshot.running) {
        menu.close();
        if (walking) entry.begin(true);
        // A new friend has come while this one was still looking at the results.
      } else if (over && seen !== round) menu.open();
    },
    lost,
  );
  if (mine !== visit) return joined.leave();
  connection = joined;
  // Either may have changed while the server was waking up.
  joined.setName(menu.playerName());
  joined.setKind(menu.playerKind());
  joined.setLook(ownLook());
  told = toldHere = '';
  menu.setStatus(t('বন্ধুদের ডাকো!'), true);
  await end;
  if (mine === visit) connection = null;
}

/** What friends are waiting for, if anything. */
function news({ latest, heat, selfId, self, track }: Prediction): string {
  if (!latest) return '';
  const { running, over, seats, wait, riders, rain, nextLaps, nextRoad } = latest;
  const seconds = (ticks: number) => ({ n: Math.ceil(ticks / TICK_RATE) });
  if (running && !over) {
    if (heat.finished.has(selfId)) return t('বাকিরা এখনো দৌড়াচ্ছে');
    const left = Math.min(...heat.finished.values()) + CLOSING - heat.clock;
    return left < CLOSING - 3 * TICK_RATE && self ? t('আর {n} সেকেন্ড!', seconds(left)) : '';
  }
  // The menu has buttons that say how many laps, and a road sign that tells of mud.
  const elsewhere = nextRoad !== track.road ? ` · ${t(ROADS[nextRoad].name)}` : '';
  const next = menu.isOpen() ? '' : `${elsewhere} · ${t('{n} পাক', { n: nextLaps })}` + (rain ? ` · ${t('কাদার দৌড়')}` : '');
  const present = [...riders.values()].filter((r) => r.session).length;
  const missing = seats - present;
  const share = arriving(nextRoad);
  if (share !== null && (!menu.isOpen() || !missing)) return t('আসছে {n}%', { n: Math.floor(share * 100) }) + next;
  if (!running) {
    // On the road there is no sign with the code.
    const code = menu.isOpen() || !roomNumber() ? '' : ` · ${t('কোড')} ${digits(roomNumber())}`;
    if (missing > 0) return t('{all} জনের {n} জন এসেছে', { all: seats, n: present }) + code + next;
    // The list in the menu says who.
    const others = [...riders].filter(([id]) => id !== selfId).map(([, r]) => r);
    const late = others.find((r) => !r.here);
    if (late) return t(late.away ? 'একজন বাইরে আছে' : 'একজনের রাস্তা আসছে…') + next;
    const slow = others.filter((r) => !r.ready).length;
    if (slow) return t('{n} জন এখনো তৈরি না', { n: slow }) + next;
    return t(menu.isOpen() ? 'তোমার জন্যই অপেক্ষা!' : 'শুরু হচ্ছে!') + next;
  }
  if (missing > 0) return t('আরও {n} জন বাকি', { n: missing }) + next;
  return (wait ? t('{n} সেকেন্ডে শুরু', seconds(wait)) : t('সবাই তৈরি হলেই শুরু')) + next;
}

/** Lets the server know whether the road is there, on a screen that somebody looks at. */
function reportHere({ latest }: Prediction) {
  if (!latest || !connection) return;
  const [road, away] = [arriving(latest.nextRoad) === null ? latest.nextRoad : -1, document.hidden];
  const now = `${road} ${away}`;
  if (now === toldHere) return;
  toldHere = now;
  connection.setHere(road, away);
}
// Nothing is drawn while the page is hidden, so that would come too late.
document.addEventListener('visibilitychange', () => reportHere(race));

/** Lets the server know whether this player is waiting at the line or busy with a menu. */
function reportReady({ latest }: Prediction) {
  if (!latest || !connection) return;
  const waiting = !latest.running || latest.clock < 0 || seen === latest.round;
  const ready = !menu.isOpen() && waiting && arriving(latest.nextRoad) === null;
  const now = `${latest.round} ${ready}`;
  if (now === told) return;
  told = now;
  connection.setReady(latest.round, ready);
}

/** When somebody finished, by the race clock. Among friends only the server knows for certain. */
const arrival = ({ latest, heat }: Prediction, id: string) => (latest ? latest.riders.get(id)?.finish : heat.finished.get(id)) || null;

/** Against a friend's ghost only their time counts, whoever else is on the road. */
function hasWon({ heat, selfId, ghost }: Prediction): boolean {
  const time = heat.finished.get(selfId);
  if (time === undefined) return false;
  return ghost && ghost === challenge ? time < ghost.time : heat.order()[0] === selfId;
}

/** Not the race that a friend has sent. */
const isOwn = (race: Prediction): race is ComputerRace => race instanceof ComputerRace && !(challenge && race.ghost === challenge);

/** Picks the winner's prize: the same on every phone in a room. */
const winnings = ({ latest }: Prediction) => latest?.round ?? raffle;

/** How far the middle of a cart and its oxen is from a place. */
const awayFrom = ({ x, z, heading }: CartState, atX: number, atZ: number) => Math.hypot(x - Math.sin(heading) * 1.7 - atX, z - Math.cos(heading) * 1.7 - atZ);

/** Shows the player crossing the line, once it is certain who was first. */
function showArrival(current: Prediction, view: CartState, finish: number) {
  filmed = true;
  // Not to somebody who comes back to a race they had finished before.
  if (current.heat.clock - finish > 2 * TICK_RATE) return;
  const best = hasWon(current);
  mama.arrived(best);
  const room = (way: number) => {
    const [x, z] = [view.x + Math.sin(view.heading + way * 0.25) * 6, view.z + Math.cos(view.heading + way * 0.25) * 6];
    return Math.min(...[...current.riders].filter(([id]) => id !== current.selfId).map(([, { cart }]) => awayFrom(cart, x, z)));
  };
  // The prize shows best from one side. But whoever was faster walks ahead, where the camera will be.
  sweep = (best && room(1) > 4) || room(1) >= room(-1) ? 1 : -1;
  if (!best) {
    const place = `${formatPlace(current.heat.order().indexOf(current.selfId) + 1)}!`;
    // A place among the others says nothing about the friend's ghost.
    return finale.begin(current.ghost && current.ghost === challenge ? '' : place, '', view);
  }
  finale.begin(t('চ্যাম্পিয়ন!'), t('পুরস্কার {thing}!', { thing: t(TROPHIES[trophyOf(view.kind, winnings(current))]) }), view);
  sound.applaud();
  if (usingTouch()) navigator.vibrate?.([70, 50, 70, 50, 260]);
}

/** Calls the start, and brings up the results once the race is over for the player. */
function followRace(current: Prediction, view: CartState, text: string) {
  const { heat, selfId, riders, latest } = current;
  if (heat.count < called) {
    called = heat.count;
    if (called <= 3 && heat.clock < TICK_RATE) sound.beat(called === 0);
  }
  const finish = arrival(current, selfId);
  if (finish !== null && !filmed) showArrival(current, view, finish);
  if ((finish === null && !latest?.over) || finale.isOn() || (latest && seen === latest.round)) return;
  if (!results.isOpen()) {
    lap = current instanceof ComputerRace ? current.recording() : null;
    const words: Words = lap ? compare(current.ghost, lap.time) : {};
    const beaten = !!lap && !!current.ghost && lap.time < current.ghost.time;
    const order = heat.order();
    const at = order.indexOf(selfId);
    const won = hasWon(current);
    const stake = isOwn(current) ? staked : null;
    const paid = isOwn(current) && !stake ? revenge.settle(current.setting, order, selfId) : null;
    const debt = isOwn(current) && !stake ? revenge.debt(current.setting.road) : null;
    if (paid && won) [words.verdict, words.rival] = [t('শোধ নিয়েছো!'), paid];
    else if (paid && debt) words.margin = t('{name}কে হারিয়েছো, শোধ শেষ! এবার {other}!', { name: rivalName(paid), other: rivalName(debt.to) });
    const cost = won ? null : toll.worst(current);
    if (cost) words.reason = t(cost.text, cost.about);
    // A friend's race stays the same anyway.
    if (debt || (stake && !won) || (!won && current.ghost && current.ghost === challenge)) words.again = t('শোধ নাও!');
    /** The race was for an ox: he has lost his, or the player theirs, or nothing changes hands. */
    let [line, slower]: [Parameters<typeof taunt.begin>[6], boolean] = [undefined, false];
    if (stake) {
      slower = herd.settle(stake, won, levels[stake.owner.road]);
      current.self!.cart.team = herd.team();
      line = stake.defended ? (won ? 'pays' : 'takes') : won ? 'gives' : 'keeps';
      if (stake.defended || won) words.verdict = t(won ? (stake.defended ? '{ox} তোমারই রইলো!' : '{ox} এখন তোমার!') : '{name} {ox}কে নিয়ে গেছে!', about(stake));
      if (stake.defended && won) words.margin = t('{name} খোরাকি দিয়ে গেল: ষোলো আনা!', about(stake));
      // The lap of a race between two is not sent: a friend would have to race against all of them.
      delete words.send;
      count(won ? 'ox_won' : 'ox_lost', { road: ROADS[current.track.road].name, level: levels[current.track.road] });
    }
    const rival = paid ?? debt?.to ?? stake?.rival;
    const ring = () => void (purse.full() || sound.coins(pay));
    // Whoever wants to be left in peace is not laughed at either.
    const delay = rival && mama.isOn() ? taunt.begin(rival, rivalName(rival), riders.get(rival)!.slot, paid || (stake && won) ? 'passed' : 'won', mama.busy(), ring, line) : 0;
    const pay = wages(finish === null ? null : at, beaten) + (stake?.defended && won ? PRICE : 0) + mama.end({
      won,
      last: finish === null || at === order.length - 1,
      gap: at && !won ? heat.gap(order[at - 1], selfId) : null,
      best: lap && current.ghost && current.ghost !== challenge ? (beaten ? 1 : -1) : 0,
      paid: !!paid,
      ox: stake?.ox ?? null,
    }, delay);
    lostAt = won ? -Infinity : performance.now();
    triumph ||= won;
    purse.earn(pay);
    if (!delay) ring();
    if (lap) keepBest(lap);
    if (finish !== null) count(`race_${Math.min(++raced, 10)}`, { road: ROADS[current.track.road].name, place: at + 1 });
    outlook = '';
    if (stake) {
      const again = `${dareOn(stake.owner.road)} ${t(slower ? 'এবার {name} একটু ধীর' : 'একই দৌড়, একই {name}', about(stake))}`;
      outlook = won ? [t('লেভেল {n}', { n: levels[stake.owner.road] }), goalOn(stake.owner.road)].filter(Boolean).join(' · ') : again;
      showLevel();
    } else if (isOwn(current)) {
      const road = current.track.road;
      const level = levels[road];
      const lead = at ? -(heat.gap(order[0], selfId) ?? 0) : (heat.gap(selfId, order[1]) ?? 0);
      const next = nextLevel(level, at + 1, riders.size, lead, !!debt);
      count(`place_${at + 1}`, { road: ROADS[road].name, level });
      const change = debt ? (next < level ? 'একই দৌড়, একটু সহজ' : 'একই দৌড়, একই দল')
        : next > TOP_LEVEL ? '' : next > level ? 'পরের দৌড় আরও কঠিন' : next < level ? 'পরের দৌড় একটু সহজ' : '';
      weather = pickWeather(Math.random);
      outlook = (change ? `${t('লেভেল {n}', { n: next })}: ${t(change)}` : levelText(road, next)) + (mudOn(road) ? ` · ${t('কাদার দৌড়')}` : '');
      levels[road] = next;
      herd.pass(road);
      // What comes next is the best reason for one more.
      if (!debt && (stakeOn(road) || goalOn(road))) outlook = [t('লেভেল {n}', { n: next }), dareOn(road) || goalOn(road)].join(' · ') + (mudOn(road) ? ` · ${t('কাদার দৌড়')}` : '');
      showLevel();
      localStorage.setItem(shelf('level', road), String(next));
    }
    results.show(words, pay);
  }
  results.update(current, latest ? text : outlook, (id) => nameOf(current, id));
}

menu.ready(invited() ? 'friends' : challenge ? 'challenge' : 'home');
mama.greet(menu.isHome() && install.open(), CHARACTERS.findIndex(({ id }) => id === revenge.debt(menu.road())?.to), stakeOn(menu.road())?.defended ? stakeOn(menu.road())!.ox : -1);
if (invited()) void join();
else if (challenge) {
  show(Prediction.waiting(challenge.road, menu.playerKind(), challenge.mud, challenge));
  const mud = (challenge.level > TOP_LEVEL ? ` · ${levelText(challenge.road, challenge.level)}` : '') + (challenge.mud ? ` · ${t('কাদার দৌড়')}` : '');
  menu.setStatus(t('{name} চ্যালেঞ্জ দিয়েছে!', { name: t(challenge.name) }) + mud, false);
} else if (broken) menu.warn(t('লিংকটা পুরো আসেনি। আবার পাঠাতে বলো।'));
// Opening another invite link in this tab only changes the hash.
addEventListener('hashchange', () => location.reload());

const mix = (a: number, b: number, share: number) => a + (b - a) * share;

/** Follows the cart. Returns which way the camera looks. */
function updateCamera(view: CartState, posing: boolean, dt: number): number {
  const ground = land?.heightAt?.(view.x, view.z) ?? 0;
  floor += (ground * 0.6 - floor) * (1 - Math.exp(-4 * dt));
  pose += (Number(posing) - pose) * (1 - Math.exp(-3.2 * dt));
  if (finale.isOn()) {
    // A cut, because the gate and the crowd stand in the way of a swing.
    pose = film = 1;
    orbit = Math.PI + sweep * (0.36 - finale.time() * 0.2);
  } else film *= Math.exp(-2.6 * dt);
  writing += (Number(menu.isNaming()) - writing) * (1 - Math.exp(-4 * dt));
  const front = pose * pose * (3 - 2 * pose);
  // Look mostly where the oxen are going, but swing with the cart a little.
  const facing = view.cartHeading + wrapAngle(view.heading - view.cartHeading) * 0.6;
  cameraYaw += wrapAngle(facing - cameraYaw) * (1 - Math.exp(-4.5 * dt));
  const pace = Math.min(1, Math.abs(view.speed) / TUNING.gallopSpeed);
  // The one who watches runs along beside the cart, and feels a part of what it does.
  const jolt = thrown * 0.55 + Math.sin(performance.now() * 0.047) * 0.16 * view.jolt;
  const yaw = cameraYaw + front * mix(mix(2.45, 0.5, writing), orbit, film);
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  // From the front the cart stands in the half of the picture that the signs leave free.
  const wide = camera.aspect > 1;
  const back = mix(9.4 + pace * 0.8, mix(mix(wide ? 6.6 : 7.6, wide ? 3.6 : 4.4, writing), wide ? 7.3 : 8.4, film), front);
  // Upright, the list of drivers takes more room than the home signs do. Else what is said hangs above the heads.
  low += ((menu.isHome() ? (wide ? 1.25 : -0.1) : wide ? 1.85 : -1.3) - low) * (1 - Math.exp(-5 * dt));
  const middle = mix(wide ? 1.1 : 1.8, 4.9, writing) * front;
  const aside = front * (wide ? mix(2.45, 1.5, writing) : 0) * (1 - film);
  const reach = mix(5, 0, front);
  const x = view.x - Math.sin(view.cartHeading) * middle;
  const z = view.z - Math.cos(view.cartHeading) * middle;
  camera.position.set(x - sin * back - cos * aside, floor + mix(5.1 + jolt, 1.9, front), z - cos * back + sin * aside);
  camera.lookAt(x + sin * reach - cos * aside, floor + mix(1.2, mix(mix(low, wide ? 0.5 : 0.7, writing), wide ? 0.95 : 1.2, film), front), z + cos * reach + sin * aside);
  camera.rotateZ((Math.sin(performance.now() * 0.033) * 0.022 * view.jolt - view.tilt * 0.06) * (1 - front));
  camera.fov = mix(52 + pace * pace * 16, wide ? 42 : 68, front);
  camera.updateProjectionMatrix();
  return yaw;
}

/** What the player's own hands did last. */
let own: CartInput = { ...NO_INPUT };
const ember = new THREE.Vector3();
/** How far the player's cart is thrown up by the road, in metres. */
let thrown = 0;
let puffing = 0;

/** When each cart was last heard being hit, and how hard it was then. */
const knocks = new Map<string, { jolt: number; at: number }>();

/** Lets a collision be heard, seen and felt. */
function feelKnock(id: string, view: CartState, mine: boolean) {
  const was = knocks.get(id);
  const now = performance.now();
  // Carts that lean on each other knock all the time; only a new blow counts.
  const fresh = view.jolt > 0.12 && view.jolt > (was?.jolt ?? 0) + 0.08 && now - (was?.at ?? 0) > 280;
  knocks.set(id, { jolt: view.jolt, at: fresh ? now : (was?.at ?? 0) });
  if (!fresh) return;
  sound.clash(view, view.jolt);
  const { x, z } = axlePosition(view);
  dust.puff(ember.set((x + view.x) / 2, 0.8, (z + view.z) / 2));
  if (mine && usingTouch()) navigator.vibrate?.(20 + 70 * view.jolt);
}

/** When each cart will next be heard at the fence. */
const scrapes = new Map<string, number>();

/** Lets the fence be heard, seen and felt, for as long as a cart scratches along it. */
function feelFence(id: string, view: CartState, { scraping, wheels }: Deeds, mine: boolean) {
  const now = performance.now();
  if (!scraping) return void scrapes.delete(id);
  const first = !scrapes.has(id);
  if (!first && now < scrapes.get(id)!) return;
  scrapes.set(id, now + 130 + Math.random() * 190);
  const force = scraping * (first ? 1 : 0.55);
  sound.scrape(view, force, mine);
  dust.puff(ember.copy(wheels[Math.random() < 0.5 ? 0 : 1]).setY(0.7));
  if (mine && first && usingTouch()) navigator.vibrate?.(15 + 45 * force);
}

/** What somebody has chosen to wear. Your own changes show at once. */
const lookOf = ({ selfId, latest }: Prediction, id: string) => (id === selfId ? closet.look() : (latest?.riders.get(id)?.look ?? 0));

/** Flowers, a pot or nothing. */
const prizeOf = (current: Prediction, id: string) =>
  id === current.selfId && hasWon(current) ? GARLAND : prizeNow(current.heat, id, (current instanceof ComputerRace ? won.get(id) : current.latest?.riders.get(id)?.prize) ?? 0);

/** Whether a cart stands right beside the own one, on the side from which its driver comes. */
function isBeside({ self, track }: Prediction, cart: CartState): boolean {
  const apart = (place(track, self!.cart).side - place(track, cart).side) * lane;
  return apart > 0 && apart < 4;
}

/** Among more than four carts only so many, those nearest to the player, are shown and heard with everything they have. */
const NEAREST = 3;
let pictures = 0;
/** Seconds since the legs of each cart last moved. */
const owed = new Map<string, number>();
/** The carts that are too far off for that. */
function distant({ riders, self }: Prediction): Set<string> {
  if (riders.size <= 4) return new Set();
  const { x, z } = self?.cart ?? camera.position;
  const away = (id: string) => awayFrom(riders.get(id)!.cart, x, z);
  return new Set([...riders.keys()].sort((a, b) => away(a) - away(b)).slice(NEAREST));
}

/** Adds, removes and moves cart models to match the race. Returns what is shown of each cart. */
function drawCarts(current: Prediction, t: number, dt: number, paused: boolean, afar: Set<string>) {
  const views = new Map<string, Shown>();
  const { track } = current;
  const { heightAt, rough, sunlight, night = false } = land ?? {};
  puffing += dt;
  const smoking = puffing > 0.11;
  if (smoking) puffing = 0;
  for (const [id, model] of models) {
    if (current.riders.get(id)?.cart.kind === model.kind) continue;
    world.scene.remove(model.object);
    model.dispose();
    models.delete(id);
  }
  pictures++;
  for (const [id, rider] of current.riders) {
    let model = models.get(id);
    if (!model) {
      model = createCartModel(PAINTS[rider.slot % PAINTS.length], rider.cart.kind, rider.slot, false, CHARACTERS.findIndex((character) => character.id === id));
      models.set(id, model);
      world.scene.add(model.object);
    }
    const prize = prizeOf(current, id);
    const team = teamOn(current, id);
    const left = herd.left(id);
    // An ox that has just been won or lost goes over when the picture goes to his face, and not while it is being driven.
    const pair = left ?? (id === current.selfId || current.latest ? YOKES[team].coats : null);
    if (pair && !taunt.waits()) model.yoke(pair);
    const finish = prize === GARLAND ? arrival(current, id) : null;
    model.light(night);
    model.sign(signOf(current, id));
    model.dress(lookOf(current, id), prize, finish && winnings(current));
    const view: Shown = { ...current.view(rider, t), team };
    const { along, side } = place(track, view);
    view.on = groundAt(track, along, side);
    // The oxen stand while a race is paused, instead of running on the spot.
    if (paused) view.speed = view.turn = 0;
    views.set(id, view);
    // Never from inside another cart. And where the own driver walks up to his, there has to be room.
    const inTheWay = entry.isOn() ? isBeside(current, view) : pose > 0.5 && awayFrom(view, camera.position.x, camera.position.z) < (film > 0.5 ? 3.2 : 4.5);
    model.object.visible = id === current.selfId || id === taunt.who() || !inTheWay;
    const calls = !paused && (id === current.selfId ? own.urge : rider.input.urge) && view.lap <= current.heat.laps;
    const mine = id === current.selfId;
    const close = id === taunt.who();
    model.play(mine ? entry.act() : close ? taunt.act() : null);
    const far = afar.has(id);
    model.simplify(afar.size > 0 && !mine, far);
    // Those further away move their legs in every other picture.
    const passed = (owed.get(id) ?? 0) + dt;
    const skips = far && (pictures + rider.slot) % 2 > 0;
    owed.set(id, skips ? passed : 0);
    if (skips) {
      model.glide(view);
      continue;
    }
    const deeds = model.update(view, passed, heightAt, rough && underfoot(rough, track, view), calls, close ? taunt.joy() : Number(finish !== null && current.heat.clock - finish < WAVING));
    if (deeds.crack) {
      sound.crack(deeds.crack);
      dust.puff(deeds.crack);
    }
    if (far) continue;
    deeds.steps.forEach(() => sound.hoof(id, view, mine));
    deeds.blows.forEach((force, i) => force && sound.thump(deeds.wheels[i], force, mine));
    if (mine && deeds.air && (deeds.tired > 0.1 || view.speed > 6)) sound.breathe(deeds.air > 0, deeds.tired);
    feelFence(id, view, deeds, mine);
    view.shaking = deeds.shaking;
    if (mine) thrown = deeds.bounce;
    // Close to the camera it has to be softer, and less where the wind blows it into his face.
    const near = close || (mine && entry.isOn());
    if (smoking && model.smokes() && !(near && track.bank && Math.random() < 0.7)) dust.smoke(model.ember(ember), near ? 2 : 1);
    dust.kick(view, deeds, dt, !!track.mud);
    if (!paused) feelKnock(id, view, mine);
  }
  dust.update(dt, track.bank ? BREEZE : 0, sunlight?.color ?? 0xffffff, night);
  land?.serve?.([...views.values()], dt);
  return views;
}

/** 1 when the left fence is nearer, otherwise -1. */
function nearerFence(track: Track, cart: CartState): number {
  const { along, side } = place(track, cart);
  return fenceAt(track, along, -1) + side > fenceAt(track, along, 1) - side ? -1 : 1;
}

let ghostModel: ReturnType<typeof createCartModel> | null = null;

/** Moves the ghost along, if there is one. Returns what is shown of it. */
function drawGhost(current: Prediction, own: CartState, t: number, dt: number, paused: boolean): CartState | null {
  const { ghost, heat, running } = current;
  const clock = heat.clock + t - 1;
  // It dissolves once it is home.
  const left = ghost && running ? 1 - Math.max(0, clock - ghost.time) / TICK_RATE : 0;
  if (ghostModel && (left <= 0 || ghostModel.kind !== ghost!.kind)) {
    world.scene.remove(ghostModel.object);
    ghostModel.dispose();
    ghostModel = null;
  }
  if (!ghost || left <= 0) return null;
  if (!ghostModel) world.scene.add((ghostModel = createCartModel(PAINTS[0], ghost.kind, 3, true)).object);
  const view = haunt(ghost, current.track, clock);
  if (paused) view.speed = 0;
  const { heightAt, rough } = land ?? {};
  ghostModel.update(view, dt, heightAt, rough && underfoot(rough, current.track, view));
  // Before the start it stands where the player's own driver is getting on.
  ghostModel.object.visible = !entry.isOn();
  // Right around the player it would only be in the way.
  const near = Math.hypot(view.x - own.x, view.z - own.z);
  ghostModel.fade(Math.min(1, left) * Math.min(1, Math.max(0.3, (near - 2) / 5)));
  return view;
}

let lastFrame = performance.now();
let pending = 0;
/** Whether the menu was open in the last frame. */
let reading = true;
renderer.setAnimationLoop((now: number) => {
  // Cap the catch-up so returning to a background tab does not fast-forward.
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (race.track !== laid || land !== landOf(laid)) {
    laid = race.track;
    land = landOf(laid);
    hud.setTrack(laid);
    land?.setMud?.(laid.mud);
    // Those made for a number of friends that nobody needs any more only take up room.
    for (const [key, { object }] of lands) {
      if (key === landKey(parseInt(key)) || isNeeded(key) || object === land?.object) continue;
      lands.delete(key);
      object.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
    }
  }
  world.show(land);
  if (land) sound.visit(land.places);
  for (const start of starts(race)) void fetchLand(...start);
  if (race.self) {
    // Friends keep racing while one of them reads the menu; the computer waits.
    const covered = menu.isCovered();
    const paused = race instanceof ComputerRace && (menu.isOpen() || covered || entry.holds());
    if (!paused) pending += dt;
    const inputs: CartInput[] = [];
    while (pending >= STEP) {
      own = readInput();
      if (race.running && race.heat.clock > -3 * TICK_RATE && race.self.cart.lap <= race.heat.laps) coach.tick(race.self.cart, own, race.heat.clock, race.track);
      const input = helping && usingAuto() ? steady(race.track, own, race.self.cart) : own;
      const { clock } = race.heat;
      const waiting = race.self.cart.called !== AWAY;
      race.tick(input);
      toll.note(race, input);
      if (waiting && race.running && race.self.cart.called === AWAY && leap(clock) > 0) {
        hud.toast(t('উড়াল শুরু!'));
        voices.cheer();
      }
      inputs.push(input);
      pending -= STEP;
    }
    if (inputs.length) connection?.send(inputs);
    race.smooth(dt);

    const { self } = race;
    const { heightAt, night } = land ?? {};
    if (menu.isOpen()) {
      const early = entry.holds();
      entry.end();
      if (early && race.running) greetRace(false);
      // Whoever is ready gets onto their cart while the others are still coming.
    } else if (reading && race.latest && !race.running) entry.begin();
    reading = menu.isOpen();
    if (!race.heat.started) lane = nearerFence(race.track, self.cart);
    entry.update(self.cart, lane, heightAt?.(self.cart.x, self.cart.z) ?? 0, (out) => models.get(race.selfId)?.ember(out) ?? out, covered ? 0 : dt);
    if (menu.isOpen()) taunt.end();
    taunt.update(dt);
    const afar = distant(race);
    const views = drawCarts(race, pending / STEP, dt, paused, afar);
    const view = views.get(race.selfId)!;
    const spirit = drawGhost(race, view, pending / STEP, dt, paused);
    const posing = menu.isOpen() || results.isOpen();
    if (menu.isOpen()) finale.end();
    finale.update(view, dt);
    document.documentElement.classList.toggle('posing', posing);
    const yaw = updateCamera(view, posing, dt);
    entry.film(camera);
    const star = views.get(taunt.who());
    if (star) taunt.film(camera, star, heightAt?.(star.x, star.z) ?? 0);
    hosts.settle(race.track, -lane, heightAt, night);
    hosts.visit((mama.isOn() && (finale.isOn() || results.isOpen()) && models.get(race.selfId)?.seat) || null);
    hosts.update(dt, {
      speaker: mama.speaker(), mood: mama.mood(), antic: mama.sulks() ? 'sulk' : entry.antic(), cart: view, camera, thrill: mama.thrill(),
    });
    sound.update([...views].filter(([id]) => !afar.has(id)), race.selfId, yaw, menu.isOpen(), finale.joy(), mama.thrill(), dt);
    if (!paused) voices.update(race, views, own, prizeOf(race, race.selfId), dt);
    if (posing && !star) voices.hush();
    voices.draw(race.selfId, (id) => models.get(id)?.crown, camera, dt);
    const startled = world.follow((star ?? view).x, (star ?? view).z, star ? star.cartHeading + Math.PI : yaw, dt, Math.max(finale.joy(), 0.5 * mama.thrill()), !!star);
    if (startled) sound.flutter(startled);
    const at = locate(race.track, self.cart.x, self.cart.z);
    const facing = Math.sin(self.cart.heading) * at.tx + Math.cos(self.cart.heading) * at.tz;
    const text = news(race);
    const backwards = facing < -0.3 && self.cart.speed > 1.5;
    hud.update(race, backwards, text, own.urge, spirit);
    if (!paused) mama.follow(race, view.on, backwards, land?.places.crowds ?? [], dt);
    mama.update(dt, posing, paused && race.heat.started && self.cart.lap <= race.heat.laps);
    if (race.running && !paused) followRace(race, view, text);
    menu.showRace(race, text, arriving, (id) => nameOf(race, id), (id) => teamOn(race, id), herd.won() > 0);
    reportHere(race);
    reportReady(race);
    if (self.cart.speed > 1) quality.frame(dt);
    const best = self.cart.bestLapTicks ? t('সেরা পাক {time}', { time: formatTime(self.cart.bestLapTicks) }) : '';
    menu.setRecord(best, quality.summary());
  }
  renderer.render(world.scene, camera);
});
