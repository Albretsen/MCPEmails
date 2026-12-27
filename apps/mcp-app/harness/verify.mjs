#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Runs every harness in apps/mcp-app and reports all of them.
//
//   node harness/verify.mjs      (or: npm run verify -w apps/mcp-app)
//
// WHY THIS FILE EXISTS. `verify` used to be
//
//     node harness/state-machine.mjs && node harness/hardening.mjs && node harness/storage-audit.mjs && node harness/draft-body.test.mjs
//
// and `&&` is not "run the suites", it is "run suites until one of them is
// unhappy". That is a reasonable default for a build step and a bad one for a
// verification pass, because the suites are INDEPENDENT: nothing the storage
// audit checks depends on the state machine passing, and the two later suites
// are exactly the ones that ask the questions the first one cannot.
//
// It is not hypothetical. The round-3 verification pass traced defect D1 — an
// undocumented change to the storage key's separator — to precisely this: a
// crash inside state-machine.mjs meant storage-audit.mjs never ran, and the
// storage audit is the suite that would have named the change. One suite being
// broken concealed the only thing that could have found the other problem.
//
// So: every suite runs, every suite's own output is passed straight through
// (stdio: "inherit", so the per-check lines and the counts below them are
// unchanged), and the exit code is the OR of all of them. A suite that crashes
// outright is reported as a crash and does not stop the next one — the crash is
// itself a finding, and it is now a finding you get to read alongside the
// others rather than instead of them.
//
// IN PARALLEL, EXCEPT THE DOM SUITES (2026-10-20). Run one after another the
// suites took ~144 s of the card job. A third of that is the state machine
// sleeping through its real 9 s watchdogs, using no CPU. Suites now run in
// lanes: the DOM suites (DOM_LANE below) one after another in a lane of their
// own, everything else alongside them, CARD_TEST_CONCURRENCY lanes in all
// (default 4; 1 is the old fully serial run). Each suite bundles to its own
// dist/<name>.bundle.mjs and owns its own fake host, so nothing is shared.
// Output is buffered per suite and printed whole, in the order below, so the
// log reads exactly as it did serially.
//
// WHY THE DOM SUITES STAY SERIAL. Every one of them waits for the card with a
// fixed `settle = () => after(40)` (50 in draft-sync, 30 in card-render), not
// for a condition. With three of them sharing a 4-CPU runner, one CI run
// failed "L. fullscreen ... got inline, want fullscreen" in draft polish: the
// card's chain of timers had not finished inside 40 ms of a busier CPU. Run
// one at a time, as they always were, they have no such failure on record. Do
// not move a suite out of DOM_LANE unless its waits are on conditions.
// ---------------------------------------------------------------------------

import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const concurrency = Math.max(1, Number.parseInt(process.env.CARD_TEST_CONCURRENCY ?? "", 10) || 4);

const SUITES = [
  ["state machine", "state-machine.mjs"],
  ["hardening", "hardening.mjs"],
  ["storage audit", "storage-audit.mjs"],
  ["draft body", "draft-body.test.mjs"],
  // The only suite that needs a DOM: it mounts the real DraftEditor in jsdom,
  // because the two defects it pins (a resync that discards unsaved typing, and
  // a teardown that lands between a new envelope and the effect which would
  // disarm the saver) are properties of a mounted component and are invisible
  // to a pure function. jsdom is resolved up out of the root node_modules as a
  // direct dependency of the apps/web workspace, the same hoisting arrangement
  // esbuild already relies on — see the note above the `card` job in
  // .github/workflows/ci.yml.
  ["draft resync", "draft-sync.test.mjs"],
  // The second DOM suite, and the second one that could not have been written
  // without one: it evaluates the REAL `main.tsx` into jsdom and asks what is
  // on screen in each of the states where there is no draft to draw. Every
  // defect it pins — a blank frame while loading, a card that never appears —
  // is a property of the rendered tree and of main.tsx's own composition
  // order, and is invisible to a suite that only reads the store.
  ["card render", "card-render.test.mjs"],
  // The third DOM suite: the draft card QA blockers of 2026-10-13, played
  // through the real `main.tsx` against a scripted host that answers the
  // card's own `tools/call` requests — failed and lost actions, a remounted
  // card's replayed result, unsaved edits across a reload, focus around the
  // confirms, and recipients that are not addresses yet.
  ["draft QA", "draft-qa.test.mjs"],
  // The fourth DOM suite: the QA report's smaller issues (recipients, focus,
  // fullscreen, copy, the formatted preview) and the card's reading of the
  // server's new draft fields — formatting_removed, signature.rich,
  // resolved_from, a null last_saved_at — including the replay check against a
  // model's fresh draft_read of an old draft (one verifying read, no loop).
  ["draft polish", "draft-polish.test.mjs"],
  // The fifth DOM suite: the state bugs of the second QA pass (2026-10-13).
  // Which copy "Use the newer version" loads, one notice at a time, Send
  // following the recipients on screen, a draft that is already gone, an older
  // card folding to one line, leaving fullscreen when a card ends, and what a
  // reopened chat shows for a discarded or a saved draft.
  ["draft state", "draft-state.test.mjs"],
  // The sixth DOM suite: the second QA pass's smaller issues. Addresses a
  // space apart, a dropped display name and a duplicate both said out loud,
  // the two-press Backspace, chips on the arrow keys, Cancel in the signature
  // box, "Copied" and "Up to date" that revert, and the fullscreen action row
  // as a row of its own rather than an overlay.
  ["draft UX", "draft-ux.test.mjs"],
  // The seventh DOM suite: "Show" on the line a sent or discarded draft card
  // ends on. What it reveals in each ending, after the chat is reopened with
  // and without a stored copy, that it is never the assistant's original text
  // when the person's edits went out, and where that copy is (and is not) kept.
  ["draft ended", "draft-ended.test.mjs"],
  // The eighth DOM suite: the send-safety QA report of 2026-10-15. A footer
  // that never moves under the pointer, Send's undo window (nothing is called
  // before it runs out; Undo, a double-click, an edit, unmount and teardown all
  // cancel), Enter on a recipient that is not an address, and an older card
  // that folds when a newer one mounts, without being touched.
  ["draft send safety", "draft-send-safety.test.mjs"],
  // The ninth DOM suite: a formatted draft (heading, list, link) under the
  // plain-text box (QA, 2026-10-17). The warning before a save that would turn
  // it into plain text and its undo, the notice after one, and focus kept in
  // the frame when switching between the formatted view and the box.
  ["draft formatting", "draft-formatting.test.mjs"],
  // The tenth DOM suite: a reply's quoted original (release review,
  // 2026-10-17). The Signature row is the signature, the quote is a read-only
  // section of its own, and every save hands the quote back byte for byte.
  ["draft quote", "draft-quote.test.mjs"],
  // The eleventh DOM suite: the layout review of 2026-10-17 in claude.ai. Nothing
  // moves under the pointer (header status, the ⋯ overlay, the delete confirm
  // on the left), one status said one way, Send off during a save, "Delete
  // draft" vs "Undo my edits", the empty-subject question, narrow widths.
  // footer-geometry.mjs measures the same promises in real Chrome.
  ["draft layout", "draft-layout.test.mjs"],
  // The twelfth DOM suite: the recipient fields and files of the 2026-10-17
  // live review. Rows and chips that stay put under the pointer, duplicates
  // across fields, separators and pasted lists, suggestions (and the server
  // adapter that is not wired), and files as chips that can be removed and
  // attached.
  ["draft fields", "draft-fields.test.mjs"],
  // The thirteenth DOM suite: the §9 subscription cleanup card. Pre-ticked
  // senders, Select all / none, Confirm sending only ticked plan keys once,
  // every result status, Continue archiving, expired and hostile names.
  ["subscription plan", "subscription-plan.test.mjs"],
  // The automation card: a plain automation result mounts it, the rule and
  // its matches render, "nothing matches" is plain, the switch sends one
  // `card_automation` call per click, and list / error results are one line.
  ["automation", "automation.test.mjs"],
  // DOM-free, and last only because it was merged last: the exact text of every
  // sentence the card sends the model, and the decisions behind a deferred
  // draft body (where it comes from, and which `draft_read` answer is adopted).
  ["model context", "model-context.test.mjs"],
  // DOM-free: the layer-1 deny-list in src/sanitize.ts against its old regex
  // chain (kept verbatim as an oracle), plus 512 KB timing on hostile shapes.
  ["sanitize layer 1", "sanitize.test.mjs"],
  ["newsletter", "newsletter.test.mjs"],
];

// Every *.test.mjs in this folder must be listed above. The count used to be
// written down in ci.yml ("thirteen") and went stale at eighteen; a missing
// suite is now an error derived from the folder, not a number to keep in step.
const listed = new Set(SUITES.map(([, file]) => file));
const unlisted = readdirSync(here).filter((f) => f.endsWith(".test.mjs") && !listed.has(f));

function runSuite([label, file]) {
  return new Promise((done) => {
    const started = Date.now();
    const chunks = [];
    const child = spawn(process.execPath, [resolve(here, file)], { stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (c) => chunks.push(c));
    child.stderr.on("data", (c) => chunks.push(c));
    let error = null;
    child.on("error", (err) => {
      error = err;
    });
    child.on("close", (status, signal) => {
      // Three distinct endings, and they are not the same finding: a clean
      // pass, a suite that ran and failed checks, and a suite that never got
      // to say anything. The third is the one `&&` used to turn into silence.
      const outcome =
        error || signal
          ? { label, state: "crashed", detail: String(error?.message ?? signal) }
          : status === 0
            ? { label, state: "passed", detail: "" }
            : { label, state: "failed", detail: `exit ${status}` };
      done({ ...outcome, seconds: (Date.now() - started) / 1000, output: Buffer.concat(chunks) });
    });
  });
}

/** Suites that wait on fixed timers inside jsdom: run one at a time. */
const DOM_LANE = new Set([
  "draft-sync.test.mjs",
  "card-render.test.mjs",
  "draft-qa.test.mjs",
  "draft-polish.test.mjs",
  "draft-state.test.mjs",
  "draft-ux.test.mjs",
  "draft-ended.test.mjs",
  "draft-send-safety.test.mjs",
  "draft-formatting.test.mjs",
  "draft-quote.test.mjs",
  "draft-layout.test.mjs",
  "draft-fields.test.mjs",
  "subscription-plan.test.mjs",
  "newsletter.test.mjs",
]);

const outcomes = new Array(SUITES.length);
let printed = 0;
function flush() {
  while (printed < SUITES.length && outcomes[printed]) {
    const o = outcomes[printed++];
    console.log(`\n──── ${o.label} ${"─".repeat(Math.max(0, 60 - o.label.length))}`);
    process.stdout.write(o.output);
  }
}

/** One lane: takes the next suite from `queue` (indexes into SUITES) until it is empty. */
async function lane(queue) {
  while (queue.length) {
    const i = queue.shift();
    outcomes[i] = await runSuite(SUITES[i]);
    flush();
  }
}
const all = SUITES.map((_, i) => i);
if (concurrency === 1) {
  await lane(all);
} else {
  const dom = all.filter((i) => DOM_LANE.has(SUITES[i][1]));
  const rest = all.filter((i) => !DOM_LANE.has(SUITES[i][1]));
  await Promise.all([lane(dom), ...Array.from({ length: concurrency - 1 }, () => lane(rest))]);
}

console.log(`\n──── verify ${"─".repeat(56)}`);
for (const o of outcomes) {
  const mark = o.state === "passed" ? "ok  " : "FAIL";
  console.log(`${mark}  ${o.label}${o.detail ? `  (${o.detail})` : ""}  ${o.seconds.toFixed(1)}s`);
}

const bad = outcomes.filter((o) => o.state !== "passed");
for (const f of unlisted) console.log(`FAIL  ${f} is not in SUITES in harness/verify.mjs, so it never runs`);
console.log(`${outcomes.length - bad.length}/${outcomes.length} suites passed`);
// exitCode, not exit(): a pipe may still be draining the buffered output.
process.exitCode = bad.length || unlisted.length ? 1 : 0;
