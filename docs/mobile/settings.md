# Checkpoint 5.5 · Hosted staging integration

## Run on a development device

Use Node 24 in `apps/mobile`. Configure the private, ignored `.env.local` with `EXPO_PUBLIC_AUTH_ENV=staging`, `EXPO_PUBLIC_STAGING_PROJECT_REF=eustaging`, `EXPO_PUBLIC_SUPABASE_URL=https://staging.mcpemails.com`, the matching public anonymous key as `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `EXPO_PUBLIC_PAIRED_FIXTURE=enabled`. Restart Metro or rebuild the embedded bundle after changing public configuration. Keep all passwords and session grants out of the bundle.

Install the Debug build. On the trusted Mac that holds the private fixture identity, provision each installation once. Use a connected, unlocked iPhone UDID, a booted iOS Simulator UUID or an Android emulator serial. The script checks the staging origin, grant, workspace and no-delivery settings response before transferring a rotating refresh grant to the app's private cache.

```sh
node scripts/verify-staging.mjs
node --experimental-strip-types scripts/pair-iphone.ts "$DEVICE_UDID"
```

Open the app to move the grant into device secure storage and remove the transfer file. An embedded iPhone build needs no Metro, SSH tunnel or local API. For simulator development run `scripts/preview-ios.sh`. Android emulator development needs only `adb reverse tcp:8087 tcp:8087` for Metro. Loopback builds open Attention automatically. In button mode the standard sign-in and registration controls open the paired account without a social login. Sign-out preserves the development pairing. Revoke its session before transferring the device. Repeat provisioning if the grant is lost or revoked.

Set `EXPO_PUBLIC_TEST_SIGN_IN=disabled` and omit the pairing flag for ordinary staging sign-in. Never include development pairing in a distributed build. The older loopback helper remains available for unpaired local development and does not support hosted attachments.

## What reaches the server

The staging backend uses a bearer token, an active Auth session and the user's default workspace. A browser's selected workspace can differ. Both clients use the same settings, approval, attachment and event routes. The server checks visibility and permission on each request. Decisions must match the displayed mailbox, creation time and revision. Unsupported message formats are read-only. Reviewers can attach up to ten files totaling 5 MiB on editable drafts. The app downloads preview content on demand.

The dedicated account has no mail credentials. It accepts only synthetic recipients under `fixture.invalid`. Edits persist on staging. A decision records the outcome without entering the dispatcher. Ordinary authorized accounts use the existing approval decision flow, which can deliver mail. Never run these destructive test scenarios on an ordinary account.

### Several workspaces (0.3.0)

`GET /settings` lists the person's live memberships in `workspaces`. With more than one, Settings shows a Workspace row. The choice is stored on the phone per account and sent on every request as `X-MCPEmails-Workspace` (`apps/web/src/lib/mobile/workspace.ts`).

- The server reads role, mailboxes and permissions from the named workspace and checks membership each time. It never falls back. A malformed id, a deleted workspace or a lost membership answers 412, which no other mobile route uses. The app then forgets the choice, opens the default workspace and says so. 401 and 403 still sign out.
- Without the header the oldest workspace answers. Builds 11 and 14 always work that way.
- `workspaceVisit` in `apps/mobile/src/settings/workspace.ts` binds every request to the workspace it was made in. Switching mounts a new `Dashboard`, so lists, selections, counts and late answers of the old one are dropped. New screens must use the `auth` or `request` they are given, never `useAuth` directly.
- Browser handoffs carry their workspace in the sealed grant. A task for another workspace replaces an earlier paired sign-in of the same person. Tabs share that sign-in, so a tab still open for the old workspace reloads before it can save anything (`apps/web/src/lib/mobile/task-tab.mjs`). A browser with an ordinary web login in another active workspace is still refused with the recovery page.

### The pages (0.3.0)

What a person looks for most comes first: the account and workspace, their email, this phone, help, what opens on the web, signing out, and the version. The routes in the code keep their old names (`Mailboxes`, `Approvals`, `No-approval rules`, `New mail`). `pageTitle` in `presentation.ts` has what people read, and that is the text of the row that led there.

- **What an inbox needs** comes from `inboxState` and `inboxesState` in `feedState.ts`, for Settings, the page of an inbox, Set up approvals and Activity. Only what Attention lists “needs a fix”. An inbox whose setup was never finished is “not finished”, and a tap goes on with it in the browser.
- **A single inbox** has its switches right on “Ask me before sending” and “Notifications”. With several, each has a row.
- **Quiet hours** are under Notifications, one switch for all inboxes as long as they have the same hours. They hold back the phone and the browser, and requests wait in Attention. The hours belong to the time zone of the phone that set them. On a phone where it is another time, the page says which city's time they are.
- **Saving.** A switch moves at once and says nothing more. What is changed about an inbox's notifications, and its sender name, reaches the server afterwards, also when there is no connection for a while or the app was closed (`inboxChanges.ts`, [saving later](storage.md#saving-later)). Only the fields somebody changed are written over what the inbox has by then. If the same field was changed elsewhere, that stays and a card says so. A sending rule is the exception (`ruleWriter.ts`): it is so when the server has it, and never sent a second time by itself. Without an answer it goes back and a card says so. Only the sender's name has a Save button, and “Saved” (`src/ui/Saved.tsx`) after it, because nothing else on the page shows that. A name the server didn't take is back in its field.
- **Nothing important ends with a single tap.** What can be taken back has Undo, everything else asks. Turning off a check always asks, or wants the phone's own check.
- **Signing out asks** (`SignOut.tsx`), in Settings and on the page that shows when the account can't be loaded. The question says that requests wait and notifications stop, and that changes that are only on this phone are lost, when there are some. [Saves that still wait](storage.md#when-it-goes) go to the server before it comes, and the row is busy meanwhile. What was done a moment ago reaches the server after the answer (`settle` in `signingOut.ts`), so Cancel leaves the time for Undo as it was. Each takes 8 seconds at most. When some of it did not work, its card is shown, before those of older failures, and the person stays signed in. An older failure keeps nobody. Choosing another workspace settles it too.

### Set up approvals (0.3.0)

**Settings → Set up approvals** (`apps/mobile/src/onboarding/ApprovalSetup.tsx`) shows how approvals are set up now. Each row opens the place that changes it: every inbox and whether it asks first, the connected assistants, notifications on this phone, and practice. The first-time guide opens for a new account, from Attention, and from **Resume setup** when it was left early.

What the app says about an assistant comes from `assistantState` in `assistantStatus.ts`. It never says more than the server knows:

| Known | Shown |
| --- | --- |
| Access, and MCPEmails has answered a request from it (`verifiedAt`) | Connected · Used today, Used yesterday, or Last used with a date |
| Access, no request yet | Connected · Not used yet |
| A working credential without a profile of its own | Connected to MCPEmails |
| Its access was removed | No longer connected |
| Nothing | No line. It can still be connected under another name. |

Each assistant’s page has one main button, from `nextStep`: connect it, share the install link or the setup, or try a question in a new chat. Once it has been used there is none, and setting it up again is behind a quiet button. The page checks by itself every few seconds and when the app comes back from the browser.

Until the server has answered, all of these pages show its last answer, which stays [on the phone](storage.md) (`last` in `assistantCache.ts`, `shown` in `useAssistantStatus.ts`). It is only shown. A step of the guide, the first question to ask and the card that says “connected” take an answer from now (`status`). **Finish connecting** is there only when an answer says that the assistant isn't connected. Without any answer the rows have no line and the pages say nothing about it. They go on looking, and whoever pulls down gets the usual card.

### Editing a held message

`draft.editable` means the whole text can be rewritten, which is all builds 11 and 14 know. `edit`, beside the draft, is for everything else: held replies, held saved drafts, and any message with an HTML signature, a sender alias, a Reply-To or [files that those builds refuse](files.md#the-server). `edit.body` is the person's own words. `signature`, `quote` and `files` are shown and never sent back, and `fixed` names the fields that cannot change. The app answers with `keep: true`, and the server puts the new words in front of exactly what was stored (`apps/web/src/lib/mobile/held-edit.ts`). Which HTML can be edited is decided in `own-words.ts`, for saved drafts too, and `testdata/plain-edit-cases.json` holds both to the same answers. HTML that a text field would flatten has no `edit` and stays read-only, as do forwards. `noEdit` then says [why](backend.md#how-an-email-looks). The same goes for a message whose text part has more in its kept end than the kept HTML shows.

A saved draft lives in the mailbox, so `/mcp-server/approval-draft-edit` changes it there, in three steps: raise the approval's revision with its content untouched, so other screens can no longer approve the old version, rewrite the draft, then record the server's own new read of it. An edit can therefore raise the revision by two. Whatever fails after the first step leaves the request as it was, or records what the mailbox now holds as a new version, and the answer is `changed`. Only the draft is recovered that way, not a new send time.

`saved` beside the draft marks a held saved draft. When its review opens, the app posts the version it shows to `POST /api/mobile/held`, which does the same comparison (`check: true`) without touching the mailbox. `same` changes nothing, `changed` means a new version to load and read, `gone` means there is no draft left to send, and `blocked` means it now has another sender or conversation. The app keeps the buttons off until the answer or 15 seconds, because the approved send compares the draft again anyway. The website and older app builds do not check on opening. They get what a failed edit recovered, and otherwise the refusal at send time.

A draft that a rewrite would change (another From address, `format=flowed`, a calendar part and the like) is recorded with `draft_snapshot.locked` when it is held, or at its first check, and offers no `edit`.

`draft_snapshot.from` holds the senders that are not the inbox's own address. The review shows them: first in the text on the phone (`Sent from`, all builds), and as the sender on the website and the card. `draft_snapshot.thread` holds the message ids the draft answers. A check or a failed edit never records a draft whose sender or conversation changed, because not every place that can approve shows those. The request keeps its old digest, so approving it anywhere is refused at send time, and the app only offers Reject. A request held before these fields existed is followed when its digest proves that neither changed.

The app's editor stays open with the typed text after every refused or unanswered save, also when the request changes or disappears behind it. `/settings/approval` adds one word, `reason`, to a refusal so the app can say why. Text is only saved to a newer version when that version keeps the same signature, quote and files.

Deploy `mcp-server` before the web app: until then saving such an edit fails and changes nothing.

### When it expires and who asks

Two fields beside the draft of an approval, never inside it: builds 11 and 14 refuse unknown keys there. Both are also in the answer to a tapped notification.

- `expiresAt`: when the request stops waiting. Left out when it never does. From that moment it is gone from `attention` and stands in `activity` as `expired`, whether or not a job has marked it, and the event stream says `changed`.
- `assistant`: who asks, one line of at most 60 characters. An automation gives its own name, a key somebody made by hand the name they gave it, and a connected assistant the name on the consent screen (`apps/web/src/lib/oauth/client-identity.ts`). A vendor gets its plain name, such as Claude, only when every address registered for the connection is that vendor's. A revoked key keeps its name. Left out when nothing is known, and for an email sent from the web client. `apps/web/src/lib/mobile/assistants.ts` finds all names of an answer with one query, and a failed one only costs the names.

Entries in Activity carry `assistant` too. A send has it from its request.

### Always allowed

On the website these are the no-approval rules. `POST /api/mobile/allow` (`apps/web/src/lib/mobile/allow.ts`) offers and saves one of them from a held automation forward, and lists, pauses, resumes and removes them. The phone sends the approval it showed and the version of the offer. Recipients, automation and inbox come from the stored request. The approval is always decided first through the ordinary route. The rule is then saved by `no_approval_rule_from_forward`, which locks the automation, refuses unless it is still exactly what the person was shown, and saves in the same transaction. Repeating a request finds the first one's rule. Until that migration is applied nothing is offered. Writes run as the person's own session.

Nothing is offered unless the automation's recipients and note still match the held email, or when a condition is not plain words (Gmail and Outlook read values such as `-invoice` or `in:inbox` as search operators) or the automation's name has control or direction characters. A lost answer is shown as not confirmed, never as not saved. The list and the resume prompt count the automations the person can't see, because resuming switches those on too.

Settings → Always allowed has a switch for each entry. Turning one off happens at once, whatever changed about it meanwhile. Turning it on takes a check away, so it asks, wants the phone's own check, and sends the version that was on screen: a newer one is refused as `changed` and shown first. **Remove stops the entry from the tap on** (`removeRule` in `allowed.ts`):

1. The entry leaves the page, a card offers Undo, and the server turns the entry off at once. Its forwards wait for approval.
2. When the time for Undo has passed, the server removes it. If the app was closed before that, the entry is still there, turned off.
3. Undo turns it on again as it was, with the version the first step left. It asks nothing, because nothing is allowed that wasn't a moment ago. If somebody changed the entry in between, it stays off and a card says so.

An entry that was off is only removed. When it can't be turned off, it is back at once and a card says that it couldn't be removed. One that the server can't turn off, because what it covers is gone, is removed right away.

## Repeating the live test

Set `MOBILE_FIXTURE_CLI` to the absolute path of `scripts/mobile-fixture/run.py` in the operator checkout. Its README covers adding seed modules. Keep the private identity file outside both repositories.

Run `python3 "$MOBILE_FIXTURE_CLI" reset` for the original four inboxes, three approvals, a failed scheduled send and a disconnected mailbox. Reset preserves the identity and workspace. To expand the scenario, add a numbered SQL module and matching invariants in the fixture tools, then extend the mobile data contract and tests.

1. Leave Attention open on both simulators with the same test account. Run `python3 "$MOBILE_FIXTURE_CLI" arrival` on the computer. Look for **New artwork ready for review** at the top without touching either screen. Repeating the command replaces that extra row.
2. Under **Ask me before sending** change what happens for Studio, and under **Notifications** the message details of Projects. Reopen the account and confirm both values. Run reset again, then `python3 "$MOBILE_FIXTURE_CLI" check`.
3. Open one request on both devices. Edit its Cc and schedule on one phone. A stale decision from the other must be refused. Approve or reject the current revision and verify removal in a new session. Reset again.
4. Separately test session expiry and [a lost connection](ux-replay.md#closed-or-without-a-connection).
5. Add a text file, save the draft, and verify a second session can preview the saved bytes. Confirm that a stale revision cannot retrieve them. Race two decisions and check that only one succeeds.

The foreground event stream carries only change hints. The app fetches a new authorized snapshot on connection, change or resume. It reconciles every 30 seconds while connected. Disconnected polling waits 1.5 seconds on Attention and 15 seconds elsewhere, with backoff on failure. Backgrounding cancels the stream and requests. This does not provide background push notifications.

## Verification on 2026-12-16

EU staging served backend revision `a03e6476f`. With the Mac helper stopped, a signed embedded iPhone build launched and validated an authenticated, writable, no-delivery snapshot. The physical-device check ended at that snapshot. Interactive approval tests ran on iPhone 17 Simulator and a Pixel 9 emulator.

A computer inserted an isolated approval while both Attention screens stayed open. The first captured frames showing it were approximately 1.15 seconds after the database creation timestamp on iOS and 0.97 seconds on Android. These are single-run observations including capture time. iOS approved a request and scheduled another. Android edited a subject, added Cc and uploaded a text file. iOS opened the saved text and stopped displaying it after rejection on Android. Both screens returned to the three original approvals after reset.

Separate authenticated HTTP sessions confirmed settings persistence, encrypted attachment round-trip, rejection of stale reads and decisions, and one accepted decision plus one conflict for competing requests. No dispatch was queued. Ordinary provider sign-in, delivery through a real mailbox, assistant-originated requests and physical push delivery were outside this fixture test.
