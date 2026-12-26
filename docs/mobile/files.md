# Files of an email

Every file of an email opens in the app: in a request, in its edit form (also one that was just added), in [Drafts](drafts.md), in [Activity](activity.md) and in the original message of a forward. All of these lists are one component (`src/files/FileRows.tsx`), and a tap opens one viewer.

## The row

- What kind of file it is, its name shortened in the middle so that the ending stays, and its type and size (`PDF · 246 KB`, from `fileDetail` in `size.ts`). Sizes count in thousands like the phone's own lists: 1 MB is 1,000,000 bytes. A picture that is on the phone shows itself.
- **The first tap fetches it.** The mark at the start of the row shows that it is on its way, and from 1 MB on also how far. A second tap waits for the first. Leaving the page stops it. The next time it opens at once. One file is open at a time, and a double tap is one tap (`taps.ts`).
- **When it fails** the row says so, and another tap tries again. When the email changed meanwhile, the page reads it again.
- A file with nothing to fetch is only listed, without an arrow. That is the case in Activity once the email is no longer kept, and with a server from before 0.3.0.

A list needs `FileItem`s (`loader.ts`): `filesOf` for files on the server, `listed` for names only. `key` names the exact version of the email, so a file of an older version is never shown for a newer one.

## The viewer

| | iOS (`FileViewer.swift`) | Android (`FileViewer.kt`) |
| --- | --- | --- |
| What it is | The system's Quick Look, with its own bar, share button and swipe to close | A window of the app with a close and a share button |
| Pictures | Pinch, double tap | Pinch, double tap, pull away to close |
| PDF | Quick Look | Pinch, double tap. Pages are drawn again at the size they are looked at |
| Text, CSV, web pages | Quick Look | A page without scripts and without internet |
| Word, Excel, PowerPoint, Pages, Numbers, Keynote, RTF, sound, video | Quick Look | Another app on the phone, with a link that can only read this file |

- **Swiping** goes to the other files of the same email that the viewer can show. They are fetched while somebody looks at the first, its neighbors before the others, up to 10 MB together (`beside` in `loader.ts`). One that isn't here yet shows its name and a spinner.
- **Quick Look** reads a file before it comes up, a moment after it was asked to. `openViewer` answers when it is there, and after 10 seconds that this file can't be shown.
- **What nobody can show** (a zip, an unknown type) says so with its name and size, and offers **Open in…**, the phone's share sheet. Android first asks for an app that knows it, except for archives and unknown types.
- **Never opened or handed on:** programs, installers, disk images, scripts and shortcuts, a name with characters that can't be seen or that turn the letters around, and a web page that looks like a document (`invoice.pdf.html`). `refusal` in `kind.ts` decides, by the name only. What the sender says about a type is never used.
- **Web pages and texts** are shown as a copy (`copy.ts`). A page gets a policy in front that stops scripts, forms and everything from the internet, also pictures, and what would lead somewhere else is made unreadable. So a page can't tell its sender that it was opened. A text gets the mark that names its encoding. Quick Look shares what it shows, so there this copy goes out. Android shares the file itself.
- **App lock.** The viewer and the share sheet lie above the lock. With the lock on both close as soon as the app is left (`stays` is false). The picture in the app switcher is hidden as before. On Android the viewer is a window and not an activity, because another activity looks as if somebody left the app, and that locks it.

A development client from before this viewer says that the file can't be shown here.

## On the phone

Files are in `Attachments` in the cache folder, each in a folder of its own so that it keeps its name (`folder.ts`). The native side opens and shares nothing outside of it. On iOS they can't be read while the phone is locked. Nobody has to tidy up:

- What was fetched goes when the app starts again, and earlier when it is over 12 hours old or all of it is over 150 MB. The last twelve files stay.
- A file somebody added is here while its form is open. Next to the text it belongs to is [an encrypted copy](storage.md), which goes when the text is saved or thrown away.
- Signing out removes everything, also what the pickers of the system left.

## The server

`files: { name, bytes }[]` is beside `draft`, never in it, and in the same order as `draft.attachments`. `bytes` is null when nobody knows.

| Files of | Route | Body |
| --- | --- | --- |
| A request | `POST /settings/attachment` | The version of the request, and `attachmentId` or `position` and `name` |
| A forward's original, or a saved draft that waits for approval | `POST /original` | The version of the request, `workspaceId` and `file: { position, name }` |
| A saved draft | `POST /drafts` with `op: 'file'` | The draft, its `version`, `position` and `name` |
| Something in Activity | `POST /settings/attachment` | The entry with its `kind`, `position` and `name` |

- The same people can read a file as the email it is in: the role, the workspace and the inbox are checked each time, and the version must be the one on screen. `position` only counts together with the name that was shown there.
- The answer is the file itself with `no-store`, as `application/octet-stream` and never as a page. It is streamed, because Vercel refuses other answers over 4.5 MB. Anything else is JSON with a `status`, such as `changed` or `too_large`. Files from a mailbox can be 25 MB.
- `open: true` on a file in Activity says that it is still kept.
- **New files of an edit** go to `PATCH /settings/approval` as they are, with the type `application/vnd.mcpemails.edit`: the length of the JSON in four bytes, the JSON with `{ name, mime, size }` for each new file, and then what is in them, in the same order (`packed.ts` in the app, `edit-body.ts` on the server). Vercel refuses a request of 4.5 MB, which was 3.3 MB of files in base64. So all files of an email can be 4 MB together once one of them is new. What the assistant put in can be 5 MB and goes along with an edit of the text. An edit without new files is JSON, and builds 11 and 14 send all of theirs that way.
- **What builds 11 and 14 refuse.** Their list takes ten files, 5 MB together, and no web pages or programs. One more, and they refuse the whole answer. A request with such files has an empty `draft.attachments`, the names in the first lines of its text for those builds, and all of them in `files`. An edit can change its text. The files go along as they are (`fixed: ['attachments']`). The view that opens when a notification is held on iPhone [gets no draft at all](notifications.md#holding-a-notification-on-iphone-030) in those builds: it would say that there are no files.
- `client-api` and `mcp-server` go out before the web app, and the web app before a build that sends new files as they are. An older server refuses them.

## Trying it

`com.mcpemails.staging://preview/attention/held-files` on iOS, `mcpemails-dev://preview/attention/held-files` on Android, in development builds. It has a file of every kind, files that can be taken out in Edit, a saved draft, a forward with several files and one with a single file, and files that don't open: a program, one that always fails, one that opens the second time and one that is too large. Activity has an email whose files are still there and one with only their names. `preview/drafts` has a saved draft with files.

The first web page says **Blocked**. If it says that a script ran, or shows a picture, something is wrong.
