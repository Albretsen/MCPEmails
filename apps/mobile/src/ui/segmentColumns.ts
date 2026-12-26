import { labelColumn } from '../approval/addressUtils.ts';

/** How many names fit beside each other: all of them, two or one. Never so many that one breaks inside a word. */
export function segmentColumns(labels: string[], width: number, fontScale: number) {
  const each = labels.map(label => labelColumn([label], 14, fontScale) + 10);
  if (each.reduce((sum, one) => sum + one, 0) <= width) return labels.length;
  return Math.max(...each) <= width / 2 ? 2 : 1;
}
