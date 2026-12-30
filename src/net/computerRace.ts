// A race against the computer. It runs on the player's own phone and needs no server.
import { createCart, NO_INPUT, type CartInput } from '../sim/cart.ts';
import { Heat, LAPS, raceStep, raceTogether } from '../sim/heat.ts';
import { withMud } from '../sim/mud.ts';
import { CHARACTERS, Rival, TOP_LEVEL } from '../sim/rivals.ts';
import type { Track } from '../sim/track.ts';
import { Prediction } from './prediction.ts';

export class ComputerRace extends Prediction {
  private readonly called: ReadonlyMap<string, string>;
  private readonly rivals = new Map<string, Rival>();

  /** `kind` is the player's cart, `mud` the weather. */
  constructor(track: Track, level: number, random: () => number = Math.random, { kind = 0, mud = 0 } = {}) {
    super(withMud(track, mud), 'you');
    CHARACTERS.forEach((character, slot) => {
      this.add(character.id, slot, createCart(track, slot, character.kind), { ...NO_INPUT });
      this.rivals.set(character.id, new Rival(character, level, random));
    });
    // From the back row the player sees everyone they have to pass.
    this.add(this.selfId, CHARACTERS.length, createCart(track, CHARACTERS.length, kind), { ...NO_INPUT });
    this.called = new Map([...CHARACTERS.map(({ id, name }) => [id, name] as const), [this.selfId, 'তুমি']]);
    this.heat = new Heat(this.track, this.riders, LAPS[0]);
  }

  override get names(): ReadonlyMap<string, string> {
    return this.called;
  }

  override get running(): boolean {
    return true;
  }

  override tick(input: CartInput): void {
    const { clock, started } = this.heat;
    const carts = [...this.riders.values()].map(({ cart }) => cart);
    // Everyone decides before anyone moves, so nobody reacts to the future.
    for (const [id, rider] of this.riders) {
      const others = carts.filter((cart) => cart !== rider.cart);
      const rival = this.rivals.get(id);
      if (!rival) rider.input = input;
      else if (started) rider.input = rival.drive(rider.cart, others, this.heat.laps, this.track.mud);
    }
    for (const rider of this.riders.values()) {
      rider.previous = { ...rider.cart };
      raceStep(rider.cart, rider.input, clock, this.track, this.heat.laps);
    }
    raceTogether(carts, clock, this.heat.laps);
    this.heat.tick(this.riders);
  }
}

/** Winning makes the next race harder; coming last makes it a little easier. */
export function nextLevel(level: number, place: number, drivers: number): number {
  const change = place === 1 ? 1 : place === drivers ? -1 : 0;
  return Math.min(TOP_LEVEL, Math.max(1, level + change));
}
