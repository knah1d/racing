// A race against the computer. It runs on the player's own phone and needs no server.
import { autopilot } from '../sim/autopilot.ts';
import { createCart, NO_INPUT, stepCart, type CartInput } from '../sim/cart.ts';
import { Heat } from '../sim/heat.ts';
import { CHARACTERS, Rival, TOP_LEVEL } from '../sim/rivals.ts';
import type { Track } from '../sim/track.ts';
import { Prediction } from './prediction.ts';

export class ComputerRace extends Prediction {
  private readonly called: ReadonlyMap<string, string>;
  private readonly rivals = new Map<string, Rival>();

  constructor(track: Track, level: number, random: () => number = Math.random) {
    super(track, 'you');
    CHARACTERS.forEach((character, slot) => {
      this.add(character.id, slot, createCart(track, slot), { ...NO_INPUT });
      this.rivals.set(character.id, new Rival(character, level, random));
    });
    // From the back row the player sees everyone they have to pass.
    this.add(this.selfId, CHARACTERS.length, createCart(track, CHARACTERS.length), { ...NO_INPUT });
    this.called = new Map([...CHARACTERS.map(({ id, name }) => [id, name] as const), [this.selfId, 'তুমি']]);
    this.heat = new Heat(track, this.riders);
  }

  override get names(): ReadonlyMap<string, string> {
    return this.called;
  }

  override get running(): boolean {
    return true;
  }

  override tick(input: CartInput): void {
    const { finished, started } = this.heat;
    const carts = [...this.riders.values()].map(({ cart }) => cart);
    // Everyone decides before anyone moves, so nobody reacts to the future.
    if (started) {
      for (const [id, rider] of this.riders) {
        const rival = this.rivals.get(id);
        const others = carts.filter((cart) => cart !== rider.cart);
        if (rival) rider.input = rival.drive(rider.cart, others, finished.has(id));
        // Past the finish the oxen walk on by themselves.
        else rider.input = finished.has(id) ? autopilot(rider.cart, 'never', { side: 0, effort: 0.6 }) : input;
      }
    }
    for (const rider of this.riders.values()) {
      rider.previous = { ...rider.cart };
      if (started) stepCart(rider.cart, rider.input, this.track);
    }
    this.heat.tick(this.riders);
  }
}

/** Winning makes the next race harder; coming last makes it a little easier. */
export function nextLevel(level: number, place: number, drivers: number): number {
  const change = place === 1 ? 1 : place === drivers ? -1 : 0;
  return Math.min(TOP_LEVEL, Math.max(1, level + change));
}
