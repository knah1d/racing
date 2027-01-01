// A room of friends: who sits in it, when the race starts, and the authoritative race
// itself. No sockets or timers here, so tests can run it in simulated time; room.ts
// connects it to real players.
import { createInRow, KINDS, NO_INPUT, TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import { COUNTDOWN, Heat, LAPS, raceStep, raceTogether } from '../sim/heat.ts';
import { staysDry } from '../sim/mud.ts';
import { CHARACTERS, Rival } from '../sim/rivals.ts';
import { ROADS, type Track } from '../sim/track.ts';
import { byWorth, friendsTrack } from './line.ts';
import { cleanLook, prizes } from './attire.ts';
import { nameAmong } from './names.ts';
import { CLOSING, SEATS, unpackInput, type Snapshot } from './protocol.ts';

/** How long to assume a silent rider still holds the same keys. */
const MAX_GUESSES = 15;
/** Early inputs worth keeping. A longer backlog only adds delay to the controls. */
const MAX_QUEUE = 6;
const RETIME_TICKS = TICK_RATE / 2;
/** 3, 2, 1: how long the first race takes to start once every friend is ready. */
export const ALL_READY = 3 * TICK_RATE;
/** Between races, once half the room is ready, the others get this long. */
export const PATIENCE = 20 * TICK_RATE;
/** Ends a race that nobody drives. */
const LONGEST = 10 * 60 * TICK_RATE;
/** How well the computer drives for somebody who dropped out. */
const STAND_IN_LEVEL = 6;

interface Rider {
  /** Decides the paint. */
  slot: number;
  /** Where in the row they start. */
  place: number;
  /** The connection that drives this cart; empty while the computer does. */
  session: string;
  /** Secret of the player's open page, to give them their own cart back. */
  key: string;
  name: string;
  /** The road that is ready on their screen, or -1. */
  road: number;
  away: boolean;
  ready: boolean;
  standIn: Rival | null;
  /** The cart they chose for the next race. */
  kind: number;
  look: number;
  prize: number;
  cart: CartState;
  /** Inputs received but not yet simulated. */
  queue: CartInput[];
  held: CartInput;
  /** Inputs received and dealt with. */
  received: number;
  /** Ticks simulated with a guess because the real input was late. */
  guesses: number;
  /** Ticks to sit still, so a slower connection's inputs arrive in time again. */
  pause: number;
  /** Ticks spent paused. Only these may be caught up, so nobody can speed up time. */
  spare: number;
  lowestQueue: number;
  lowestGuesses: number;
}

/** The part of a rider that belongs to one connection. */
const freshLink = () => ({
  road: -1,
  away: false,
  standIn: null,
  queue: [],
  held: { ...NO_INPUT },
  received: 0,
  guesses: 0,
  pause: 0,
  spare: 0,
  lowestQueue: Infinity,
  lowestGuesses: Infinity,
});

export class Race {
  readonly riders = new Map<string, Rider>();
  seats: number;
  /** How many the ground at the start of this race is made for. */
  places: number;
  round = 0;
  running = false;
  over = false;
  private heat: Heat;
  private wait = 0;
  /** Counting down to the first race, which is off again if somebody leaves or goes back to the menu. */
  private gathering = false;
  private road: number;
  private nextRoad: number;
  /** The road, with the mud of this race. */
  private track: Track;
  private readonly weather: () => number;
  private mud: number;
  /** The weather of the race after this one, so that everybody can choose a cart for it. */
  private nextMud: number;
  /** The weather that came with the race now on. */
  private thisMud = 0;
  /** What the host has chosen for the race after this one. */
  private nextLaps: number;
  /** The key of whoever came first. */
  private opener: string | undefined;
  private ticks = 0;
  /** The places of the longest row, in the order in which they are given out before the first race. */
  private readonly lot: readonly number[];
  /** Races won, by the key of the player, so that coming back does not lose them. */
  private readonly wins = new Map<string, number>();

  /** `weather` gives the mud seed for each new race, and `luck` decides who stands where in the first one. */
  constructor(road = 0, seats: number = SEATS[0], weather: () => number = () => 0, laps: number = LAPS[1], luck: () => number = () => 0) {
    this.weather = weather;
    this.lot = Array.from({ length: SEATS.at(-1)! }, (_, place) => ({ place, drawn: luck() })).sort((a, b) => a.drawn - b.drawn).map(({ place }) => place);
    this.road = this.nextRoad = road;
    this.nextMud = weather();
    this.mud = this.mudAhead;
    this.places = seats;
    this.track = friendsTrack(road, this.mud, seats);
    this.seats = seats;
    this.nextLaps = laps;
    this.heat = new Heat(this.track, this.riders, laps);
  }

  /** Gives a connection a cart. Returns false when the room is full. */
  join(session: string, key = '', name: unknown = '', kind: unknown = 0, look: unknown = 0): boolean {
    const riders = [...this.riders.values()];
    const own = key ? riders.find((r) => r.key === key) : undefined;
    // Between races a newcomer sends everyone to the start line, unless it is somebody coming back.
    if (this.over && !own && this.present.length < this.seats) this.lineUp();
    // Otherwise a cart without a driver is free to take: it may be the same person in another browser.
    const seat = own ?? [...this.riders.values()].find((r) => !r.session);
    if (seat) {
      Object.assign(seat, { session, key, name: this.nameFor(name, seat) || seat.name, ready: false }, freshLink());
      this.setKind(session, kind);
      this.setLook(session, look);
      return true;
    }
    if (this.riders.size >= this.seats) return false;
    this.opener ??= key;
    const taken = new Set([...this.riders.values()].map((r) => r.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    const place = this.drawn.find((n) => [...this.riders.values()].every((r) => r.place !== n))!;
    this.riders.set(session, { slot, place, session, key, name: this.nameFor(name), ready: false, kind: 0, look: 0, prize: 0, cart: createInRow(this.track, place), ...freshLink() });
    this.setKind(session, kind);
    this.setLook(session, look);
    return true;
  }

  /** During a race the computer takes over, until the player is back. */
  leave(session: string): void {
    const [id, rider] = this.find(session) ?? [];
    if (!id || !rider) return;
    if (!this.running) this.riders.delete(id);
    else Object.assign(rider, { session: '', ready: false, standIn: new Rival(CHARACTERS[2], STAND_IN_LEVEL, this.road, Math.random) });
  }

  rename(session: string, name: unknown): void {
    const rider = this.find(session)?.[1];
    if (rider) rider.name = this.nameFor(name, rider);
  }

  /** `road` is the one that is ready on their screen, if any. */
  setHere(session: string, road: unknown, away: unknown): void {
    const rider = this.find(session)?.[1];
    if (rider) Object.assign(rider, { road: typeof road === 'number' ? road : -1, away: away === true });
  }

  /** Ignored when it was meant for an earlier round. */
  setReady(session: string, round: unknown, ready: unknown): void {
    const rider = this.find(session)?.[1];
    // Nobody races under an empty board.
    if (rider && round === this.round) rider.ready = ready === true && !!rider.name;
  }

  /** For the next race; somebody who is not racing now sits in it at once. */
  setKind(session: string, kind: unknown): void {
    const [id, rider] = this.find(session) ?? [];
    if (!id || !rider || typeof kind !== 'number' || !KINDS[kind]) return;
    rider.kind = kind;
    if (!this.running || this.heat.finished.has(id)) rider.cart.kind = rider.kind;
  }

  setLook(session: string, look: unknown): void {
    const rider = this.find(session)?.[1];
    if (rider) rider.look = cleanLook(look);
  }

  /** Not to fewer than are here. */
  setSeats(session: string, seats: unknown): void {
    const allowed = SEATS.some((n) => n === seats) && (seats as number) >= this.present.length;
    if (!allowed || !this.mayChoose(session)) return;
    this.seats = seats as number;
    if (this.running) return;
    // Nobody has raced yet, so the ground can change at once. Whoever was ready still is.
    const ready = this.present.filter((r) => r.ready);
    this.lineUp();
    for (const rider of ready) rider.ready = true;
  }

  setLaps(session: string, laps: unknown): void {
    if (LAPS.some((n) => n === laps) && this.mayChoose(session)) this.nextLaps = laps as number;
  }

  setRoad(session: string, road: unknown): void {
    if (typeof road !== 'number' || !ROADS[road] || road === this.nextRoad || this.find(session)?.[0] !== this.picker) return;
    this.nextRoad = road;
    // Nobody has raced yet, so everybody can move there at once.
    if (!this.running) this.lineUp();
  }

  receive(session: string, message: unknown): void {
    const rider = this.find(session)?.[1];
    if (!rider || !Array.isArray(message)) return;
    for (const raw of message.slice(0, TICK_RATE)) {
      const input = unpackInput(raw);
      if (rider.guesses > 0) {
        // Too late: this tick was already simulated with a guess.
        rider.guesses--;
        this.skip(rider, input);
      } else {
        rider.queue.push(input);
      }
    }
    while (rider.queue.length > MAX_QUEUE) this.skip(rider, rider.queue.shift()!);
  }

  tick(): void {
    this.ticks++;
    if (this.gathering) {
      if (this.heat.clock >= 0) this.begin();
      else if (!this.allReady) this.callOff();
    }
    for (const rider of this.riders.values()) {
      if (rider.standIn) {
        const others = [...this.riders.values()].filter((r) => r !== rider).map((r) => r.cart);
        rider.held = rider.standIn.drive(this.track, rider.cart, others, this.heat.laps);
        this.step(rider);
        continue;
      }
      this.advance(rider);
      rider.lowestQueue = Math.min(rider.lowestQueue, rider.queue.length);
      rider.lowestGuesses = Math.min(rider.lowestGuesses, rider.guesses);
      if (this.ticks % RETIME_TICKS === 0) this.retime(rider);
    }
    raceTogether(this.track, [...this.riders.values()].map((r) => r.cart), this.heat.clock, this.heat.laps);
    if (this.running) {
      const first = !this.heat.finished.size;
      this.heat.tick(this.riders);
      if (first && this.heat.finished.size) this.countWin(this.heat.order()[0]);
      this.over ||= this.isOver();
    }
    if (!this.running || this.over) this.gather();
  }

  /** Puts everybody on the grid and starts the countdown. */
  start(clock = -COUNTDOWN): void {
    // The last one home gets the best place next time.
    const order = this.running ? this.heat.order().reverse() : [];
    const won = this.running ? prizes(this.heat) : new Map<string, number>();
    this.reset(order);
    for (const [id, rider] of this.riders) rider.prize = won.get(id) ?? 0;
    [this.thisMud, this.nextMud] = [this.nextMud, this.weather()];
    this.running = true;
    this.heat.clock = clock;
  }

  snapshot(): Snapshot {
    return {
      round: this.round,
      running: this.running,
      over: this.over,
      clock: this.heat.clock,
      road: this.road,
      nextRoad: this.nextRoad,
      picker: this.picker,
      mud: this.mud,
      laps: this.heat.laps,
      nextLaps: this.nextLaps,
      rain: this.mudAhead > 0,
      seats: this.seats,
      places: this.places,
      host: this.host,
      wait: this.wait,
      riders: new Map([...this.riders].map(([id, r]) => [id, {
        slot: r.slot,
        ack: r.received + r.guesses,
        input: { ...r.held },
        cart: { ...r.cart },
        session: r.session,
        name: r.name,
        here: this.isHere(r),
        away: r.away,
        ready: r.ready,
        finish: this.heat.finished.get(id) ?? 0,
        look: r.look,
        prize: r.prize,
        wins: this.wins.get(r.key || id) ?? 0,
      }])),
    };
  }

  private get present(): Rider[] {
    return [...this.riders.values()].filter((r) => r.session);
  }

  /** Whoever opened the room: sending the link often costs them their connection. While they are away, whoever has been here longest. */
  private get host(): string {
    const here = [...this.riders].filter(([, r]) => r.session);
    return (here.find(([, r]) => r.key && r.key === this.opener) ?? here[0])?.[0] ?? '';
  }

  /** Whoever came last picks the next road; before the first race it is the host. Nobody during a race. */
  private get picker(): string {
    if (!this.running) return this.host;
    return this.over ? (this.heat.order().filter((id) => this.riders.get(id)!.session).at(-1) ?? '') : '';
  }

  /** The mud of the next race. */
  private get mudAhead(): number {
    return staysDry(ROADS[this.nextRoad].track) ? 0 : this.nextMud;
  }

  /** Only the host decides about the next race, and only between races. */
  private mayChoose(session: string): boolean {
    return (!this.running || this.over) && this.find(session)?.[0] === this.host;
  }

  /** No two in a room go by the same name. */
  private nameFor(name: unknown, rider?: Rider): string {
    return nameAmong(name, [...this.riders.values()].filter((r) => r !== rider).map((r) => r.name));
  }

  private find(session: string): [string, Rider] | undefined {
    return [...this.riders].find(([, r]) => r.session === session);
  }

  /** Not when the computer drove it home for somebody who had left. */
  private countWin(id: string): void {
    const { key, session } = this.riders.get(id)!;
    if (session) this.wins.set(key || id, (this.wins.get(key || id) ?? 0) + 1);
  }

  private lineUp(): void {
    this.reset([]);
    this.running = false;
  }

  private isHere({ session, road, away }: Rider): boolean {
    return !!session && !away && road === this.nextRoad;
  }

  private get allReady(): boolean {
    return this.present.filter((r) => r.ready && this.isHere(r)).length === this.seats;
  }

  /** They are off. Being ready for the next race is something else. */
  private begin(): void {
    this.gathering = false;
    for (const rider of this.riders.values()) rider.ready = false;
  }

  /** Back to waiting, for the same race. */
  private callOff(): void {
    this.nextMud = this.thisMud;
    this.lineUp();
  }

  private get drawn(): number[] {
    return this.lot.filter((place) => place < this.places);
  }

  /** `order` is who chooses a place first. */
  private reset(order: string[]): void {
    this.round++;
    this.gathering = false;
    this.over = false;
    this.wait = 0;
    this.mud = this.mudAhead;
    this.road = this.nextRoad;
    this.places = this.seats;
    this.track = friendsTrack(this.road, this.mud, this.places);
    for (const [id, rider] of [...this.riders]) if (!rider.session) this.riders.delete(id);
    const row = order.length ? byWorth(this.places, this.road) : this.drawn;
    const all = [...order.filter((id) => this.riders.has(id)), ...[...this.riders.keys()].filter((id) => !order.includes(id))];
    all.forEach((id, i) => {
      const rider = this.riders.get(id)!;
      rider.ready = false;
      rider.place = row[i];
      rider.cart = createInRow(this.track, rider.place, rider.kind);
    });
    this.heat = new Heat(this.track, this.riders, this.nextLaps);
  }

  private isOver(): boolean {
    const { finished, clock } = this.heat;
    const here = [...this.riders].filter(([, r]) => r.session);
    if (here.length && here.every(([id]) => finished.has(id))) return true;
    return clock > Math.min(LONGEST, Math.min(...finished.values()) + CLOSING);
  }

  /** The first race starts once every friend has come and is ready, however long that takes. The next one does not wait forever for half of them. */
  private gather(): void {
    if (!this.running) {
      if (!this.allReady) return;
      this.start(-ALL_READY);
      this.gathering = true;
      // Until they say otherwise.
      for (const rider of this.riders.values()) rider.ready = true;
      return;
    }
    const { present } = this;
    const ready = present.filter((r) => r.ready).length;
    if (present.length !== this.seats || ready * 2 < this.seats) this.wait = 0;
    else if (ready === this.seats) this.start();
    else if (!this.wait) this.wait = PATIENCE;
    else if (--this.wait === 0) this.start();
  }

  private advance(rider: Rider): void {
    if (rider.pause > 0) {
      rider.pause--;
      rider.spare = Math.min(MAX_QUEUE, rider.spare + 1);
    } else if (rider.queue.length > 0) {
      this.apply(rider, rider.queue.shift()!);
    } else if (rider.received > 0) {
      if (rider.guesses < MAX_GUESSES) rider.guesses++;
      else rider.held = { ...NO_INPUT };
      this.step(rider);
    }
  }

  /** Runs twice a second. Adapts to the connection so inputs arrive neither late nor early. */
  private retime(rider: Rider): void {
    for (let i = 0; i < rider.lowestQueue && rider.queue.length > 0; i++) {
      const input = rider.queue.shift()!;
      if (rider.spare > 0) {
        rider.spare--;
        this.apply(rider, input);
      } else {
        this.skip(rider, input);
      }
    }
    if (rider.lowestGuesses < MAX_GUESSES) rider.pause = rider.lowestGuesses;
    rider.lowestQueue = Infinity;
    rider.lowestGuesses = Infinity;
  }

  private apply(rider: Rider, input: CartInput): void {
    this.skip(rider, input);
    this.step(rider);
  }

  /** Notes what the rider is holding without spending a tick on it. */
  private skip(rider: Rider, input: CartInput): void {
    rider.received++;
    rider.held = { ...input, reset: input.reset || rider.held.reset };
  }

  private step(rider: Rider): void {
    raceStep(rider.cart, rider.held, this.heat.clock, this.track, this.heat.laps);
    rider.held.reset = false;
  }
}
