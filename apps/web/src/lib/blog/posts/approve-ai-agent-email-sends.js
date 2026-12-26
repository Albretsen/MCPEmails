const post = {
  slug: 'approve-ai-agent-email-sends',
  title: 'Human Approval for AI Agent Email Sends',
  description:
    'Set up human approval for AI email in ChatGPT or Claude. Test a held send, choose who reviews company replies and check what happens on private mailboxes.',
  cover: '/blog/cover-is-it-safe-to-give-ai-agent-email-access.svg',
  coverAlt: 'Human approval for AI agent email sends (MCPEmails)',
  authorId: 'asgeir',
  publishedAt: '2026-08-02T09:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z',
  tags: ['AI email safety', 'Human approval', 'AI agents', 'Email automation'],
  featured: false,
  content: `You can require human approval before ChatGPT or Claude sends email through MCPEmails. Set the inbox's sending rule to **Review before sending**. When the assistant tries to send, the message waits in **Approvals** until a signed-in person approves or rejects it.

## The three sending rules

Each inbox has one sending rule. Open **Inboxes**, click the inbox and open the **Sending rule** tab in the side panel. Only workspace owners and admins can change it.

- **Review before sending.** Sends, replies, forwards, draft sends and scheduled sends made by an assistant or an API key wait until a signed-in person approves them. Tick **Show review card in chat** to also get each held send as a card in chats that support it.
- **Confirm in chat.** The assistant shows you the message and asks for a yes in the chat, then sends that exact message. This is a chat confirmation. It is not a signed-in approval. It keeps a well-meaning assistant from sending too early, and nothing more.
- **Send automatically.** No routine confirmation. Workspace rules and safety holds still apply.

Click **Save review setting** to save your choice.

## What approval-required sending changes

With **Review before sending**, an outbound request becomes a proposed action instead of an immediate send. MCPEmails stores the request encrypted and lists it on the **Approvals** page. The reviewer sees the full message, the signature and every attached file by name, then approves or rejects it. An assistant or an API key can never approve. The card in the chat can reject a request, and approving opens mcpemails.com, where you must be signed in.

The email goes out right after approval. A scheduled message goes out at its time, or right away if that time has passed. A request that changes after you opened it must be reviewed again.

Approval is deliberately an inbox setting, not another prompt convention the agent has to remember. Telling an agent “do not send yet” is useful, but it is still an instruction. An approval requirement is a product control that applies even when a workflow gets busy or a prompt is imperfect.

## Set up human approval for business email

1. Open **Inboxes** in MCPEmails and click a test mailbox under your control. On the **Sending rule** tab, choose **Review before sending** and click **Save review setting**.
2. Use an assistant connection with permission to send from that inbox. Request a test email addressed to yourself with the subject “Review check”. A saved draft alone will not open an approval.
3. Open **Approvals** and click **Review & approve** to check the sender, recipients and body. Reject the test request. Verify its status before repeating the setup on each business mailbox.
4. For a [shared team mailbox](/for/teams), have the intended reviewer open the test request too. On a company mailbox the reviewer must be a workspace owner or admin. One who has no access to that mailbox can decide, but does not see the message text.

An [accounting team](/for/accountants) can use this check before allowing invoice reminders. Verify the recipient and invoice number against your own records each time.

## Where you approve

Every route ends with a signed-in person making the decision.

- **The Approvals page** in the dashboard. Click **Review & approve**, then **Approve & send**, or click **Reject**.
- **The approval email.** About a minute after a send is held, the people who can decide it get an email with Approve and Reject buttons. Each button opens a page where you confirm while signed in. The links stop working once the send is decided or expires. Forwards from an automation come in one email per automation, with a link to **Approvals** instead of buttons.
- **Slack**, for company mailboxes shared with everyone in the workspace. An owner or admin opens **Approvals**, then **Settings**, **Slack channel** and **Connect**, and pastes a Slack incoming webhook URL. The channel gets one message per held send, with buttons that open MCPEmails. Sends from private mailboxes and from mailboxes shared with chosen people are never posted to Slack.
- **The MCPEmails app** for iPhone and Android. Review, edit, approve or reject a held send, one at a time or several together, with optional push notifications. The app is free, and the links are at the foot of every page on mcpemails.com.

## Who can make the final call?

On a private mailbox, only its owner can see and decide a held send. Nobody else sees the request, including the workspace owner and admins. On a company mailbox, a workspace owner or admin decides. Members can look at the request, and they cannot decide it.

It also makes review easier to reason about. A message has one of a few clear states: pending, approved and queued for delivery, rejected, cancelled, or expired. The goal is not to turn every email into a committee meeting. It is to put a deliberate checkpoint in front of the sends where judgment matters.

## How long a held send waits

A held send waits 1 day unless you change it. A workspace owner or admin can open **Approvals**, then **Settings**, and set **Held sends expire after** to 1, 3, 7 or 14 days. The new time applies to sends held after the change. When the time runs out, the request expires and nothing is sent. Ask the assistant to prepare the email again if you still want it.

## Sends that wait whatever the sending rule says

Three things can hold a send even on an inbox set to **Send automatically**.

- **Automation forwards.** A forward made by an [automation](/blog/automated-email-triage-rules) waits for approval for at least 7 days. If it expires or fails, use **Forward again** under **Recently decided**. The exception is a no-approval rule: a workspace owner or admin clicks **Add rule** on the **Automations** page and lists up to 20 exact addresses. A forward then goes out without approval when a rule covers every address it goes to. No assistant or API key can add a rule. Mail that failed its DKIM or DMARC check, mail that arrived before the rule was on, and anything over the rule's daily limit still wait. With **Verified senders only** on, which is the default, so does mail whose sender cannot be verified. On a private mailbox, only a rule its owner made counts.
- **Outside recipients, on the Business plan.** Under **Settings**, **Workspace**, **Advanced**, an owner or admin can fill in **Allowed recipient domains**. Email to anyone outside those domains then waits for approval. On a company mailbox a workspace owner or admin approves it, on a private mailbox its owner.
- **Safety holds.** When one identical message goes to many recipients within an hour, further copies wait for approval. A scheduled message that is a day or more overdue goes to **Approvals** too.

## A useful way to divide the work

The cleanest workflow is simple:

1. Let the agent read, search, and summarize the inbox.
2. Ask it to prepare a reply or follow-up when appropriate.
3. Review only the messages that are ready to leave the company.
4. Approve the correct ones. Reject any that need changes and request a revised version.

For example, a support lead can ask: “Draft replies to the five customers waiting longest, in our usual concise tone.” Once the lead asks the agent to send those replies from a mailbox set to **Review before sending**, the requests enter the queue. The lead opens **Approvals**, checks the small set of final messages, and releases them. Nobody has to copy text between tools or hand over unsupervised sending access.

## When to enable it

Choose **Review before sending** for a mailbox when any of these are true:

- The agent writes to customers, prospects, vendors, or candidates.
- Several people share responsibility for the address.
- The inbox represents a regulated or sensitive function.
- You are still learning how an agent behaves with your real email.

For low-risk personal reminders, you may decide **Send automatically** is appropriate. MCPEmails lets you make that decision per inbox instead of forcing one safety posture across every account.

## Approval is not the same as fewer capabilities

The best guardrails do not make an agent useless. Your agent can still identify urgent messages, use a [repeatable inbox-triage workflow](/blog/ai-agent-email-workflows-and-prompts), prepare replies in the right thread, and schedule a send for later. Approval simply separates preparation from commitment.

That separation is especially helpful if you are new to AI email access. Start with a read-only API key, then allow drafting or sending with approval enabled. Once you trust the workflow, keep the approval step for high-stakes inboxes and choose a lighter setup elsewhere. For the broader security model, read [Is It Safe to Give an AI Agent Email Access?](/blog/is-it-safe-to-give-ai-agent-email-access). How Claude's own Gmail and Microsoft 365 connectors handle sending is compared in [can Claude send emails?](/blog/can-claude-read-my-email#can-claude-send-emails)

## Keep the agent focused, not overloaded

Approval is part of MCPEmails’ broader design: a compact email surface with clear actions, not a pile of overlapping tools and safety rituals. The agent gets a small set of email verbs; the product applies the approval policy where it counts. You get safer automation without making every workflow harder to use.

Ready to try it? Connect an inbox, set its sending rule to **Review before sending**, then let your agent prepare the next batch of replies for review.`,
};

export default post;
