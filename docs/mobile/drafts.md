# Drafts on the phone

`apps/mobile/src/drafts` is the Drafts tab: emails the assistant saved as drafts that nobody has sent. A person can read, edit, send or discard each one, and discard several. Drafts have no badge, never count on the app icon and send no notification.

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
- When the database can't be read, the answer is a temporary error, never “no longer in your mailbox”.
- Each inbox has its own time limit. One that fails is named above the list and the others still show.
- 30 a page, four inboxes at a time. The phone reads when the app opens, when it comes back after more than five minutes, on opening the tab at most once a minute, on pull, and never on a timer. A workspace without open assistant drafts contacts no mailbox. A search reads a limited number of the newest drafts and then offers older ones. Select keeps the search, and Select all takes the loaded matches only.

## Opening at once

After a page of the list, the phone asks `open` once for the drafts on it. The server reads them over one connection per mailbox, four mailboxes at a time, and asks the database once for the whole page. The list is already on screen by then and doesn't wait for it.

- **Limits:** 30 drafts, 512 KB for each stored email, 3 MB in all, 128 KB of text for each and 12 seconds for a mailbox. Anything over that, held, already gone, or with a send that may have happened is left out, and opening it asks `read` as before.
- **On the phone** the copies are in memory only, 120 at most, in the store of one account and workspace. Sign-out, another workspace, a lock and lost access to the inbox drop them. Coming back to the list only asks for drafts that are new, look different or were read over five minutes ago.
- **A copy is only for showing.** Opening a draft always reads it again behind the page. Another version replaces it with a note, unless something was typed. A send or a save names the version on screen, so the server refuses an old one.
- **With formatting** (`formatted`) the page asks `look` how that version [looks](backend.md#how-an-email-looks), and offers it above the text. Another version answers `changed`. After a save the page asks again behind what it shows, and only a real difference is drawn.
- **An older server** answers `open` with 400. The phone then stops asking, and a draft is read when it is opened.

## Sending

- **After a short trip out of the app** the draft last read is on screen at once, from memory only. Send, Discard and the fields wait until it has been read again.
- **What was shown is what is sent.** Send saves first when something on screen isn't saved, and asks about that saved version. If the save fails, nothing is asked or sent. Opening a draft gives a `version`, a digest of the stored email. Sending or saving gives it back, and the mailbox is read again first. Another version answers `changed` and the phone shows the new one.
- **Once.** The send key is made from the inbox, the draft and the version. A double tap, a retry or a second phone gets the first result. There is one key per version and attempt. Only a send that certainly failed frees it. Send anyway is the same send.
- **Uncertain** means the answer was lost. The app says so and never tries again by itself. The first button becomes Check again. The server refuses the same version for 24 hours and says so when the draft is opened (`unconfirmed`), so a restarted app or another phone shows the warning too.
- **Send again.** A draft that is still in Drafts proves nothing, so the person looks in Sent themselves. If it is not there, “Not in Sent? Send again” asks once more and says everyone may get two copies. The server gives a token (`again`) with an unconfirmed draft and accepts it for one new attempt, with its own row in the send log and an activity line (`draft_send_again`). The same token again only returns that attempt's result. There is none while an attempt can still be running (10 minutes), or after five attempts. A plain send, Send anyway or a retry never does this.
- **In flight.** Send, Discard and the fields stay blocked until the answer arrives, also when the app goes to the background or the screen is left. A lost answer is followed by reads, never by another send.
- **Results.** A success is a short notice that names the email. A failed or unconfirmed send stays until it is dismissed, and its row in the list says so.
- **Sends by others:** a send of the draft by the assistant that is running or unconfirmed counts as `unconfirmed` too, until the draft is written again. An approved send that ended unknown does as well. The ledger holds digests only (a send from the phone is also listed in [Activity](activity.md#emails-sent-from-drafts), without its text), so the assistant's send is not seen if it had no `idempotency_key` or set recipients at send time. It is a check, not a lock. An approved send counts for 24 hours from when it ended, not from the approval, which can be weeks earlier.
- **After a change** the draft is another email and can be sent. When a send of one of its last ten versions is still running or unconfirmed, the server says so (`earlier`), and the question before sending warns about it on every phone. It blocks nothing.
- **A send that was certainly refused** uses up neither the draft nor the `again` token, and the reason is shown before the doubt about the first send.
- **Why it was refused** comes in two parts (`supabase/functions/client-api/send-refusal.ts`). `reason` is one of eleven words and never gets a new one, because the first build with Drafts reads an unknown word as “may have been sent”. `detail` holds the exact `code`, what helps (`next`: `recipients`, `edit`, `later`, `reconnect`, `admin`, `provider` or `support`), and sometimes `address` and `said`. An app that doesn't know the code shows the text for `reason`.
- `address` is only ever one of the draft's own recipients, or the mailbox itself. `said` is the provider's reply without addresses, links, hosts, numbers and ids, and the app labels it as the provider's words.
- **Where the reason is shown.** A refused recipient is a red chip in To, Cc or Bcc with the reason right under it, also after other changes, and Send waits until that address is no longer there (`refusedRecipient`). Everything else is directly above the buttons, and Send stays available. A failure is never in two places at once.
- The tool layer's error code alone decides whether an email was certainly not sent. The error behind it only improves the explanation.
- The app says “Check your connection” only when the server gave no answer to the check before the send, so the send was never asked for. No answer to the send itself is uncertain.
- The code is stored with the attempt (`phone_draft_not_sent recipient_refused`) and logged as `draft_send_refused`, without addresses or provider text. Deploy the web app before client-api: an older web app reads a code it doesn't expect as “may have been sent”.
- **An inbox that holds sends:** someone who may approve for that inbox is the approver, so their Send sends. For anyone else the button is Ask for approval and creates a normal request.
- Frozen sending, allowed domains, limits and paused inboxes apply as for the assistant, each with its own sentence. A viewer only reads. Someone who may read but not send from an inbox can edit and discard.
- Every send asks first, with From and all of To, Cc and Bcc, then uses the device check when "Verify each decision" is on.

## Editing

To, Cc, Bcc, subject and text are fields on the page itself (`DraftFields.tsx`). There is no Edit button. All of them can be empty in a saved draft: only a send needs a recipient, and a send without a subject or text says so first. Requests in Attention keep the strict rules. Thread, files, quoted original and signature stay (`draft-split.ts`; `own-words.ts` finds where they start in the HTML, also in the document Exchange stores, and requests in Attention use the same). Not offered:

- **Text with formatting** (bold, links, tables, a color or font on only some of the words). Paragraphs are fine, and a font or color that all the words share is kept. The recipients and subject can still change.
- **Anything**, when the email can't be rebuilt without loss, a file is too large to carry over, or it is from another address than the inbox.
- **Files** can't be added, removed or opened. Their names and sizes are shown.
- An email that can't be shown as text can't be sent from the phone.

**Saving** (`editing.ts`) happens when a field is left, after 8 seconds without typing, when the page or the app is left, and before a send. One save runs at a time, against the version the last one gave. An address that isn't finished only counts as a mistake when the field is left. The line above the subject says Saving, Saved or Not saved. No save starts while a send or a discard is being decided.

A save that fails never drops what was typed. Leaving the page then shows a notice, and the text is there when the draft is opened again. The app reads the draft again: when only its text, subject or recipients changed, the person keeps their text or uses the other version, and when another part changed, or the draft was sent, queued or deleted, the text stays to be copied. A save whose answer was lost counts as saved when the mailbox holds it.

**Unsaved text** survives an app lock, and Android rebuilding the screens for another text size or language. It is in memory only (`src/approval/memory.ts`), per account and workspace, and is never written to the phone. A lock still takes every screen away. The page opens again after unlocking, with the text in its fields. Sign-out, another account or closing the app forgets it. Requests in Attention work the same way, except that files picked on the phone must be added again.

**A request that changes in Attention.** An edit is about the version it started from. When the phone or the server knows a newer one, the first save says so and changes nothing, and the next save goes to the version that was announced (`saveEdit`). A request that is only being read shows the new version and says that it changed. Approve and Reject then ask for confirmation, and a tap on the old version decides nothing.

Discard moves the draft to Trash and asks first. It warns when a send of the draft, in any version, is running or unconfirmed. The list says so for each draft (`unconfirmed`), and the row shows “Not confirmed as sent”, also when a second send was refused. The server finds this out from its own send log and approval queue, for the whole page at once and without reading a draft: two small indexed queries, and up to three more only when something in the workspace is open. If that fails, takes over 4 seconds or cannot cover everything, the answer is `null`, and the question before a discard says that earlier sends could not be checked. It names the version on screen, or from the list the time the draft was last written. A draft that changed since stays, and the app says so.

## Trying every state

Development builds only, without an account or a mailbox: `com.mcpemails.staging://preview/drafts` on iOS, `mcpemails-dev://preview/drafts` on Android. `/clear`, `/loading` and `/error` are the other lists. `apps/mobile/scripts/preview-attention-ios.sh drafts/clear` opens one. The subject of each sample says what happens to it. The staging test account shows the same samples in a development build (`src/drafts/sample.ts`). Opening the link again in the middle of an edit rebuilds every screen, as a lock does.
