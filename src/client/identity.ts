// Who is who: the one place that says what a driver is called. The board, the lists, the man on the mike,
// ফুলি and the crowd all ask here, so nobody ever goes by two names.
import type { Prediction } from '../net/prediction.ts';
import { t } from './text.ts';

/** `own` is the name on this phone, and `writing` whether it is just being written. */
export function createIdentity(own: () => string, writing: () => boolean) {
  /** The name on the back of a cart. Empty for a friend who has not given one yet. */
  const signOf = ({ selfId, latest, names }: Prediction, id: string): string => {
    // In a room the server has the last word, as two friends may have chosen the same.
    const agreed = latest?.riders.get(id)?.name ?? '';
    if (id === selfId) return (!writing() && agreed) || own();
    return latest ? agreed : t(names.get(id) ?? '');
  };
  return {
    signOf,
    /** What to call somebody in a list. Whoever has no name goes by the colour of their cart. */
    nameOf: (race: Prediction, id: string) => signOf(race, id) || t(race.names.get(id) ?? ''),
  };
}
