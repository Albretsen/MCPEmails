# Drafts on the phone

`apps/mobile/src/drafts` is the Drafts tab: emails the assistant saved as drafts that nobody has sent. A person can read, edit, send or discard each one, and send or discard several. Drafts have no badge, never count on the app icon and send no notification.

## Server

The phone asks `POST /api/mobile/drafts` (`apps/web/src/lib/mobile/drafts.ts`). That route signs the person in, takes the workspace from the shared mobile context and calls `POST /mobile-drafts` on the `client-api` edge function with the service key (`supabase/functions/client-api/mobile-drafts.ts`).

- **Why client-api:** it already bundles the `mcp-server` code that reads, edits and sends a draft in Gmail, Outlook and IMAP, with connection leases, the relay, threading, the send log and the approval hold. A second mail stack in Next.js would have to repeat all of it. Deploy `client-api` for a change here, then the web app.
- **`web_client_enabled` is untouched.** The route accepts only the service key, so the web client stays closed for workspaces without it.
- **Access is checked on every request:** membership, role and which inboxes the person sees and may send from. An inbox they may not see answers like one that does not exist.
- **No 403.** The web route turns one into 409. A 403 on a read signs the phone out.

## Which drafts are listed

A draft is listed when both are true: `draft_lineage` has an open row for it, so MCPEmails wrote it, and the mailbox still holds it in Drafts. The row alone proves nothing, because people send and delete drafts in their mail app.

- A draft written in our own web client has the same kind of row and is listed too.
- **IMAP:** the number of a deleted message can be reused, so the Message-ID or time must match. A draft that another mail app saved again gets a new number and leaves the list.
- A draft waiting for approval is left out. It is in Attention. So is one that is approved and still queued (`scheduled_sends` pending or sending), because it is about to go out.
- **Outlook** keeps a draft's id through the send, and the id then names the email in Sent Items. `isDraft: false` is answered as already sent, and the line is closed as sent.
- When the database can't be read, the answer is a temporary error, never “no longer in the inbox”.
- Each inbox has its own time limit. One that fails is named above the list and the others still show.
- 30 a page, four inboxes at a time. The phone reads when the app opens, when it comes back after more than five minutes, on opening the tab at most once a minute, on pull, and never on a timer. A workspace without open assistant drafts contacts no mailbox. A search reads a limited number of the newest drafts and then offers older ones. Select keeps the search, and Select all takes the loaded matches only.

## Opening at once

After a page of the list, the phone asks `open` once for the drafts on it. The server reads them over one connection per mailbox, four mailboxes at a time, and asks the database once for the whole page. The list is already on screen by then and doesn't wait for it.

- **Limits:** 30 drafts, 512 KB for each stored email, 3 MB in all, 128 KB of text for each and 12 seconds for a mailbox. Anything over that, held, already gone, or with a send that may have happened is left out, and opening it asks `read` as before.
- **On the phone** there are 120 copies at most, in the store of one account and workspace. The newest are also [kept for the next start](storage.md), with the list, so Drafts opens with its content. Sign-out and lost access to the inbox drop them. Coming back to the list only asks for drafts that are new, look different or were read over five minutes ago.
- **A copy is only for showing.** Opening a draft always reads it again behind the page. Another version replaces it with a note, unless something was typed. A send or a save names the version on screen, so the server refuses an old one.
- **With formatting** (`formatted`) the page asks `look` how that version [looks](backend.md#how-an-email-looks), and offers it above the text. Another version answers `changed`. After a save the page asks again behind what it shows, and only a real difference is drawn.
- **An older server** answers `open` with 400. The phone then stops asking, and a draft is read when it is opened.

## The list

Rows look and move as in [Attention](attention.md) (`MailRow`, `RowActions`, `TabList`). Swiping right sends, swiping left discards, and holding opens a menu with Send, Open, Select and Discard. **Select** also stands in the heading. Its bar has Send and Discard for everything that is chosen, and says how many of them have to be opened first.

- **A row is sent as it is only when it says everything that matters.** Otherwise swiping right opens it: without a recipient, with a Reply-To or a sender that isn't the inbox, after a send that nobody could confirm, and after a refusal that somebody has to do something about. Files are counted on the row.
- **A row is sent as it was read by the tap.** One that wasn't read ahead by then is read right before it is sent and compared with what the row shows. A newer draft, other first words, a recipient the row doesn't name, files, another sender or a Reply-To stops the send, and the draft is back in the list. The words are compared because a change made in Gmail or Outlook leaves the time as it was. A draft too long to be shown is not sent from here at all.
- **A row says what was read last.** When opening a draft or reading it ahead finds other words, its row has them too, because a swipe sends those.
- **A search** shows the drafts on the phone at every letter (`find`): those with the words in the subject, the recipients or the first lines, which is the rule of the server. Half a second after the last letter the mailboxes are asked (`search`), and their answer takes the place of those rows without a jump. The plane shows only while no draft on the phone fits. Without a connection the drafts on the phone are the answer. A draft that is being sent or discarded, or was, doesn't come back through a search.
- **Show older drafts** stays under the list for as long as there are any (`hasOlder`). The phone keeps the newest 60 and whether that left something out, so the button is there while no mailbox answers too. It then asks for the list again, goes on to the next page when that works, and says in its place when it doesn't.
- **A row is drawn again only when something about its own draft changed.** Every read of the list makes new rows, so `face` in the store puts all a row can say or offer into one text, and the row compares that. Whatever a row takes from the store has to be in there.
- **What was typed is in the row at once**, before the mailbox has it. A save that gives the draft a new id doesn't make another row of it. A change by somebody else can give it one too: once the page shows that version, so does the row.
- Somebody who can only read opens drafts and nothing else.

## Send and Discard

Nobody waits for the mailbox. `src/drafts/outbox.ts` does the same for the page, a swipe, the menu and a choice of several:

- **At the tap** the page closes and the draft leaves the list. The [card at the bottom](wording.md#where-the-app-speaks) offers Undo while any edits are saved. The mailbox hears of the send or discard only once Undo ends. Undo restores the draft and edits. If you sent from the editor, Undo also reopens it.
- **Sending one draft directly** shows a floating paper plane with “Sending…” or “Sending to Maya” when the only recipient has an explicit name. The ring shows the remaining time to undo. Tap the confirmation to read the message in Details. The same confirmation stays at the bottom there, with the original deadline.
- **After Undo ends** the message still says Sending until the mailbox confirms the send. The confirmation then shrinks to a checkmark and “Sent” or “Sent to Maya”. A request for approval has its own wording. The Discarded card simply leaves.
- **When it didn't work** the draft is back in the list and its row says so. The card says why, stays until it is closed, and opens the draft. Drafts that failed for the same reason share one card. It goes by itself once each of its drafts was opened or tried again: by then “Not sent” may no longer be true.
- **In order.** Several sends from one mailbox go one after the other, in the order of the taps.
- **Without a connection, or behind the app lock,** what certainly never left the phone is tried again for 10 minutes. Then the draft comes back as not sent. When the connection was missing, the card and the page say so, also when the app was left after that and when it was the text that couldn't be saved first.
- **Leaving the app** ends the time for Undo. If the phone closes the app before the mailbox was told, nothing happened: the draft is still in Drafts.
- **The screens can go, the work goes on.** One store and one outbox for each account and workspace outlive an app lock and a change of workspace. Their requests go through `lasting` (`src/settings/workspace.ts`), so they may still leave right after the app was left. What went wrong meanwhile is said when that workspace is on screen again. Signing out ends all of it.
- **A question comes first only where Undo can't help:** when this email, or an earlier version of it, may already have gone out, and when somebody else has answered the email it replies to. A discard never asks. The draft is in Trash after it.
- **"Verify each decision"** asks for the face, finger or code at the tap. After Cancel nothing has happened.

## What a send guards against

- **After a short trip out of the app** the draft last read is on screen at once, and can be used at once. It is read again behind the page. A send, a save and a discard name the version on screen, so the server refuses an old one. When other words appear on the page, Send and Discard wait for a second, so that a tap meant for the old ones does nothing.
- **What was shown is what is sent.** Send saves first when something on screen isn't saved, and sends that saved version. If the save fails, or the mailbox stored it in another way than it was typed, nothing is sent. Opening a draft gives a `version`, a digest of the stored email. Sending or saving gives it back, and the mailbox is read again first. Another version answers `changed` and the phone shows the new one.
- **Once.** The send key is made from the inbox, the draft and the version. A double tap, a retry or a second phone gets the first result. There is one key per version and attempt. Only a send that certainly failed frees it. Send anyway is the same send.
- **Uncertain** means the answer was lost. The app says so, in amber on the page, the row and the card, and never tries again by itself. The first button becomes Check again. The server refuses the same version for 24 hours and says so when the draft is opened (`unconfirmed`), so a restarted app or another phone shows the warning too.
- **Send again.** A draft that is still in Drafts proves nothing, so the person looks in Sent themselves. If it is not there, “Not in Sent? Send again” asks once more and says everyone may get two copies. The server gives a token (`again`) with an unconfirmed draft and accepts it for one new attempt, with its own row in the send log and an activity line (`draft_send_again`). The same token again only returns that attempt's result. There is none while an attempt can still be running (10 minutes), or after five attempts. A plain send, Send anyway or a retry never does this.
- **In flight.** A send that has begun is never stopped, and never asked for twice. A lost answer is followed by reads, never by another send.
- **Sends by others:** a send of the draft by the assistant that is running or unconfirmed counts as `unconfirmed` too, until the draft is written again. An approved send that ended unknown does as well. The ledger holds digests only (a send from the phone is also listed in [Activity](activity.md#emails-sent-from-drafts), without its text), so the assistant's send is not seen if it had no `idempotency_key` or set recipients at send time. It is a check, not a lock. An approved send counts for 24 hours from when it ended, not from the approval, which can be weeks earlier.
- **After a change** the draft is another email and can be sent. When a send of one of its last ten versions is still running or unconfirmed, the server says so (`earlier`), and Send asks first and warns about it, on every phone. It blocks nothing.
- **A send that was certainly refused** uses up neither the draft nor the `again` token, and the reason is shown before the doubt about the first send.
- **Why it was refused** comes in two parts (`supabase/functions/client-api/send-refusal.ts`). `reason` is one of eleven words and never gets a new one, because the first build with Drafts reads an unknown word as “may have been sent”. `detail` holds the exact `code`, what helps (`next`: `recipients`, `edit`, `later`, `reconnect`, `admin`, `provider` or `support`), and sometimes `address` and `said`. An app that doesn't know the code shows the text for `reason`.
- `address` is only ever one of the draft's own recipients, or the mailbox itself. `said` is the provider's reply without addresses, links, hosts, numbers and ids, and the app labels it as the provider's words.
- **Where the reason is shown.** A refused recipient is a red chip in To, Cc or Bcc with the reason right under it, also after other changes, and Send waits until that address is no longer there (`refusedRecipient`). Everything else is directly above the buttons, and Send stays available. A failure is never in two places at once.
- The tool layer's error code alone decides whether an email was certainly not sent. The error behind it only improves the explanation.
- The app says “Check your connection” only when the server gave no answer to the check before the send, so the send was never asked for. No answer to the send itself is uncertain.
- The code is stored with the attempt (`phone_draft_not_sent recipient_refused`) and logged as `draft_send_refused`, without addresses or provider text. Deploy the web app before client-api: an older web app reads a code it doesn't expect as “may have been sent”.
- **An inbox that holds sends:** someone who may approve for that inbox is the approver, so their Send sends. For anyone else the button is Ask for approval and creates a normal request.
- Frozen sending, allowed domains, limits and paused inboxes apply as for the assistant, each with its own sentence. A viewer only reads. Someone who may read but not send from an inbox can edit and discard.

## Editing

To, Cc, Bcc, subject and text are fields on the page itself (`DraftFields.tsx`). There is no Edit button. All of them can be empty in a saved draft: only a send needs a recipient. Requests in Attention keep the strict rules. Thread, files, quoted original and signature stay (`draft-split.ts`; `own-words.ts` finds where they start in the HTML, also in the document Exchange stores, and requests in Attention use the same). Not offered:

- **Text with formatting** (bold, links, tables, a color or font on only some of the words). Paragraphs are fine, and a font or color that all the words share is kept. The recipients and subject can still change.
- **Anything**, when the email can't be rebuilt without loss, a file is too large to carry over, or it is from another address than the inbox.
- **Files** can't be added or removed. Each one [opens from its row](files.md).
- An email that can't be shown as text can't be sent from the phone.

**Saving** (`editing.ts`) happens when a field is left, after 8 seconds without typing, when the page or the app is left, and before a send. One save runs at a time, against the version the last one gave. An address that isn't finished only counts as a mistake when the field is left. The line above the subject says Saving… while a save is on its way, for three seconds at most, and then Saved, because the phone has the words by then (`statusOf`). A discard is about the words on screen at the tap: nothing is saved after it, and a newer version doesn't take their place.

A save that fails never drops what was typed. Without an answer it is tried again by itself, after a few seconds at first and then every half minute, also when the page has closed or the app is locked, and the line says Saved. **Not saved** means that somebody is needed: for a wrong address, for another version, to reconnect the mailbox, or after a refusal, such as for somebody who may no longer change it. If the page has closed by then, the card at the bottom says it and opens the draft, with the text in its fields. The app reads the draft again: when only its text, subject or recipients changed, the person keeps their text or uses the other version, and when another part changed, or the draft was sent, queued or deleted, the text stays to be copied.

**A save whose answer was lost** counts as saved when the mailbox holds it. Until somebody knows, the phone keeps what it tried to save with the typed text (`tried`). When the mailbox turns out to hold one of those saves, what was typed since is saved on top of it, and a discard names that version. So nobody is asked about a change that is their own. When somebody else changed the draft too, the person is asked as before, and nothing they haven't seen is sent.

**Unsaved text** survives an app lock, closing the app, and Android rebuilding the screens for another text size or language. It is [kept on the phone](storage.md), encrypted, for one account and workspace. A lock still takes every screen away. The page opens again after unlocking or at the next start, with the text in its fields, and a save that was under way goes on. Sign-out and another account end it. Requests in Attention work the same way, with the photos and files that were added.

**A request that changes in Attention.** An edit is about the version it started from. When the phone or the server knows a newer one, the first save says so and changes nothing, and the next save goes to the version that was announced (`saveEdit`). A request that is only being read shows the new version from the top and says that it changed. A tap on the old version decides nothing.

That line can be scrolled out of sight, so the first tap on Approve asks once: “This request changed”, with **Approve & send** or **Read it again**, which goes back to the top. After either answer that version counts as read, also after a lock. Leaving the app is no answer. Reject never asks, because Undo is enough for it.

Somebody's own edit is no change, and neither is another number for the same email (`sameEmail` in `approval.ts`), such as a draft that a mail app saved again as it was. The phone only knows the names of files, that there is an original to forward and that text has formatting. So an email with any of these counts as changed with every new version.

**Discard** moves the draft to Trash. A row shows “Not confirmed as sent” while a send of its draft, in any version, is running or unconfirmed, also when a second send was refused. The list says so for each draft (`unconfirmed`). The server finds this out from its own send log and approval queue, for the whole page at once and without reading a draft: two small indexed queries, and up to three more only when something in the workspace is open. If that fails, takes over 4 seconds or cannot cover everything, the answer is `null`, and the phone learns it when it reads the draft, before any send. A discard names the version on screen, or from the list the time the draft was last written. A draft that changed since stays, and the app says so.

## Trying every state

Development builds only, without an account or a mailbox: `com.mcpemails.staging://preview/drafts` on iOS, `mcpemails-dev://preview/drafts` on Android. `/clear`, `/loading` and `/error` are the other lists. `apps/mobile/scripts/preview-attention-ios.sh drafts/clear` opens one. The subject of each sample says what happens to it. The staging test account shows the same samples in a development build (`src/drafts/sample.ts`). Opening the link again in the middle of an edit rebuilds every screen, as a lock does.

Swipe a row right and left, tap Undo, and let one go through. Swipe three rows quickly after each other. Send one from its page right after typing. Leave the app within the five seconds and come back. Open **Send can’t be confirmed** and **Someone else answered** a second time after sending them: only then is there a question. Select several, with one among them that has no recipient. Repeat with Reduce Motion, the largest text, VoiceOver and TalkBack.
