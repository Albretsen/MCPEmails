# Automations on the phone

`apps/mobile/src/automations` lists the workspace's automations, turns them on and off, explains a stopped one and shows run history. Creating, editing, deleting and running one now stay on the web.

- **Server:** `apps/web/app/api/mobile/automations`, logic in `src/lib/mobile/automations.ts`. Turning one on or off uses `src/lib/automations/enable.ts`, the same code as the dashboard route. Owners and admins can change one, everyone else reads. A missing automation, another workspace's and one on someone else's private inbox all answer `automation: null`, never 403, because a 403 on a read signs the phone out.
- **The line under a name** is the latest run that found mail in the last 30 days, read with the rules in one statement. Most checks find nothing, so the latest check says little.
- **Needs a fix** is a stopped automation, or one that is on while its inbox is disconnected. The tab badge counts the same rows (`needsFix` in `store.ts`).
- **Turning one on** also handles mail that arrived while it was off, and older matching mail when `include_past_mail` is set. The app says which before the change. A stopped one never restarts by itself.
- **Switches** show the tap until the server answers, then the server's row. One request at a time per automation: later taps only move the goal. A list read that overlaps a change is repeated.
