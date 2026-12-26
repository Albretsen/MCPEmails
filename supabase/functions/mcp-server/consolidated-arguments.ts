// ---------------------------------------------------------------------------
// Arguments that belong to a sibling action of a consolidated tool.
//
// A consolidated tool (email_read, email_organize, …) publishes ONE flat
// `properties` map holding the union of every action's arguments, and relies on
// an `allOf` of if/then/not rules (validated server-side; since 2026-09-08 not
// advertised in tools/list, see advertised-schema.ts) to say which subset each
// action actually accepts. Models read the flat map far more reliably than
// conditional rules, so they routinely send `email_read {action: "list", subject: "..."}`
// or `{action: "search", unread_only: false}`. Every one of those was refused
// outright: 463 refusals across 40 external workspaces in the 30 days to
// 2026-08-25, the single largest error class on the product, one user at a 38%
// error rate.
//
// Refusing all of them is wrong, and accepting all of them is worse. The two
// cases hiding inside that number are genuinely different:
//
//   IGNORABLE   The argument cannot have changed the outcome. `include_html:
//               false` on a list, `offset: 0`, `include_folders: []`. The
//               published schema declares those exact values as the property's
//               default, so by its own contract sending them is the same as
//               omitting them. Dropping one loses no instruction, and the call
//               that a model meant to make succeeds on the first attempt.
//
//   MISPLACED   The argument asserts something. `subject: "invoice"` on a list,
//               `unread_only: true` on a search, `flagged: false` (which the
//               search translator turns into UNFLAGGED, not "no filter").
//               Running the call without it returns mail the caller did not
//               ask for, and neither the model nor the user has any way to
//               notice: the result looks like a perfectly good answer to a
//               question nobody asked.
//
// The line between them is drawn mechanically, never by taste: see
// isAbsenceEquivalent. A property whose default expresses a positive selection
// (email_list's `folder`, default "INBOX") never qualifies, because a caller
// who sends `folder: "INBOX"` to `search` means to restrict the search to the
// inbox, and silently widening a search back to every folder is exactly the
// invisible semantic change this module exists to prevent.
//
// ── Why MISPLACED is no longer always a refusal ─────────────────────────────
//
// Refusing every misplaced argument was still the largest error class on the
// product: 882 rejections across 42 workspaces in the 30 days to 2026-08-29,
// and fewer than half of them were followed by a successful call, so most were
// not a corrected retry but an abandoned task. The reasoning above holds — a
// dropped filter really does produce a plausible answer to a question nobody
// asked — but it assumed the only two options were "refuse" and "drop in
// silence". There is a third: drop it, run the call, and SAY SO in the result.
// The failure mode the refusal existed to prevent is invisibility, not the
// drop, and a note in the response makes it visible to the one reader who can
// act on it.
//
// That is only safe where being wrong is cheap. So leniency is granted per
// (tool, action) by an explicit allowlist, LENIENT_ACTIONS below, holding
// exactly the read-only actions. A read that answered a slightly wider question
// than intended costs one more read; a move, send or delete that did cannot be
// taken back, and there the refusal is still the right answer. See
// LENIENT_ACTIONS for the list and for what is deliberately absent from it.
//
// Pure and dependency-free so the classification can be tested without booting
// the server, for the same reason as invalid-arguments-message.ts.
// ---------------------------------------------------------------------------

/**
 * What each action of one consolidated tool accepts, derived from the same
 * merge that builds the published input schema so the two cannot drift.
 */
export interface ActionArgumentIndex {
  /** Exposed property name → the actions that accept it, in registry order. */
  ownersByProperty: Record<string, string[]>;
  /** Action name → every exposed property it accepts, `action` included. */
  allowedByAction: Record<string, string[]>;
  /**
   * Exposed property name → the default the PUBLISHED schema declares for it,
   * recorded only where that default is absence-equivalent. A property absent
   * from this map can never be ignored, whatever value it carries.
   */
  neutralDefaults: Record<string, unknown>;
  /** Action name → argument → values it drops. See INERT_VALUES. */
  inertValues?: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>;
}

/** An argument that asserts something the selected action cannot honour. */
export interface MisplacedArgument {
  property: string;
  /** The actions of the same tool that do accept it. Never empty. */
  owners: string[];
}

export interface ExtraArgumentReview {
  /** Sibling arguments that provably cannot change the outcome. */
  ignorable: string[];
  /**
   * Sibling arguments that COULD have changed the outcome and were dropped
   * anyway, because the selected action is on LENIENT_ACTIONS. Every one of
   * these must be named in the result the caller reads; that disclosure is the
   * entire reason dropping them is acceptable.
   */
  ignoredMisplaced: MisplacedArgument[];
  /** Sibling arguments that could have changed the outcome, and were refused. */
  misplaced: MisplacedArgument[];
}

/**
 * The (tool, action) pairs where a misplaced sibling argument is dropped and
 * disclosed rather than refused.
 *
 * Every entry is READ-ONLY: it fetches mail and changes nothing. The worst case
 * for a wrongly widened read is a larger result set and one wasted call, and
 * the note in the response says which filter went unapplied, so the model can
 * narrow and call again knowing exactly what happened.
 *
 * DELIBERATELY ABSENT, and not to be added without a different argument than
 * "it would fix more errors":
 *
 *   email_organize   move / move_batch / copy / copy_batch / flag / archive /
 *                    search_and_move. search_and_move acts on everything a
 *                    filter matches, so a dropped filter is the difference
 *                    between moving one thread and moving an inbox.
 *   email_delete     every action, for the same reason with no undo.
 *   email_compose    send / reply / forward. Mail cannot be unsent, and a
 *                    dropped `cc` or `include_signature` is not recoverable
 *                    by calling again.
 *   folder           create / rename / delete.
 *   draft            every write, `send` above all.
 *   schedule         create queues a real send.
 *   automation       every write: a rule runs unattended, so a dropped filter
 *                    keeps costing after the call that dropped it returns.
 *   signature        set overwrites the stored signature.
 *
 * Those all keep the strict behaviour and the refusal that names the owning
 * action. Note that INERT arguments (`ignorable`) are still dropped everywhere,
 * on destructive actions included: the published schema's own default says
 * sending one is identical to omitting it, which is a promise the server made
 * to the caller before the call, not a judgement made about it afterwards.
 */
export const LENIENT_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  // send_status reads only our own send records, never the mailbox; a caller
  // that adds the inbox it sent from (inbox, inbox_id) loses nothing by it.
  email_read: ["list", "read", "read_batch", "search", "attachment", "extract", "original", "send_status"],
  email_organize: [],
  email_delete: [],
  email_compose: [],
  folder: ["list"],
  draft: ["list"],
  schedule: ["list"],
  // 'preview' is a dry run and changes nothing, but its whole purpose is to
  // decide whether to ENABLE a rule that then runs unattended. A preview of a
  // wider filter than the caller wrote is the one read whose consequences are
  // not confined to the call that made it, so it stays strict.
  automation: ["list", "get", "runs"],
  // The read half of `automation`, advertised separately since 2026-09-09. The
  // same four actions reach the same four handlers under either name, so the
  // leniency has to match exactly, 'preview' excluded for the reason above.
  // A caller that gets a different answer depending on which name it used
  // would be the whole point of the split defeated.
  automation_read: ["list", "get", "runs"],
  signature: ["get"],
};

/**
 * Argument values that cannot change what an action does, per (tool, action),
 * beyond the neutral defaults above.
 *
 * Until 2026-12-23 the listing published `default: true` for these two, and a
 * client that fills in published defaults sent them with every action: it could
 * not send a new email or a saved draft at all. The listing no longer does that
 * (withoutPartialDefault), but clients hold cached listings, so the value is
 * still accepted where it asks for nothing:
 *
 *   include_attachments on a send   a new message has no original to carry
 *                                   files from, so neither value means anything.
 *   include_signature: true on a    send transmits the stored body as-is, and
 *   draft send / delete /           the other two write no body.
 *   upload_link
 *
 * DELIBERATELY ABSENT: include_attachments on a reply. There IS an original
 * there, a reply never carries its files, and a caller that asked for them must
 * hear that before the mail goes out. And include_signature: false on a draft
 * send: the stored body may already hold the signature the caller wants gone.
 */
export const INERT_VALUES: Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>>
> = {
  email_compose: { send: { include_attachments: [true, false] } },
  draft: {
    send: { include_signature: [true] },
    delete: { include_signature: [true] },
    upload_link: { include_signature: [true] },
  },
};

/** Whether a misplaced argument may be dropped for this tool's action. */
export function allowsLenientArguments(toolName: string, action: string): boolean {
  return LENIENT_ACTIONS[toolName]?.includes(action) ?? false;
}

/** The error shape the server's schema validator produces. */
export interface SchemaErrorLike {
  path: string;
  keyword: string;
  message: string;
}

/**
 * Values that mean "no constraint, no extra work" in any reading: false, zero,
 * the empty string, the empty array. A default drawn from this set is the
 * schema stating that the property, unset, imposes nothing, so a caller sending
 * it imposes nothing either, whichever action ends up running.
 *
 * `true` is deliberately absent even though several properties default to it
 * (include_signature). `true` can encode a positive request just as "INBOX"
 * does, and the cost of being wrong here is a silent behaviour change, while
 * the cost of being over-strict is one extra round trip carrying a message that
 * says precisely what to send instead.
 */
function isAbsenceEquivalent(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  return value === false || value === 0 || value === "";
}

/** Whether `value` is the neutral default itself, and so carries no intent. */
function assertsNothing(value: unknown, neutralDefault: unknown): boolean {
  if (Array.isArray(neutralDefault)) return Array.isArray(value) && value.length === 0;
  return value === neutralDefault;
}

/**
 * Records a property's default in an index only when it is absence-equivalent.
 * Exported for the schema builder, which is the only caller: keeping the test
 * in one place is what stops the two sides of the contract from drifting.
 */
export function neutralDefaultOf(propertySchema: unknown): { present: boolean; value: unknown } {
  if (propertySchema === null || typeof propertySchema !== "object" || Array.isArray(propertySchema)) {
    return { present: false, value: undefined };
  }
  const record = propertySchema as Record<string, unknown>;
  if (!("default" in record) || !isAbsenceEquivalent(record.default)) {
    return { present: false, value: undefined };
  }
  return { present: true, value: record.default };
}

/**
 * The property as a consolidated tool may publish it when only SOME of its
 * actions take it: without a `default` that is not absence-equivalent.
 *
 * A published default is a promise that sending the value equals omitting it.
 * For false, 0, "" and [] dispatch keeps that promise on every action. For any
 * other value it refuses the argument on the actions that do not take it, so a
 * client that fills defaults in was refused for following our own schema. The
 * default is stated in the description instead, where a model still reads it
 * and no client acts on it. What the handlers do with an omitted value is
 * unchanged.
 */
export function withoutPartialDefault(propertySchema: unknown): unknown {
  if (propertySchema === null || typeof propertySchema !== "object" || Array.isArray(propertySchema)) {
    return propertySchema;
  }
  const record = propertySchema as Record<string, unknown>;
  if (!("default" in record) || isAbsenceEquivalent(record.default)) return propertySchema;
  const { default: value, ...rest } = record;
  const description = typeof rest.description === "string" ? rest.description : "";
  if (/\bdefaults?\b/i.test(description)) return rest;
  const stated = `Default ${typeof value === "string" ? value : JSON.stringify(value)}.`;
  return { ...rest, description: description ? `${description} ${stated}` : stated };
}

/**
 * Split the arguments the selected action does not accept into the ones that
 * may be dropped and the ones that must be reported.
 *
 * Arguments the tool does not declare at all (a typo, a field from another
 * tool entirely) are NOT returned here. They belong to the schema's
 * `additionalProperties: false` rule, which already names them one by one, and
 * guessing at an unknown name is how a typo becomes a silently ignored filter.
 * That distinction is the reason leniency is safe to grant at all: an unknown
 * name is a real bug in the caller and still fails, while a sibling action's
 * name is a known property used in the wrong place.
 *
 * @param lenient whether the selected action is on LENIENT_ACTIONS. Passed in
 *                rather than looked up here because this function is given an
 *                index, not a tool name, and the caller is the only one that
 *                knows both. Defaults to false so the strict reading is what a
 *                caller gets by forgetting to ask for the other one.
 */
export function reviewExtraArguments(
  index: ActionArgumentIndex,
  action: string,
  args: Record<string, unknown>,
  lenient = false,
): ExtraArgumentReview {
  const allowed = new Set(index.allowedByAction[action] ?? []);
  const ignorable: string[] = [];
  const ignoredMisplaced: MisplacedArgument[] = [];
  const misplaced: MisplacedArgument[] = [];
  for (const property of Object.keys(args)) {
    if (allowed.has(property)) continue;
    const owners = index.ownersByProperty[property];
    if (!owners || owners.length === 0) continue; // not ours to judge
    if (
      property in index.neutralDefaults &&
      assertsNothing(args[property], index.neutralDefaults[property])
    ) {
      ignorable.push(property);
      continue;
    }
    if (index.inertValues?.[action]?.[property]?.includes(args[property])) {
      ignorable.push(property);
      continue;
    }
    const entry = { property, owners: owners.filter((owner) => owner !== action) };
    (lenient ? ignoredMisplaced : misplaced).push(entry);
  }
  return { ignorable, ignoredMisplaced, misplaced };
}

/** "action 'search'" / "actions 'search' or 'read'", for the message below. */
function ownerPhrase(owners: string[]): string {
  const quoted = owners.map((owner) => `'${owner}'`);
  if (quoted.length === 1) return `action ${quoted[0]}`;
  const last = quoted.pop() as string;
  return `actions ${quoted.join(", ")} or ${last}`;
}

/**
 * Rewrite the validator's generic "not an argument of the selected action"
 * failures so each one names the action that does take the argument.
 *
 * The validator cannot do this itself: it walks a plain JSON Schema and the
 * ownership map is not in there. Putting it in there was considered and
 * rejected. Every consolidated tool would have to carry an annotation per
 * forbidden property per action (email_read alone has roughly seventy-five of
 * those pairs), and tools/list is sent on every connect, so the whole tool
 * surface would grow by a few thousand tokens to serve a message only a
 * failing call ever reads.
 *
 * Errors this review says nothing about are returned untouched, so a `not`
 * rule from anywhere else keeps its own wording.
 *
 * `remedies` (argument-remedies.ts) adds, per property, the fact that answers
 * what the caller was trying to do, ahead of the owning actions: "to belongs
 * to 'send'" alone sent every reply that carried a `to` out as a new message.
 */
export function withOwningActions<T extends SchemaErrorLike>(
  errors: readonly T[],
  review: ExtraArgumentReview,
  action: string,
  rootPath = "arguments",
  remedies: Readonly<Record<string, string>> = {},
): T[] {
  if (review.misplaced.length === 0) return [...errors];
  const byPath = new Map<string, MisplacedArgument>();
  for (const entry of review.misplaced) byPath.set(`${rootPath}.${entry.property}`, entry);
  return errors.map((error) => {
    if (error.keyword !== "not") return error;
    const entry = byPath.get(error.path);
    if (!entry || entry.owners.length === 0) return error;
    const remedy = remedies[entry.property];
    return {
      ...error,
      message:
        `is not an argument of action '${action}'` +
        (remedy ? `: ${remedy}. It belongs to ` : "; it belongs to ") +
        ownerPhrase(entry.owners),
    };
  });
}

/**
 * The sentence a caller reads in an otherwise successful result when leniency
 * dropped one of its arguments.
 *
 * This is the whole justification for dropping instead of refusing, so it is
 * not optional and it is not vague: it names the tool, the action that ran,
 * every argument that went unapplied and where each one belongs. A caller that
 * meant the filter can see it was not applied and narrow; a caller that sent it
 * by reflex loses nothing.
 *
 * Declarative, never imperative, for the reason set out in
 * invalid-arguments-message.ts: an instruction addressed to a model from inside
 * a tool response is mechanically indistinguishable from the server operator
 * injecting a prompt. "were not applied" is a fact about what happened; what to
 * do about it is the model's call.
 */
export function buildIgnoredArgumentsNote(
  toolName: string,
  action: string,
  ignored: readonly MisplacedArgument[],
): string {
  const clauses = ignored.map((entry) =>
    entry.owners.length > 0
      ? `'${entry.property}' (an argument of ${ownerPhrase(entry.owners)})`
      : `'${entry.property}'`
  );
  const list = clauses.length === 1
    ? clauses[0]
    : `${clauses.slice(0, -1).join(", ")} and ${clauses[clauses.length - 1]}`;
  return (
    `Note: ${toolName} ran action '${action}', which does not accept ${list}. ` +
    `${clauses.length === 1 ? "It was" : "They were"} not applied, so this ` +
    `result does not reflect ${clauses.length === 1 ? "it" : "them"}.`
  );
}

// ---------------------------------------------------------------------------
// One message id where the action takes a list, or the reverse (2026-09-23).
//
// `email_organize {action: "flag", message_id: "..."}` was refused because flag
// takes only `message_ids`, and the refusal pointed at move/copy/archive, which
// is the wrong advice. `message_id: X` and `message_ids: [X]` name exactly the
// same message, so on an action that takes only one of the two, the other is
// rewritten into it. A list of more than one id on a single-message action is
// NOT rewritten: that is a request for several messages, and running it on the
// first would be a different call.
// ---------------------------------------------------------------------------

/** Rewrite message_id ⇄ message_ids to the form `allowed` takes. Returns the rewrite, if any. */
export function normalizeMessageIdShape(
  allowed: readonly string[],
  args: Record<string, unknown>,
): "to_list" | "to_single" | null {
  const takesOne = allowed.includes("message_id");
  const takesMany = allowed.includes("message_ids");
  if (takesMany && !takesOne && typeof args["message_id"] === "string" && !("message_ids" in args)) {
    args["message_ids"] = [args["message_id"]];
    delete args["message_id"];
    return "to_list";
  }
  if (
    takesOne && !takesMany && Array.isArray(args["message_ids"]) &&
    args["message_ids"].length === 1 && typeof args["message_ids"][0] === "string" &&
    !("message_id" in args)
  ) {
    args["message_id"] = args["message_ids"][0];
    delete args["message_ids"];
    return "to_single";
  }
  return null;
}

// ---------------------------------------------------------------------------
// `folder` on a search (2026-10-24).
//
// `email_read {action: "search", folder: "Demo"}` dropped `folder` as a list
// argument and searched INBOX, with a note saying so. The note was accurate
// and still wrong for the caller: the published map lists `folder` beside the
// search fields, and a model asking to search one folder reads it as exactly
// that. Search already has the argument that means it, `include_folders`, and
// on every provider a one-entry list scopes the search to that folder and no
// other (IMAP selects it alone; Gmail sends one labelIds; Graph fans out to
// one folder). So `folder: X` becomes `include_folders: [X]` on an action that
// takes include_folders and not folder.
//
// Rewritten only when include_folders is absent or empty, or already names X.
// A non-empty list that does not name X is two different scopes in one call,
// and `folder` is left for the review to drop and disclose, as before.
// ---------------------------------------------------------------------------

/** Rewrite `folder` into `include_folders` where `allowed` takes only the latter. Returns true on a rewrite. */
export function normalizeSearchFolderScope(
  allowed: readonly string[],
  args: Record<string, unknown>,
): boolean {
  if (!allowed.includes("include_folders") || allowed.includes("folder")) return false;
  const folder = args["folder"];
  if (typeof folder !== "string" || folder.trim() === "") return false;
  const listed = args["include_folders"];
  if (listed === undefined || (Array.isArray(listed) && listed.length === 0)) {
    args["include_folders"] = [folder];
    delete args["folder"];
    return true;
  }
  if (Array.isArray(listed) && listed.includes(folder)) {
    delete args["folder"];
    return true;
  }
  return false;
}
