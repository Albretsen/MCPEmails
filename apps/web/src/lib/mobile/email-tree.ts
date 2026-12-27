// The HTML of an email as a tree, with an end to it. Bold text that is never
// closed starts anew in every paragraph after it, and so does everything it is
// in: 17 KB can become a million elements, and a few hundred the whole memory
// of the server.
import { defaultTreeAdapter, parse, parseFragment } from 'parse5';

/** An email of a million characters with a table in it has about half of these. */
const most = 200_000;

function options() {
  let left = most;
  const createElement: typeof defaultTreeAdapter.createElement = (...element) => {
    if (left-- <= 0) throw new RangeError('Too many elements');
    return defaultTreeAdapter.createElement(...element);
  };
  return { scriptingEnabled: false, treeAdapter: { ...defaultTreeAdapter, createElement } };
}

/** All three throw a RangeError when there is no end to it. */
export const treeOf = (html: string) => parse(html, options());
/** Every element knows where in the HTML it starts. */
export const placedTreeOf = (html: string) => parse(html, { ...options(), sourceCodeLocationInfo: true });
export const partOf = (html: string) => parseFragment(html, options());
