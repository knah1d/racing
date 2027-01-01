import { Client, ErrorCode } from '@colyseus/sdk';
import { CODE_TAKEN, packInput, ROOM_CODE, ROOM_FULL, ROOM_NAME, SERVER_PORT, type RiderSnapshot, type Snapshot } from '../net/protocol.ts';
import type { CartInput, CartState } from '../sim/cart.ts';

export interface Connection {
  send(inputs: CartInput[]): void;
  /** `road` is the one that is ready on the screen, -1 for none; `away` when the page is not being looked at. */
  setHere(road: number, away: boolean): void;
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

const isCode = (code: number) => (error: unknown) => (error as { code?: number }).code === code;
export const isFull = isCode(ROOM_FULL);
/** Strangers already use the code that this page made up. */
export const isTaken = isCode(CODE_TAKEN);
/** There is no room with the code that was typed in. */
export const isMissing = isCode(ErrorCode.MATCHMAKE_INVALID_CRITERIA);

/** Whether this page was opened from an invite link. */
export const invited = () => ROOM_CODE.test(location.hash.slice(1));

/** Takes the room code out of the address, so a reload does not go back there. */
export const forgetRoom = () => history.replaceState(null, '', location.pathname + location.search);

/** Puts a code in the address, which makes that the invite link. Without one it makes one up. */
export function enterCode(code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0')): void {
  history.replaceState(null, '', `#${code}`);
}
const roomCode = () => location.hash.slice(1);
/** The code if it is one to tell a friend, or nothing. */
export const roomNumber = () => (/^\d{4}$/.test(roomCode()) ? roomCode() : '');

/** How to get into a room. `made`: with a code this page made up. `typed`: with one that a friend has told. */
export type Way = 'made' | 'typed' | 'again';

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

/** Where the races among friends run: at VITE_SERVER if the page was built for a server elsewhere, else where the page came from. In development Vite serves the page, and the race server runs on its own port. */
const server = (): string => import.meta.env.VITE_SERVER || (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${SERVER_PORT}` : location.origin);

/** A free server sleeps when nobody is there, and takes a minute to wake up. Once the page came from it, so that it was awake by the time friends met. */
export function wakeServer(): void {
  if (import.meta.env.VITE_SERVER) fetch(server(), { method: 'HEAD', mode: 'no-cors' }).catch(() => {});
}

type FlatRider = CartState & CartInput & Omit<RiderSnapshot, 'input' | 'cart'>;
type FlatRace = Omit<Snapshot, 'riders'> & { riders: Map<string, FlatRider> };

function readSnapshot({ round, running, over, clock, road, nextRoad, picker, mud, laps, nextLaps, rain, seats, places, host, wait, riders: flat }: FlatRace): Snapshot {
  const riders: Snapshot['riders'] = new Map();
  flat.forEach((r, id) => {
    riders.set(id, {
      slot: r.slot,
      ack: r.ack,
      session: r.session,
      name: r.name,
      here: r.here,
      away: r.away,
      ready: r.ready,
      finish: r.finish,
      look: r.look,
      prize: r.prize,
      wins: r.wins,
      input: { throttle: r.throttle, brake: r.brake, steer: r.steer, urge: r.urge, reset: false },
      cart: {
        // Among friends all oxen are equally strong.
        kind: r.kind, team: 0, mud: r.mud,
        shoveX: r.shoveX, shoveZ: r.shoveZ, jolt: r.jolt, shelter: r.shelter, ate: r.ate, chew: r.chew, called: r.called,
        x: r.x, z: r.z, heading: r.heading, speed: r.speed, turn: r.turn,
        cartHeading: r.cartHeading, cartSpin: r.cartSpin, tilt: r.tilt,
        stamina: r.stamina, winded: r.winded, offRoad: r.offRoad,
        lap: r.lap, nextCheckpoint: r.nextCheckpoint,
        lapTicks: r.lapTicks, lastLapTicks: r.lastLapTicks, bestLapTicks: r.bestLapTicks,
      },
    });
  });
  return { round, running, over, clock, road, nextRoad, picker, mud, laps, nextLaps, rain, seats, places, host, wait, riders };
}

export async function connect(
  way: Way,
  /** `seats`, `laps` and `road` only count for whoever opens the room. */
  player: { name: string; seats: number; laps: number; road: number; kind: number; look: number },
  onSnapshot: (snapshot: Snapshot, selfId: string) => void,
  onClosed: () => void,
): Promise<Connection> {
  const client = new Client(server());
  const options = { code: roomCode(), key, fresh: way === 'made', ...player };
  // A wrong code must not open an empty room, where somebody would wait forever.
  const room = await client[way === 'typed' ? 'join' : 'joinOrCreate']<FlatRace>(ROOM_NAME, options);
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
    setHere: (road, away) => open && room.send('here', { road, away }),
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
