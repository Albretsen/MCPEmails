import { scoped, type Request, type Scope, type ScopedReply } from './scoped.ts';

type Reply = ScopedReply & { mailboxId: string; name?: unknown; showDraft?: unknown; health?: unknown };

/** What the app does with one inbox besides its settings in the account. A change says what it replaces, and the server
 * refuses it when that is no longer so. */
export function inboxClient(request: Request, scope: Scope, mailboxId: string) {
  // Leaving the page doesn't stop it. What was tapped is saved.
  async function send(body: object, timeout?: number) {
    const reply = await scoped<Reply>(request, scope, '/mailbox', { ...body, mailboxId }, new AbortController().signal, timeout);
    if (reply.mailboxId !== mailboxId) throw Error('Another inbox');
    return reply;
  }
  return {
    async rename(name: string, previous: string) {
      const { name: saved } = await send({ action: 'sender', name, previous });
      if (typeof saved !== 'string') throw Error('Not saved');
      return saved;
    },
    /** Whether assistants show the drafts of this inbox in the chat. Undefined: this workspace doesn't have that. */
    async drafts() {
      const { showDraft } = await send({ action: 'details' });
      return typeof showDraft === 'boolean' ? showDraft : undefined;
    },
    async showDrafts(showDraft: boolean, previous: boolean) {
      if ((await send({ action: 'draft', showDraft, previous })).showDraft !== showDraft) throw Error('Not saved');
    },
    /** Signs in to the inbox, which can take a while. */
    check: async () => (await send({ action: 'check' }, 60000)).health,
  };
}
export type InboxClient = ReturnType<typeof inboxClient>;

/** The switch for drafts in the chat. It moves at once, and taps while one is being saved become one more change. */
export function draftSwitch(client: Pick<InboxClient, 'drafts' | 'showDrafts'>, show: (on?: boolean) => void, failed: () => void) {
  let confirmed: boolean | undefined;
  let wanted: boolean | undefined;
  let running = false;
  return {
    /** False when the server couldn't say. */
    async load() {
      try {
        const now = await client.drafts();
        if (!running) show(confirmed = wanted = now);
        return true;
      } catch { return false; }
    },
    async set(on: boolean) {
      if (confirmed === undefined) return;
      show(wanted = on);
      if (running) return;
      running = true;
      try {
        while (wanted !== confirmed) {
          const next: boolean = wanted;
          await client.showDrafts(next, confirmed);
          confirmed = next;
        }
      } catch {
        // Only the answer may have been lost, so ask what the server has now.
        const before: boolean = confirmed;
        confirmed = await client.drafts().catch(() => before);
        if (confirmed !== wanted) failed();
        show(wanted = confirmed);
      }
      running = false;
    },
  };
}
