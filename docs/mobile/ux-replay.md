# Mobile UX replay guide

Use this as a manual checklist. Run each row separately. A successful browser handoff proves only that the intended page opened. A sample decision never proves delivery.

The [on-demand physical iPhone check](../../apps/mobile/device-tests/README.md) automates a read-only subset of the current screen’s path. Run only on request. It has no schedule.

## Starting points

- **Guest** — Follow [native setup](native.md) in an isolated development build. Use real staging mode, signed out. Use an unlocked device. For fresh registration, start on Welcome. Never clear someone else's session.
- **Example** — Open `mcpemails-dev://preview/welcome` on Android or `com.mcpemails.staging://preview/welcome` on iOS. Choose Try an example.
- **Queue** — Open the same scheme with `preview/attention/populated` in place of `preview/welcome`. Reopen that link to reset each case. Preview links require a development build. Keep the sample and live sessions separate.
- **Paired** — Use [the no-delivery staging account](settings.md) with a dedicated session. Confirm the staging marker and no-delivery flag. If either fails, record Blocked and stop that case. Do not reset shared fixtures.
- **Hosted** — Use only an owner-controlled staging test account and its test inboxes. Use synthetic subjects, recipients and documents. Never send real email, grant new permissions, change subscriptions or reset a real password. Restore initial settings and remove only newly created test drafts.

Record build SHA, platform, viewport, text size, session type, starting state, tap sequence, expected and actual outcome, and cleanup. Mark each row Pass, Fail, Partial or Blocked. Include redacted evidence outside the repository. Run at standard size and repeat dense screens at accessibility XL on a compact phone.

## Core paths

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| A1 Recover access | Guest → I already have an account → Sign in with password → submit blank → type an address and a password → Forgot password? → Back by swipe, then by button → Forgot password? → Continue in your browser → return to the app → Back to sign in | Email validation, then a Reset password page with the address filled in. Back keeps the address and the password. The browser shows the correct environment’s reset form with the same address, and no address in the URL. Stop before requesting mail. The form then has the address, an empty password and a line about the new one. |
| A2 Resume registration | Guest → Create account → Create account in your browser → Back without completing → Continue in your browser | The page reopens. Back to sign in still offers providers. Open Google and GitHub separately and cancel each. |
| A3 Verify a receipt | Example → Find an invoice → Adobe Invoice.pdf → close it. Immediately open again twice. Repeat on a cold launch. | One page shows paid status and total. If opening fails, retry or dismiss without any claim that you can remove the sample. |
| A4 Verify recipients | Queue → Friday’s design review → scroll From through Bcc → Conversation → Review notes → close it → Edit → type invalid Bcc → Save | No hidden characters or clipped chips. At XL, labels stack above addresses. Invalid Bcc blocks save. Cancel and discard. |
| A5 Repair access | Queue → Settings → Inboxes → Studio → Reconnect → Simulate resolution → Back to Attention → Recent activity | Studio shows Connected, the reconnect action and pending problem disappear, and history records resolution. Repeat from Attention and check Settings. |
| A6 Quiet notifications | Queue → Settings → Notifications → turn on Quiet hours → Alex → toggle message details → immediately Back twice → reopen. Change Ends, leave, return. | No Save button. Both changes and the time persist within preview. The same time twice is marked and not saved. The page says that quiet hours go for the phone and the browser. |
| A7 Save reliably | Paired → repeat A6 rapidly, then reopen from Inboxes → the inbox → New emails in your browser. Repeat with network disconnected during save and once while backgrounding. Reconnect and relaunch. | The last chosen value survives relaunch and is saved once there is a connection. No changes leak to a second inbox. Restore original values. |
| A8 Protect a scheduled send | Queue → Print estimate → Edit → Now → Cancel → Keep editing → Cancel → Discard → Approve schedule → Undo → Approve schedule | Original time remains. The request leaves at once and the card says Approved. Undo brings it back. No immediate-send wording. |
| A9 Reject from an alert | Queue → Preview → walkthrough, or open the queue link ending in walkthrough instead of populated. Wait for arrival, expand → Reject → simulate verification → Recent activity | One rejection, no remaining request. Repeat with Review and cancel verification. The draft remains pending. |
| A10 Recover from failure | Open queue with offline, then error in place of populated → Try again each time. Open Not sent and resolve the sample. | Retry restores items. Failed send explains that nothing was sent. Resolution moves the sample to history. |

## Support-driven scenarios

These synthetic cases reflect recurring support themes. Start with B1–B4 when testing inbox setup and authorization. Web click clusters indicate where to investigate, not why a user struggled.

| ID and goal | Steps | What to verify |
| --- | --- | --- |
| B1 Missing app password | Hosted → Connect an inbox → Yahoo or custom IMAP → assume the provider has no app-password menu. Try help and Back. | Provider-specific next step, safe exit and no request to paste credentials in chat. Check that changing provider clears unrelated instructions. |
| B2 Repeated connection failure | Hosted → custom IMAP → use a controlled failing TLS fixture, retry, then correct the host. Separately simulate an SMTP-only failure. | Distinguish incoming mail from sending failures, preserve safe fields, never suggest disabling TLS, and avoid a duplicate mailbox. |
| B3 Repeated consent | Hosted → connect an assistant → cancel authorization → return and retry. With an already authorized assistant, ask twice for a read-only inbox summary. Compare with Settings → Ask me before sending. | Identify which prompt belongs to the assistant, account authorization or outgoing mail. Changing a sending rule must not be suggested to fix read consent. |
| B4 Approval missing on phone | Paired → keep Attention visible → add one synthetic request using the arrival instructions in settings.md. Check the same account and mailbox on both surfaces. Resolve on the second device while reviewing on the first. | Arrival appears without manual refresh. A stale request cannot commit twice. Check history and distinguish pending, handled and wrong-account states. |
| B5 Connected but cannot read | Hosted → inspect mailbox status → check connection → search a known synthetic subject in the same inbox through the assistant. Compare with a second inbox. | Distinguish connection health from a successful read. An error must not be presented as zero messages. Record mailbox brand and connection method separately. |
| B6 Draft versus reply | Hosted → locate a seeded message → create a standalone draft, then a linked plain-text reply draft. Inspect draft list and original thread. Delete only the two created drafts. | Both drafts are recoverable, reply points at the right thread, neither is sent. Report if read works but a write or threading fails. |
| B7 Wrong account or limits | Hosted → select a preconfigured test account with a known allowance → inspect workspace and usage → open the assistant’s account identity → return to the app | Verify identity and active workspace before attributing a limit to the plan. No purchases. |
| B8 Privacy and permission | Paired → compare browser details with phone notification settings → deny phone permission → reopen settings. Repeat with app lock enabled on an eligible device. | Denial has a recovery route. Locked views and notification previews do not leak details. Verify real push separately from the walkthrough. |

## Features added in 0.2.0

Run these on staging with a full native build. **Hold** means an email waiting for approval. Use test mailboxes only: approving really sends. Dates and database rows that a case needs are set up on staging, never on production.

### Help and messages to us

Use the isolated test account for every case that sends. A normal account creates a real ticket and email.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| C1 Read a guide | Settings → Help. Open each article, then Back. Tap the shortcut row where there is one. | Four groups, twelve articles, five steps at most. No clipped text or `{}`. On Android the article about deciding from a notification says that the app opens, and nothing mentions the Lock Screen. Shortcuts open the matching page. Owners, admins and members see the shortcut to connect one. Viewers do not. |
| C2 Names match | Follow each article on the phone and compare the names of pages, switches and buttons. Repeat in German and Japanese. | Same words in both places. |
| C3 Full help center | Help → Open the full help center. Repeat in Norwegian. | The external browser opens `/help`, then `/nb/help`. |
| C4 Required fields | Open the form from an article, then from the list. Send with no topic, then with no message. | The article's topic is preselected, an existing choice is kept. Clear message for each missing field, nothing sent. |
| C5 Keyboard | On a small iPhone and an Android phone, type 15 lines, switch to the emoji keyboard, close it, then tap the last line again. | Send stays fully visible above the keyboard, the cursor stays in view, no gap is left. |
| C9 Keyboard sideways | Turn the phone sideways and open the form. Tap the strip of the message field that shows, type 15 lines, turn upright and back. | The field moves above the keyboard at once and the cursor line is always visible. Send scrolls with the form. |
| C6 Send once | Double-tap Send. Reopen the form after Done. | One Sending state, then Message sent with `MCPE-TEST`. The form is empty afterwards. |
| C7 Keep the text | Send in airplane mode, reconnect, send again. Repeat with a stubbed 429. Go Back while sending on a slow network and reopen. | Offline and rate-limit errors keep the text. The retry succeeds. No second message goes out. |
| C8 Other account | Type a message, go Back, reopen. Then sign in to another account. | The draft is kept for the same account and gone for the other. |
| C9 Without an account | Sign-in screen → Help. Repeat from Connection interrupted and in the example. | Articles open. No form row when signed out or in the example. |

### Reminders, icon count and quiet hours

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| D1 Expires soon | Hold an email with 1 h 55 min of 24 h left, lock the phone. | One reminder within about 2 min. Tap opens that review. |
| D2 Grouped | Two holds expiring within an hour of each other. | One notification that names two. Tap opens the first to expire. |
| D3 Not needed | Decide the hold on the web first. Separately, sign out and in after a reminder. | No reminder, and no second one. |
| D4 Icon count | iPhone with three holds you can decide, app closed. Approve one on the web. Open the app. | The icon goes from 3 to 2 within about 2 min without a sound, and equals what can be selected in Attention. |
| D5 No old count | Sign out. Sign in as another user. Switch workspace. Turn phone notifications off. | The previous count never shows. Delivered approval and connection alerts are gone. |
| D6 Android | One hold, then decide it and open the app. | A dot or number while the notification shows, then none. |
| D7 Quiet hours | Set quiet hours to cover now and hold an email. Repeat on build 11. | No alert or sound on either. The request is in Attention. On the new iPhone build the icon count still goes up. |
| D8 Quiet hours end | Hold one email at 23:00, one at 06:30 and one at 07:01 with quiet hours 22:00 to 07:00. | Only the last one alerts. |
| D9 Two mailboxes | Two mailboxes, one quiet (Settings → Inboxes → the inbox → Quiet hours), both with a hold about to expire. Repeat with two people sharing one mailbox where only one has quiet hours. | The reminder covers only the other mailbox. Only the other person's phone alerts. |
| D10 Browser off | New emails in your browser off, quiet hours on, hold an email. | No phone alert during quiet hours. |
| D11 Older app | Build 11 against the new server: hold an email, then queue a connection notice. Upgrade it to the new build. | Normal approval alert, no connection notice. Notifications stay on after the upgrade. |
| D12 Hold a notification | iPhone, previews on, app lock off. Hold the notification of a plain email, of one with a PDF, one with a program, a forward and one with a sender warning. Repeat on build 14. | Approve & send and Reject only on the plain one. The others say how many files there are, or what to check, and have only Review. Build 14 says "Open MCPEmails to check the latest status." for the last three. |
| D13 Ended elsewhere | Turn on Show the subject and leave two requests on the lock screen. End the phone's session from the web, then open the app. Repeat on Android. | The sign-in screen. Both notifications and the number on the icon are gone. The same person gets notifications back after signing in. |
| D14 After an edit | As D1, but edit the email on the phone first and leave its page open. Hold the reminder and choose Reject. | One page with the new text, with Reject and Cancel. Back leads to the list, not to a second page. |

### Connection health

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| E1 Refused password | Change an IMAP mailbox's password at the provider, then have the assistant read mail. | Attention shows Inbox disconnected. Settings says 1 needs a fix, and Disconnected for that inbox. |
| E2 What waits | On that mailbox have one hold, two scheduled emails and one automation. Open the item. | Three lines under Waiting for you to reconnect, and one main button. |
| E3 Clears itself | Keep the page open while the assistant fails again. Then reconnect in the browser and return. | The page stays. Then Mailbox reconnected, and the item is gone without a restart. |
| E4 Only a timeout | Make the mail server unreachable. | Nothing in Attention and no push. |
| E5 Cannot fix it | As a member open a broken company mailbox. Open an Outlook account that has no mailbox. | Ask a workspace owner, or Mailbox unavailable with an explanation. No reconnect button. |
| E6 Assistant gone | Revoke an assistant's only access and open Settings → Set up approvals. Connect it again. | No longer connected, then Connected · Not used yet. |
| E7 Reconnect push | Free workspace: leave a mailbox broken for over 2 h. Repeat, but reconnect before 2 h. | One push that opens that mailbox, none later for the same break. No push in the second case. |
| E8 No clash with email | Queue a notice, then: add an open alert email for that inbox; or upgrade to a paid plan while the experiment runs; or use quiet hours that end over 10 h later; or break a mailbox with an hourly automation. | No push in any of them. Emails are unchanged. |

### The original of a forward

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| O1 Who sent it | Open a held forward, also one with a sender warning. | Original message shows the sender's name and address, date, attachments and the start of the text, above the forward itself. Each attachment opens. |
| O2 Slow or broken mailbox | Open one offline, and one whose mailbox cannot be read. | It says that the message cannot be shown. Reject still works at once. |
| O3 Gone or moved | Delete the original, then open the request. Repeat after moving it to another folder. | Deleted: it cannot be forwarded. Moved: it says so and still shows the message. |
| O4 Not a forward | Open an ordinary held email. | No Original message section. |
| O5 Holds still | Film a held forward opening from its notification with the app in the background, again with it closed, and from Attention. Repeat with a long email, an unreadable one, dark mode and the largest text. | The top bar looks the same all three ways. Once the draft shows, nothing on it moves: the original fills in empty lines, and the arrow beside Original message opens the rest. |

### Always allow this recipient

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| F1 Offer | As owner open a held automation forward with no rule. Turn the switch on. | The switch starts off. Recipients, automation, inbox, matching emails, note and limits are shown. |
| F2 Switch off | Approve with the switch off. | No rule. The next forward waits. |
| F3 Switch on | Approve with it on, with Face ID enabled. Send one more matching email from a verified sender. | The question lists everything, then Face ID, then Approved with Undo. After that the card says Sent · Always allowed. The next email goes without approval and today's count goes up by one. It says that these forwards go out without the inbox signature, and the next one does. |
| F4 Cancel | Cancel the question, then Face ID. Then let both through and tap Undo. | Nothing approved and no rule, all three times. |
| F5 Lost answer | Block `/api/mobile/allow` after the offer loads and approve. Unblock it after a minute. | The email is approved. The card says that the rule couldn’t be confirmed, stays until it is closed and opens the rules. One rule at most. It never says that no rule was added after an unclear try. |
| F6 Changed underneath | While the review is open, change the automation's filter, note or recipients on the web. Approve with the switch on. | The email is approved, no rule is saved, and a tap on the card opens the rules. |
| F7 No offer | Ordinary assistant send, sender warning, member account, already covered, a rule that is off, Pause all, a filter such as `-invoice`, and a decision from a notification button. | No switch in any of them. |
| F8 Manage | Settings → Always allowed → turn one off, then on. Remove it → Undo. Remove it again and wait for the card to go. Repeat as a member. Remove one without a connection. | Off at once, and its forwards wait. Turning it on asks and wants the phone’s check. Removed leaves the page at once and is off on the web from the tap on. Undo brings it back turned on, without a question. Without Undo it is then gone on the web too. Without a connection it is back at once, and a card says that it couldn’t be removed. Hidden automations are counted. Members can only read. |

### Paper plane refresh

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| G1 Pull and let go | Pull a little and release. Then pull until the tick and release. | First nothing is checked. Then one light tick, the plane hovers, flies off, the page closes without a jump. |
| G2 Change your mind | Pull past the tick, move back up, release. Separately grab the page while it returns. | Nothing is checked. The page follows the finger without a jump. |
| G3 While checking | On a slow network pull, then scroll to the last row and tap it. Pull again before it ends. | The tap opens, nothing shifts when the check ends, no second check starts. |
| G4 Failure | Airplane mode, pull twice. Repeat on every tab and in Settings. Then airplane mode off, without a pull. | Within five seconds the plane fades and does not fly off. The page stays as it is, and one card says Couldn’t refresh. Back online the card leaves by itself. |
| G5 At rest | Fling the list hard to the top. Leave it open while a request arrives. Pull on All caught up. | No plane, no tick, no movement at rest. The same animation when empty. |
| G6 Accessibility | Reduce Motion on. Then VoiceOver and TalkBack. | A still plane that fades, with Checking for updates. With a screen reader, the system spinner and spoken results. |
| G7 Fit | Dark mode, largest text, a small iPhone and one with Dynamic Island. | The plane stays below the status bar and above the workspace name. Sideways it stays below the bar. |

### Tabs

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| K1 Keep my place | Open each tab, scroll, switch away and back. | Same page and position. |
| K2 Tap the open tab | Open an activity item, then tap Activity twice. | Back to the list, then to the top. |
| K3 Selecting | Attention → Select → Cancel. Then approve several and tap Undo. | The selection bar comes up as the tab bar goes, and the other way round. No row moves. The badge drops at the tap and is back after Undo. |
| K4 From an alert | Tap a review alert while on Automations, with the app open and from a cold start. | The review covers the bar. Back returns to Automations. |
| K5 Between tabs | Open a stopped automation → Reconnect the inbox → Back. Tap 1 waiting for approval. | Back at the automation. Attention opens and Automations keeps its page. |
| K6 Fit | iPhone SE, iOS before 26, landscape, Android dark mode switched while the app is open, German at the largest text. | No text under the bar at the end of a list. Labels are readable. |

### The top of a page, large text and sideways

Use `preview/attention/held-list` and `preview/drafts`, then a staging account.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| T1 The title | In each tab scroll slowly down and up, then fling. Let go with the title half gone. Repeat in dark mode. | The large title goes and the small one comes in the middle. Settings never moves. The page fades out below the clock without a line. At the top nothing of that can be seen. A title that is let go halfway opens or closes. |
| T2 To the top | Scroll far down and tap the clock (iPhone). Scroll down again and tap the open tab. | The page goes to its top both times. |
| T3 Search and filter | Scroll down in Drafts → the button beside Settings. Repeat in Activity. | Drafts is at its search with the keyboard up. Activity is at its filter. |
| T4 One header | Open a request from the list and from a notification, a draft, an entry in Activity, an automation, Settings, Help and an example. Swipe back from each. | The same back button, title, height and soft edge everywhere. |
| T5 Too late | Reject a request on the web, then tap its notification. Edit another one on the web and tap its notification. Hold a third, edit it on the web, and choose Approve on the held one. | The first says that it was rejected, with Details. The second opens with the new text. The held one says that it changed, nothing is approved, and Review opens the new text. |
| T6 Largest text | Every tab, a request, a draft, Edit, a question and the sign-in page. Hold the title in a bar (iPhone). | No broken word and nothing cut off. Icons have grown too. The title is shown large while it is held. |
| T7 Sideways | Turn the phone in every tab, in a request, on the sign-in page and while typing in a draft. | The title is small from the start and nothing is under the notch. A request keeps its buttons in a low bar. The field with the cursor is above the keyboard. |
| T8 There and back | Halfway down a long request turn the phone and turn it back. Repeat with Edit open and something typed, and with a question open. | The same part of the text is on screen. The sheet is open with everything in it. |

### Automations

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| H1 Read the list | Open the tab with several automations on. | Each shows its last run that found mail and a switch. |
| H2 Pause and start | Turn one off, compare the web. Turn a paused one on from the list, cancel, then accept. | The web agrees. The line under the name goes with the switch, in the list and on its page. Turning on asks first and says it also handles mail that arrived meanwhile. |
| H3 Rapid taps | Tap a switch four times quickly. Repeat offline. | It ends where the last tap left it, also offline. The web agrees once the phone is back. |
| H4 Changed elsewhere | Pause one on the web and return. Delete one on the web while its page is open and refresh. | The switch follows without a pull. The page says that it is no longer available. |
| H5 Needs a fix | Open one that stopped because its inbox is disconnected. Reconnect and come back. | Listed under Needs a fix and counted on the tab. Step 2 stays disabled until step 1 is done, then turning it on clears the count. |
| H6 Cannot start | Turn one on whose API key lacks the permission, then one that is running. | Both stay off, each with its own reason. |
| H7 Read only | Open the tab as a member or viewer. | No switches. Details and history can be read. |
| H8 Waiting forward | Open one with a forward waiting. | 1 waiting for approval on the row, and a link to Attention. |
| H9 Plan pause and empty | Open one paused by the plan. Open the tab with no automations. | It says that it starts again by itself. A short explanation, with Create on the web for owners and admins only. |
| H10 History | Open more than 20 runs and show older runs. | No repeats or gaps. |
| H11 Fit | 80-character name, largest text, German, VoiceOver and TalkBack. | Text wraps, the switch stays tappable and reads the automation's name. |
| H12 Old runs keep their story | Change an automation from forward to move after it has sent forwards, and another from move to label. | Old runs still say what they did, in the list, the history and the run page. |
| H13 Start a forward | From the list, turn on a forward that needs approval, then one covered by a no-approval rule. | The question gives the address and says whether you approve each one. Cancel leaves it off. |
| H14 Edited meanwhile | Load the list, edit the automation on the web, turn it on from the phone. | It stays off, says that it was just changed and shows the new version. The next try works. |
| H15 Delete with forwards waiting | From the phone's browser page, delete an automation with waiting forwards. | The dialog shows the count and offers to cancel them. |

### Deciding, with Undo

[How it works](attention.md#deciding). Use `preview/attention/held-list`, or a paired session with several requests. U6 and U7 have samples of their own.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| U1 Take it back | Approve from the page, with a swipe, from the menu and from a selection. Tap Undo each time. | The request leaves at once and the page closes. After Undo the row is where it was, and so are the badge and the icon count. Nothing is sent. |
| U2 One after another | Within five seconds approve one, approve another and reject a third. Tap Undo. | Only the third comes back. The other two are sent, in that order. |
| U3 Leave at once | Approve and go to the Home screen within a second. Look on the computer. Repeat with app lock on. | Approved, and sent once. Nothing comes back when the app opens again. |
| U4 Close the app | Approve and close the app from the app switcher while Undo is up. | At the next start the request either waits or was decided. It is never gone without a trace in Activity. |
| U5 No connection | Airplane mode, approve one, wait a minute, turn it off. | The row stays away and nobody is told about the connection. It is sent once the phone is back. |
| U6 It didn’t work | `held-problems` → Approving fails → Approve & send. | After a few seconds the request is back. The card says Couldn’t approve, stays until it is closed and opens the request. |
| U7 Runs out | Open the request in `held-expiring` and wait 40 seconds. Again while typing in Edit. | The buttons give way to a note and Ask for approval again, which shows the new request on the same page. In Edit nothing changes. Save puts it back up with the new text and shows it, ready to be approved. When that fails, the sheet says that it expired and has a button to try again. |
| U8 From a notification | “Verify each decision” off. Tap a notification, approve, cancel Face ID, approve again. | Face ID both times. After Cancel nothing has changed. |
| U9 Screen reader | VoiceOver, then TalkBack: approve, and undo with the action of the card. Edit, change something, Cancel. Start without a connection. Hold a notification and step through it. | The card is read out with Undo and stays 15 s. The focus is not lost. A question is read from its first line. Only the open tab says that it couldn’t load. The email on the notification is read line by line, then the buttons. |
| U10 The card | Swipe it down, then to the side. Hold a finger on it for 10 s. Open a search with the keyboard up and approve from it. | A swipe settles it at once. The time stands still under the finger. The card is above the keyboard. |
| U11 Something to check | Sent from an address that can’t be checked, and Replies go to another address: swipe right, hold, then select both together with With a web page. | Both rows say in amber what to check. The swipe opens them and their menu has no Approve. The bar says how many to open and why, and has Approve for one. With a web page has a paperclip with 2. |
| U12 Changed while open | `held-changing`: open the request, wait 40 seconds, scroll down, tap Approve & send twice in a row → Read it again → Approve & send. Again with Reject, with Edit → Save once it has changed, and with VoiceOver. | The page starts at the top and says that it changed. Approve asks once, and the second tap is no answer. Read it again goes to the top, also for a screen reader. After that Approve doesn't ask. Reject never does, and neither does Approve after your own edit. |
| U13 Half an edit | Signed in, with two requests: Edit → type a word → Home screen → hold the app icon → Attention. Swipe that request right, hold it, then select both. Reject it, tap Undo, and open it. | Swipe and menu say Open, and the form has the word in it. The bar has Approve for the other one and says to open 1 to finish the changes. After Undo the word is still there. Rejected for good, it is gone. |
| U14 Gone in a hurry | iPhone and Android, signed in, with three requests, notifications and the widget. Approve one and go home at once. Approve the second and close the app from the app switcher while Undo is there. Open it and look at the list. Then in airplane mode: approve the second and go home. Repeat with the app lock on. | At home the icon and the widget say 2 right away, and that notification goes a moment later. Closed from the switcher they still say 2, with its notification, and the request is in the list. In airplane mode they say 2 as well, until there is a connection and the app is open again. |
| U15 Swipe after a start | iPhone and Android, signed in: open a request, close the app from the app switcher and open it again within half an hour. Go back from that request, swipe a row a little, then another one all the way. | Only the button comes, then only the decision with its Undo. The email never opens. |

### Several approvals at once

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| J1 Approve many | Select all 10 → Approve 10. | No question. One Face ID check with “Verify each decision” on. All rows leave together. The card says 10 approved with Undo, then how many were sent. |
| J2 Reject many | Select 5 → Reject 5 → Undo. Do it again and wait. | All five are back where they were. The second time they stay away and nothing is sent. |
| J3 One changed | Select 3, approve, and edit one from the computer within the five seconds. Repeat after approving one on the web. | The others are approved. The edited one is back, and the card says that it changed since you looked. The handled one is reported as already handled and is sent once. |
| J4 Disconnected | Select 3, one from a disconnected inbox. | Two approved. The third is back, and the card gives the reason. |
| J5 Lost signal | Approve 10, then airplane mode while Undo is up. Separately go to the Home screen at once. | Nothing unconfirmed is called sent, and nothing is said about being offline. It is tried again for ten minutes. What never arrived is back with a card. Every approved email is in Activity as scheduled or sent. None is sent twice. |
| J6 Face ID canceled | With “Verify each decision” on: approve, cancel Face ID. | Nothing decided, the selection is kept. |
| J7 Over 50 | Select 60 → Approve 60. | One check, one card. |
| J8 Plan limit | Two automation forwards left on a Free account, approve 4. | Two approved, two are back with the reason. |
| J9 Mixed schedule | Approve one scheduled and one unscheduled request together. | One starts sending, the other goes at its time. The card counts both. |
| J10 Count and voice | 10 waiting, approve 7. Repeat with VoiceOver and TalkBack. | The icon shows 3. The card is read once each time it changes, and Undo is one of its actions. |
| J11 Older app | Build 11: select and approve 3. | Works as before, with its counter. |
| J12 Sender warning | Let a forward wait because its sender failed DKIM or DMARC, and another because its sender could not be verified. Open each from Attention, then from its notification. | An amber warning with the right reason sits above the addresses and does not jump when the check finishes. The row says Check the sender. |
| J13 Warned and approve | Select two ordinary requests and one warned forward → Approve 2. | The bar says beforehand that one has to be opened. Two approved, the forward still waits. |
| J14 Only warned | Select only warned forwards. | Approve is off with the reason above it. Reject works for all of them. |
| J15 Warning elsewhere | Open the same account in build 11, and as a viewer. | Build 11 loads as before. The viewer sees no warning. |
| J16 Quick batches | Free account with two automation forwards left. Approve two, then at once two more. | The second two are back with the plan limit reason. None ends as a failed send. |
| J17 Send time passed | Select two requests, one scheduled for a time that has passed. | The bar says beforehand that one needs a new send time, and the button says Approve 1. Only that one is approved. |
| J18 Sending on hold | Staging: freeze the workspace, approve 2. Unfreeze and pause one inbox, approve one there and one elsewhere. Repeat with an inbox at 500 sends today. | Nothing on hold is approved. The reason is shown and the rest go. Reject works throughout. |
| J19 Changed meanwhile | Select 4 and edit one on the web. With “Verify each decision” on, approve, edit another while Face ID shows, then let Face ID succeed. | The first leaves the selection, and the bar says 1 left out: changed since you looked. After Face ID only the two that are still as they were shown are approved. |
| J20 Nothing left | Select some and edit every one of them on the web. Repeat, but reject them all there. Repeat with one that you approved from the selection, took back with Undo and selected again. | The selection is over, and a card says Nothing left in your selection, with the reason. Nothing is sent. |
| J21 Large text | Two largest text sizes, iPhone SE and a large iPhone, upright and sideways: select 4 → Approve 4. | Both buttons can be read in full and tapped, and the last row can be scrolled above the bar. Upright, Undo is below the words of the card. |
| J22 Sideways | Turn the phone while each of these is open: the selection bar, the card with Undo, Edit email, the always allow question, the setup statistics question. | Each follows the phone and nothing is cut off. |

### Editing a request

Use `preview/attention/held` → Re: Delivery date → Edit, or a request on a staging account. The camera needs a phone.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| K1 Photos | Add files → Photo library → choose three → Save at once. | No question about access. Each row shows its picture, and its size once it is ready. Save waits and all three are there. |
| K2 Too much | Add more than 10 files, then more than 4 MB. | The form says which file doesn't fit and how much is left, before Save. Taking it out is enough. |
| K3 Camera | Add files → Take photo → do not allow it. Choose Take photo again. | The phone asks once. After that the app says how to turn it on and opens the phone's settings. The form is as it was on the way back. |
| K4 Nothing extra | Send a photo that was taken with location on, a HEIC photo and a screenshot. Look at the received files on a computer. | Two upright JPEGs without a place, a time or the name of the phone, and a sharp PNG. |
| K5 Contacts | New install → the button in To → someone with two addresses. Repeat with one address, and leave without choosing. | The phone never asks for access. It asks which address. The keyboard and the rest of the form are as they were. |
| K6 Share one | iOS 18 or later, contacts not decided → type the start of a contact's name in To. | People from earlier emails come first. Apple's button is below them, and one tap adds that person. |
| K7 Paste | Paste `a@example.com, b@example.com; wrong` in Cc, then change and remove one. | Three addresses, the last one marked. Return goes on to the next field from an empty line. |
| K8 Quick choices | Open Edit in the morning, at 18:30 and at 23:30, and on a Sunday and a Monday. | Only times that are still to come, none of them twice. |
| K9 Own time | Choose a date and time → today, an hour ago → Save. | The reason is right below, and nothing is saved. In 12 and 24 hours the times follow the phone. |
| K10 Lock in between | Android with the app lock on: go to photos, the camera, contacts and Files, and come back. | After the unlock the same form has everything that was typed, and what was chosen. |
| K11 Keyboard | Largest text, and sideways: type in every field with Return. | The line being typed in and the people suggested for it are above the keyboard. Cancel and Save stay in sight. |
| K12 Nearly 4 MB | On a slow connection (Network Link Conditioner, Edge): add files that are 3.9 MB together → Save → Approve & send at once. | The request has them right away. The email goes out a few minutes later with all of them, and nothing comes back. |

### Files

Use `preview/attention/held-files`, then repeat P1 to P4 with an email on a staging account and on a phone. [Files of an email](files.md) says what each phone shows.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| P1 Every kind | A file of every kind → tap the picture → pinch, double tap, swipe through all of them → swipe down. | The picture opens out of its row. The first line of each document is in sight below the bar. The bar is dark in dark mode. The page of the newsletter says Blocked and shows no picture. The zip isn't among them. |
| P2 On its way | Tap a large file twice, then go back before it is there. Open it again and wait. Tap it once more. | The row shows how far it is. Nothing opens after going back. The last time it opens at once. |
| P3 Not shown here | Tap Drawings.zip, then Open in… Tap Invoice.pdf.exe. | Its name and size, and the share sheet. The program stays closed and can't be shared. |
| P4 Every place | Open a file in Edit, also one that was just added, in a draft, in Activity, and in Original message of both forwards. | The same viewer everywhere. In Edit the typed text is as it was. |
| P5 Fails | Files that stay closed → tap each. | One says to try again and goes on failing. One opens the second time. One is too large and says where to open it. |
| P6 Changed | Staging: open a saved draft, change it on the web, then tap a file. | No file of the new version opens beside the old text. The page reads the draft again. |
| P7 Lock | App lock on: open a PDF, go to the home screen, look at the app switcher and come back. Repeat with the share sheet. | The app switcher shows nothing of the file. It is closed when the app comes back, and nothing lies above the lock. |
| P8 Nothing left | Open some files and sign out. Look in the app's cache folder in a development build. | `Attachments` is gone. |
| P9 Double tap | Tap a file that was open before twice, quickly. Repeat with the one file of a forward's original message, and on Android with a Word file. | It opens once, and no message says that it can't be shown. |

### Store rating

I1 to I7 need a development build and `EXPO_PUBLIC_RATING_TEST=enabled` (see [native setup](native.md)). Force-quit between cases.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| I1 Right moment | One request waits. Approve it and do not touch the screen. | The card goes from Approved to Sent and leaves. The system popup shows about 2 s later. |
| I2 Queue not empty | Two waiting, approve one, wait 20 s. | No popup. |
| I3 Batch | Select all, approve, wait. | One popup, after the card is gone. |
| I4 Rejection | Reject the last request, wait 20 s. | No popup. |
| I5 Leaving | Approve the last request, open Settings within 3 s, stay 40 s, go back. | No popup. |
| I6 Trouble or sign-in | Go offline and reconnect before approving the last request. Separately, sign in and approve it in the same visit. | No popup. |
| I7 Screen reader | VoiceOver on, approve the last request. | The card is read in full. The popup comes about 2 s after it has left. |
| I8 Normal rules | Trigger off, new install, approve one request. | No popup. |
| I9 Android | Play internal testing, meet the rules, approve the last request with app lock off, then on. | Google's card may show with app lock off, never with it on. No extra unlock prompt. |
| I10 TestFlight | Meet the rules and approve the last request. | No popup, no error. |

Repeat C1, F1, F3, F8 and H1 in dark mode, at the largest text size, and in German and Japanese. Nothing may be cut off.

## Features changed in 0.3.0

### First run, practice and approval setup

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| J1 Practice signed out | Example → Reply for me → Review request → Approve & send. Tap Undo within 5 s, then Reject. | The page of a real request with one line that says it is practice. The card Approved, then the request again, then Rejected. Both results lead to Create account. |
| J2 Practice signed in | Hosted → Settings → Set up approvals → Try a practice request → Reject → Undo → Approve & send. Go Back while the card shows. | Same page and card. Back on Set up approvals the row says how it went. The card is gone on Settings, and Attention and Activity are unchanged. |
| J3 Set up approvals | Turn off **Ask me before sending** for one inbox and notifications on this phone, then open the page. Open each row and go Back. | The inbox is amber and says it sends without asking. Every row opens the page that changes it, and the page is right on return. |
| J4 Guide | New account. Go through the three steps, once with Skip for now and once connecting. | One main button per step. The last step ends on Attention. |
| J5 Assistant | Set up approvals → Connect an assistant → Claude. Connect it, return. Ask Claude the question, return again. | Not used yet and Share prompt, then Used today and no main button. No clock time. Set up again opens the steps. |
| J6 No connection | With Claude connected, open Assistants once. Close, airplane mode, open. Look at Assistants, Claude and Set up approvals, and pull down on each. Repeat with an account that signed in just before airplane mode and never got an answer. | Claude is connected, with the same line as before, and nothing says Finish connecting. Only a pull brings a card, Couldn’t refresh. With the second account the assistants have no line, and every row opens. |

Repeat J1, J3 and J5 at the largest text size, on 375 × 667, sideways, in dark mode and with a screen reader.

### Activity

Use a staging account, or `preview/attention/held-activity` for every state at once.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| R1 One row | Approve a request, one with a later time and a forward of an automation. Open Activity. | One row for each, that goes from Sending… to Sent, or says Scheduled for and when. Its page tells who asked, who approved and when it was sent. |
| R2 It failed | Approve a request that the provider refuses. | One row that says Not sent, never Approved. Try again is on its page and on the row. |
| R3 Ask again | Let a request expire → Activity → swipe right, or open it → Ask for approval again. Reject the new one. | The row says Asked again at once, and its page leads to the request in Attention. After the answer it says Rejected and leads there. |
| R4 Cancel and Undo | Scheduled → swipe left → Undo. Cancel again and wait for the card to go. Repeat from the page, and in airplane mode. | It leaves the list at once, comes back, and is then Canceled. No question. In airplane mode it comes back and a card says that it couldn’t be cancelled. |
| R5 Change the time | Change time on a scheduled send → pick one → Undo. | The new time shows at once, the old one after Undo. Nothing is sent early. |
| R6 Filters | Open each one, also on an account where it is empty, then pull to refresh. | Its own words and icon when there is nothing. The list never jumps, and the filter stays in sight. |
| R7 Days and size | Entries of today, yesterday, earlier this week and last month. Scroll fast through 200. Repeat at the largest text. | Today, Yesterday, the weekday, then the date. No gaps while scrolling, nothing cut off. |

### Settings and signing out

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| S1 What an inbox needs | One disconnected inbox and one whose setup was never finished. Reconnect the first, then open the second. | 1 needs a fix, as in Attention. After that 1 not finished, while Attention says All caught up. The tap goes on with the setup in the browser. |
| S2 Switches | Move each switch quickly several times. Repeat in airplane mode. | It moves at once and nobody says Saved. Without a connection it stays and is saved later. Only Ask me before sending goes back, and a card says why. |
| S3 Sender name | Settings → Inboxes → an inbox → change the name → Back → return → Save. | The typed name is still there. Save shows only while it differs, then Saved. |
| S4 Quiet hours | Turn them on with two inboxes, then change them for one of them only. Set the phone to another time zone. | One switch for both, then a row for each. The page says which city’s time it is. |
| S5 One inbox | An account with a single inbox: Ask me before sending, then Notifications. | Its switches are on the page itself. |
| S6 Sign out | Sign out → Cancel, then confirm. Repeat with an edit that was typed and not saved, within 5 s of approving a request, in airplane mode, and from the page that shows when the account can’t be loaded. In airplane mode, approve one request, wait for the card that it failed, approve another one and sign out at once. Then save an edit in airplane mode, open Settings, turn airplane mode off and sign out at once. | It always asks. It mentions lost text only when there is some. The approval is on the web afterwards. When it couldn’t be sent, you stay signed in and a card says so: the one about the last request. Signing out once more works. With the saved edit the row is busy for a moment, the question mentions no text, and the edit is on the web. |

### The next person on this phone

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| L1 Websites | iPhone: open a link from an email, sign in to that website and tap Done. Sign out of the app, sign in as another person and open the same link. Repeat with the page open while this session is ended on the web, and by closing the app right after signing out. | The website is signed out every time, and the open page closes by itself. Safari is as it was. |
| L2 Removed and installed again | iPhone, signed in, with the app lock on, notifications with subjects and the widget: remove the app, install the same build, open it. Separately, update from the released version while signed in, and restart the phone. | It opens signed out and asks for no unlock. The new widget and the notifications show nothing of the account. After the update and the restart the person is still signed in. |

### Notifications

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| N1 The switch | Settings → Notifications → Notify me on this phone, off and on. Repeat in airplane mode, and with notifications blocked in the phone's settings. | It moves at once. Without a connection it goes back with one line that says why. Blocked, it is off and a line opens the phone's settings. Allow them there and return: it is on. |
| N2 Several requests | App open on Activity. Make three requests within a few seconds. Then make one with Attention open, and one with its list scrolled down; scroll up to it. | One card that ends as 3 new requests. One vibration. A tap opens Attention. In the open list the row comes in with a vibration, and there is no card. Further down there is one, and it leaves when the row is in sight. |
| N3 In the way | Make a request while you edit another one, while a question is open and while several are selected. | Nothing lies over Cancel and Save. The card comes when you are done. |
| N4 Away with it | Pull the card a little and let go. Hold a finger on it for 10 s. Swipe it up, and the next one to the side. | It comes back, waits, and leaves the way it was swiped. |
| N5 Show the subject | Turn it on, lock the phone and make a request for two people. Turn it off and make another. | Who asks, the subject and To … and 1 more. Then the usual text. |
| N6 Hold it | Hold the notification from N5. Approve one and reject one. | The same preview and buttons as without the subject. |
| N7 Handled elsewhere | Two requests on the lock screen. Decide one on the web and open the app. Close it and decide the other on the web. | The first is gone when the app has opened. On iPhone the other goes a little later, and the widget follows. |
| N8 Somebody else | Turn it on, sign out and sign in as another person. Then as the first one again. | Off for the other person, on for the first. |
| N9 Private inbox | Turn off Show email details for one inbox and make a request there. | The usual text for that inbox only. |
| N10 One after the other | Two requests with notifications. Open one from its notification, leave the app and open the other the same way, then go back. Again while you edit the first one, and with its own notification while you edit it. | Back from the second goes to the list. What was typed waits below it, with every word, and no request is there twice. |

### Closed or without a connection

“Close” is swiping the app away in the app switcher. The server log or the web shows what arrived. [What the phone keeps](storage.md) says what to expect of anything else.

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| W1 Open without a connection | Look at every tab and open two drafts. Close, airplane mode, open. Repeat with app lock on. | After the lock every tab has its content at once, and so do those two drafts. Nobody is signed out. Back online it is up to date without a jump. |
| W2 Half an edit | Request → Edit → change text, recipients and time, add a photo and a file. Close without saving. Open. | The same sheet with everything in it, also the files. Repeat with a draft and with a message under Help. |
| W3 Save in airplane mode | Edit a request, Save. Close, open, airplane mode off. | The sheet closes at once and the page has the new text, also after the restart. The server gets it once, as one new version. |
| W4 Approve what was just saved | Airplane mode: edit, Save, Approve & send. Airplane mode off within ten minutes. | First the edit, then the approval of that version. |
| W5 Changed elsewhere | Airplane mode: edit and Save. Change the same request on the web. Airplane mode off. | The sheet opens again, or a card leads to it. Every word is there, and nothing on the web was overwritten. |
| W6 A decision is not kept | Airplane mode: approve, then close at once. Open. | The request waits as before. Nothing was sent. |
| W7 Switches | Airplane mode: quiet hours, message details, a sender name and an automation. Close, open, airplane mode off. | All of it stays as it was chosen and is on the web afterwards. |
| W8 A sending rule | Airplane mode: turn on Ask me before sending. | It goes back and a card says that it wasn't saved. |
| W9 Where somebody was | Open a request, close, open within half an hour. Again after an hour. Again by tapping a notification. | The same page. Then Attention. Then the request from the notification. |
| W10 Somebody else | Type half an edit and save another one in airplane mode. Sign out, sign in as another person, then as the first one. | The question before signing out mentions it. Neither account finds any of it. In a development build `Documents/kept` has nothing of the first one. |
| W11 Nothing is dead | Airplane mode: tap everything once on every tab and in Settings. Among them Connect an inbox, Reconnect, Show drafts in the chat, another workspace, and in Activity Cancel send, Change time and asking for approval again. | Nothing is grey that wasn't grey before, and no tap is without an answer. It happens at once, or its button is busy for a moment and a card says that it couldn't. Nowhere a word about being offline. |
| W12 Search drafts | Type a word that a draft in the list has. Repeat in airplane mode, also with a word that none has. Close the app with the search open, open it in airplane mode, then turn that off. Send one of the matches and search again. | The rows are there at the first letter, in the order of the list, and stay in place when the mailboxes answer. In airplane mode the drafts on the phone, or No matching drafts, never Couldn’t load. The sent one doesn't come back. |
| W13 Saved | Open a draft and type. Repeat in airplane mode, close, open, airplane mode off. | Saving… for a moment, then Saved, and never Saving… for longer than three seconds. The text is in the mailbox afterwards. |
| W14 All caught up | With an empty Attention open: airplane mode for ten seconds, then for two minutes. | Nothing changes the first time. The second time it says after a minute or so that it couldn't check, and is back by itself. |
| W15 Removed from a workspace | With two workspaces, look around in both and go back to the first. On the web, remove the person from the second. Pull down in the app. | Nothing is said, and the second is no longer offered. In a development build `Documents/kept` has fewer files than before. Added to it again, that workspace opens fresh, without text from before. |
| W16 Changed back | Airplane mode: turn an automation on and off again. Edit and save a request, then edit and save it once more. In one with three files, take out the first and save, then change its text and save. Airplane mode off. | The automation is off, and its page has no run from in between. Each request has the last text here and on the web, the second one with its two files, and nothing comes back to a form. |

## Release matrix

Use every lane for a full review. Log the outcome of each variant separately. Record the actual app build, backend revision, device, test account class and any missing access. Leave a failed attempt in the evidence when a rerun succeeds.

| Journey | Replay and required outcome |
| --- | --- |
| New user | Start clean → examples → decline or exit signup → register on a disposable staging alias → verify if required → return to native sign-in → connect an inbox → connect an assistant → cold launch. Check progress, duplicate signup and cancellation at each handoff. |
| Returning user | Try wrong password → forgot password → open delivered link → mismatch → correct → reuse link → verify old password fails and new works. A refused password leaves its field at once. The phone never offers to save it, whether you go back by swipe or button or tap Create account, and does offer after a successful sign-in. Repeat with a different browser, expired link and offline recovery. Test Apple and Google independently, including cancellation and returning to the correct account. |
| Mailbox owner | Run B1–B7. Cover wrong IMAP host, SMTP failure, revoked access, reconnect and duplicate connection. Reopen each provider guide, cancel and return. Verify reads from the selected mailbox after reconnect. |
| Assistant user | Deny consent → retry with minimum scope → complete PKCE → repeat a read → revoke → retry. Check both hosted setup guides. Test each sending rule on isolated test state and restore it. |
| Approver | Run A1–A10, U1–U15 and B4. Compare unchanged, edited, scheduled and rejected decisions. Include attachment preview and removal, peer edits and duplicate decisions. Check the original thread and recipient mailbox separately. |
| Away from desk | Run the [physical suite](../../apps/mobile/device-tests/README.md). Repeat when notifications are off, when a peer handled the request, after switching account and on locked hardware. Check notification content, long press, protected review, biometric cancellation, retry and privacy in app switcher. |
| Interrupted user | Flip preferences quickly → Back → cold launch. Repeat offline, on reconnect and during a competing change, and run W1–W16. Verify no silent loss or stale overwrite. Repeat with failed rule writes. |
| Scheduler | Try invalid time, reschedule, cancel, peer change and delivery at the new time. Force disconnected mailbox at dispatch. Verify retry unavailable until repaired. Distinguish failed, retrying, uncertain and already sent. Check destination after the due time and count copies. |
| Leaving user | Switch account, sign out, reopen, attempt stale deep link. Check prior data is hidden, and run L1 and L2. For a disposable user only, try deletion cancellation and completion, then verify access is gone. |
| Accessibility | Repeat dense screens in dark and light mode, compact width, large text, reduced motion, screen reader and keyboard visible. Check focus order, truncation, tappable controls and error recovery. |

Use the device-tests subdirectories for onboarding, physical alerts, isolated failures and delivery. Run delivery only with explicit permission for actual messages between the two owned seed addresses. Keep all write fixtures separate from store reviewer accounts. Record server evidence and screen evidence separately. A successful service call cannot certify its native controls.
