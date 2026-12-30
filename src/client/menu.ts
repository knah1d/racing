import type { Prediction } from '../net/prediction.ts';
import { cleanName, SEATS } from '../net/protocol.ts';
import { KINDS } from '../sim/cart.ts';
import { LAPS } from '../sim/heat.ts';
import { el, pressReset, setActive, setArrows, usingArrows, usingTouch } from './input.ts';
import { formatTime } from './hud.ts';
import { cssPaint } from './paint.ts';
import { share } from './share.ts';
import { digits, language, switchLanguage, t } from './text.ts';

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

/** Nobody to race yet, or the kind of race the player chose. */
type Mode = 'home' | 'computer' | 'friends' | 'challenge';

/** The signs beside the player's cart, which double as the pause menu, and the "turn your phone" screen. */
export function createMenu(toast: (text: string) => void, on: {
  computer: () => void;
  /** Races the lap that a friend has sent. */
  challenge: () => void;
  friends: () => void;
  home: () => void;
  seats: (seats: number) => void;
  laps: (laps: number) => void;
  name: (name: string) => void;
  kind: (kind: number) => void;
}) {
  const menu = el<HTMLDialogElement>('menu');
  const [status, list, invite, restart, reset, home, turn, record, loading] =
    ['status', 'riders', 'invite', 'restart', 'reset', 'home', 'turn', 'record', 'loading'].map((id) => el(id));
  const [play, computer] = [el<HTMLButtonElement>('play'), el<HTMLButtonElement>('computer')];
  const [title, modes, room, actions, extras, level] = [el('title'), el('modes'), el('room'), el('actions'), el('extras'), el('level')];
  const numbered = (id: string, numbers: readonly number[], choose: (n: number) => void) =>
    [...document.querySelectorAll<HTMLButtonElement>(`#${id} button`)].map((button, i) => {
      button.textContent = digits(numbers[i]);
      button.addEventListener('click', () => choose(numbers[i]));
      return button;
    });
  const seatButtons = numbered('seats', SEATS, on.seats);
  const lapButtons = numbered('laps', LAPS, on.laps);
  const name = el<HTMLInputElement>('name');
  const [carts, dress] = [el('carts'), el('dress')];
  let kind = Number(localStorage.getItem('cart'));
  if (!KINDS[kind]) kind = 0;
  const upright = matchMedia('(orientation: portrait)');
  let mode: Mode = 'home';
  let uprightAllowed = false;
  let started = false;
  let names: ReadonlyMap<string, string> = new Map();
  let shown = '';

  const update = () => {
    turn.hidden = menu.open || uprightAllowed || !usingTouch() || !upright.matches;
    document.documentElement.classList.toggle('menu-open', menu.open);
    setActive(!menu.open && turn.hidden);
  };
  const setMode = (next: Mode) => {
    mode = next;
    // Another race has other drivers; they did not "come".
    names = new Map();
    shown = '';
    started = false;
    document.documentElement.classList.toggle('friends', mode === 'friends');
    title.hidden = modes.hidden = mode !== 'home';
    room.hidden = actions.hidden = mode === 'home';
    restart.hidden = mode !== 'computer';
    invite.hidden = true;
    play.disabled = mode === 'friends';
    play.textContent = t(mode === 'friends' ? 'আমি তৈরি' : mode === 'challenge' ? 'চ্যালেঞ্জ নাও' : 'চালিয়ে যাও');
  };
  const open = () => {
    if (menu.open) return;
    menu.showModal();
    update();
  };
  const raceComputer = () => {
    setMode('computer');
    on.computer();
    menu.close();
  };

  const takeChallenge = () => {
    // The rivals are there from the start; they did not "come".
    names = new Map();
    on.challenge();
    play.textContent = t('চালিয়ে যাও');
    restart.hidden = false;
    menu.close();
  };

  play.addEventListener('click', () => (mode === 'challenge' && !started ? takeChallenge() : menu.close()));
  computer.addEventListener('click', raceComputer);
  restart.addEventListener('click', () => (mode === 'challenge' ? takeChallenge() : raceComputer()));
  el('friends').addEventListener('click', () => {
    setMode('friends');
    on.friends();
  });
  home.addEventListener('click', () => {
    setMode('home');
    on.home();
    computer.focus();
  });
  name.value = localStorage.getItem('name') ?? '';
  const setName = (raw: string) => {
    name.value = cleanName(raw);
    localStorage.setItem('name', name.value);
  };
  name.addEventListener('change', () => {
    setName(name.value);
    on.name(name.value);
  });
  name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());
  // Esc would close the menu before there is a road to drive on.
  menu.addEventListener('cancel', (e) => (mode === 'home' || play.disabled || (mode === 'challenge' && !started)) && e.preventDefault());
  menu.addEventListener('close', () => {
    started = true;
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

  invite.addEventListener('click', () => void share(invite, t('আয়, গরুর গাড়ি দৌড়াই!'), `${location.origin}${location.pathname}${location.hash}`));

  const showKind = () => {
    el('cart-name').textContent = t(KINDS[kind].name);
    el('cart-trait').textContent = t(KINDS[kind].trait);
  };
  for (const [id, step] of [['cart-before', KINDS.length - 1], ['cart-after', 1]] as const) {
    el(id).addEventListener('click', () => {
      kind = (kind + step) % KINDS.length;
      localStorage.setItem('cart', String(kind));
      showKind();
      on.kind(kind);
    });
  }
  showKind();

  /** A word that says how something is set, and changes it when touched. */
  const addSwitch = (id: string, word: () => string, flip: () => void) => {
    const button = el(id);
    const label = () => (button.textContent = word());
    button.addEventListener('click', () => {
      flip();
      label();
    });
    label();
  };
  addSwitch('steering', () => t(usingArrows() ? 'স্টিয়ারিং: তীর' : 'স্টিয়ারিং: লাগাম'), () => setArrows(!usingArrows()));
  // Written in the language it leads to.
  addSwitch('language', () => (language === 'bn' ? 'English' : 'বাংলা'), switchLanguage);

  menu.showModal();
  update();

  return {
    isOpen: () => menu.open,
    isHome: () => mode === 'home',
    open,
    close: () => menu.close(),
    playerName: () => name.value,
    setName,
    playerKind: () => kind,
    addSwitch,
    setLevel: (n: number, mud: boolean) => (level.textContent = [t('লেভেল {n}', { n }), mud && t('কাদার দৌড়')].filter(Boolean).join(' · ')),
    /** Shows the finished share of the download, 0..1. */
    setLoading(share: number) {
      loading.style.setProperty('--share', String(share));
      el('loaded').textContent = t('আসছে {n}%', { n: Math.floor(share * 100) });
    },
    /** Something to know before choosing a race. */
    warn(text: string) {
      el('trouble').textContent = text;
      el('trouble').hidden = false;
    },
    /** Says why there will be no game. */
    setFailed: (text: string) => (el('loaded').textContent = text),
    /** Everything is there. Whoever comes from a friend's link goes straight to what it is about. */
    ready(from: 'home' | 'friends' | 'challenge') {
      loading.hidden = true;
      extras.hidden = false;
      setMode(from);
      if (from === 'home') computer.focus();
    },
    /** `connected` is about the room of friends. */
    setStatus(text: string, connected: boolean) {
      status.textContent = text;
      invite.hidden = !connected;
      const waited = play.disabled;
      play.disabled = mode === 'friends' && !connected;
      if (waited && connected && document.activeElement !== name) play.focus();
      if (started) toast(text);
    },
    /** The best lap so far, and in small letters how the picture is drawn. */
    setRecord(best: string, picture: string) {
      record.hidden = !best && !picture;
      if (el('best').textContent !== best) el('best').textContent = best;
      if (el('picture').textContent !== picture) el('picture').textContent = picture;
    },
    /** Shows who is here, and in a room of friends how far along everybody is. */
    showRace({ riders, names: now, latest, running, selfId, heat, ghost }: Prediction, news: string) {
      reset.hidden = !running;
      // In the middle of a race there is no changing carts or clothes.
      carts.hidden = dress.hidden = running && !latest?.over && !heat.finished.has(selfId);
      if (latest) {
        const present = [...latest.riders.values()].filter((r) => r.session).length;
        const mine = latest.host === selfId && (!running || latest.over);
        seatButtons.forEach((button, i) => {
          button.disabled = !mine || SEATS[i] < present;
          button.setAttribute('aria-pressed', String(SEATS[i] === latest.seats));
        });
        lapButtons.forEach((button, i) => {
          button.disabled = !mine;
          button.setAttribute('aria-pressed', String(LAPS[i] === latest.nextLaps));
        });
        play.textContent = t(running ? 'চালিয়ে যাও' : 'আমি তৈরি');
        if (news || running) status.textContent = news || t('দৌড় চলছে');
      }
      const sorted = [...riders].sort(([, a], [, b]) => a.slot - b.slot);
      const drivers = sorted.map(([id, { slot, cart }]) => {
        const rider = latest?.riders.get(id);
        const wins = rider?.wins ? `${t('{n} জয়', { n: rider.wins })} · ` : '';
        const note = wins + t(rider && !rider.session ? 'কম্পিউটার চালাচ্ছে' : KINDS[cart.kind].name);
        return { name: `${t(now.get(id)!)}${rider?.ready ? ' ✓' : ''}`, note, paint: cssPaint(slot) };
      });
      if (ghost) drivers.push({ name: t(ghost.name), note: `${t(KINDS[ghost.kind].name)} · ${formatTime(ghost.time)}`, paint: '#d8ecff' });
      const seen = JSON.stringify(drivers);
      if (seen === shown) return;
      shown = seen;
      if (names.size) {
        for (const [id, name] of now) if (!names.has(id)) toast(t('{name} এসেছে', { name: t(name) }));
        for (const [id, name] of names) if (!now.has(id)) toast(t('{name} চলে গেছে', { name: t(name) }));
      }
      names = now;
      list.replaceChildren(...drivers.map((driver) => {
        const item = document.createElement('li');
        item.textContent = driver.name;
        item.append(Object.assign(document.createElement('small'), { textContent: driver.note }));
        item.style.setProperty('--paint', driver.paint);
        return item;
      }));
    },
  };
}
