# One app, one voice

Every text, card and control in the app follows this page. A new text that doesn't fit it is wrong, or this page is. Change one of them, never both ways at once. The English text is the key in `apps/mobile/src/i18n`. All ten languages follow the same choices: one word for one thing, the same one everywhere.

## Words

| Say | For | Not |
| --- | --- | --- |
| request | An email an assistant wants to send, waiting for a decision | approval, approval request, held email, held draft |
| waiting | A request nobody has decided yet | pending, held, needs approval |
| draft | An email saved in Drafts that nobody has sent. Never a request | saved email |
| Approve, Reject | The two answers to a request, on every screen, one or many | Deny, Decline, Accept, Allow |
| Approved, Rejected | What happened | Denied, Email approved, Decision saved |
| Approve & send, Approve schedule | The main button inside a request | Send |
| Undo | Takes back the last thing done | Cancel, Revert |
| Discard | Moves a draft to Trash | Delete, Remove |
| Saved | Every time something was saved | Changes saved, Updated, Done |
| inbox | A connected email account | mailbox, account, address |
| assistant | Claude, ChatGPT or another connected AI | AI, agent, client, bot |
| automation | Something that runs by itself on new mail | rule, triage |
| notifications | What the phone shows | alerts, push |
| Sending…, Sent, Not sent | An email on its way, and how it ended | Email sent, Delivered, Failed |
| Expires in 3 h, Expired | How long a request waits. Always `expiry()` in `src/i18n/dates.ts` | Times out, Valid until |
| Turn on, Turn off | A setting | Enable, Disable, Activate |
| Try again | After something didn't work | Retry, Reload |

## Sentences

- Sentence case. No exclamation marks, no "please", no "successfully", no em dashes.
- A button starts with a verb and says what happens: **Discard draft**, not **OK**.
- What didn't work starts with "Couldn’t" and then says what to do: "Couldn’t send. Check your connection and try again."
- Say what a person sees or can do, never how it works. Nothing about storage, sync, sessions, servers or being offline.
- Dates and times come from `src/i18n/dates.ts`: "Today, 14:30". Never seconds, never a raw zone name such as `Europe/Oslo`.
- An empty field has no row. "Cc None" says nothing.

## Where the app speaks

| Where | For |
| --- | --- |
| A card at the bottom | What you just did, with Undo while it can be taken back. The thumb is already there |
| A card at the top | News that arrives by itself: a new request |
| A sheet from the bottom | A question. Only when Undo can't help: signing out, something already sent, an email that may have gone out before |
| In the page | What belongs to one thing on it: a field that isn't right, a request that expired. Also a page that has nothing to show yet and couldn't load |

Nobody waits for the app. The screen moves on at once and the server is told afterwards. When that doesn't work, what was done comes back with a card that says so.

What the app looks up by itself is never talked about, also when it can't. Only somebody who did something, or pulled down to refresh, hears that it didn't work: one card, and a newer one about the same thing takes its place. A control is grey only when this person can't use it or there is nothing to do yet, never because of the [connection](storage.md#without-a-connection).

## Shapes and touch

- One kind of button (`Action` in `src/ui/Air.tsx`), one switch (`src/ui/Switch.tsx`), one sheet (`src/ui/Question.tsx`), one email row (`src/ui/MailRow.tsx`), [one header](attention.md#the-top-of-a-page) (`src/ui/Header.tsx`).
- A button keeps its size while it works.
- In every list, swiping right does what the app suggests and swiping left gets rid of it. Holding opens a menu with everything the swipes do and more, the red one last.
- Vibration has one meaning per kind. See `src/ui/haptics.ts`.
- What leaves the screen moves away. Nothing just disappears, except when the phone asks for less motion.

## Every text size, both ways up

The phone's largest setting makes text 3.6 times as large. Nothing is cut off and no word is broken. The measures are in `src/ui/scale.ts` and `src/ui/bars.ts`, with tests.

- **Text** grows without a limit. A title, a button or a line of a row stops growing before one of its words would break, and at 60 points. Use `Words` for those (`src/ui/Words.tsx`).
- **An address** goes on below after its “@” or a dot.
- **An icon** grows with the text beside it, up to 1.6 times. `src/ui/Symbol.tsx` does that by itself.
- **Side by side** becomes one below the other from 1.55 times on, or as soon as the words don't fit.
- **What lies over a page**, a card or the selection bar, gets twice as large at most, or it would hide the page.
- **What can't grow**, such as the title in a bar, is shown large on iPhone while a finger rests on it (`holdToRead`).
- **On its side** a phone is about 400 points high. Titles are small from the start and bars are as low as the phone's own. Buttons at the bottom move to the end of the page while somebody types.
- **A line** is never wider than 672 points. Every page of an account has the same column, in the middle and clear of the notch (`margin`).
- **Turning the phone** keeps the place on the page, an open sheet and everything that was typed. A page with a long text uses `PageScroll`.
