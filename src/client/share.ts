import { usingTouch } from './input.ts';
import { t } from './text.ts';

/** Opens the phone's own list of apps to send a link with, or copies it. `button` says when it was copied. */
export async function share(button: HTMLElement, text: string, url: string, copied = url): Promise<void> {
  try {
    if (usingTouch() && navigator.share) {
      await navigator.share({ title: document.title, text, url });
      return;
    }
    await navigator.clipboard.writeText(copied);
    const label = button.dataset.label ?? (button.dataset.label = button.textContent!);
    button.textContent = t('লিংক কপি হয়েছে');
    setTimeout(() => (button.textContent = label), 2000);
  } catch (error) {
    // Closing the share sheet is not a failure.
    if ((error as Error).name === 'AbortError') return;
    prompt(t('এই লিংকটা পাঠাও:'), url);
  }
}
