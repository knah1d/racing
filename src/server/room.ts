import { Room, ServerError, type Client } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import { CODE_TAKEN, ROOM_CODE, ROOM_FULL, SEATS, TICKS_PER_CROWDED_SNAPSHOT, TICKS_PER_SNAPSHOT } from '../net/protocol.ts';
import { Race } from '../net/race.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { LAPS } from '../sim/heat.ts';
import { pickWeather } from '../sim/mud.ts';
import { ROADS } from '../sim/track.ts';

// Full-precision floats: the client replays inputs from these exact numbers.
const RiderState = schema({
  slot: t.uint8(),
  kind: t.uint8(),
  ack: t.uint32(),
  throttle: t.float32(),
  brake: t.float32(),
  steer: t.float32(),
  urge: t.boolean(),
  x: t.float32(),
  z: t.float32(),
  heading: t.float32(),
  speed: t.float32(),
  turn: t.float32(),
  cartHeading: t.float32(),
  cartSpin: t.float32(),
  tilt: t.float32(),
  stamina: t.float32(),
  winded: t.boolean(),
  offRoad: t.boolean(),
  mud: t.float32(),
  shoveX: t.float32(),
  shoveZ: t.float32(),
  jolt: t.float32(),
  shelter: t.float32(),
  ate: t.uint16(),
  chew: t.uint8(),
  called: t.int32(),
  lap: t.uint16(),
  nextCheckpoint: t.uint8(),
  lapTicks: t.uint32(),
  lastLapTicks: t.uint32(),
  bestLapTicks: t.uint32(),
  session: t.string(),
  name: t.string(),
  here: t.boolean(),
  away: t.boolean(),
  ready: t.boolean(),
  finish: t.uint32(),
  look: t.uint32(),
  prize: t.uint8(),
  wins: t.uint16(),
}, 'RiderState');

const RaceState = schema({
  round: t.uint16(),
  running: t.boolean(),
  over: t.boolean(),
  clock: t.int32(),
  road: t.uint8(),
  nextRoad: t.uint8(),
  picker: t.string(),
  mud: t.uint32(),
  laps: t.uint8(),
  nextLaps: t.uint8(),
  rain: t.boolean(),
  seats: t.uint8(),
  places: t.uint8(),
  host: t.string(),
  wait: t.uint16(),
  riders: t.map(RiderState),
}, 'RaceState');

/** How long an empty room is kept: sending the invite link can cost the host their connection, and friends take their time. */
const KEEP_EMPTY = 15 * 60 * TICK_RATE;

interface JoinOptions {
  key?: unknown;
  /** They want a room of their own, not one that happens to have the same code. */
  fresh?: unknown;
  name?: unknown;
  /** Which cart they chose. */
  kind?: unknown;
  /** What they wear. */
  look?: unknown;
  /** How many friends to wait for, how far to race and where. Only count for whoever opens the room. */
  seats?: unknown;
  laps?: unknown;
  road?: unknown;
}

export class RaceRoom extends Room {
  // Room.join decides who fits. If Colyseus did, it would open a second room with the same code.
  maxClients = 32;
  autoDispose = false;
  // One input message per tick, with headroom for bursts after a stall.
  maxMessagesPerSecond = TICK_RATE * 4;
  state = new RaceState();
  private race!: Race;
  /** The key of whoever came first. */
  private opener: string | undefined;

  /** Runs before matchmaking: without a code, Colyseus would pick any open room. */
  static async onAuth(_token: string, options: { code?: unknown }): Promise<boolean> {
    return typeof options.code === 'string' && ROOM_CODE.test(options.code);
  }

  onCreate({ seats, laps, road }: JoinOptions): void {
    this.race = new Race(typeof road === 'number' && ROADS[road] ? road : 0, SEATS.find((n) => n === seats), () => pickWeather(Math.random), LAPS.find((n) => n === laps), Math.random);
    this.onMessage('input', (client: Client, message: unknown) => this.race.receive(client.sessionId, message));
    this.onMessage('ready', (client: Client, message: { round?: unknown; ready?: unknown } | null) =>
      this.race.setReady(client.sessionId, message?.round, message?.ready));
    this.onMessage('here', (client: Client, message: { road?: unknown; away?: unknown } | null) =>
      this.race.setHere(client.sessionId, message?.road, message?.away));
    this.onMessage('seats', (client: Client, seats: unknown) => this.race.setSeats(client.sessionId, seats));
    this.onMessage('laps', (client: Client, laps: unknown) => this.race.setLaps(client.sessionId, laps));
    this.onMessage('road', (client: Client, road: unknown) => this.race.setRoad(client.sessionId, road));
    this.onMessage('kind', (client: Client, kind: unknown) => this.race.setKind(client.sessionId, kind));
    this.onMessage('look', (client: Client, look: unknown) => this.race.setLook(client.sessionId, look));
    this.onMessage('name', (client: Client, name: unknown) => this.race.rename(client.sessionId, name));
    let ticks = 0;
    let empty = 0;
    this.setFixedTimestep(() => {
      empty = this.clients.length ? 0 : empty + 1;
      if (empty > KEEP_EMPTY) void this.disconnect();
      this.race.tick();
      if (++ticks % (this.race.riders.size > 4 ? TICKS_PER_CROWDED_SNAPSHOT : TICKS_PER_SNAPSHOT) === 0) {
        this.publish();
        this.broadcastPatch();
      }
    }, TICK_RATE);
    // Patches are sent above, on whole ticks. This must come after the loop has
    // started, or Colyseus runs a second timer that swallows the loop's time.
    this.patchRate = null;
  }

  onJoin(client: Client, { key: secret, fresh, name, kind, look }: JoinOptions): void {
    const key = typeof secret === 'string' ? secret.slice(0, 64) : '';
    if (fresh === true && this.opener !== undefined && this.opener !== key) throw new ServerError(CODE_TAKEN, 'This code is taken');
    if (!this.race.join(client.sessionId, key, name, kind, look)) throw new ServerError(ROOM_FULL, 'This room is full');
    this.opener ??= key;
    this.publish();
  }

  onLeave(client: Client): void {
    this.race.leave(client.sessionId);
    this.publish();
  }

  private publish(): void {
    const { riders } = this.state;
    const { riders: latest, ...race } = this.race.snapshot();
    Object.assign(this.state, race);
    for (const id of [...riders.keys()]) if (!latest.has(id)) riders.delete(id);
    for (const [id, { input, cart, ...rest }] of latest) {
      let rider = riders.get(id);
      if (!rider) riders.set(id, (rider = new RiderState()));
      const { throttle, brake, steer, urge } = input;
      Object.assign(rider, rest, { throttle, brake, steer, urge }, cart);
    }
  }
}
