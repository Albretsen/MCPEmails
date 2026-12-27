// `next/image` without Next's bundler, whose CommonJS default Node hands over
// as an object: a plain img with the attributes that end up in the HTML.
import { createElement } from 'react';

export default function Image({ src, alt, width, height, className, style }) {
  return createElement('img', { src: typeof src === 'string' ? src : src?.src, alt, width, height, className, style });
}
