import { copyFields, type MailCopy } from '../ui/receipt.ts';
import { validEmail } from '../approval/addressUtils.ts';
import type { Memory } from '../approval/memory.ts';
import { t } from '../i18n/index.ts';
import { bringers } from '../storage/outbox.ts';
import type { Ended, Offer, Undo } from '../ui/undo.ts';
import type { Opened, Ref, Sending } from './contract.ts';
import { createEditing, typingKey, type Editing, type Typing } from './editing.ts';
import { keyOf, patience, type DraftStore, type Item, type SendOptions } from './store.ts';
import { discardProblem, limits, saveProblem, sendProblem, subjectOf, unsavedSend } from './words.ts';

/** What is on screen of this account and workspace. */
export type Screen = {
  open: (ref: Ref) => void;
  /** Someone was asked to approve a send. */
  asked: () => void;
  /** Felt in the hand, once for everything that ends together. */
  feel: (worked: boolean) => void;
};
/** A draft, and the text that was typed for it. */
export type Piece = { draft: Item; editing?: Editing };
type Trouble = Ended & {
  /** Its drafts that nobody has opened or tried again since. */
  names: string[] };
export type Outbox = ReturnType<typeof createOutbox>;

/** Only use a simple display name on a complete, single-recipient email. Never infer it from an address. */
function recipientName(mail: MailCopy) {
  if (mail.preview || mail.cc || mail.bcc) return;
  const match = /^([^<>]+)<([^<>]+)>$/.exec(mail.to.trim());
  if (!match || !validEmail(match[2])) return;
  const display = match[1].trim().replace(/^"(.+)"$/, '$1');
  if (!/^\p{L}[\p{L}\p{M}’' -]*$/u.test(display)) return;
  const first = display.split(' ')[0];
  return first.length <= 24 ? first : undefined;
}

/**
 * Everything a person does to a draft that the mailbox has to hear of: a send, a discard, and text whose page has
 * closed. Nobody waits for any of it. The draft leaves the list at the tap and a card offers Undo. When that has passed
 * it is carried out, also behind the app lock, and only what didn't work brings the draft back.
 */
export function createOutbox(store: DraftStore, undo: Undo, { now = Date.now, kept, scope, disconnected }: {
  now?: () => number;
  scope?: string;
  disconnected?: () => Promise<boolean>;
  /** Where text stays that isn't saved yet. */
  kept?: Memory;
} = {}) {
  let here: Screen | undefined;
  const lines = new Map<string, Promise<unknown>>();
  /** Text that goes with a send or a discard. That says itself what became of it. */
  const taken = new Set<Editing>();
  /** Text whose page has closed. It saves itself. `said`: what somebody was already told about it. */
  const texts = new Map<Editing, { stop: () => void; said?: string }>();
  /** What didn't work, by the card that says so. */
  const told = new Map<number, Trouble>();
  /** The same, while there was nobody to tell: the app was locked, or another workspace was open. */
  let untold: Trouble[] = [];

  /** The fields of one draft. What isn't saved is kept by the id the draft has now. */
  function write(draft: Opened, typing?: Typing, domain?: string): Editing {
    let was = draft;
    return createEditing(store.edit, { draft, typing, domain, landed: store.landed, now, pause: store.pause, keep: (base, next) => {
      if (keyOf(base) !== keyOf(was)) {
        kept?.set(typingKey(was), undefined);
        // A change by somebody else can give it another id too. The row says what the page does.
        store.written(was, base);
      }
      was = base;
      kept?.set(typingKey(base), next);
      if (!next) store.saved(base);
    } });
  }
  // Typed before the app was closed.
  const wake = (typings: Typing[] = []) => typings.forEach(typing => watch(write(typing.opened, typing)));
  wake(kept?.all('draft/'));
  // The phone was slower than the screens. What was typed on them since is newer.
  kept?.late?.(came => {
    wake(came.all<Typing>('draft/').filter(typing => kept.get(typingKey(typing.opened)) === typing));
    if (here) void bring();
  });
  const typed = (ref: Ref) => [...texts.keys()].find(editing => keyOf(editing.get().base) === keyOf(ref));
  /** A save can give a draft a new id. */
  const latest = ({ draft, editing }: Piece) => editing ? editing.get().base : draft;
  const title = ({ draft, editing }: Piece) => subjectOf(editing ? { subject: editing.get().next.title } : draft);
  /** What isn't on its way already. */
  const free = (pieces: Piece[]) => pieces.filter(({ draft }) => !store.get().away.has(keyOf(draft)))
    .map(({ draft, editing = typed(draft) }): Piece => ({ draft, editing }));

  function trouble(about: Piece[], message: string, there = true): Trouble {
    const names = about.map(piece => store.nameOf(latest(piece)));
    if (about.length > 1) return { message, failed: true, names, scope };
    const { id, mailboxId } = latest(about[0]);
    return { title: title(about[0]), message, scope, failed: true, names, ...(there ? { open: () => here?.open({ id, mailboxId }) } : {}) };
  }
  function tell(what: Trouble) {
    if (here) told.set(undo.tell(what), what); else untold.push(what);
  }
  /** Somebody opens these, or does something with them again. That it didn't work before is old news. */
  function past(refs: Ref[]) {
    const names = refs.map(store.nameOf);
    const over = (what: Trouble) => !(what.names = what.names.filter(name => !names.includes(name))).length;
    told.forEach((what, id) => { if (over(what)) { undo.dismiss(id); told.delete(id); } });
    untold = untold.filter(what => !over(what));
  }

  function look(editing: Editing) {
    const text = texts.get(editing);
    if (!text || taken.has(editing)) return;
    const { base: draft, dirty, phase, retry, problem } = editing.get();
    if (!dirty) return forget(editing);
    // It is saved again by itself, unless somebody has to look at it.
    const why = phase === 'failed' && !retry ? problem?.join('\n') : undefined;
    if (!why || why === text.said) return;
    text.said = why;
    here?.feel(false);
    tell(trouble([{ draft, editing }], why));
  }
  /** Saves it now, and waits for what is on its way. Nothing is saved to a draft that is being discarded. */
  const bring = () => Promise.all([...texts.keys()].map(editing => editing.flush()));
  function watch(editing: Editing) {
    if (!texts.has(editing)) texts.set(editing, { stop: editing.subscribe(() => look(editing)) });
  }
  function forget(editing: Editing) {
    taken.delete(editing);
    texts.get(editing)?.stop();
    texts.delete(editing);
  }
  /** In the list again, in its old place. `why`: a card says already what is wrong with it. */
  function back(pieces: Piece[], why = false) {
    store.show(pieces.map(latest));
    pieces.forEach(({ editing }) => {
      if (!editing) return;
      const text = texts.get(editing);
      if (text && why) text.said = editing.get().problem?.join('\n');
      taken.delete(editing);
      editing.pause(false);
      if (text) { void editing.flush(); look(editing); }
    });
  }

  function copy({ draft, editing }: Piece): MailCopy {
    const typed = editing?.get();
    const base = typed?.base ?? ('version' in draft ? draft : store.copy(draft));
    if (!base) return { subject: draft.subject, to: draft.to.join(', '), body: 'preview' in draft ? draft.preview : undefined, preview: true };
    const fields = typed?.next;
    const files = base.attachments.map(file => file.name);
    if (fields) return { ...copyFields(fields), files, body: base.edit?.body == null ? base.text ?? undefined :
      [fields.summary, base.edit.signature, base.edit.quote].filter(Boolean).join('\n\n') };
    return { subject: base.subject, from: base.from, to: base.to.join(', '), cc: base.cc.join(', '),
      bcc: base.bcc.join(', '), body: base.text ?? undefined, files };
  }

  function offer(pieces: Piece[], { reopen, ...card }: Pick<Offer, 'message' | 'quiet' | 'blocked' | 'draftSend'> & { reopen?: boolean },
    carryOut: () => Promise<{ troubles: Trouble[]; done?: string; sent?: boolean }>, copies = pieces.map(copy)) {
    pieces.forEach(({ editing }) => { if (editing) taken.add(editing); });
    past(pieces.map(latest));
    store.hide(pieces.map(latest));
    const restore = () => {
      back(pieces);
      if (reopen) {
        // Saving an edit can change its id during the undo window.
        const { id, mailboxId } = latest(pieces[0]);
        here?.open({ id, mailboxId });
      }
    };
    const all = { ...card, scope, receipt: () => copies, title: pieces.length === 1 ? title(pieces[0]) : undefined, undo: restore, commit: async () => {
      const { troubles, done, sent } = await carryOut();
      const [first, ...others] = troubles;
      if (!here) { untold.push(...troubles); return; }
      // A success belongs to its card. Without one nobody would know what it is about.
      if (first || done && undo.get()?.id === id) here.feel(!first);
      if (first) told.set(id, first);
      others.forEach(tell);
      return first ?? (done ? { message: done, sent } : undefined);
    } };
    const id: number = undo.offer(all);
  }

  /** What was on screen at the tap, once it is saved. Otherwise, how the send ends before anything was sent. */
  async function ready({ draft, editing }: Piece, until: number): Promise<{ draft: Opened } | { result: Sending; why?: string }> {
    if (!editing) {
      const found = 'version' in draft ? draft : await store.exact(draft, until);
      if (!('version' in found)) return { result: found };
      // Too long to be shown, so nobody has read it.
      return found.text === null ? { result: { status: 'refused', reason: 'provider' }, why: limits(found)! } : { draft: found };
    }
    const { seed } = editing.get();
    const saved = await editing.settle(until);
    const { base, problem, conflict, retry, offline, seed: now } = editing.get();
    if (!saved && retry && offline) return { result: { status: 'refused', reason: 'unavailable', detail: { code: 'offline' } } };
    if (!saved) return { result: { status: 'refused', reason: 'unavailable' }, why: unsavedSend(problem ?? saveProblem('unavailable'), conflict?.over) };
    // The mailbox holds something else than was on screen at the tap, and nobody has read that.
    return now !== seed ? { result: { status: 'changed' } } : { draft: base };
  }
  /** One at a time from each mailbox, in the order of the taps. */
  function inLine<T>(mailboxId: string, work: () => Promise<T>): Promise<T> {
    const turn = (lines.get(mailboxId) ?? Promise.resolve()).then(work);
    lines.set(mailboxId, turn.catch(() => {}));
    return turn;
  }

  return {
    /** Sends exactly what is on screen. What was typed is saved first, and that starts at the tap. */
    send(chosen: Piece[], options?: SendOptions) {
      // A send from the list can also pick up pending edits in free(). Only reopen an editor we just left.
      const reopen = chosen.length === 1 && !!chosen[0].editing;
      // What was read ahead by now is what the row shows. Read later, it could say something else.
      const pieces = free(chosen).map(({ draft, editing }): Piece => ({ draft: 'version' in draft ? draft : store.copy(draft) ?? draft, editing }));
      const count = pieces.length;
      if (!count) return;
      const until = now() + patience;
      const copies = pieces.map(copy);
      const parts = pieces.map((piece, index) => {
        // A cold list may have only the snippet until this exact version arrives.
        const prepare = async () => {
          const found = await ready(piece, until);
          if (copies[index].preview && 'draft' in found) copies[index] = copy({ draft: found.draft });
          return found;
        };
        // Many rows are read one by one, when it is their turn.
        const start = count === 1 || piece.editing ? prepare() : undefined;
        // After Undo nobody looks at it.
        start?.catch(() => {});
        return { piece, start, prepare };
      });
      const offline = disconnected?.();
      const held = pieces.map(latest).every(draft => 'held' in draft && draft.held);
      const draftSend = count === 1 && !held;
      const name = draftSend ? recipientName(copies[0]) : undefined;
      const message = held ? t('Asking for approval…') : count > 1 ? t('Preparing {count} emails…', { count })
        : name ? t('Sending to {name}', { name }) : t('Sending…');
      offer(pieces, { blocked: offline, message, draftSend, reopen }, async () => {
        if (offline && await offline) {
          back(pieces);
          return { troubles: [trouble(pieces, t('Not sent. Check your connection and try again.'))] };
        }
        const ends = await Promise.all(parts.map(({ piece, start, prepare }) => inLine(piece.draft.mailboxId, async () => {
          const found = await (start ?? prepare());
          const result = 'draft' in found ? await store.send(found.draft, options, until) : found.result;
          if (!('draft' in found)) store.over(latest(piece), result);
          const why = 'why' in found ? found.why : sendProblem(result);
          if (why) back([piece], true); else if (piece.editing) forget(piece.editing);
          return { piece, result, why };
        })));
        // Several can fail for the same reason. Each reason is said once.
        const reasons = new Map<string, typeof ends>();
        for (const end of ends) if (end.why) reasons.set(end.why, [...reasons.get(end.why) ?? [], end]);
        const asked = ends.some(({ result }) => result.status === 'held');
        if (asked) here?.asked();
        const sent = ends.filter(({ result }) => result.status === 'sent').length;
        return {
          troubles: [...reasons].map(([why, about]) => trouble(about.map(({ piece }) => piece), why, about[0].result.status !== 'gone')),
          sent: draftSend && sent === 1,
          done: [sent && (count > 1 ? t('{count} sent', { count: sent }) : name ? t('Sent to {name}', { name }) : t('Sent')),
            asked && t('Asked for approval. Not sent yet.')].filter(Boolean).join('\n'),
        };
      }, copies);
    },
    /** Moves drafts to Trash, as they were on screen. */
    discard(chosen: Piece[]) {
      const pieces = free(chosen);
      const count = pieces.length;
      if (!count) return;
      const until = now() + patience;
      const seen = pieces.map(piece => ({ draft: latest(piece), seed: piece.editing?.get().seed }));
      // No save makes another version of it now.
      pieces.forEach(({ editing }) => editing?.pause(true));
      offer(pieces, { message: count > 1 ? t('{count} discarded', { count }) : t('Discarded'), quiet: true }, async () => {
        await Promise.all(pieces.map(({ editing }) => editing?.rest(until)));
        // Of a draft that holds something nobody has read, the version from before that is named. The mailbox refuses it.
        const results = await store.discard(pieces.map((piece, i) => piece.editing?.get().seed === seen[i].seed ? latest(piece) : seen[i].draft), until);
        const left = pieces.filter((_, i) => ['failed', 'refused', 'changed'].includes(results[i].status));
        const why = discardProblem(results);
        const troubles = why ? [trouble(count === 1 ? pieces : left.length === 1 ? left : pieces, why, !!left.length)] : [];
        back(left, true);
        pieces.forEach(piece => { if (piece.editing && !left.includes(piece)) { piece.editing.drop(); forget(piece.editing); } });
        return { troubles };
      });
    },
    /** The fields of a draft, with what was typed before its page closed. Without `draft`, only when there is such text. */
    text: (ref: Ref, draft?: Opened, domain?: string) => typed(ref) ?? (draft && write(draft, undefined, domain)),
    /** The page of a draft is open, and says everything about it itself. */
    opened(ref: Ref) {
      const editing = typed(ref);
      if (editing) { texts.get(editing)!.stop(); texts.delete(editing); }
      past([ref]);
    },
    /** The page has closed. What isn't saved yet goes on saving. */
    leave(editing: Editing) {
      watch(editing);
      if (!taken.has(editing)) void editing.flush();
      look(editing);
    },
    start(screen: Screen) {
      here = screen;
      bringers.add(bring);
      void bring();
      const late = untold;
      untold = [];
      late.forEach(tell);
    },
    /** The app is locked, or another workspace is open. Nothing of this one is shown there. */
    stop() {
      here = undefined;
      bringers.delete(bring);
      told.forEach((what, id) => { if (undo.dismiss(id)) untold.push(what); });
      told.clear();
    },
  };
}
