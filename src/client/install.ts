// Keeping the game on the phone, as an app with an icon of its own. Where the browser can do that, one button does it; elsewhere three pictures show how.
// মামা asks for it on the back of the sign at home. What he says may be a joke; what there is to press never is.
import { today, type Advice } from './announcer.ts';
import { createAsking, wayOf } from './asking.ts';
import { el, usingTouch } from './input.ts';
import { t } from './text.ts';

/** What a browser sends to a page that it can install. Missing from TypeScript's types. */
interface Offer extends Event {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** The sign turns so long after somebody has come home from a race, in ms. */
const TURNING = 900;

/** The browser's offer, kept until the player wants it. It may come while the game is still loading. */
let offer: Offer | null = null;
let offered = () => {};
addEventListener('beforeinstallprompt', (e) => {
  // Or the browser asks at a moment of its own choice.
  e.preventDefault();
  offer = e as Offer;
  offered();
});
/** Whether this is the installed game. Looked up at once: later, a page that fills the screen looks the same. */
const asApp = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen) and (pointer: coarse)').matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
/** Whoever was sent to Chrome by the browser inside another app has come to install. */
const sent = location.search === '?install';
if (sent) history.replaceState(null, '', location.pathname + location.hash);

export function createInstall(on: {
  isHome: () => boolean;
  /** Has মামা say something about it, and returns the words. `onSign` when they hang on the sign already. */
  say: (advice: Advice, onSign?: boolean) => string;
  /** The game has been opened from its icon for the first time. */
  movedIn: () => void;
}) {
  const [sign, link] = [el('keep'), el('to-phone')];
  const [words, action] = [sign.querySelector('b')!, sign.querySelector('span')!];
  const steps = el<HTMLDialogElement>('tie');
  const asking = createAsking(localStorage.getItem('install'), (text) => localStorage.setItem('install', text));
  const way = wayOf(navigator.userAgent, navigator.maxTouchPoints);
  /** Whether somebody has come back who has raced here before. */
  const back = asking.open(today()) && !!localStorage.getItem('taught');
  let busy = false;

  /** Hides what cannot be pressed here. */
  const refresh = () => {
    link.hidden = asApp || asking.isInstalled() || !(offer || way);
    if (link.hidden) sign.hidden = true;
    action.textContent = t(offer || way !== 'chrome' ? 'ইনস্টল করো' : 'Chrome-এ খোলো');
  };
  link.textContent = t(usingTouch() ? 'ফোনে রাখো' : 'কম্পিউটারে রাখো');
  el('by-menu').hidden = way === 'share';
  el('by-share').hidden = way !== 'share';
  offered = () => {
    // It is only made where the game is not installed.
    asking.settle(false);
    refresh();
  };
  if (offer) offered();
  else refresh();

  /** Turns the sign over, if today is a day to ask. What he says there is about phones. */
  function turn(won: boolean): boolean {
    const question = on.isHome() && !link.hidden && usingTouch() ? asking.ask(today(), won) : null;
    if (!question) return false;
    words.textContent = t(on.say(question, true));
    sign.hidden = false;
    return true;
  }

  async function install() {
    // Neither the browser's question nor its menu can be seen while the game fills the screen.
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    if (!offer) {
      if (way === 'chrome') location.href = `intent://${location.host}/?install#Intent;scheme=https;package=com.android.chrome;end`;
      else steps.showModal();
      return;
    }
    const { prompt, userChoice } = offer;
    // Good for one answer. After a no the browser makes another.
    const answered = prompt.call(offer);
    offer = null;
    await answered;
    const { outcome } = await userChoice;
    sign.hidden = true;
    refresh();
    if (outcome === 'dismissed' && on.isHome()) on.say('keepNo');
  }
  for (const button of [sign, link]) {
    button.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      install().catch((error) => console.warn('Could not install the game', error)).finally(() => (busy = false));
    });
  }
  el('tied').addEventListener('click', () => steps.close());
  addEventListener('appinstalled', () => {
    asking.settle(true);
    steps.close();
    refresh();
    if (on.isHome()) on.say('keepDone');
  });

  return {
    /** The game has been opened, at home. Whether this says all there is to say. */
    open(): boolean {
      if (!asApp) return (back || sent) && turn(false);
      // On Android the browser remembers the same things, and need not ask any more.
      asking.settle(true);
      if (!asking.moveIn()) return false;
      on.say('keepHome');
      on.movedIn();
      return true;
    },
    /** The player has come home. `won` when they have won a race since they were last here. */
    arrive(won: boolean) {
      sign.hidden = true;
      if (won) setTimeout(turn, TURNING, true);
    },
  };
}
