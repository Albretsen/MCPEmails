import { loadRevision } from './approvals';
import { MobileError, type MobileContext } from './auth';
import type { snapshot } from './snapshot';

type Answer = Awaited<ReturnType<typeof snapshot>>;

// Holding a notification on an iPhone opens a small view of the request (apps/mobile/notification-extension). It is a
// program of its own, reads the same snapshot as the app and can approve from there. What it can show depends on its
// build, and a build in the stores can't be corrected. So the server sees to it that none approves what it can't show.

/** The view says who asks and, with the number, what it knows. Builds before 0.3.0 don't send it. */
const viewHeader = 'X-MCPEmails-View';
/** Knows files that are only named beside the draft, forwards and sender warnings. */
const current = 'notification/2';
type View = 'current' | 'older';

/** Undefined for the app, whose answers stay as they are. */
export function notificationView({ headers }: Request): View | undefined {
  if (headers.get(viewHeader) === current) return 'current';
  // iOS puts the name of the program that asks first in its User-Agent, and this one also asks for JSON by name.
  // The app is called MCPEmails and never asks for JSON here.
  return headers.get('user-agent')?.startsWith('MCPEmailsReview/') || headers.get('accept') === 'application/json' ? 'older' : undefined;
}

/**
 * An older view counts the files in the draft and nothing else. With none there it says "No attachments" and offers
 * Approve, also for a program that is named beside the draft, for a forward and for a sender that has to be checked.
 */
const misread = (item: Answer['attention'][number]) => 'draft' in item && !!item.draft &&
  (item.forward || item.senderWarning || (item.files?.length ?? 0) !== item.draft.attachments.length);

/**
 * Without a draft an older view says "Open MCPEmails to check the latest status." and leaves only Review.
 * The current one is told that this server knows it: only then does what isn't mentioned not exist.
 */
export function answerFor(view: View | undefined, answer: Answer) {
  if (view === 'current') return { ...answer, view: current };
  if (!view) return answer;
  return { ...answer, attention: answer.attention.map(item => misread(item) ? { ...item, draft: undefined } : item) };
}

/** The second net, whatever a view offers: these are approved in the app, where all of it can be seen. */
export async function refuseUnseen(ctx: MobileContext, body: unknown) {
  if ((body as { action?: unknown } | null)?.action !== 'approve') return;
  const { item } = await loadRevision(ctx, body as Record<string, unknown>);
  if (item.files?.length || item.forward || item.senderWarning) throw new MobileError(409, 'review');
}
