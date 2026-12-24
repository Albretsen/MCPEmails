// Tabs share the paired sign-in from the app (browser.ts), and that sign-in
// decides which workspace a request belongs to. After a switch in the app, a tab
// still showing the old workspace would save into the new one. This cookie holds
// an opaque value per account and workspace, readable by the page, so that tab
// notices and reloads instead. It grants nothing and the server never reads it.
export const taskCookie = '__Host-mcpe-task';

export function watchTask(win) {
  const read = () => win.document.cookie.split('; ')
    .find(pair => pair.startsWith(taskCookie + '='))?.slice(taskCookie.length + 1);
  const mine = read();
  // Without a value the paired sign-in is gone, and the server refuses by itself.
  const moved = () => {
    const now = read();
    return !!now && now !== mine;
  };
  const check = event => {
    if (!moved()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    win.location.reload();
  };
  const events = ['visibilitychange', 'focus', 'pageshow', 'click', 'submit', 'keydown'];
  for (const name of events) win.addEventListener(name, check, { capture: true });
  // Also what a page starts on its own, such as a save that follows a lookup.
  const send = win.fetch;
  const guarded = (...args) => {
    if (!moved()) return send.apply(win, args);
    win.location.reload();
    return Promise.reject(new TypeError('This tab belongs to another workspace'));
  };
  if (mine) win.fetch = guarded;
  return () => {
    for (const name of events) win.removeEventListener(name, check, { capture: true });
    if (win.fetch === guarded) win.fetch = send;
  };
}
