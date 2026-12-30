import type { PredictedRider } from '../net/prediction.ts';
import { bangla } from './hud.ts';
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

/** 'choose' until the player picks who to race. */
type Mode = 'choose' | 'computer' | 'friends';

/** The start screen, which doubles as the pause menu, and the "turn your phone" screen. */
export function createMenu(toast: (text: string) => void, pick: { computer: () => void; friends: () => void }) {
  const menu = el<HTMLDialogElement>('menu');
  const [status, list, invite, reset, turn, record] =
    ['status', 'riders', 'invite', 'reset', 'turn', 'record'].map((id) => el(id));
  const play = el<HTMLButtonElement>('play');
  const [computer, friends] = [el('computer'), el('friends')];
  let mode: Mode = 'choose';
  const upright = matchMedia('(orientation: portrait)');
  let uprightAllowed = false;
  let started = false;
  let names = new Map<string, string>();

  const update = () => {
    turn.hidden = menu.open || uprightAllowed || !usingTouch() || !upright.matches;
    setActive(!menu.open && turn.hidden);
  };
  const setMode = (next: Mode) => {
    mode = next;
    // Another race has other drivers; they did not "join".
    names = new Map();
    started = false;
    play.textContent = 'শুরু';
    play.hidden = mode === 'choose';
    computer.hidden = false;
    computer.textContent = mode === 'computer' ? 'নতুন দৌড়' : 'কম্পিউটারের সাথে';
    computer.classList.toggle('main', mode === 'choose');
    friends.hidden = mode === 'friends';
    reset.hidden = true;
    if (mode !== 'friends') invite.hidden = true;
  };
  const open = () => {
    if (menu.open) return;
    menu.showModal();
    update();
  };

  play.addEventListener('click', () => menu.close());
  computer.addEventListener('click', () => {
    setMode('computer');
    pick.computer();
    menu.close();
  });
  friends.addEventListener('click', () => {
    setMode('friends');
    pick.friends();
    play.focus();
  });
  // Esc would close the menu before there is a road to drive on.
  menu.addEventListener('cancel', (e) => (play.disabled || play.hidden) && e.preventDefault());
  menu.addEventListener('close', () => {
    started = true;
    play.textContent = 'চালিয়ে যাও';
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
      invite.textContent = 'লিংক কপি হয়েছে';
      setTimeout(() => (invite.textContent = 'বন্ধুদের ডাকো'), 2000);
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
    open,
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
    /** Shows the finished share of the download, 0..1. */
    setLoading(share: number) {
      play.textContent = `আসছে ${bangla(Math.floor(share * 100))}%`;
    },
    /** Everything is there. Invited players go straight to their friends. */
    ready(invited: boolean) {
      play.disabled = false;
      setMode(invited ? 'friends' : 'choose');
      (invited ? play : computer).focus();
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
    showRiders(riders: Map<string, PredictedRider>, selfId: string, known?: ReadonlyMap<string, string>) {
      const sorted = [...riders].sort(([, a], [, b]) => a.slot - b.slot);
      const now = new Map(sorted.map(([id, { slot }]) => [id, known?.get(id) ?? `গাড়ি ${bangla(slot + 1)}`]));
      if ([...now].join() === [...names].join()) return;
      if (names.size) {
        for (const [id, name] of now) if (!names.has(id)) toast(`${name} এসেছে`);
        for (const [id, name] of names) if (!now.has(id)) toast(`${name} চলে গেছে`);
      }
      names = now;
      list.replaceChildren(...sorted.map(([id, { slot }]) => {
        const item = document.createElement('li');
        item.textContent = `${now.get(id)}${id === selfId && !known ? ' (তুমি)' : ''}`;
        item.style.setProperty('--paint', cssPaint(slot));
        return item;
      }));
    },
  };
}
