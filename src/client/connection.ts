import { Client } from '@colyseus/sdk';
import { packInput, ROOM_CODE, ROOM_NAME, SERVER_PORT, type RiderSnapshot, type Snapshot } from '../net/protocol.ts';
import type { CartInput, CartState } from '../sim/cart.ts';

export interface Connection {
  id: string;
  send(inputs: CartInput[]): void;
  leave(): void;
}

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

type FlatRider = CartState & CartInput & Pick<RiderSnapshot, 'slot' | 'ack'>;

function readSnapshot(state: { riders: Map<string, FlatRider> }): Snapshot {
  const snapshot: Snapshot = new Map();
  state.riders.forEach((r, id) => {
    snapshot.set(id, {
      slot: r.slot,
      ack: r.ack,
      input: { throttle: r.throttle, brake: r.brake, steer: r.steer, urge: r.urge, reset: false },
      cart: {
        x: r.x, z: r.z, heading: r.heading, speed: r.speed, turn: r.turn,
        cartHeading: r.cartHeading, cartSpin: r.cartSpin, tilt: r.tilt,
        stamina: r.stamina, winded: r.winded, offRoad: r.offRoad,
        lap: r.lap, nextCheckpoint: r.nextCheckpoint,
        lapTicks: r.lapTicks, lastLapTicks: r.lastLapTicks, bestLapTicks: r.bestLapTicks,
      },
    });
  });
  return snapshot;
}

export async function connect(
  code: string,
  onSnapshot: (snapshot: Snapshot, selfId: string) => void,
  onClosed: () => void,
): Promise<Connection> {
  // In development Vite serves the page, and the race server runs on its own port.
  const server = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${SERVER_PORT}` : location.origin;
  const client = new Client(server);
  const room = await client.joinOrCreate<{ riders: Map<string, FlatRider> }>(ROOM_NAME, { code });
  room.reconnection.enabled = false;
  const [incoming, outgoing] = [delayLine(), delayLine()];
  let open = true;
  room.onStateChange((state) => {
    const snapshot = readSnapshot(state);
    incoming(() => open && onSnapshot(snapshot, room.sessionId));
  });
  room.onLeave(() => {
    if (open) onClosed();
    open = false;
  });
  return {
    id: room.sessionId,
    send(inputs) {
      const message = inputs.map(packInput);
      outgoing(() => open && room.send('input', message));
    },
    leave() {
      open = false;
      void room.leave();
    },
  };
}
