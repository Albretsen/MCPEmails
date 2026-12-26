const post = {
  slug: '7-things-ai-agent-can-do-with-inbox-access',
  title: '7 Things Your AI Agent Can Do Once It Has Inbox Access',
  description:
    'Seven things an AI agent can do with inbox access: triage unread mail, summarize threads, draft replies, find attachments, chase follow-ups and route mail.',
  cover: '/blog/cover-7-things-ai-agent-can-do-with-inbox-access.svg',
  coverAlt: 'Seven things your AI agent can do with inbox access over MCP (MCPEmails)',
  authorId: 'asgeir',
  publishedAt: "2026-04-18T09:00:00.000Z",
  updatedAt: "2026-12-26T09:00:00.000Z",
  tags: ['Workflows', 'AI agents', 'Email'],
  featured: false,
  content: `Once your agent can read and send real email, the demo-ware stops and the actual work starts. Here are seven things you can have it do today: triage the unread pile, summarize a long thread, draft replies in your voice, dig up that one attachment, chase down follow-ups, route mail to the right place, and ship you a weekly digest.

Every example below maps to real MCP tools you can call right now. The tools are the same whether you connect Gmail, Outlook, iCloud, Fastmail, or a generic IMAP box. If you haven't wired an agent to your inbox yet, the [complete guide to giving your AI agent email access](/blog/how-to-give-your-ai-agent-email-access) covers the setup; the [2-minute connect walkthrough](/blog/connect-email-to-ai-agent-under-2-minutes) is the fast path.

One caveat up front, because it shapes half of this list: **the tools are request and response.** The agent is not pinged when mail arrives; it checks on a schedule. That sounds like a limitation, and for a few use cases it is, but it also means nothing fires without a clock you control. The exception is an [automation](/blog/automated-email-triage-rules): a fixed filing or forwarding rule that MCPEmails runs on its own schedule, with no model involved. If you do want a push, Pro and Business workspaces can add a webhook under **API Keys** in the dashboard, and MCPEmails sends a signed POST to your URL when new mail arrives. I'll flag where the timing matters.

## The toolset, in one breath

Everything here runs on a handful of core tools: \`inbox_list\`, \`email_read\`, and \`email_compose\`. The last two fold listing, reading, and searching (\`email_read\`) and sending, replying, and forwarding (\`email_compose\`) into one tool each, with an \`action\` parameter picking the variation. There are a few more: \`email_organize\` for marking read, flags, and folders, plus \`folder\`, \`draft\`, \`schedule\`, and \`contact_search\`. The first call your agent should always make is \`inbox_list\` to discover the connected accounts and their \`inbox_id\` values, so you never hardcode a UUID into a prompt.

The prompts below are written the way I'd actually type them to Claude or Cursor. The agent figures out which tool to call.

### 1. Triage the unread pile

The morning inbox is mostly noise with three things buried in it that matter. Have the agent sort that out before you've finished your coffee.

> Check my work inbox for unread mail from the last 24 hours. Group it into "needs a reply today," "FYI," and "newsletters/automated." For the first group, give me one line each on what they want.

Under the hood the agent calls \`email_read\` with action list and \`unread: true\` on the inbox \`inbox_list\` returned, reads the few that look important with \`email_read\` again (action read), and skips the rest. It can mark the obvious noise as read so it stops cluttering the count. For a deeper version of this, the [triage and summarize playbook](/blog/ai-agent-triage-summarize-inbox) goes tool by tool.

### 2. Summarize a long thread

You get added to a 40-message thread at message 38. Nobody is going to read up. The agent will.

> Read the thread with subject "Q3 vendor migration" and tell me where it actually landed: what was decided, who owns what, and any open question I need to answer.

\`email_read\` with action search finds the thread (it takes structured fields such as sender, subject, text and date range, and MCPEmails turns them into each provider's own search), then \`email_read\` with action read pulls the parsed plain text of each message. That read action can also return sanitized HTML and attachments when you ask, but for a summary the plain text is faster and cheaper.

### 3. Draft replies in your voice

Drafting is where agents earn their keep. The model writes the boring reply, you skim and send.

> Draft a reply to the latest message from Dana declining the meeting but offering two times next week. Match my usual tone, short and direct.

The agent uses \`email_compose\` with action reply, which sets the threading headers (In-Reply-To and References) for you, so the reply lands in the right conversation instead of starting a new one. Replies support CC, BCC, HTML, and attachments up to 15 MB total. My rule: let the agent draft freely, but keep a human on the send button for anything that leaves the building. Treat \`email_compose\` (whether the action is send, reply, or forward) as the step you actually review.

### 4. Find that one attachment

You know someone sent the signed contract in March. You do not know which of 200 threads it's in. Search beats scrolling.

> Find the most recent email with a PDF attachment from anyone at acme.com about the renewal, and pull the attachment out.

\`email_read\` with action search narrows it down with a provider-native query, then \`email_read\` with action read and \`include_attachments\` returns the file. Because the email is fetched live and discarded after the call, that attachment isn't sitting in some cache later. The [never-stored architecture](/blog/why-email-never-stored-matters) is the reason this is safe to point an agent at.

### 5. Follow-up reminders (this one is polling)

"Did the client ever reply?" is a question you forget to ask until it's too late. An agent can hold the thread for you, but here's where the poll-not-push reality bites.

> Every weekday at 4pm, check whether anyone replied to the proposals I sent this week. List the ones still waiting with the original send date.

There's no event that wakes the agent when a reply arrives. Instead you run it on a schedule, a cron job, your client's scheduled-task feature, whatever fits, and each run does the work: \`email_read\` with action search for sent proposals, then action list to see what came back. If you want a stale thread to nudge itself, the agent can even draft and queue a follow-up. On Pro and Business you can also ask in chat ("remind me if Dana has not replied in 3 days"), and that follow-up runs on our servers while the chat is closed. The [auto-responder build](/blog/build-email-auto-responder-mcp-agent) walks through the polling loop in detail, including how to honor the \`retry_after\` value when you hit a rate limit so you're not hammering the server.

### 6. Route or forward to the right place

Not every email is for you. Some belong in a shared box, a ticketing address, or a teammate.

> Forward anything that looks like an invoice to accounting@, and flag receipts I should keep for taxes.

The forward tool sends through your own provider, so the message keeps your domain's reputation instead of getting relayed from some third party. Flags and folders let the agent file things without deleting them. This is the kind of standing rule that pairs naturally with the unread-triage pass in #1, one run, two outcomes. When the rule is fixed (a known sender, one action), make it an [automation](/blog/automated-email-triage-rules) and MCPEmails runs it for you, with each forward held for your approval.

### 7. A weekly digest

End the week with a written summary instead of a guilty glance at an inbox you never cleared.

> Friday at 5pm: summarize everything I received this week that I haven't replied to, grouped by sender, with the single most important action item across all of it. Email it to me.

This stitches the others together: \`email_read\` (action search, then list) to gather the week, the same tool's read action for the ones that need detail, then \`email_compose\` to deliver the digest to yourself. Like the follow-up nudge, it's a scheduled run, not a reaction. You decide the cadence.

## What this costs and where the limits sit

All seven work on the [Free plan](/pricing), which costs nothing and connects one inbox. Personal adds inboxes for one person and raises the burst limit; Pro adds more inboxes for someone running a business, raises it again, and brings webhooks for new mail; Business includes a block of mailboxes, with a per-mailbox price above it, plus members with roles and a separate workspace per client. One inbox is plenty for a weekly digest; the moment you want work and personal mail on the same agent, that is Personal. Current inbox counts and prices are on the [pricing page](/pricing).

When you do hit a limit, the server returns a retryable error with \`data.retry_after\` in seconds. Honor it. And never blindly auto-retry an \`email_compose\` send, because a retry on a timeout can mean two copies of the same message land in someone's inbox. Pass an \`idempotency_key\` on every send and, after an unclear result, ask \`email_read\` with action \`send_status\` whether it went out.

## Start with one

Don't try to build all seven on day one. Pick the triage pass or the weekly digest, get it boring and reliable, then add the next. [Connect an inbox](/signup) and have your agent run \`inbox_list\` as its first move. The [tool reference in the docs](/docs) has the exact parameters for every call above.`,
};

export default post;
