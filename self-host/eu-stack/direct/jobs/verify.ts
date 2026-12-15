import assert from "node:assert/strict";
import { addresses, host, ids, workspace } from "./scope.ts";
import { ImapClient } from "./mcp-server/imap-client.ts";
import type * as server from "./mcp-server/index.ts";

export async function verify({ key, db, handleRequest, report, mark }: {
  key: string;
  db: typeof server.serviceRoleClient;
  handleRequest: typeof server.handleRequest;
  report: (s: string) => void;
  mark: (s: string) => void;
}) {
  const called = new Set<string>();
  const request = (method: string, params: object, auth = true) =>
    handleRequest(
      new Request("https://staging.mcpemails.com/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(auth ? { authorization: "Bearer " + key } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", method, params, id: 1 }),
      }),
    );
  mark("auth");
  assert.equal((await request("tools/list", {}, false)).status, 401);
  const { result } = await (await request("tools/list", {})).json();
  const advertised = result.tools.map((t: { name: string }) => t.name).filter((
    s: string,
  ) => /^[a-z_]+$/.test(s));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const tag = name + " " + (args.action || "");
    mark(tag);
    const res = await request("tools/call", { name, arguments: args });
    const { result, error } = await res.json();
    const code = String(result?._meta?.error_code ?? error?.code ?? "");
    if (/^[a-z0-9_-]+$/.test(code)) mark(tag + " " + code);
    assert(res.ok && result && !result.isError);
    called.add(name);
    return result.structuredContent ?? JSON.parse(result.content[0].text);
  };
  const { inboxes } = await call("inbox_list");
  assert.deepEqual(
    inboxes.map((x: { inbox_id: string }) => x.inbox_id).sort(),
    ids,
  );
  const inbox_id = ids[0], address = addresses[1];
  const read = (action: string, args: object = {}) =>
    call("email_read", { inbox_id: ids[1], action, ...args });
  assert((await call("folder_list", { inbox_id })).folders.length >= 3);
  const id = crypto.randomUUID().slice(0, 8);
  await call("signature_get", { inbox_id });
  await call("signature_set", { inbox_id, signature_enabled: false });
  const memory = await call("inbox_memory", { inbox_id });
  assert(!memory.review_id);
  for (const action of ["discard", "finish"]) {
    const opened = await call("inbox_review_start", { inbox_id });
    assert(opened.review_id);
    await call("inbox_review_" + action, { inbox_id, id: opened.review_id });
  }
  const savedShortcut = await call("inbox_shortcut_save", {
    inbox_id,
    name: id,
    kind: "workflow",
    query: "Review synthetic " + id,
  });
  const shortcut = savedShortcut.shortcuts.find((s: { name: string }) =>
    s.name === id
  );
  assert(shortcut?.id);
  await call("inbox_shortcut_use", { inbox_id, id: shortcut.id });
  await call("inbox_shortcut_remove", { inbox_id, id: shortcut.id });
  report("PASS signature, review windows and shortcuts");
  const inline = {
    filename: "fixture.txt",
    mime_type: "text/plain",
    data: btoa("Attachment " + id + "\n"),
  };
  const content = {
    attachments: [inline],
    inbox_id,
    to: [address],
    subject: "Draft " + id,
    body: "Synthetic message " + id,
  };
  const draft = await call("draft", { action: "create", ...content });
  const drafts = await call("draft_list", { inbox_id });
  assert(
    drafts.drafts.some((d: { draft_id: string }) =>
      d.draft_id === draft.draft_id
    ),
  );
  async function verifyDraft(draft_id: string, body: string) {
    const { draft } = await call("draft_read", { inbox_id, draft_id });
    assert.equal(draft.body.text.trim(), body);
    assert.deepEqual(draft.attachments, [{
      filename: inline.filename,
      mime_type: inline.mime_type,
      size_bytes: atob(inline.data).length,
    }]);
  }
  await verifyDraft(draft.draft_id, content.body);
  const edited = await call("draft", {
    action: "update",
    inbox_id,
    draft_id: draft.draft_id,
    body: "Edited " + id,
  });
  await verifyDraft(edited.draft_id, "Edited " + id);
  report(
    "Draft create, list, read and update with retained attachment passed",
  );
  async function receipts(subject: string) {
    return (await read("search", { subject })).messages.filter((
      m: { subject: string; id: string },
    ) => m.subject === subject && m.id.startsWith("INBOX:"));
  }
  async function delivered(subject: string, earliest = 0) {
    for (let n = 0; n < 28; n++) {
      await new Promise((r) => setTimeout(r, 1200));
      const hits = await receipts(subject);
      if (hits.length) {
        assert(Date.now() >= earliest, "Scheduled mail delivered early");
        assert.equal(hits.length, 1);
        const receipt = await read("read", { message_id: hits[0].id });
        assert.equal(receipt.body_text.trim(), content.body);
        assert.equal(receipt.attachments.length, 1);
        assert.equal(receipt.attachments[0].filename, inline.filename);
        const attachment = await read("attachment", {
          message_id: hits[0].id,
          attachment_index: 0,
        });
        assert.equal(attachment.data, inline.data);
        return;
      }
    }
    throw Error("Synthetic message did not reach INBOX");
  }
  await call("email_compose", {
    action: "send",
    ...content,
    subject: "Now " + id,
  });
  await delivered("Now " + id);
  report("Immediate SMTP delivery passed");
  const pending = async () =>
    (await call("schedule_list", { inbox_id })).scheduled_sends;
  const when = new Date(Date.now() + 8000).toISOString();
  async function enqueue(subject: string) {
    const item = await call("schedule", {
      action: "create",
      ...content,
      subject,
      send_at: when,
    });
    assert.equal(item.status, "pending");
    const summary = (await pending()).find((s: { id: string }) =>
      s.id === item.id
    );
    assert.equal(summary.subject, subject);
    assert(!("attachments" in summary) && !("body" in summary));
    return item.id;
  }
  const cancelled = await enqueue("Cancel " + id);
  assert.equal(
    (await call("schedule", { action: "cancel", inbox_id, id: cancelled }))
      .cancelled,
    true,
  );
  const queued = await enqueue("Later " + id);
  const saved = await db.from("scheduled_sends").select(
    "payload_encrypted,payload",
  ).eq("id", queued).single();
  assert(saved.data?.payload_encrypted && saved.data.payload.v === 1);
  await delivered("Later " + id, Date.parse(when));
  await new Promise((r) => setTimeout(r, 11000));
  assert.equal((await receipts("Cancel " + id)).length, 0);
  assert.equal((await receipts("Later " + id)).length, 1);
  assert(
    !(await pending()).some((x: { id: string }) =>
      [queued, cancelled].includes(x.id)
    ),
  );
  report("PASS encrypted schedule, SMTP delivery, cancellation and replay");
  const subject = "Rule " + id;
  await call("email_compose", { action: "send", ...content, subject });
  const rule = {
    inbox_id: ids[1],
    name: subject,
    filter: { subject },
    rule_action: { type: "mark_read" },
    interval_minutes: 60,
    include_past_mail: true,
  };
  const created = await call("automation", { action: "create", ...rule });
  const automation_id = created.automation.id;
  assert(automation_id);
  try {
    await call("automation_read", { action: "get", automation_id });
    await call("automation_read", { action: "list", inbox_id: ids[1] });
    await call("automation_read", {
      action: "preview",
      inbox_id: ids[1],
      filter: { subject },
    });
    await call("automation", {
      action: "update",
      automation_id,
      name: subject + " read",
    });
    await call("automation", { action: "enable", automation_id });
    mark("automation tick");
    for (let n = 0; n < 24; n++) {
      const { data } = await db.from("triage_runs").select("status,succeeded")
        .eq("workspace_id", workspace).eq("rule_id", automation_id)
        .maybeSingle();
      if (data && data.status !== "running") {
        mark("automation outcome " + data.status);
        assert(data.status === "completed" && data.succeeded === 1);
        break;
      }
      await new Promise((r) => setTimeout(r, 1300));
    }
    const history = await call("automation_read", {
      action: "runs",
      automation_id,
    });
    assert.equal(history.count, 1);
    mark("IMAP SEEN");
    const c = await ImapClient.connect({
      host,
      port: 993,
      email: addresses[1],
      password: Deno.env.get("FIXTURE_PASSWORD")!,
    });
    try {
      await c.selectMailbox("INBOX");
      assert.equal(
        (await c.uidSearch('SEEN SUBJECT "' + subject + '"')).length,
        1,
      );
    } finally {
      await c.logout();
    }
    await call("automation", { action: "disable", automation_id });
    report("PASS scheduled automation, run history and IMAP Seen");
  } finally {
    await call("automation", { action: "delete", automation_id });
  }
  const target = { inbox_id: ids[1] };
  await call("contact_search", {
    ...target,
    source: "mail",
    query: addresses[0],
  });
  // GreenMail 2.1.5 can close IMAP without a tagged reply on DELETE
  // after a mailbox has held a message. Keep an empty reusable move target
  // and test deletion separately on a new, never populated folder.
  const transient = "Empty" + id;
  await call("folder", { ...target, action: "create", name: transient });
  await call("folder", { ...target, action: "delete", folder_id: transient });
  const folder = "SyntheticChecks";
  const folders = (await call("folder_list", target)).folders;
  assert(!folders.some((f: { name: string }) => f.name === transient));
  if (!folders.some((f: { name: string }) => f.name === folder)) {
    await call("folder", { ...target, action: "create", name: folder });
  }
  const [hit] = await receipts(subject);
  await call("email_organize", {
    ...target,
    action: "flag",
    flag_action: "flag",
    message_ids: [hit.id],
  });
  const moved = await call("email_search_and_move", {
    ...target,
    subject,
    include_folders: ["INBOX"],
    destination_folder_id: folder,
    limit: 1,
  });
  assert.equal(moved.succeeded, 1);
  const [archived] =
    (await read("search", { subject, include_folders: [folder] })).messages;
  assert(archived.id.startsWith(folder + ":"));
  await call("email_organize", {
    ...target,
    action: "move",
    message_id: archived.id,
    destination_folder_id: "INBOX",
  });
  assert.equal((await receipts(subject)).length, 1);

  report("PASS tools " + [...called].sort().join(","));
  report(
    "Untested " +
      advertised.filter((s: string) => !called.has(s)).sort().join(","),
  );
}
