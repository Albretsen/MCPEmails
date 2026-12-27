# Checkpoint 2 · Attention

The standalone developer preview uses four fictional items and local recent activity. Signed-in accounts never enter this preview automatically. The [account summary](setup-backend.md#mobile-account-summary) uses a separate navigation stack. The welcome demonstration cannot schedule an approval in either home screen. Only a genuine signed-in session has account, biometric and sign-out controls. The preview instead has **Settings → Exit preview**. The **Preview** menu at the top of Home is also available from Settings.

## Try it

On the prepared Mac, run `apps/mobile/scripts/preview-attention-ios.sh` from the checkout root. It verifies the staging development project, reuses or starts its local Metro server, and opens the installed simulator app. Use `SIMULATOR_UDID` to target another simulator with the same build. A new installation first needs the development build connected to this checkout as described in [native setup](native.md). No account is required to view the examples.

From the sign-in screen choose **Preview with sample data**. Open a failed send or disconnected mailbox and choose **Simulate resolution**. Approval rows now open the [Checkpoint 3 review](README.md#checkpoint-3--approval-walkthrough). It moves into **Recent activity**. Resolve all four to reach **All caught up**. Pull to refresh preserves local changes. Choose **Preview → Requests** to start over. Nothing sends email, reconnects a mailbox or records a real decision.

The launcher takes an optional scenario argument. Development builds accept the same names as exact URL suffixes.

| Scenario | Result |
| --- | --- |
| `walkthrough` | Start with an empty list. A fictional request arrives automatically after 3.5 seconds. |
| `populated` | Reset to two approval requests, one failed send and one disconnected mailbox |
| `clear` | All caught up, with recent activity |
| `loading` | Brief simulated loading followed by the example list |
| `offline` | Simulated loss of connectivity with retry |
| `error` | Simulated service failure with retry |
| `ask` | All caught up, two of three mailboxes send without asking |
| `ask-one` | One mailbox, with its switch in the card |
| `ask-mixed` | One switch to use, two mailboxes this person can't change |
| `ask-locked` | Nothing this person can change |
| `ask-paused` | Two mailboxes set to confirm in chat, which the workspace paused |
| `ask-fail` | Every change fails and goes back |
| `held` | The signed-in screens: a held reply, saved drafts (same, changed, gone), a signed email with a quote. Activity has expired requests |
| `held-list` | The signed-in list with every kind of row: about to expire, scheduled, with files, several recipients, a sender warning, another address for replies, one this person can't decide, a disconnected inbox and a send that failed. Three inboxes, and enough requests to scroll |
| `held-message` | What the text of an email can hold: links that open at once and links that ask first, emails with formatting (their own colors, a wide table, right to left, slow, failing once), 17 recipients, a forward, 17 000 characters, and every reason why there is no Edit |
| `held-files` | [Files](files.md) in a request, a saved draft, the original of a forward and Activity, and files that don't open |
| `held-expiring` | A request that expires 40 seconds after the link is opened |
| `held-changing` | A request that changes 40 seconds after the link is opened |
| `held-problems` | **Approving fails** can't be approved and comes back after a few seconds. The connection is gone from 20 to 40 seconds after the link is opened |
| `workspaces` | The signed-in screens in three workspaces (one with a very long name, one without a name), each with its own requests, drafts and activity. A fourth can no longer be opened |

iOS uses `com.mcpemails.staging://preview/attention`. Android uses `mcpemails-dev://preview/attention`. Append a suffix such as `/clear` or `/offline`. Omit it for a populated list. These are local development routes, independent of the provider callback. Query strings, fragments and unknown paths are ignored.

## The list

`src/settings/Feed.tsx` draws requests under **Waiting for approval** and everything else under **Needs a fix**. The newest is first, always, so a request that Undo brings back is where it was. `src/settings/attentionRows.ts` holds the order and what each row can do, as plain functions with tests.

**A row** is `src/ui/MailRow.tsx`, the same one for every email in the app:

1. The subject, and the time it was asked for. An older one says its day.
2. The first recipient and "+2" for everyone else, Cc and Bcc included. A paperclip with the number of files at the end, also of [files that the draft has no place for](files.md#the-server). What a forward takes along from the original isn't counted. The first line says it.
3. The first line of the email. With something to check it says that instead, in amber: **Check the sender** after a sender warning, and **Sent from** or **Replies go to** with the address when that isn't the inbox (`rowSays`).
4. The small print: when it goes out if it is scheduled, how long it waits (`expiry()`, amber in the last hour), who asks, and the inbox when there is more than one.

An address is shortened at its end and never broken inside a word. At the largest text sizes nothing on the row is cut off except the first line of the email, and the time gets its own line. A screen reader hears one row as sentences.

**Swiping and holding** is `src/ui/RowActions.tsx`, around any row. The menu is the phone's own (`HoldMenuModule` in `modules/air-preview`). A build without it has only the swipes. A screen reader gets the same actions by name.

| Row | Swipe right | Swipe left | Hold |
| --- | --- | --- | --- |
| Request | Approve | Reject | Approve & send or Approve schedule, Edit when it can be edited, Select, Reject |
| Request with something to check (3. above), or whose send time has passed | Open | Reject | Open, Edit, Select, Reject. It is never approved without being opened |
| Request this person can't decide, or that has expired | | | Open |
| Disconnected inbox | | | Reconnect, which opens its page |
| Send that failed | | | Open |

- Letting go before the icon settles leaves the button standing. Past that point, felt as one tap in the hand, letting go does it. A quick flick only opens or closes.
- One row is open at a time. A scroll, or a tap on any row, closes it.
- Approve and Reject go through [`useDecide()`](#deciding). When that says no, for example because Face ID was canceled, the row comes back.
- Give `RowActions` a `key` that changes with the version of the request. A swipe can then never approve words nobody has seen.

**Expiry.** A request that runs out while the list is open says **Expired** within a second and can't be approved, rejected, edited or selected any more. The next answer from the server takes it away.

**Movement** is in `src/ui/TabList.tsx`, for every list on a tab. `src/ui/rows.ts` decides what moves: a row that leaves closes and the others follow, one that comes back or arrives above others opens up, and the corners of the card go along. The first draw, rows that were only scrolled to, and another list after a search don't move. Nothing moves with Reduce Motion. Sections need a stable `key`, or their rows can't be followed. For a moment after rows have moved a tap does nothing, so it can't land on the wrong one.

**Selecting** starts from **Select** in the heading or in the menu. The checks slide in and the text makes room. Rows that can't be selected fade and do nothing until it is over.

**Nothing waiting.** The same list draws **All caught up**, so pulling to refresh works the same. The sky fades in after the last row has left. A look that fails [doesn't change it](storage.md#without-a-connection) for a minute.

To check on a phone, open `held-list`: swipe a row slowly past the middle and back, let go early, let go late, hold one and pick each choice, hold and lift without choosing (the request must not open), swipe one while another is open, scroll with a row open, and leave the first request until it says Expired. Repeat with Reduce Motion, the largest text, VoiceOver and TalkBack.

## Deciding

Approve and Reject happen at the tap. Nobody is asked “Approve?” and nobody waits for the server. The page of a request, a swipe, the menu of a held row, a selection and every sample use the same `useDecide()` from `src/settings/decisions.ts`.

1. **Who is it?** With “Verify each decision” on, and for every request that was opened from a notification, the phone asks for the face, finger or code first. After Cancel nothing has changed. This check is security and stays.
2. **The request leaves at once**: from the list, the badge and every count in the app, and its page closes. They all read `data` from `useSettings`, which is already without it.
3. **The card at the bottom** says Approved or Rejected and has Undo for five seconds, or less when the request or its send time runs out before that. Undo puts the row back where it was.
4. **Then the server is told** (`decisionQueue.ts`, a plain module with tests). One decision goes after another, with the exact `id`, `mailboxId`, `createdAt` and `revision` that were on screen at the tap. The server refuses any other version, so words nobody has seen are never approved.
5. **The card follows the email**: Sending…, then Sent once Activity has the send, or Scheduled for tomorrow, 09:00. After a rejection it just leaves. The test server sends nothing, and the card says so.

**When it didn't work** the request is back in the list. The card says why (`troubleText` in `batch.ts`), stays until it is closed, and opens the request, also when the app was locked in the meantime.

**Without an answer** it is tried again by itself for ten minutes, and the app never says that it is offline. An answer that was lost is looked up in the account first. It is only asked again while the request still waits as it was. After ten minutes the request comes back with a card.

**Leaving the app** ends the time for Undo. iOS then gives the app a little longer (`BackgroundTime` in `modules/air-preview`). A request that has to be told after leaving names who decided it (`lasting` in `workspace.ts`), and the session lets only those through, for a minute. Signing out and choosing another workspace or account wait for what is still open, eight seconds at most (`settle` in `signingOut.ts`). If the phone closes the app while Undo is on screen, nothing was decided and the request still waits.

**Outside the app** nothing can be corrected once the app is closed (`launch/outside.ts`). The number on the icon and in its menu, and the widget, count a request until the server is asked about it. That is when the app is left at the latest, so they fall at once for whoever goes home right after the tap. They count it again as long as there is no answer, or when it was refused. Its notification can't be put back, so it goes once the server has agreed. The answer brings the whole account, so they are also right about anything else that happened. None of this is in a screen: it works the same behind the app lock.

**What the phone stores** is `untouched`, not `data`. It is only without a request once the server has agreed, so one the server never heard of is there again at the next start.

**Two questions are left**, where Undo is no help (`asksFirst` in `src/approval/decisionProtection.ts`). An email that [changed while it was open](drafts.md#editing) may not be the one somebody read. “Approve & always allow” lets later emails like it go out unseen. Its rule is made after the server has agreed to the approval, and the same card says how that went. Both at once are one question.

### The card

`UndoCard` (`src/attention/DecisionToast.tsx`) draws `undo` (`src/ui/undo.ts`). It is one card for the whole app: decisions, drafts, Activity, no-approval rules and “Claude is connected”. `undo.offer` is for what can be taken back, `undo.tell` for what only has to be said. News that arrives by itself, such as a new request, drops in from the top (`notifications/foregroundBanner.tsx`), so the two never meet.

- It lies right above the tab bar, the selection bar or the keyboard, on every tab and on the pages over the tabs. Pages with their own buttons down there don't show it: a request and a draft. The time runs on meanwhile.
- One card at a time. Doing something else settles the one before. What can still be undone goes first, then what failed, the oldest first. Only somebody who is about to sign out or choose another workspace sees the newest failure first.
- Red is for what certainly didn't happen. An email that nobody could confirm as sent (`unsure()` in `src/drafts/words.ts`) is amber, as in Activity and Drafts.
- A swipe down or to the side settles it now. A finger on it stops the time.
- With large text, and where a word would break beside it, the button is below the words. On its side a phone has the width for both.
- With a screen reader it stays 15 seconds, is read out in full and has Undo as an action. Android's own setting for how long messages stay counts as well.
- What only had to be said and lay under another card has its whole time once it can be seen.

### When a request runs out

- The heading says **Expires in 3 h** beside the time, amber in the last hour.
- At the end the buttons give way to a note and **Ask for approval again** (`src/approval/Expired.tsx`). The same page then shows the new request, ready to approve. A send time that has passed becomes tomorrow at 09:00, and the page says so.
- Somebody who is editing keeps the sheet and every word. **Save** puts the request back up and saves the changes to it, as one step, and the page shows it with its buttons. If that fails, the text is still there, and the sheet says why with **Ask for approval again** under it.
- An expired request is never approved: there is no button and no swipe for it, and the server refuses it.

### Several at once

The number on the button is what will happen: **Approve 3**. A request with a sender warning, with another address for the sender or for replies, with text somebody typed and hasn't saved, or whose send time has passed, has to be opened by itself, and the bar says why before the tap (`openFirst` in `batch.ts`, the one rule for swipe, menu, screen reader and selection). One with typed text opens with its form, and the row doesn't mention it. It can be rejected from the list: the text goes with it, and Undo brings both back. Whatever is changed or decided elsewhere meanwhile leaves the selection, with the reason in the bar. When nothing is left, the selection is over and a card gives the reason (`settings/selecting.ts`). The bar lies over the list, so no row moves when it comes and goes. It is one low row on a phone on its side. More than 50 go out in groups of 50 (`settings/Selection.tsx`, `batch.ts`).

### Questions and vibration

A question (`src/ui/Question.tsx`) leaves the way it came, whether by a choice, a tap outside, a swipe or Android's Back. The answer counts at once and nothing can be tapped while it leaves. For that it has to be inside `Exit` (`src/ui/Exit.tsx`, checked in `tests/alerts.test.ts`). Under the app lock it is gone in the same frame.

A screen reader begins with the question itself, as soon as the sheet has faded in: it passes over what is still transparent and would land on the last button. What a page says aloud goes through `useSaid` (`src/ui/onTop.ts`), which waits until that page is the one on screen. A tab is there before it is opened, and its error is nobody's business on another tab.

`haptic.press` belongs to the tap on Approve or Reject, `success` to an approval the server has agreed to while its card is still up, `error` to a failure and a face that wasn't recognized, and `warning` to a question about something that can't be taken back. Never two at once.

To check on a phone, open `held-list` and `held-problems`: approve by button, swipe, menu and selection, and undo each. Approve three requests within five seconds. Approve and go to the Home screen at once, then return. Approve **Approving fails**. Open `held-expiring` and wait, once on the page and once while typing. Repeat with “Verify each decision” on, Reduce Motion, the largest text, VoiceOver and TalkBack.

## The email on a request

`src/approval/DraftCard.tsx` draws the email. Its text comes from `src/message`, which every page that shows an email's text uses: a request, the original of a forward, a saved draft and Activity.

**Recipients** (`PeopleRow.tsx`). Each address has a line of its own, and a tap offers to copy it (on Android also to add it to contacts, which the contacts app does itself). A field without an address has no row, unless it holds the mistake. Over five, the first four are shown and one line opens the rest. The rest is open from the start when the wrong address is among them. A long address breaks at “@”, then behind a dot.

**The text** (`MessageText.tsx`). Any word can be selected, with the phone's own menu. On the iPhone a tap anywhere else ends the selection and still does what it does there (`Elsewhere`), also in a formatted email. iOS can only copy all of React Native's selectable text, so there it is a `UITextView` (`MessageText.swift`). The page asks how high it will be before the first frame, so nothing moves. Android uses React Native's text, and `MessageTextView.kt` around it keeps a finger on a link from selecting the word.

**Links** (`links.ts`, tested). Addresses, email addresses and phone numbers in the text are found and can be tapped or held.

- Only `https`, `http`, `mailto`, `tel` and `sms` are ever opened, and never a number with a code such as `*#06#`. Web addresses open in the browser inside the app, the others in the phone's own app.
- A tap opens an address at once only when the words are that address. For anything else the real place comes first, with Open and Copy link. If the words give another web address, email address or number than the one behind them, the card says so. Somebody else who gets a copy counts as well.
- A host in another alphabet, or a mix of them, is always shown the way it is looked up (`xn--…`), and never opens without that card. What is opened is written anew from the parts that were checked, so a browser can't read it another way.
- Holding a link offers the same. A held link that would need a warning shows the card instead of opening.

**With formatting** (`MessageBody.tsx`, `document.ts`, `exchange.ts`). When a request says `formatted`, the app asks [the server](backend.md#how-an-email-looks) how that version looks and offers **Show with formatting**. The text is there at once. The look takes its place by itself only within two seconds, while nothing was touched, scrolled or moved, no screen reader is on and no buttons lie below it. After that only a tap changes what is on screen. If it fails, the text stays and only somebody who tapped is told.

- **Every word in it can be read**: at least 11 pixels high, clear against what is behind it, in the order of the text, not covered, and without a long empty stretch in front of it. The server [checks each word](backend.md#how-an-email-looks) of the page it writes. When it can't be sure of one, there is no look and the text is all there is.
- All sizes, distances and colors in an email come from the server. The styles in `document.ts` have none for what is in an email, or they could hide a word that was readable there. Tests on both sides hold them together, and the web views draw no letter smaller than 11 pixels, whatever size of text the phone has.
- Whether something moved is measured on the page itself (`usePlaceOnPage` in `src/ui/PageScroll.tsx`). How high the bar above a page is, the phone only says a moment after it opened. On a page without `PageScroll` the look waits for a tap.
- The page is drawn by a web view of the app's own (`MessageWeb.swift`, `MessageWebView.kt`): no scripts, no network, nothing kept, and no page after the first. The page says so itself, and the view holds it to that. `react-native-webview` isn't used: without scripts it can't tell its height, and it opens some addresses by itself. The phone can take away what draws a page. The view then draws it again, and gives up only after three times in a row.
- iOS takes a second to start what draws a page, and next to nothing to draw one. So one stands ready with an empty page (`ready`): for the first email as soon as a list has one with formatting, for the next when this one is on screen. Each email gets its own.
- Every link is `link:0`, `link:1` and so on. The app looks the number up and follows the rules above. Every link is underlined, whatever the email says. Words that give one web address, email address or number and go to another have the real one in red behind them.
- Pictures from the internet are never loaded, because that would tell the sender. A line says so, and the place of each picture says what it shows and where it is kept.
- An email without colors of its own follows the app, dark too. One with colors stays on white. A table wider than the phone is shown whole, and two fingers make it larger. This is the one case where words can be smaller than 11 pixels at first: about 7 on most phones. An email with a table that would make them smaller than that stays text.

**No Edit** (`noEdit.ts`). Where Edit would be, a muted Edit says why on a tap and what can be done: formatting that would be lost, a forward, a saved draft with parts that only a mail app can keep, somebody else's assistant, or an inbox that has to be connected again. A reason the app doesn't know shows nothing. The website can't edit a waiting request either, so no text sends anybody there.

## The top of a page

One header for the whole app: `src/ui/Header.tsx`. Its measures are plain functions with tests in `src/ui/bars.ts`.

**A page that opens from a tab** has the phone's own bar in the color of the page: its back button, title, height and gestures. So do Settings, the examples, the pages before sign-in and a request from a notification. Give every navigator `pageOptions` and `pageLayout`, and every page a `title`. What scrolls up fades out in the 20 points below the bar, so nothing on a page starts higher than that. A button at the end of the bar is a `BarButton`.

**The first page of a tab** has a large title that scrolls away with the page. `SkyScrollView page` draws a bar over it, as high as the phone's own. `TabHeader` tells it the title.

- At the top of the page nothing of that bar can be seen but the settings button, which never moves.
- Further down the sky is drawn once more behind the clock and the title, and fades out below them. The small title comes as the last of the large one goes. A title that is let go halfway opens or closes.
- When the search in Drafts or the filter in Activity has scrolled away, the bar has a button that brings it back (`WayBack`).
- A tap on the open tab goes to the top. On iPhone a tap on the clock does too.
- With a screen reader the settings button is read with the title, and not after the whole list.

**A request from a notification** is looked up behind the same bar (`OpeningReview.tsx`). That is a stack of its own, because there may be no account to navigate in yet. `RequestScreen` takes its place without a change on screen. When there is nothing to open, the page says so and has **Back to Attention**. One that was edited or answered since [still opens](notifications.md#handled-requests).

[Large text and turning the phone](wording.md#every-text-size-both-ways-up) has the rules for both.

## Tabs

A signed-in account has four tabs: Attention, [Drafts](drafts.md), Automations and Activity. The bar is the system's own (`src/navigation/TabBar.tsx`): `UITabBarController` on iOS, with Liquid Glass from iOS 26, and Material's bottom navigation on Android. Do not draw over it or restyle it. Settings stays a button at the top of each tab.

- **Pages inside a tab keep the bar**, such as the details of a sent email. Each tab has its own stack in `Dashboard.tsx` and keeps its page and scroll position.
- **Labels** have about 80 points each. A longer word gets a short form in `tabLabel()`, and the page keeps the full word.
- **Tasks cover the bar**: a review, Settings, setup and assistants. They live in the stack around the tabs, so a notification can open one from any tab and Back returns to that tab.
- **Selecting several requests or drafts** brings up the selection bar, which lies over the list while the tab bar is hidden.
- **Insets**: `TabPane` measures the safe area inside the tab. Pad the end of a page with `inset.bottom` and it clears the bar. `SkyScrollView page` does this for the first page of a tab. Keep the scroll view the first native child, or tapping the open tab no longer scrolls to the top.
- **Badges**: Attention shows the number on the app icon. Automations shows how many need a fix, from `useStoppedAutomations()`. iOS paints every badge in the open tab's color, so all tabs share one. Drafts never has a badge and never counts on the app icon.

`@react-navigation/bottom-tabs` ships the native bar under its `unstable` entry, so its version is pinned. Read its changelog before raising it. The sample preview below keeps its single stack.

## Editing a request

**Edit** opens a sheet over the request (`src/approval/Sheets.tsx`). Cancel and Save stay above the keyboard. Save without a change only closes the sheet, because the same email again would be a new version that everybody has to read. Everything that isn't saved, also photos and files, goes through `src/approval/unsaved.ts` and is [kept on the phone](storage.md). What is still on its way from a screen of the phone, a photo or a contact, waits in `arrivals.ts` and finds the form again after a lock. A mistake is shown where it is.

**Save closes the sheet at once** and the page shows the new text (`src/settings/edits.ts`). The server gets it afterwards, also when there is no connection for a while or the app was closed. Until then the version has a number that isn't whole, which the server refuses, so nothing can be decided about words it doesn't have: an approval waits for the save. When the server doesn't take it, the sheet opens again with all of the text and the reason at its top, or a card says so when the request isn't on screen.

**Recipients** (`Recipients.tsx`, also the fields of a saved draft)

- Each address can be changed or removed. A wrong one is marked at once and never dropped. Several can be pasted, with commas, semicolons, spaces or line breaks between them.
- Return finishes an address. On an empty line it goes on to the next field. Cc and Bcc are behind one line until they are needed or have an address.
- People from the requests, drafts and activity already on the phone are suggested first (`people.ts`). After them come the contacts that the app may read.
- **The app never asks for access to contacts.** The button in the field opens the phone's own list (`modules/air-preview`: `CNContactPickerViewController`, or `ACTION_PICK` on Android). It runs outside the app, which gets the one address that is tapped. Someone with several addresses shows them all.
- From iOS 18 Apple's `ContactAccessButton` is under the suggestions. One tap shares that one person. It is there while nobody has decided about contacts, or when only some are shared.
- Someone who allowed contacts in an earlier version keeps them as suggestions. They are read while an address is typed, kept in memory only and forgotten when the app is left. This is why `READ_CONTACTS` and `NSContactsUsageDescription` are still there.
- Where a workspace allows only its own domain, contacts are left out.

**Photos and files** (`AddFiles.tsx`, `photos.ts`, `photoUtils.ts`)

- **Add files** offers the photo library, the camera and Files. The library is the system's picker and needs no access. The camera asks the first time it is chosen. When it was turned off, the app says how to turn it on. It is left out where there is none, such as in the iOS simulator, and before Android 10, where it would also need access to all files.
- A photo is drawn anew as a JPEG, at most 2048 points on its longest side, and smaller until it fits. So nothing of the original goes along: not the place, the time or the name of the phone. A screenshot stays a PNG while it is small enough. Originals are deleted, also when something goes wrong. A picture chosen under Files is a file like any other and is sent as it is.
- A photo is named after when it was added, such as `Photo 26 Dec 14.30.jpg`, in the language of the app. Two files never get the same name.
- An email takes 10 files, and all of them together can be 4 MB once one is added ([why](files.md#the-server)). The form says at once which file doesn't fit and how much is left. Save waits for a photo that is still being made ready.
- Each file opens from its row, also one that was just added. The copies wait [with the other files](files.md#on-the-phone), and sign-out deletes them.

**When it is sent** (`Schedule.tsx`, `quickTimes` in `scheduleUtils.ts`)

- Now, in 1 hour, this evening, tomorrow or Monday, whichever make sense at that time, or a date and time up to a year ahead with the phone's own picker. They go by the clock on the wall, so summer time moves none of them.
- Times are written like every other time in the app and follow the phone's setting for 12 or 24 hours. A request holds a moment and not a time zone, so no zone is shown.

`preview/attention/held` has requests to try all of this with. Re: Delivery date also has a file. A save in `preview/attention/held-problems` fails for the request called Approving fails.

## Session boundaries

A cold preview renders without starting the authentication controller. Opening a preview from a running app keeps any real session’s background and expiry checks mounted. Guest screens receive no account object. Entering preview locks an already protected session, including during a pending refresh. Exiting returns to the current account gate, never a fabricated success. Preview links cannot interrupt a submitted sign-in, device unlock or sign-out. Cold restoration and device unlock skip the flight and sound. A fresh login mounts Home immediately and plays the existing arrival once, respecting Reduce Motion.

Example changes are in memory and reset when the navigation tree remounts, a scenario is chosen or a preview URL opens. Review, editing and the in-app notification use sample data. No mail is delivered.

## Verification

**App lock and place.** Leaving the app with the lock on takes every signed-in screen away at once and shows an empty page. A return within a minute, by the wall clock and by a clock nobody can set, opens the same tab, pages, search, filter and editor again without the start animation. After an unlock the same place opens too, with everything read again, and so it does when the app was closed for less than half an hour ([what the phone keeps](storage.md)). A page about something that is gone by then isn't opened. `src/navigation/place.ts` keeps it per account and workspace. Sign-out, another account and choosing another workspace forget it. Open questions, sheets and a choice from a notification are never kept, and a tapped notification opens on top. `preview/attention/locked` runs the real lock over sample data in development builds. Its Unlock always opens.

Run `npm test` and `npm run typecheck` in apps/mobile. The attention tests cover URL restrictions, scenario resets, retry, stale completions, idempotent resolution, activity, refresh, login routing and the lock during a pending renewal. They use an isolated in-memory session and no provider calls. On each native target also check the signed-out preview link, scenario sheet, back gestures, resolving the last item, recent activity, preview exit, both appearances and keyboard accessibility. Keep actual sign-in and biometric verification separate from guest navigation evidence.

For an isolated server check, use the [local fixture](backend.md) and run `node --experimental-strip-types --test tests/auth.integration.ts`. This exercises the session controller and route selection with a real localhost password grant and token rotation. Storage and device verification are in memory. It does not render React Native views or authenticate biometrics.

VoiceOver runs in the simulator and can show its words at the bottom of the screen. A touch moves it, a flick to the side steps on, a flick down picks an action of the row and a double tap does it:

```bash
xcrun simctl spawn booted defaults write com.apple.Accessibility VoiceOverTouchEnabled -bool true
xcrun simctl spawn booted defaults write com.apple.Accessibility VoiceOverCaptionPanelEnabled -bool true
xcrun simctl spawn booted launchctl start com.apple.VoiceOverTouch
```

## Native review on 2026-12-15

- On iPhone 17, the walkthrough used native simulator controls after Maestro stalled on a sheet interaction. The revised iOS flow passed syntax validation only.
- On Pixel 9, all 29 Maestro steps passed. For a running Android development build, open `mcpemails-dev://preview/attention`. From a stopped build, first connect the development client to Metro on port 8087, then open the preview.
- Both native targets were checked in light and dark appearances. Verify tactile feedback on physical hardware. A full development reload can restore the app's regular signed-in session. Relaunch the sample preview and confirm Settings offers **Exit preview** before sharing captures.

## Disconnected mailboxes

Attention, Settings and the web use one rule (`apps/web/src/lib/inboxes/health.ts`): only a refused sign-in counts,
never a timeout. The mailbox carries `connection` while it is broken: what is on hold, and whether this person can
reconnect it. It goes away with the next refresh after a reconnect.

`queue_connection_notices()` (every ten minutes, `20261223110000_connection_notices.sql`) decides who gets one phone
notice, 2 to 12 hours into a break. Quiet hours can hold it for at most 10 more. The alert emails start at 24 hours and never depend on it. While the
`inbox_broken_alert` experiment is not concluded, paid and assigned workspaces get no notice.

## Mailboxes that send without asking

With nothing waiting, a card says that the assistant can send without asking. It opens a half sheet with one switch per
mailbox (`src/settings/AskFirst.tsx`, rules in `asking.ts`). One mailbox has its switch in the card. There is no new
endpoint: a switch saves the ordinary sending rule with `expectedPolicy`.

- **Counts as sending without asking**: `off`, and `chat` while `chatEnabled` is false. Only connected mailboxes count.
- **Shows** when the list is empty, an assistant has been connected, and at least one such mailbox was not there
  when the card was last hidden. It takes the place of **Set up approvals**.
- **✕ hides it for good** on that phone, per account and workspace, also after signing out. Only a mailbox connected later
  that sends without asking brings it back. Changing the rule of an older mailbox does not.
- **Saving**: the switch moves at once. The account takes one rule at a time, so further taps wait their turn. A failed or
  conflicting write puts back every switch that was not saved and names those mailboxes.
- **On** always means `dashboard`. **Off** asks first, as in Settings, and means `off`.
- **Phone alerts** are offered after a switch was turned on and saved. The system's question comes only from that row.

## Pull to refresh

`SkyScrollView` takes `refresh` and draws the paper plane. `src/attention/pull.ts` holds the rules as pure steps
(tested), `PullRefresh.tsx` runs them on the UI thread. Pass only a refresh the person pulled for (`usePullRefresh`):
a background refresh must never move the page. Without an answer within five seconds the plane fades, the page stays
as it is and a card says so. A slow answer keeps its time when there is a connection.

- iOS: the pull is the negative scroll offset. The page stays open through a content shift that grows as the native
  bounce returns, not through a top inset, which would jump.
- Android: `PullView.kt` in `modules/air-preview` reports the pull through nested scrolling. A build without it, and
  any phone with a screen reader on, gets the system `RefreshControl`.
