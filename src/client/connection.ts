import { Client } from '@colyseus/sdk';
import { packInput, ROOM_CODE, ROOM_FULL, ROOM_NAME, SERVER_PORT, type RiderSnapshot, type Snapshot } from '../net/protocol.ts';
import type { CartInput, CartState } from '../sim/cart.ts';

export interface Connection {
  send(inputs: CartInput[]): void;
  setReady(round: number, ready: boolean): void;
  setSeats(seats: number): void;
  setLaps(laps: number): void;
  setRoad(road: number): void;
  setKind(kind: number): void;
  setLook(look: number): void;
  setName(name: string): void;
  leave(): void;
}

/** Tells the server it is still us when a lost connection comes back. */
const key = crypto.getRandomValues(new Uint32Array(4)).join('-');

export const isFull = (error: unknown) => (error as { code?: number }).code === ROOM_FULL;

/** Whether this page was opened from an invite link. */
export const invited = () => ROOM_CODE.test(location.hash.slice(1));

/** Takes the room code out of the address, so a reload does not go back there. */
export const forgetRoom = () => history.replaceState(null, '', location.pathname + location.search);

/** The room code lives in the URL hash, so the page address is the invite link. */
export function roomCode(): string {
  const current = location.hash.slice(1);
  if (ROOM_CODE.test(current)) return current;
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const code = Array.from(bytes, (b) => (b % 36).toString(36)).join('');
  history.replaceState(null, '', `#${code}`);
  return code;
}

/** Simulates a bad connection: `?lag=150&jitter=40` adds a 150 ms round trip plus up to 40 ms each way. */
function delayLine(): (deliver: () => void) => void {
  const query = new URLSearchParams(location.search);
  const lag = Number(query.get('lag')) || 0;
  const jitter = Number(query.get('jitter')) || 0;
  if (!lag && !jitter) return (deliver) => deliver();
  let lastDue = 0;
  return (deliver) => {
    // Never overtake an earlier message; WebSockets keep their order.
    lastDue = Math.max(lastDue, performance.now() + lag / 2 + Math.random() * jitter);
    setTimeout(deliver, lastDue - performance.now());
  };
}

type FlatRider = CartState & CartInput & Omit<RiderSnapshot, 'input' | 'cart'>;
type FlatRace = Omit<Snapshot, 'riders'> & { riders: Map<string, FlatRider> };

function readSnapshot({ round, running, over, clock, road, nextRoad, picker, mud, laps, nextLaps, rain, seats, host, wait, riders: flat }: FlatRace): Snapshot {
  const riders: Snapshot['riders'] = new Map();
  flat.forEach((r, id) => {
    riders.set(id, {
      slot: r.slot,
      ack: r.ack,
      session: r.session,
      name: r.name,
      ready: r.ready,
      finish: r.finish,
      look: r.look,
      prize: r.prize,
      wins: r.wins,
      input: { throttle: r.throttle, brake: r.brake, steer: r.steer, urge: r.urge, reset: false },
      cart: {
        kind: r.kind, mud: r.mud,
        shoveX: r.shoveX, shoveZ: r.shoveZ, jolt: r.jolt, shelter: r.shelter, ate: r.ate, chew: r.chew, called: r.called,
        x: r.x, z: r.z, heading: r.heading, speed: r.speed, turn: r.turn,
        cartHeading: r.cartHeading, cartSpin: r.cartSpin, tilt: r.tilt,
        stamina: r.stamina, winded: r.winded, offRoad: r.offRoad,
        lap: r.lap, nextCheckpoint: r.nextCheckpoint,
        lapTicks: r.lapTicks, lastLapTicks: r.lastLapTicks, bestLapTicks: r.bestLapTicks,
      },
    });
  });
  return { round, running, over, clock, road, nextRoad, picker, mud, laps, nextLaps, rain, seats, host, wait, riders };
}

export async function connect(
  code: string,
  /** `seats`, `laps` and `road` only count for whoever opens the room. */
  player: { name: string; seats: number; laps: number; road: number; kind: number; look: number },
  onSnapshot: (snapshot: Snapshot, selfId: string) => void,
  onClosed: () => void,
): Promise<Connection> {
  // In development Vite serves the page, and the race server runs on its own port.
  const server = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${SERVER_PORT}` : location.origin;
  const client = new Client(server);
  const room = await client.joinOrCreate<FlatRace>(ROOM_NAME, { code, key, ...player });
  room.reconnection.enabled = false;
  const [incoming, outgoing] = [delayLine(), delayLine()];
  let open = true;
  room.onStateChange((state) => {
    const snapshot = readSnapshot(state);
    const self = [...snapshot.riders].find(([, r]) => r.session === room.sessionId)?.[0];
    if (self) incoming(() => open && onSnapshot(snapshot, self));
  });
  room.onLeave(() => {
    if (open) onClosed();
    open = false;
  });
  return {
    send(inputs) {
      const message = inputs.map(packInput);
      outgoing(() => open && room.send('input', message));
    },
    setReady: (round, ready) => open && room.send('ready', { round, ready }),
    setSeats: (seats) => open && room.send('seats', seats),
    setLaps: (laps) => open && room.send('laps', laps),
    setRoad: (road) => open && room.send('road', road),
    setName: (name) => open && room.send('name', name),
    setLook: (look) => open && room.send('look', look),
    setKind: (kind) => open && room.send('kind', kind),
    leave() {
      open = false;
      void room.leave();
    },
  };
}
