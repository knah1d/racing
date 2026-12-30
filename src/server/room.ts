import { Room, type Client } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import { MAX_RIDERS, ROOM_CODE, TICKS_PER_SNAPSHOT } from '../net/protocol.ts';
import { Race } from '../net/race.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { track } from '../sim/track.ts';

// Full-precision floats: the client replays inputs from these exact numbers.
const RiderState = schema({
  slot: t.uint8(),
  ack: t.uint32(),
  throttle: t.float32(),
  brake: t.float32(),
  steer: t.float32(),
  urge: t.boolean(),
  x: t.float64(),
  z: t.float64(),
  heading: t.float64(),
  speed: t.float64(),
  turn: t.float64(),
  cartHeading: t.float64(),
  cartSpin: t.float64(),
  tilt: t.float64(),
  stamina: t.float64(),
  winded: t.boolean(),
  offRoad: t.boolean(),
  lap: t.uint16(),
  nextCheckpoint: t.uint8(),
  lapTicks: t.uint32(),
  lastLapTicks: t.uint32(),
  bestLapTicks: t.uint32(),
}, 'RiderState');

const RaceState = schema({ riders: t.map(RiderState) }, 'RaceState');

export class RaceRoom extends Room {
  maxClients = MAX_RIDERS;
  // One input message per tick, with headroom for bursts after a stall.
  maxMessagesPerSecond = TICK_RATE * 4;
  state = new RaceState();
  private race = new Race(track);

  /** Runs before matchmaking: without a code, Colyseus would pick any open room. */
  static async onAuth(_token: string, options: { code?: unknown }): Promise<boolean> {
    return typeof options.code === 'string' && ROOM_CODE.test(options.code);
  }

  onCreate(): void {
    this.onMessage('input', (client: Client, message: unknown) => this.race.receive(client.sessionId, message));
    let ticks = 0;
    this.setFixedTimestep(() => {
      this.race.tick();
      if (++ticks % TICKS_PER_SNAPSHOT === 0) {
        this.publish();
        this.broadcastPatch();
      }
    }, TICK_RATE);
    // Patches are sent above, on whole ticks. This must come after the loop has
    // started, or Colyseus runs a second timer that swallows the loop's time.
    this.patchRate = null;
  }

  onJoin(client: Client): void {
    this.race.join(client.sessionId);
    this.publish();
  }

  onLeave(client: Client): void {
    this.race.leave(client.sessionId);
    this.publish();
  }

  private publish(): void {
    const { riders } = this.state;
    const snapshot = this.race.snapshot();
    for (const id of [...riders.keys()]) if (!snapshot.has(id)) riders.delete(id);
    for (const [id, { slot, ack, input, cart }] of snapshot) {
      let rider = riders.get(id);
      if (!rider) riders.set(id, (rider = new RiderState()));
      const { throttle, brake, steer, urge } = input;
      Object.assign(rider, { slot, ack, throttle, brake, steer, urge }, cart);
    }
  }
}
