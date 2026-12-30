import { ROADS } from '../sim/track.ts';
import { t } from './text.ts';

/** The signs with the road of the next race: one in the menu, one beside the results. `pick` is called with the road chosen. */
export function createRoadSigns(pick: (road: number) => void) {
  const signs = [...document.querySelectorAll<HTMLElement>('.road.chooser')];
  let road = 0;
  for (const sign of signs) {
    sign.querySelectorAll('button').forEach((button, i) =>
      button.addEventListener('click', () => pick((road + (i ? 1 : ROADS.length - 1)) % ROADS.length)));
  }
  return {
    /** `note` goes below the name. Only somebody who `may` pick gets arrows. */
    show(next: number, note: string, may: boolean) {
      road = next;
      for (const sign of signs) {
        const [name, below] = [sign.querySelector('b')!, sign.querySelector('span')!];
        if (name.textContent !== t(ROADS[road].name)) name.textContent = t(ROADS[road].name);
        if (below.textContent !== note) below.textContent = note;
        for (const button of sign.querySelectorAll('button')) button.disabled = !may;
      }
    },
    hang(inMenu: boolean, inResults: boolean) {
      [inMenu, inResults].forEach((here, i) => (signs[i].hidden = !here));
    },
  };
}
