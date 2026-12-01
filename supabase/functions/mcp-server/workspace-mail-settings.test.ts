import { assert, assertEquals, assertStrictEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  combinedInstructionsNote,
  companySignatureTool,
  hasOwnSignature,
  looksLikeHtml,
  normalizeSignatureField,
  renderCompanySignature,
  renderSignatureHtml,
  renderSignatureText,
  withCompanySignatureApplied,
  withWorkspaceInstructions,
  workspaceInstructionsApply,
  workspaceInstructionsByInbox,
} from "./workspace-mail-settings.ts";
import { applySignature } from "./signature-compose.ts";

const INBOX_LABEL = "Inbox instructions from the owner:";

Deno.test("workspace instructions apply to company mailboxes and opted-in private ones only", () => {
  assert(workspaceInstructionsApply({ visibility: "company" }));
  assert(!workspaceInstructionsApply({ visibility: "private" }));
  assert(!workspaceInstructionsApply({ visibility: "private", workspace_instructions_opt_in: false }));
  assert(workspaceInstructionsApply({ visibility: "private", workspace_instructions_opt_in: true }));
});

Deno.test("workspaceInstructionsByInbox maps only the mailboxes they reach", () => {
  const map = workspaceInstructionsByInbox("  Never promise delivery dates.  ", [
    { id: "a", visibility: "company" },
    { id: "b", visibility: "private" },
    { id: "c", visibility: "private", workspace_instructions_opt_in: true },
  ]);
  assertEquals([...map.entries()], [["a", "Never promise delivery dates."], ["c", "Never promise delivery dates."]]);
  assertEquals(workspaceInstructionsByInbox(null, [{ id: "a", visibility: "company" }]).size, 0);
  assertEquals(workspaceInstructionsByInbox("   ", [{ id: "a", visibility: "company" }]).size, 0);
});

Deno.test("the note puts workspace instructions first and per-inbox ones after", () => {
  assertEquals(
    combinedInstructionsNote("Sign as Acme.", "Support inbox.", INBOX_LABEL),
    "Workspace instructions from the owner or admins:\nSign as Acme.\n\n" + INBOX_LABEL + "\nSupport inbox.",
  );
  assertEquals(combinedInstructionsNote(null, "Support inbox.", INBOX_LABEL), INBOX_LABEL + "\nSupport inbox.");
  assertEquals(combinedInstructionsNote("Sign as Acme.", null, INBOX_LABEL), "Workspace instructions from the owner or admins:\nSign as Acme.");
  assertEquals(combinedInstructionsNote(null, null, INBOX_LABEL), null);
});

Deno.test("withWorkspaceInstructions leaves the listing untouched without instructions", () => {
  const list = [{ inbox_id: "a" }, { inbox_id: "b" }];
  assertStrictEquals(withWorkspaceInstructions(list, null), list);
  assertStrictEquals(withWorkspaceInstructions(list, new Map()), list);
  const out = withWorkspaceInstructions(list, new Map([["b", "x"]]));
  assertEquals(out, [{ inbox_id: "a" }, { inbox_id: "b", workspace_instructions: "x" }]);
});

Deno.test("text template: placeholders filled, empty-only lines dropped", () => {
  const tpl = "Best regards,\n{name}\n{title}\nPhone: {phone}\n{email}";
  assertEquals(
    renderSignatureText(tpl, { name: "Kari Nordmann", title: "Support lead", phone: "+47 400", email: "info@acme.test" }),
    "Best regards,\nKari Nordmann\nSupport lead\nPhone: +47 400\ninfo@acme.test",
  );
  // No title: its line goes. "Phone: " keeps its literal text.
  assertEquals(
    renderSignatureText(tpl, { name: "Ola", email: "info@acme.test" }),
    "Best regards,\nOla\nPhone: \ninfo@acme.test",
  );
  assertEquals(renderSignatureText("{NAME}", { name: "Ola" }), "Ola");
});

Deno.test("HTML template: values are escaped, empty-only blocks dropped", () => {
  const tpl = "<p>Best regards</p><p><strong>{name}</strong></p><p>{title}</p>";
  assertEquals(
    renderSignatureHtml(tpl, { name: "<script>x</script>", title: "" }),
    "<p>Best regards</p><p><strong>&lt;script&gt;x&lt;/script&gt;</strong></p>",
  );
});

Deno.test("company signature replaces nothing on a private mailbox or one with its own signature", () => {
  const template = { signature_text: "{name}\nAcme" };
  const person = { name: "Kari" };
  const bare = { signature_html: null, signature_text: null, signature_enabled: true, signature_source: null };
  assertStrictEquals(withCompanySignatureApplied(bare, { visibility: "private" }, template, person), bare);
  const own = { ...bare, signature_text: "Mine" };
  assertStrictEquals(withCompanySignatureApplied(own, { visibility: "company" }, template, person), own);
  const off = { ...bare, signature_enabled: false };
  assertStrictEquals(withCompanySignatureApplied(off, { visibility: "company" }, template, person), off);
  const applied = withCompanySignatureApplied(bare, { visibility: "company" }, template, person);
  assertEquals(applied.signature_text, "Kari\nAcme");
  assertEquals(applied.signature_source, "company");
});

Deno.test("two members on one company mailbox sign with their own names", () => {
  const inbox = { signature_html: "<p></p>", signature_text: null, signature_enabled: true };
  const template = { signature_html: "<p>Best regards,</p><p>{name}</p><p>{title}</p><p>The Acme team</p>" };
  const a = withCompanySignatureApplied(inbox, { visibility: "company" }, template, { name: "Kari", title: "Support" });
  const b = withCompanySignatureApplied(inbox, { visibility: "company" }, template, { name: "Ola" });
  const sentA = applySignature({ textBody: "Hello" } as { textBody: string; htmlBody?: string }, a);
  const sentB = applySignature({ textBody: "Hello" } as { textBody: string; htmlBody?: string }, b);
  assert(sentA.textBody.includes("Kari") && sentA.textBody.includes("Support"));
  assert(sentB.textBody.includes("Ola") && !sentB.textBody.includes("Kari"));
  assert(sentA.htmlBody!.includes("mcpemails-signature"));
  assert(sentB.htmlBody!.includes("The Acme team"));
});

Deno.test("renderCompanySignature is null for an empty template", () => {
  assertEquals(renderCompanySignature(null, {}), null);
  assertEquals(renderCompanySignature({ signature_html: "  ", signature_text: "" }, {}), null);
});

Deno.test("hasOwnSignature ignores the editor's empty paragraph", () => {
  assert(!hasOwnSignature({ signature_html: "<p></p>", signature_text: null }));
  assert(!hasOwnSignature({ signature_html: null, signature_text: "  " }));
  assert(hasOwnSignature({ signature_html: "<p>Kari</p>", signature_text: null }));
  assert(hasOwnSignature({ signature_html: '<img src="https://x/logo.png">', signature_text: null }));
});

Deno.test("only signing tools and signature_get look up the company signature", () => {
  assert(companySignatureTool("email_send"));
  assert(companySignatureTool("draft_reply"));
  assert(companySignatureTool("signature_get"));
  assert(!companySignatureTool("email_read"));
  assert(!companySignatureTool(undefined));
});

Deno.test("normalizeSignatureField trims, clears and refuses too long", () => {
  assertEquals(normalizeSignatureField("  CEO ", 100), { ok: true, value: "CEO" });
  assertEquals(normalizeSignatureField("", 100), { ok: true, value: null });
  assertEquals(normalizeSignatureField(null, 100), { ok: true, value: null });
  assertEquals(normalizeSignatureField("x".repeat(41), 40), { ok: false, error: "too_long" });
  assertEquals(normalizeSignatureField(5, 40), { ok: false, error: "invalid" });
});

Deno.test("looksLikeHtml", () => {
  assert(looksLikeHtml("<p>Hi</p>"));
  assert(!looksLikeHtml("Best regards,\n{name}"));
  assert(!looksLikeHtml("a < b > c"));
});

Deno.test("hasOwnSignature: tags never count as content, nested or left open", () => {
  assert(!hasOwnSignature({ signature_html: "<p><br></p><div>&nbsp;</div>", signature_text: null }));
  assert(!hasOwnSignature({ signature_html: "<p></p><span", signature_text: null }));
  assert(hasOwnSignature({ signature_html: '<p><img src="https://x.test/l.png"></p>', signature_text: null }));
  assert(hasOwnSignature({ signature_html: "<p>Kari</p>", signature_text: null }));
});

Deno.test("renderSignatureHtml drops a block whose only content is empty placeholders, with nested tags", () => {
  const out = renderSignatureHtml("<p>{name}</p><p><b>{phone}</b></p>", { name: "Kari" });
  assertEquals(out, "<p>Kari</p>");
});
