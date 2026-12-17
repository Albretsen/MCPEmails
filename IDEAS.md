# Ideas

Raw idea capture. Nothing here is decided, scoped or scheduled. One heading per
idea, newest first, with the date it was captured.

## MCPEmails companion app (2026-12-14)

Explore a companion app for people who use MCPEmails with an AI assistant.
One possible use is to review a reply the assistant drafted and approve or
edit it without reopening the chat.

Which tasks would benefit most from a separate app? Would they work better
on mobile, desktop or both?

## Guided onboarding to the first tool call (2026-10-26)

Rework onboarding so a new user connects an inbox, connects an AI assistant and
makes their first tool calls from that assistant before they ever see the
dashboard. People who connect an inbox and start using the product early stick
around far more.

- Step 1: connect an inbox. Step 2: connect an AI assistant (Claude, ChatGPT
  and the other supported clients). Step 3: run a first prompt in the
  assistant, and the onboarding page confirms the tool call arrived.
- The dashboard comes after step 3, or after an explicit skip.
- A/B test it against the current flow with the existing experiments system.
  Primary metric: share of signups with a first tool call within 24 hours.
  Secondary: week-4 retention and paid conversion.

Open questions: how the page detects the first tool call live (poll usage rows
or a realtime channel), what to do for clients that cannot connect from a
browser handoff, and whether skip should be visible from step 1.

## Affiliate program, invite-only pilot (2026-10-24)

Pay a small group of hand-picked partners (AI workflow creators, AI tool
newsletters, automation consultants) a share of what their referrals pay.
Researched and parked on 2026-10-24; full design in the gitignored
Documents/plans/affiliate-program-20261024.md.

- 25% of net revenue for the first 12 months per referred customer, not
  lifetime. 30-day hold, refunds and chargebacks clawed back.
- One Stripe promotion code per partner, because connector installs never see
  a tracking cookie. Checkout already accepts promotion codes.
- Rewardful or PromoteKit, or Stripe codes plus manual payouts for under 5
  partners. 90-day pilot with a kill rule.
- Never put partner codes in directory listings or tool output (Anthropic and
  OpenAI directory rules).

Open questions: whether partners bring enough volume at our price points,
discount leakage to buyers who would pay anyway, and the Norwegian tax side
(private Norwegian partners count as fee recipients, reverse-charge VAT on
foreign commissions).

## Inbox handled for you (2026-10-24)

Sell the result instead of the tool ("service as software"). A scheduled agent
triages the inbox and leaves reply drafts for the user to review and send. It
never sends on its own.

- Builds on what exists: automations, scheduling, draft tools and the draft
  card. The new piece is an LLM step inside the automation run, which today is
  rules only.
- Priced per inbox per month or per drafted reply, not per seat.
- We pay the inference, not the customer's own AI chat, so cost per inbox
  decides whether it makes money.

Open questions: inference cost per inbox, how to avoid charging people who
already drive MCPEmails from their own LLM twice, and what counts as a
"handled" email if billing is per outcome.

## Done-for-you unsubscribe and cleanup (2026-10-24)

Internal pilot only. Requires an internal owner's credential, the workspace
flag `subscription_cleanup_enabled` and an active paid subscription.
Included at no extra charge. The review card shows suggested senders
and keeps existing mail unless the user chooses Archive.

After approval, MCPEmails requests verified one-click unsubscribes, prepares
drafts for email requests and leaves links for the user to open. It skips
unsafe unsubscribe requests. Only messages from selected senders in the
scan are eligible for archiving.

OWED: 2026-12-19 Check scan successes, approval refusals, one-click failures,
archive counts and any successful calls outside the internal pilot.

## Auto-triaging customer support that fixes its own bugs (2026-10-21)

A customer support system built on top of the mailbox tooling we already have.

- Incoming support mail is filtered by JEV (sic, as dictated) on two axes:
  how important it is, and whether it needs a feature build or a bug fix.
- Bug fixes get handed to a Docker sandbox that reproduces the bug, builds the
  fix and opens a PR.
- Feature requests stay on a list for a human to pick from, they do not
  auto-build.

Open questions: what the importance signal actually is, how a sandboxed agent
gets a safe repro of a customer bug without customer data leaving the account,
and what gates a generated PR before a human sees it.
