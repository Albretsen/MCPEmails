// Where things are on a page under the clouds (`SkyPage.tsx`), in points, as plain steps for a test.
import { isLow } from './bars.ts';

/** How wide such a page is at most, with its margins of 24. */
export const SKY_PAGE = 480;

/** `art`: how high the sky with the glider is, a share of a small phone's height or of a tall one's. The page starts below it.
 * On a phone on its side that would leave half a page. There the glider has the whole height, and the page is `beside` it. */
export function skyLayout({ width, height, left, right }: { width: number; height: number; left: number; right: number },
  [small, tall]: readonly [number, number]) {
  if (!isLow(height)) return { beside: false, art: Math.min(400, Math.max(160, height * (height < 730 ? small : tall))) };
  // The glider and its wake end 190 points from the edge.
  const beside = width - left - right >= SKY_PAGE + 160;
  return { beside, art: beside ? height : 88 };
}

/** How far to scroll a form once the keyboard is up. All of it goes above the keyboard. Where it is too tall for that, the
 * field that is typed in stays at the top with its label, and in any case above the keyboard.
 * `end`: of the form, and `field`: from its label to its lower edge, both from the top of the page. `room`: what the keyboard leaves. */
export const aboveKeyboard = ({ end, field, room }: { end: number; field: { top: number; bottom: number }; room: number }) =>
  Math.max(0, field.bottom + 8 - room, Math.min(end + 16 - room, field.top - 8));
