// Android Back retraces visited tabs once each. iOS keeps its own tab behavior.
export const tabBack = (os: string) => os === 'android' ? 'history' : undefined;

// Leave only this run of setup. Other pages under it, including another
// setup that opened Settings, belong to the person who started this run.
export function setupDepth(routes: readonly { name: string }[]) {
  let depth = 0;
  while (depth < routes.length - 1 && routes[routes.length - depth - 1].name === 'Setup') depth++;
  return depth;
}
