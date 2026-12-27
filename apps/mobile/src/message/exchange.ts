import { t } from '../i18n/index.ts';

// When the words of an email give way to how it looks. The words are there at
// once, the look a moment later. It takes their place by itself only while nobody
// can be reading yet. After that, only a tap changes what is on screen.
export type Exchange = {
  shows: 'text' | 'look';
  /** `none`: there is nothing to show but the text. */
  look: 'waiting' | 'ready' | 'failed' | 'none';
  /** Somebody tapped for it and waits. */
  asked: boolean;
  /** Each one asks for it again. */
  tries: number;
};
export const start: Exchange = { shows: 'text', look: 'waiting', asked: false, tries: 1 };

/** `early` and `late`: it is drawn, before or after somebody can have started to read. */
export type Step = 'press' | 'early' | 'late' | 'failed' | 'none';
export function exchange(now: Exchange, step: Step): Exchange {
  switch (step) {
    case 'press':
      if (now.look === 'ready') return { ...now, shows: now.shows === 'text' ? 'look' : 'text' };
      if (now.look === 'failed') return { ...now, look: 'waiting', asked: true, tries: now.tries + 1 };
      return now.look === 'waiting' ? { ...now, asked: true } : now;
    case 'failed': return { ...now, shows: 'text', look: 'failed' };
    case 'none': return { ...now, shows: 'text', look: 'none', asked: false };
    default:
      // Drawn again, for example after the phone was turned.
      if (now.look === 'ready') return now;
      return { ...now, look: 'ready', shows: now.asked || step === 'early' ? 'look' : 'text', asked: false };
  }
}

/** An email as it opened. `place`: how far down its page it stood (ui/PageScroll.tsx). `read`: by a screen reader. */
export type Opening = { at: number; place?: number; touched: boolean; read: boolean };
/** Longer than this after it opened, somebody is reading. */
const unread = 2000;
/** Whether the look can take the place of the words by itself: nobody is at them, and nothing has moved since they came. */
export const calm = ({ at, place, touched, read }: Opening, now: { at: number; place?: number }) => !touched && !read && now.at - at < unread
  && place !== undefined && place > 0 && now.place !== undefined && Math.abs(now.place - place) < 1;

/** The one line above the message. It keeps its place whatever it says. */
export function offer({ shows, look, asked }: Exchange) {
  if (shows === 'look') return t('Show as text');
  if (look === 'none') return t('The formatting can’t be shown here.');
  // Said only to somebody who asked for it. For everyone else the text simply stays.
  return look === 'failed' && asked ? t('Couldn’t show the formatting. Try again.') : t('Show with formatting');
}
