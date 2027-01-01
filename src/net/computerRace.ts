// A race against the computer. It runs on the player's own phone and needs no server.
import { createCart, NO_INPUT, TICK_RATE, type CartInput } from '../sim/cart.ts';
import { luck, Recorder, type Ghost, type Setting } from '../sim/ghost.ts';
import { Heat, LAPS, raceStep, raceTogether } from '../sim/heat.ts';
import { withMud } from '../sim/mud.ts';
import { CHARACTERS, headStart, Rival, TOP_LEVEL } from '../sim/rivals.ts';
import { ROADS } from '../sim/track.ts';
import { Prediction } from './prediction.ts';

/** A race against one of the rivals alone, for one of his oxen. */
export interface Duel {
  rival: string;
  /** How many metres he starts ahead. */
  ahead: number;
  /** How well he drives, as a level. */
  strength: number;
  /** Which of the TEAMS he has left. */
  team: number;
}

export class ComputerRace extends Prediction {
  private readonly called: ReadonlyMap<string, string>;
  private readonly rivals = new Map<string, Rival>();
  readonly setting: Setting;
  readonly duel: Duel | null;
  private readonly recorder: Recorder;

  /** `kind` is the player's cart and `team` are the oxen in front of it. `ghost` drives along, but touches nobody. */
  constructor(setting: Setting, kind = 0, ghost: Ghost | null = null, team = 0, duel: Duel | null = null) {
    const { track } = ROADS[setting.road];
    super(withMud(track, setting.mud), 'you');
    this.setting = setting;
    this.ghost = ghost;
    this.duel = duel;
    this.recorder = new Recorder(this.track);
    const random = luck(setting.form);
    const ahead = duel?.ahead ?? headStart(setting.road, setting.level);
    CHARACTERS.forEach((character, slot) => {
      if (duel && duel.rival !== character.id) return;
      // Alone with the player he waits beside them.
      const place = duel ? CHARACTERS.length - 1 : slot;
      this.add(character.id, slot, createCart(track, place, character.kind, ahead, duel?.team), { ...NO_INPUT });
      this.rivals.set(character.id, new Rival(character, duel?.strength ?? setting.level, setting.road, random));
    });
    // From the back row the player sees everyone they have to pass.
    this.add(this.selfId, CHARACTERS.length, createCart(track, CHARACTERS.length, kind, 0, team), { ...NO_INPUT });
    this.called = new Map([...CHARACTERS.map(({ id, name }) => [id, name] as const), [this.selfId, 'তুমি']]);
    this.heat = new Heat(this.track, this.riders, LAPS[0]);
  }

  override get names(): ReadonlyMap<string, string> {
    return this.called;
  }

  override get running(): boolean {
    return true;
  }

  /** What the player just drove, to race against later. Null until the finish. */
  recording(name = ''): Ghost | null {
    const { cart } = this.self!;
    const time = this.heat.finished.get(this.selfId);
    return time === undefined ? null : this.recorder.ghost(this.setting, cart, time, name);
  }

  override tick(input: CartInput): void {
    const { clock, started } = this.heat;
    const carts = [...this.riders.values()].map(({ cart }) => cart);
    // Everyone decides before anyone moves, so nobody reacts to the future.
    for (const [id, rider] of this.riders) {
      const others = carts.filter((cart) => cart !== rider.cart);
      const rival = this.rivals.get(id);
      if (!rival) rider.input = input;
      else if (started) rider.input = rival.drive(this.track, rider.cart, others, this.heat.laps);
    }
    for (const rider of this.riders.values()) {
      rider.previous = { ...rider.cart };
      raceStep(rider.cart, rider.input, clock, this.track, this.heat.laps);
    }
    raceTogether(this.track, carts, clock, this.heat.laps);
    this.heat.tick(this.riders);
    this.recorder.note(this.self!.cart, this.heat.clock);
  }
}

/** Ticks that count as one level more when someone wins by them. */
const CLEAR = 3 * TICK_RATE;

/** Winning makes the next race harder, an easy win much harder, and being left behind makes it easier. `lead` is in ticks: how far ahead of the second the winner was; below zero, how far behind the winner the player came in. Above the top level every win is one more, and a lost race waits to be won: `again` says whether it still does. */
export function nextLevel(level: number, place: number, drivers: number, lead: number, again: boolean): number {
  if (place === 1 && level >= TOP_LEVEL) return level + 1;
  if (level > TOP_LEVEL) return again ? level : level - 1;
  const change = place === 1 ? 1 + Math.min(3, Math.floor(lead / CLEAR)) : place === drivers ? -2 : place > 2 || lead < -CLEAR ? -1 : 0;
  return Math.min(TOP_LEVEL, Math.max(1, level + change));
}
