import type { PredictedRider } from '../net/prediction.ts';
import { pressReset, setActive, usingTouch } from './input.ts';
import { cssPaint } from './paint.ts';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Fills the screen sideways. iPhones refuse both, so this may quietly do nothing. */
async function fillScreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Not in every browser, and missing from TypeScript's types.
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch {
    // Play on in the browser window.
  }
}

/** The start screen, which doubles as the pause menu, and the "turn your phone" screen. */
export function createMenu(toast: (text: string) => void) {
  const menu = el<HTMLDialogElement>('menu');
  const [status, list, invite, reset, turn, record] =
    ['status', 'riders', 'invite', 'reset', 'turn', 'record'].map((id) => el(id));
  const play = el<HTMLButtonElement>('play');
  const upright = matchMedia('(orientation: portrait)');
  let uprightAllowed = false;
  let started = false;
  let names = new Map<string, string>();

  const update = () => {
    turn.hidden = menu.open || uprightAllowed || !usingTouch() || !upright.matches;
    setActive(!menu.open && turn.hidden);
  };
  const open = () => {
    if (menu.open) return;
    menu.showModal();
    update();
  };

  play.addEventListener('click', () => menu.close());
  // Esc would close the menu before there is a road to drive on.
  menu.addEventListener('cancel', (e) => play.disabled && e.preventDefault());
  menu.addEventListener('close', () => {
    started = true;
    play.textContent = 'Continue';
    reset.hidden = false;
    if (usingTouch()) void fillScreen();
    update();
  });
  reset.addEventListener('click', () => {
    pressReset();
    menu.close();
  });
  el('open-menu').addEventListener('click', open);
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || menu.open) return;
    e.preventDefault();
    open();
  });
  el('stay-upright').addEventListener('click', () => {
    uprightAllowed = true;
    update();
  });
  upright.addEventListener('change', update);
  // Leaving the app or the full screen pauses, so nobody comes back to a runaway cart.
  document.addEventListener('visibilitychange', () => document.hidden && started && open());

  invite.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}${location.hash}`;
    try {
      if (usingTouch() && navigator.share) {
        await navigator.share({ title: document.title, text: 'আয়, গরুর গাড়ি দৌড়াই!', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      invite.textContent = 'Link copied';
      setTimeout(() => (invite.textContent = 'Invite friends'), 2000);
    } catch (error) {
      // Closing the share sheet is not a failure.
      if ((error as Error).name === 'AbortError') return;
      prompt('Copy this link:', url);
    }
  });

  menu.showModal();
  update();

  return {
    isOpen: () => menu.open,
    addSoundButton(sound: { isOn: () => boolean; toggle: () => void }) {
      const button = el('sound');
      const label = () => (button.textContent = sound.isOn() ? 'Sound: on' : 'Sound: off');
      button.addEventListener('click', () => {
        sound.toggle();
        label();
      });
      label();
      button.hidden = false;
    },
    /** Shows the finished share of the download, 0..1. At 1 the race can start. */
    setLoading(share: number) {
      play.disabled = share < 1;
      play.textContent = share < 1 ? `Loading ${Math.floor(share * 100)}%` : 'Start';
      if (share === 1) play.focus();
    },
    setStatus(text: string, canInvite: boolean) {
      status.textContent = text;
      invite.hidden = !canInvite;
      if (started) toast(text);
    },
    setRecord(text: string) {
      record.hidden = !text;
      record.textContent = text;
    },
    showRiders(riders: Map<string, PredictedRider>, selfId: string) {
      const sorted = [...riders].sort(([, a], [, b]) => a.slot - b.slot);
      const now = new Map(sorted.map(([id, { slot }]) => [id, `Driver ${slot + 1}`]));
      if ([...now].join() === [...names].join()) return;
      if (names.size) {
        for (const [id, name] of now) if (!names.has(id)) toast(`${name} joined`);
        for (const [id, name] of names) if (!now.has(id)) toast(`${name} left`);
      }
      names = now;
      list.replaceChildren(...sorted.map(([id, { slot }]) => {
        const item = document.createElement('li');
        item.textContent = `${now.get(id)}${id === selfId ? ' (you)' : ''}`;
        item.style.setProperty('--paint', cssPaint(slot));
        return item;
      }));
    },
  };
}
