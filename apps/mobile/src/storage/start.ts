import { within, type Memory } from '../approval/memory.ts';
import { WorkspaceUnavailable } from '../auth/accountTransport.ts';
import type { Ref } from '../drafts/contract.ts';
import { keyOf } from '../drafts/store.ts';
import { placeKey, without, type Page, type Pages, type Place } from '../navigation/place.ts';
import { supportKey } from '../help/form.ts';
import type { ApprovalKey } from '../settings/allow.ts';
import { requestKey } from '../settings/approval.ts';
import { isAppData, type AppData } from '../settings/contract.ts';
import { senderKey } from '../settings/inboxChanges.ts';
import type { PreferencePage } from '../settings/presentation.ts';
import { activityEntry, type ActivityKey } from '../settings/recovery.ts';
import { workspaceOptions } from '../settings/workspace.ts';
import type { Shelf, Store } from './store.ts';

const answer = 'copy/data';

/**
 * Every answer of the server about this workspace, exactly as it was. What a person has just decided is not taken out:
 * until the server says that it went through, nothing was decided, also after the app was closed.
 */
export function keepAnswer(shelf: Memory, data: AppData) {
  if (JSON.stringify(shelf.get(answer)) !== JSON.stringify(data)) shelf.set(answer, data);
}

/** The server lists no more than this many. */
const mostWorkspaces = 200;

/** Every workspace this person can open. Undefined: the answer has no list, or one that may not be all of them. */
function everyWorkspace(data: AppData) {
  const ids = workspaceOptions(data).map(({ id }) => id);
  if (ids.includes(data.workspaceId) && ids.length < mostWorkspaces && ids.length === (data.workspaces as unknown[]).length) return ids;
}

/**
 * A whole answer: the app opens with it next time. What the phone still has of a workspace they were removed from goes.
 *
 * It can be what says which workspace opens. Nobody sees it before this has ended: by then the phone has said what is
 * waiting there, and what somebody typed.
 */
export async function received(store: Store, owner: string, data: AppData) {
  const shelf = store.shelf(owner, data.workspaceId);
  await shelf.ready;
  keepAnswer(shelf, data);
  const theirs = everyWorkspace(data);
  if (theirs) void store.only(owner, theirs);
}

/** What the app opens with while the server is asked. A request that has expired meanwhile is not in it. */
export function startFrom(shelf: Memory, userId: string, workspaceId: string, now = Date.now()): AppData | undefined {
  const data = shelf.get<unknown>(answer);
  if (!isAppData(data) || data.workspaceId !== workspaceId || data.user.id !== userId) return;
  const attention = data.attention.filter(item => !item.expiresAt || Date.parse(item.expiresAt) > now);
  return attention.length === data.attention.length ? data : { ...data, attention };
}

/** Before somebody goes to another workspace: whether there is anything to show in it. What the phone doesn't have is read first. */
export async function prepare(shelf: Shelf, userId: string, workspaceId: string, load: () => Promise<AppData>) {
  await shelf.ready;
  if (startFrom(shelf, userId, workspaceId)) return true;
  try {
    const data = await load();
    if (data.workspaceId !== workspaceId || data.user.id !== userId) return false;
    keepAnswer(shelf, data);
    return true;
  } catch (error) {
    // Gone, or left. Who goes there is told so, and is back in the default one.
    return error instanceof WorkspaceUnavailable;
  }
}

/** Where the text of the form on this page is kept. */
function formOn({ name, params }: Page, values: Place['values']): string | undefined {
  if (name === 'Request') return requestKey(params as ApprovalKey);
  if (name === 'Settings') {
    const page = params as PreferencePage | undefined;
    return page?.name === 'Mailbox' ? senderKey({ id: page.mailboxId }) : page?.name === 'Send us a message' ? supportKey : undefined;
  }
  // A save can give a draft a new id. The page remembers which.
  if (name === 'Draft') return 'draft/' + keyOf(values['draft/' + keyOf(params as Ref)] as Ref | undefined ?? params as Ref);
}

/** A page about something that this answer no longer has. A form with typed text stays, and says itself what happened. */
export function goneFrom(data: AppData, typed: Memory | undefined) {
  return ({ name, params }: Page) => {
    if (name === 'History') return !activityEntry(data, params as ActivityKey);
    if (name === 'Request') {
      const key = params as ApprovalKey;
      return !data.attention.some(item => item.id === key.id && item.mailboxId === key.mailboxId) && typed?.get(requestKey(key)) === undefined;
    }
    return !!params && 'mailboxId' in params && !data.mailboxes.some(box => box.id === params.mailboxId);
  };
}

/**
 * Half an hour. Whoever was called away finds everything as it was. After that people open the app to see what is new,
 * and a page from this morning would be in the way. A form with typed text opens again however long it has been.
 */
const absence = 30 * 60_000;

/** Where somebody was when the app was closed, as far as it is still there. */
export function returnTo(place: Place | undefined, workspaceId: string, data: AppData | undefined, typed: Memory, now = Date.now()): Place | undefined {
  if (place?.workspace !== workspaceId || !data) return;
  const saved = place.values.pages as Pages | undefined;
  const pages = saved && without(saved, goneFrom(data, typed));
  const openIn = ({ routes, index = routes.length - 1 }: Pages): Page => routes[index].state ? openIn(routes[index].state as Pages) : routes[index];
  const form = pages && formOn(openIn(pages), place.values);
  if ((now < place.at || now - place.at >= absence) && !(form && typed.get(form) !== undefined)) return;
  return { ...place, values: { ...place.values, pages } };
}

/** Before the first screen of a workspace: reads what the phone has of it, and finds the place to go on. */
export async function open(store: Store, owner: string, userId: string, workspaceId: string, now = Date.now()) {
  const mine = store.shelf(owner, '');
  const here = store.shelf(owner, workspaceId);
  await Promise.all([mine.ready, here.ready]);
  // The app was only out of sight, for example behind its lock.
  if (mine.get('open')) return;
  mine.set('open', true);
  const place = mine.get<Place>(placeKey);
  // Off the phone before anything is shown. A page that can't be opened would otherwise be tried again at every start.
  // Also one that it hasn't come up with by now: nobody is taken there in the middle of something else.
  mine.set(placeKey, undefined);
  if (!place) return;
  await store.flush();
  // The first screen doesn't wait for this for ever, and somebody can be somewhere else by now.
  if (!mine.get(placeKey)) mine.set(placeKey, returnTo(place, workspaceId, startFrom(here, userId, workspaceId, now), within(here, 'typed/'), now));
}

/** The moment the app is left is what an absence is counted from. */
export function leave(mine: Memory, now = Date.now()) {
  const place = mine.get<Place>(placeKey);
  if (place) mine.set(placeKey, { ...place, at: now } satisfies Place);
}
