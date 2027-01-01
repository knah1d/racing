// Tells Google Analytics how many races people finish, and whether they want one more. Never who they are.
declare global {
  // Set up by the script in index.html. It keeps everything until Google has loaded; where Google is blocked, nothing leaves the phone.
  var gtag: ((command: 'event', what: string, about: Readonly<Record<string, string | number>>) => void) | undefined;
}

/** Counts `what` once more. The names show up as they are in the list of events, so everything that has to be read there is in the name. */
export function count(what: string, about: Readonly<Record<string, string | number>> = {}): void {
  globalThis.gtag?.('event', what, about);
}
