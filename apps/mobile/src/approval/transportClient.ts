import { t } from '../i18n/index.ts';
export { port } from './transportProtocol.ts';
import { decodeSnapshot, host, ids, isDecision, path, protocol, type Device, type PreviewDecision } from './transportProtocol.ts';

type Pending = {
  decision: PreviewDecision;
  finish: (accepted?: boolean) => void;
};

const unavailable = () => new Error(t('The sample computer is unavailable. Reconnect and try again.'));

// Tail a fresh preview from the first snapshot. Subsequent snapshots also
// repair gaps after a disconnected device rejoins the same preview.
export function connectPreview(
  platform: Device, port: number, onRequest: (id: string) => void,
  onDecision?: (id: string, decision: PreviewDecision) => void,
) {
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 400;
  let running = false;
  let initialized = false;
  let ready = false;
  const seen = new Set<string>();
  const active = new Set<string>();
  const pending = new Map<string, Pending>();

  function receive(ws: WebSocket, message: unknown) {
    if (ws !== socket || typeof message !== 'string' || message.length > 128) return;
    const snapshot = decodeSnapshot(message);
    if (snapshot) {
      snapshot.forEach((status, index) => {
        const id = ids[index];
        if (status === '-') return;
        if (!seen.has(id)) {
          seen.add(id);
          if (initialized && status === 'pending') {
            active.add(id);
            onRequest(id);
            ws.send('receipt:' + id);
          }
        }
        if (isDecision(status) && active.delete(id)) onDecision?.(id, status);
      });
      initialized = true;
      ready = true;
      delay = 400;
      ws.send('ready');
      return;
    }
    const [kind, id, value, extra] = message.split(':');
    if (extra !== undefined || !ids.includes(id)) return;
    const attempt = pending.get(id);
    if (!attempt || attempt.decision !== value) return;
    if (kind === 'won') {
      active.delete(id);
      attempt.finish(true);
    } else if (kind === 'lost') attempt.finish(false);
    else if (kind === 'unavailable') attempt.finish();
  }

  function disconnect() {
    const ws = socket;
    socket = null;
    ready = false;
    clearTimeout(retry);
    for (const attempt of pending.values()) attempt.finish();
    ws?.close();
  }

  function open() {
    const ws = new WebSocket('ws://' + host + ':' + port + path + '/' + platform, protocol);
    socket = ws;
    ws.onmessage = event => receive(ws, event.data);
    ws.onerror = ws.onclose = () => {
      if (ws !== socket) return;
      disconnect();
      if (running) {
        retry = setTimeout(open, delay);
        delay = Math.min(delay * 2, 5000);
      }
    };
  }

  return {
    setActive(next: boolean) {
      if (next === running) return;
      running = next;
      if (next) open();
      else disconnect();
    },
    async decide(id: string, decision: PreviewDecision) {
      const ws = socket;
      if (!ready || !ws || ws.readyState !== 1 || !active.has(id) || pending.has(id) || !isDecision(decision)) {
        throw unavailable();
      }
      return new Promise<boolean>((resolve, reject) => {
        const timeout = setTimeout(() => pending.get(id)?.finish(), 4000);
        const finish = (accepted?: boolean) => {
          clearTimeout(timeout);
          pending.delete(id);
          if (accepted === undefined) reject(unavailable());
          else resolve(accepted);
        };
        pending.set(id, { decision, finish });
        try { ws.send('decide:' + id + ':' + decision); } catch { finish(); }
      });
    },
  };
}
