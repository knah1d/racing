import type { Prediction } from '../net/prediction.ts';
import { DRIVERS, troubleWith, type Trouble } from '../net/names.ts';
import { cleanName, SEATS } from '../net/protocol.ts';
import { KINDS } from '../sim/cart.ts';
import { LAPS } from '../sim/heat.ts';
import { ROADS } from '../sim/track.ts';
import { knownNames } from './calls.ts';
import { ownBest } from './challenge.ts';
import { YOKES } from './herd.ts';
import { el, pressReset, setActive, setArrows, setAuto, usingArrows, usingAuto, usingTouch } from './input.ts';
import { formatTime } from './hud.ts';
import { cssPaint } from './paint.ts';
import { createRoadSigns } from './roadSign.ts';
import { share } from './share.ts';
import { roomNumber } from './connection.ts';
import { digits, language, plain, switchLanguage, t } from './text.ts';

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

/** How long the room has to answer a choice before the buttons show what it says itself, in ms. */
const ANSWER = 1500;

/** Nobody to race yet, writing the name on the cart, looking for friends, or the kind of race the player chose. */
type Mode = 'home' | 'name' | 'meet' | 'computer' | 'friends' | 'challenge';

const AMISS: Record<Trouble, string> = {
  none: 'গাড়ির একটা নাম তো লাগবে!',
  rude: 'এই নাম গ্রামে চলবে না! অন্য একটা দাও।',
  taken: 'এই নামে একজন মাঠেই আছে! অন্য একটা দাও।',
};
/** How many names are offered to somebody who cannot think of one. */
const HINTS = 3;

/** The signs beside the player's cart, which double as the pause menu, and the "turn your phone" screen. */
export function createMenu(toast: (text: string) => void, on: {
  computer: () => void;
  /** Races the lap that a friend has sent. */
  challenge: () => void;
  /** Opens a room, or goes to the one with this code. */
  friends: (code?: string) => void;
  home: () => void;
  seats: (seats: number) => void;
  laps: (laps: number) => void;
  road: (road: number) => void;
  name: (name: string) => void;
  /** The player has settled on this name. */
  named: (name: string) => void;
  kind: (kind: number) => void;
  /** The player wants to drive with their other oxen. */
  oxen: () => void;
}) {
  const menu = el<HTMLDialogElement>('menu');
  const [status, list, invite, restart, reset, home, turn, record, loading] =
    ['status', 'riders', 'invite', 'restart', 'reset', 'home', 'turn', 'record', 'loading'].map((id) => el(id));
  const [play, computer, friends] = [el<HTMLButtonElement>('play'), el<HTMLButtonElement>('computer'), el<HTMLButtonElement>('friends')];
  const [title, modes, meeting, room, actions, extras, level] = ['title', 'modes', 'meet', 'room', 'actions', 'extras', 'level'].map((id) => el(id));
  const [typed, wrong, code] = [el<HTMLInputElement>('typed'), el('wrong'), el('code')];
  /** The last choices made on this phone. */
  const remembered = () => {
    const kept = (key: string) => (n: number) => n === Number(localStorage.getItem(key));
    return { seats: SEATS.find(kept('seats')) ?? SEATS[0], laps: LAPS.find(kept('laps')) ?? LAPS[1], road: Math.max(0, ROADS.findIndex((_, i) => kept('road')(i))) };
  };
  /** How many carts and laps the room has, and on which road. A room that is lost is opened again with the same. */
  let choices: { seats: number; laps: number; road: number } = remembered();
  /** Until when the player's own choice counts, whatever the room says. Without end while there is no room to tell. */
  let trusted = 0;
  const choose = (id: keyof typeof choices, n: number) => {
    choices = { ...choices, [id]: n };
    localStorage.setItem(id, String(n));
    trusted = invite.hidden ? Infinity : performance.now() + ANSWER;
    on[id](n);
  };
  const roadSigns = createRoadSigns((road) => choose('road', road));
  const buttons = (id: 'seats' | 'laps') => [...document.querySelectorAll<HTMLButtonElement>(`#${id} button`)];
  const [fewer, more] = buttons('seats');
  const many = document.querySelector('#seats b')!;
  fewer.addEventListener('click', () => choose('seats', choices.seats - 1));
  more.addEventListener('click', () => choose('seats', choices.seats + 1));
  const lapButtons = buttons('laps');
  lapButtons.forEach((button, i) => {
    button.textContent = digits(LAPS[i]);
    button.addEventListener('click', () => choose('laps', LAPS[i]));
  });
  const name = el<HTMLInputElement>('name');
  const [hints, amiss, board] = [el('hints'), el('amiss'), el('board')];
  /** The name as a sign painter would write it. */
  let written = '';
  let raw = '';
  const ownName = () => {
    if (raw !== name.value) [raw, written] = [name.value, cleanName(name.value)];
    return written;
  };
  /** Nobody races without a name on the back of their cart, or under that of somebody else on the road. */
  const trouble = () => troubleWith(name.value, mode === 'friends' ? [] : DRIVERS);
  /** Whether the name page lies over the friends' room, which goes on behind it. */
  let signing = false;
  const naming = () => mode === 'name' || signing;
  const nameless = () => naming() || (mode === 'friends' && !!trouble());
  /** Whether the player has said in this visit that the name is right, and what they wanted to do before they were asked. */
  let confirmed = false;
  let after = () => {};
  const [carts, dress] = [el('carts'), el('dress')];
  let kind = Number(localStorage.getItem('cart'));
  if (!KINDS[kind]) kind = 0;
  const upright = matchMedia('(orientation: portrait)');
  let mode: Mode = 'home';
  let uprightAllowed = false;
  let started = false;
  /** The others in the room; null before it is known who is there. */
  let names: ReadonlyMap<string, string> | null = null;
  let shown = '';

  const update = () => {
    turn.hidden = menu.open || uprightAllowed || !usingTouch() || !upright.matches;
    document.documentElement.classList.toggle('menu-open', menu.open);
    setActive(!menu.open && turn.hidden);
  };
  const setMode = (next: Mode) => {
    mode = next;
    names = null;
    shown = '';
    [choices, trusted] = [remembered(), 0];
    started = signing = false;
    document.documentElement.classList.toggle('friends', mode === 'friends');
    document.documentElement.classList.toggle('signing', mode === 'name');
    amiss.hidden = true;
    title.hidden = modes.hidden = mode !== 'home';
    meeting.hidden = mode !== 'meet';
    room.hidden = mode === 'home' || mode === 'meet';
    actions.hidden = mode === 'home';
    code.hidden = true;
    play.hidden = mode === 'meet';
    restart.hidden = mode !== 'computer';
    invite.hidden = true;
    play.disabled = mode === 'friends';
    play.textContent = t(mode === 'friends' ? 'আমি তৈরি' : mode === 'challenge' ? 'চ্যালেঞ্জ নাও' : mode === 'name' ? 'এই নামেই নামবো!' : 'চালিয়ে যাও');
    if (mode === 'friends' && trouble()) sign(true);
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
    setMode('challenge');
    on.challenge();
    play.textContent = t('চালিয়ে যাও');
    restart.hidden = false;
    menu.close();
  };

  /** Shows some names to choose from, and writes the first of them on a cart that has none. */
  const suggest = () => {
    offer();
    name.value ||= hints.firstElementChild!.textContent!;
    if (!usingTouch()) play.focus();
  };
  /** Goes on once there is a good name on the cart. Asked once in every visit; whoever has been here before only has to nod. */
  const askName = (then: () => void) => {
    if (confirmed) return then();
    setMode('name');
    after = then;
    suggest();
  };
  /** The same page among friends: only for somebody without a name, and for whoever touches theirs. */
  const sign = (on: boolean) => {
    signing = on;
    document.documentElement.classList.toggle('signing', on);
    play.textContent = t(on ? 'এই নামেই নামবো!' : 'আমি তৈরি');
    // The room may not have answered yet.
    play.disabled = !on && !!invite.hidden;
    if (!on) return;
    confirmed = false;
    suggest();
  };
  board.addEventListener('click', () => sign(true));
  /** Says what is wrong with the name, if anything. */
  const complain = () => {
    const wrong = trouble();
    amiss.hidden = !wrong;
    if (wrong) amiss.textContent = t(AMISS[wrong]);
    return !!wrong;
  };
  play.addEventListener('click', () => {
    if (mode === 'challenge' && !started) return askName(takeChallenge);
    // On an iPhone the name may still be being written.
    name.blur();
    if (mode !== 'name' && mode !== 'friends') return menu.close();
    if (complain()) {
      name.focus();
      name.animate({ translate: ['0', '-9px', '8px', '-5px', '3px', '0'] }, 380);
      return;
    }
    setName(name.value);
    confirmed = true;
    if (mode === 'name') return after();
    if (signing) sign(false);
    else menu.close();
  });
  computer.addEventListener('click', () => askName(raceComputer));
  restart.addEventListener('click', () => (mode === 'challenge' ? takeChallenge() : raceComputer()));
  const meet = (trouble = '') => {
    setMode('meet');
    typed.value = '';
    wrong.textContent = trouble;
  };
  const enter = (friendsCode?: string) => {
    setMode('friends');
    on.friends(friendsCode);
  };
  friends.addEventListener('click', () => {
    meet();
    el('open-room').focus();
  });
  el('open-room').addEventListener('click', () => enter());
  typed.addEventListener('input', () => {
    const clean = plain(typed.value).replace(/\D/g, '').slice(0, 4);
    typed.value = digits(clean);
    wrong.textContent = '';
    if (clean.length < 4) return;
    typed.blur();
    enter(clean);
  });
  home.addEventListener('click', () => {
    setMode('home');
    on.home();
    computer.focus();
  });
  name.value = cleanName(localStorage.getItem('name'));
  const setName = (raw: string) => {
    board.textContent = name.value = cleanName(raw);
    localStorage.setItem('name', name.value);
    board.ariaLabel = rename.textContent = t('নাম: {name}', { name: name.value });
    rename.hidden = !name.value;
  };
  const rename = el('rename');
  rename.addEventListener('click', () => {
    confirmed = false;
    askName(() => setMode('home'));
  });
  setName(name.value);
  /** Names for somebody who cannot think of one: the village knows how to call these. */
  const offer = () => {
    const picks = knownNames(HINTS).map((one) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: one });
      button.addEventListener('click', () => {
        name.value = one;
        amiss.hidden = true;
        on.name(one);
        on.named(one);
      });
      return button;
    });
    const others = Object.assign(document.createElement('button'), { type: 'button', className: 'others', textContent: t('অন্য নাম') });
    others.addEventListener('click', offer);
    hints.replaceChildren(...picks, others);
  };
  name.addEventListener('input', () => (amiss.hidden = true));
  name.addEventListener('change', () => {
    // It can be changed, but not taken away.
    if (!cleanName(name.value)) name.value = localStorage.getItem('name') ?? '';
    name.value = cleanName(name.value);
    if (complain()) return;
    on.name(name.value);
    on.named(name.value);
  });
  name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());
  // Esc would close the menu before there is a road to drive on.
  menu.addEventListener('cancel', (e) => (mode === 'home' || play.hidden || play.disabled || nameless() || (mode === 'challenge' && !started)) && e.preventDefault());
  menu.addEventListener('close', () => {
    // The back button of a phone closes it without asking.
    if (nameless()) return open();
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

  invite.addEventListener('click', () => void share(invite, t('আয়, গরুর গাড়ি দৌড়াই!') + (code.hidden ? '' : ` ${code.textContent}`), `${location.origin}${location.pathname}${location.hash}`));

  /** Which oxen pull the cart, and what that is good and bad for. */
  const oxen = el<HTMLButtonElement>('oxen');
  oxen.addEventListener('click', () => on.oxen());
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
  addSwitch('driving', () => t(usingAuto() ? 'চালানো: অটো' : 'চালানো: ম্যানুয়াল'), () => setAuto(!usingAuto()));
  // Written in the language it leads to.
  addSwitch('language', () => (language === 'bn' ? 'English' : 'বাংলা'), switchLanguage);

  menu.showModal();
  update();

  return {
    isOpen: () => menu.open,
    isHome: () => mode === 'home',
    /** Whether the sign that asks to turn the phone hides the road. */
    isCovered: () => !turn.hidden,
    open,
    /** Does nothing while there is still a name to give. */
    close: () => void (nameless() || menu.close()),
    /** Whether the player is choosing or writing their name. */
    isNaming: () => menu.open && naming(),
    goHome() {
      open();
      home.click();
    },
    playerName: ownName,
    playerKind: () => kind,
    road: () => choices.road,
    choices: () => choices,
    addSwitch,
    /** What is known about the next race against the computer, and whose head is on its sign: the ox that can be won next. */
    setLevel(facts: string, ox = '') {
      level.textContent = facts;
      computer.dataset.ox = ox;
    },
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
    /** Asks again for a friend's code, and says what was wrong with the last one. */
    meet,
    /** `connected` is about the room of friends. */
    setStatus(text: string, connected: boolean) {
      status.textContent = text;
      invite.hidden = !connected;
      const waited = play.disabled;
      play.disabled = mode === 'friends' && !signing && !connected;
      if (waited && connected) play.focus();
      if (connected && trusted === Infinity) {
        // Chosen while there was no room yet to hear it.
        trusted = performance.now() + ANSWER;
        on.seats(choices.seats);
        on.laps(choices.laps);
        on.road(choices.road);
      }
      if (started) toast(text);
    },
    /** The best lap so far, and in small letters how the picture is drawn. */
    setRecord(best: string, picture: string) {
      record.hidden = !best && !picture;
      if (el('best').textContent !== best) el('best').textContent = best;
      if (el('picture').textContent !== picture) el('picture').textContent = picture;
    },
    /** Shows who is here, and in a room of friends how far along everybody is. `arriving` is how much of a road's surroundings has been downloaded, or null when nothing is missing. `teamOf` says which oxen somebody shows, and `choice` whether the player has others. */
    showRace({ riders, names: now, latest, running, selfId, heat, ghost, track }: Prediction, news: string, arriving: (road: number) => number | null, nameOf: (id: string) => string, teamOf: (id: string) => number, choice: boolean) {
      reset.hidden = !running;
      // In the middle of a race there is no changing carts or clothes.
      carts.hidden = dress.hidden = running && !latest?.over && !heat.finished.has(selfId);
      // A challenge comes with its oxen, and nobody has a choice who has won none.
      const team = teamOf(selfId);
      const some = mode === 'challenge' ? team > 0 : choice;
      if (oxen.hidden === some) oxen.hidden = !some;
      oxen.disabled = mode === 'challenge';
      const pair = YOKES[team];
      const trait = `${t(pair.name)}${oxen.disabled ? '' : ' ⇄'} ${t(mode === 'friends' ? 'বন্ধুর সাথে সব গরু সমান' : pair.trait)}`;
      if (some && oxen.textContent !== trait) oxen.textContent = trait;
      if (mode === 'friends') {
        const number = latest && (!running || latest.over) ? digits(roomNumber()) : '';
        code.hidden = !number;
        if (el('number').textContent !== number) el('number').textContent = number;
        if (latest && performance.now() > trusted) choices = { seats: latest.seats, laps: latest.nextLaps, road: latest.nextRoad };
        const present = [...(latest?.riders.values() ?? [])].filter((r) => r.session).length;
        const mine = !latest || (latest.host === selfId && (!running || latest.over));
        if (many.textContent !== digits(choices.seats)) many.textContent = digits(choices.seats);
        fewer.disabled = !mine || choices.seats <= Math.max(SEATS[0], present);
        more.disabled = !mine || choices.seats >= SEATS.at(-1)!;
        lapButtons.forEach((button, i) => {
          button.disabled = !mine;
          button.setAttribute('aria-pressed', String(LAPS[i] === choices.laps));
        });
      }
      // A challenge comes with its road.
      const road = mode === 'challenge' ? track.road : choices.road;
      const share = arriving(road);
      if (mode === 'home') computer.disabled = friends.disabled = share !== null;
      if (mode === 'challenge') play.disabled = share !== null;
      const mayPick = mode === 'home' || (mode === 'friends' && (!latest || latest.picker === selfId));
      const best = mode === 'home' ? ownBest(road) : null;
      const note = share !== null ? t('আসছে {n}%', { n: Math.floor(share * 100) })
        : latest?.over ? (mayPick ? t('পরের রাস্তা তুমি বাছো!') : t('রাস্তা বাছবে {name}', { name: nameOf(latest.picker) }))
        : best ? t('সেরা {time}', { time: formatTime(best.time) }) : t(latest?.rain ? 'কাদার দৌড়' : ROADS[road].trait);
      roadSigns.show(road, note, mayPick);
      roadSigns.hang(mode !== 'name' && mode !== 'computer' && mode !== 'meet' && (!running || !!latest?.over), !!latest?.over);
      if (latest) {
        if (!signing) play.textContent = t(running ? 'চালিয়ে যাও' : 'আমি তৈরি');
        if (news || running) status.textContent = news || t('দৌড় চলছে');
      }
      const sorted = [...riders].sort(([, a], [, b]) => a.slot - b.slot);
      const drivers = sorted.map(([id, { slot, cart }]) => {
        const rider = latest?.riders.get(id);
        const wins = rider?.wins ? `${t('{n} জয়', { n: rider.wins })} · ` : '';
        const waiting = rider && !running && id !== selfId && !rider.here;
        const cartNote = t(KINDS[cart.kind].name) + (teamOf(id) ? ` · ${t(YOKES[teamOf(id)].name)}` : '');
        const note = wins + (rider && !rider.session ? t('কম্পিউটার চালাচ্ছে') : waiting ? t(rider.away ? 'অন্য অ্যাপে আছে' : 'রাস্তা আসছে…') : cartNote);
        return { name: `${rider?.ready ? '✓ ' : ''}${nameOf(id)}`, note: id === selfId && nameOf(id) !== t('তুমি') ? `${t('তুমি')} · ${note}` : note, paint: cssPaint(slot) };
      });
      if (ghost) drivers.push({ name: t(ghost.name), note: `${t(KINDS[ghost.kind].name)}${ghost.team ? ` · ${t(YOKES[ghost.team].name)}` : ''} · ${formatTime(ghost.time)}`, paint: '#d8ecff' });
      room.style.setProperty('--paint', cssPaint(riders.get(selfId)?.slot ?? 0));
      const seen = JSON.stringify(drivers);
      if (seen === shown) return;
      shown = seen;
      const others = latest && new Map([...now].filter(([id]) => id !== selfId));
      if (names && others) {
        for (const [id, name] of others) if (!names.has(id)) toast(t('{name} এসেছে', { name: t(name) }));
        for (const [id, name] of names) if (!others.has(id)) toast(t('{name} চলে গেছে', { name: t(name) }));
      }
      names = others;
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
