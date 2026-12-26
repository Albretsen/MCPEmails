# What the phone keeps

The app opens with what it showed last, and what somebody typed is never lost, with or without a connection. Nobody has to do anything for it. The privacy text depends on this page, so change both together.

The app never speaks about any of this. About [the connection](#without-a-connection) it only speaks to somebody who has just tried something that needs one.

`apps/mobile/src/storage` has four parts: `store.ts` keeps values and files, `kept.ts` connects it to the phone, `start.ts` says what the app opens with, and `outbox.ts` holds the saves that the server doesn't have yet.

## What is kept

One set for each workspace of the account that is signed in.

| What | Until |
| --- | --- |
| The last answer about the account: requests with their text, recipients and the names of their files, Activity, inboxes and settings. A request that has expired isn't shown | The next answer |
| The newest 60 drafts, and the text of those that were read, up to 50,000 characters each | The next answer |
| Automations, and the 20 that were opened last with their history | The next answer |
| How each assistant is: connected or not, how many inboxes it can use, and when it was used last. [Only to be shown](settings.md#set-up-approvals-030) | The next answer |
| Text that isn't saved, with recipients and time: a request, a draft, the sender name of an inbox, a message to support | It is saved, sent or thrown away, or there is nothing left to save it to |
| Photos and files somebody added to a request | The save has arrived, or the text is gone |
| Saves that the server doesn't have yet | It has them, or refuses them |
| The open tab and pages, the search words and the filter | 30 minutes after the app was left. A form with typed text opens again after any time |

Never kept here: passwords, codes and tokens, what was opened from an email, how an email looks, what a search found, and decisions. The [sign-in](backend.md), the [key for subjects](notifications.md#show-the-subject-on-the-phone-030), the [number on the widget](native.md#widget-icon-menu-and-launch-screen) and [opened files](files.md#on-the-phone) have places of their own.

Test accounts, samples and previews keep nothing on the phone.

## When the phone is slow

The app opens as soon as the phone has said what it has, and after three seconds without it. An answer of the server that names the workspace waits for the same (`received` in `start.ts`): it is what opens when the phone doesn't know the last workspace, or when somebody can't open that one any more.

What comes later than that is not lost. Saves that waited go before the ones made since, and typed text is in its form or saves itself. Only something newer about the same thing takes its place. Until then no file is taken away, and closing a form that nobody typed in clears nothing. The pages of last time are the one thing that isn't gone back to any more.

Whoever reads the phone only once asks for the rest with `late` (`store.ts`). `tests/slow-phone.test.ts` goes through all of them.

## How it is protected

- **Encrypted** with AES-GCM and a random 256-bit key. The key is in the Keychain or the Keystore and never leaves this phone. On iPhone it can only be read while the phone is unlocked.
- **Only on this phone.** The files are in the app's own documents, out of iCloud and every backup (`KeptFolderModule` on iPhone, `allowBackup` on Android). Their names say what kind of thing they are and nothing else.
- **Bound to its owner.** Each file says inside whose it is, in which workspace, and what. One that belongs to somebody else, is from another version or can't be read is deleted.
- **Behind the app lock.** Nothing of it is on screen before the lock is open.
- **Never in a log.**
- **No copy made by the system.** Unless a server forbids it, iOS writes its answers into a file of the app, not encrypted and with the request, and the request of a sign-in has the password in it. React Native does something similar on Android. The app turns both off before its first request and deletes what versions before 0.3.0 left there (`AnswerSubscriber` in `KeptFolderModule.swift`, `plugins/withConnectionCheck.js`).

## When it goes

- **Signing out**, a session that was refused for good, also because the account was deleted, and another person signing in: first the key, then everything else. If the app is closed in between, the rest goes at the next start, and nobody can read it without the key.
- **A workspace that somebody can't open any more:** everything of that workspace, whether it was open or not. Each answer of the server lists all workspaces of the person, and what belongs to any other goes with it (`received` in `start.ts`). An answer without the whole list takes nothing away.
- **Over 40 MB:** first the oldest copies of what the server has as well, then added files, and typed text last.
- **Websites opened in the app** (iPhone). Such a page has cookies of its own, apart from Safari, and they stay when it is closed. They go when the session on this phone ends, whoever ended it, and at a start without an account (`forgetWebsites` in `src/onboarding/browser.ts`). A page that is still open closes first. On Android these pages are in the person's own browser.
- **Removing the app.** Android removes everything with it. An iPhone keeps what is in its Keychain, also the sign-in, for whoever installs the app again. So the app leaves an empty file in its documents, `signed-in`, and the saved sign-in says that there was one (`src/auth/record.ts`). A start that finds such a sign-in without the file removes it and everything that goes with signing out, before it asks for an unlock or the server. A sign-in that a version before 0.3.0 saved says nothing about a file and stays good. It is written anew the first time the server answers.

Somebody who signs out has been told that their edits are saved. So what still waits goes to the server before the question comes, also what was to be tried again later, and for eight seconds at most (`bring` in `outbox.ts`). The question speaks of a loss only when there still is something: text that nobody saved, or a save that can't arrive. A save from another workspace can't, because only the open one brings its own. Behind the app lock nothing can, and the question comes at once.

## Without a connection

Nobody is told that there is none. No banner, no line on a page that has something to show, and no button, switch or row that is grey because of it. `tests/messages.test.ts` watches the controls and the texts that are gone.

- **A page that has something** shows it, looks again by itself every few seconds (`src/ui/useRetry.ts`) and becomes current in place.
- **A page that has nothing yet** keeps its own title, such as “Couldn’t load your drafts”. It says that it loads by itself, and does (`src/ui/LoadProblem.tsx`).
- **What somebody does** happens at once and is saved later, or it is tried, and its own button is busy meanwhile. If that fails, a card says “Couldn’t … Check your connection and try again.” The next try takes the place of that card (`about` in `src/ui/undo.ts`). Permissions and the exact version still decide what is possible.
- **Whoever pulls down** has asked, and gets an answer. The spinner ends within five seconds, the page stays, and one card says that it couldn't refresh (`usePullRefresh.ts`). What the app looks up by itself stays silent.
- **A search in Drafts** starts with [the drafts on the phone](drafts.md#the-list).
- **An empty Attention** goes on saying “All caught up” when a look fails. Once nobody has answered for a minute it says that it couldn't check, because a request could be waiting (`outdated` in `feedState.ts`).
- **Another workspace** that the phone has nothing of is read before anybody is taken there (`prepare` in `start.ts`). Without an answer the open one stays, and a card says so.

## Saving later

`outbox.ts` takes edits of a request, automations that were turned on or off, the notifications of an inbox and its sender name. The page has the change at once. The server gets one after the other, in the order they were made and also after the app was closed, each as a change of the version it was made from. So asking twice changes nothing, and nothing that was changed elsewhere since is written over. What the server refuses comes back: a text to its form with the reason, a switch with a card.

A change that the server was asked for may have arrived, whatever was heard since. So nothing is added to it any more. A newer change of the same thing goes behind it and is made from what became of it, and an approval waits for both. Of an automation only the last position is ever asked for: one that is on starts at once.

The server names a file of a request by its place in one version. Once an edit has taken a file out, the others have new names, so an edit that was made meanwhile gets them as well (`after` and `save` in `edits.ts`).

A new kind needs a `Courier` that can tell three things apart (`accountTransport.ts`):

- **A refusal** (`turnedDown`, and a 413 from anybody). The same request never gets through, so it comes back at once.
- **An answer that decides nothing.** The server is in trouble or wants a pause, or something answered in its place (`NotOurs`): Vercel, or a company's proxy. It comes back after eight tries.
- **No answer.** No connection, the sign-in page of a hotel, or too slow. It is tried for as long as it takes. New files get their own time on top (`editTime`), or a slow connection would send them again and again.

Every change that the server turns down carries its status, whatever the path (`hosted`), so a no never looks like no answer. `tests/saving-later.test.ts` sends each kind through the app's own transport, and fails for a kind that it doesn't know.

Saved drafts have the same in a queue of their own ([Editing](drafts.md#editing)). What was saved in one workspace waits while another one is open.

Never for later:

- **Decisions and sends.** They are tried again for ten minutes while the app is there. If it is closed before the server has one, nothing was decided and the request still waits.
- **Sending rules.** Whoever reads “Asks you first” relies on it, so it isn't so until the server has it. Without a connection the switch goes back and a card says why.
- **What is done in Activity, and messages to support.** Cancelling a send, a new time and asking again are tried for about 20 seconds. Then the email looks as before and a card says so. A message stays in its form, which says that it didn't work.

`tests/storage.test.ts`, `outbox.test.ts`, `edits.test.ts`, `inbox-changes.test.ts`, `automations.test.ts`, `start.test.ts` and `signing-out.test.ts` close the app at every point of this. By hand, see [the replay guide](ux-replay.md#closed-or-without-a-connection).
