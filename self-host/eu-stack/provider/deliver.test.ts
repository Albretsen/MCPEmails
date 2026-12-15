import assert from "node:assert/strict";
import { FakeImapServer } from "../../../supabase/functions/mcp-server/imap-fake-server.ts";
import { firstPartyContext } from "../../../supabase/functions/mcp-server/first-party.ts";
import { assertReceipt, fixture, mime, verifyDelivery } from "./deliver.ts";

Deno.test("only the exact synthetic self-delivery is accepted", () => {
  const message = fixture();
  const raw = mime(message);
  assert.deepEqual(message.to, ["staging-b@mcpemails.com"]);
  assertReceipt(raw, message);
  assert.throws(() => assertReceipt(raw, fixture()));
  assert.throws(() =>
    assertReceipt(raw.replace("To: staging-b@", "To: staging-a@"), message)
  );
  assert.throws(() =>
    assertReceipt("Cc: other@example.com\r\n" + raw, message)
  );
  assert.throws(() =>
    assertReceipt(
      raw.replace(message.attachments[0].data, btoa("bad")),
      message,
    )
  );
});

Deno.test("read-only receipt uses exact IMAP search, fetches once and rejects duplicates", async () => {
  const message = fixture();
  const messages = [{ uid: 1, raw: mime(message), flags: [] }];
  const commands: string[] = [];
  const check = () =>
    firstPartyContext.run({
      imapConnect: <C>(cfg: { email: string; host: string; port: number }) => {
        assert.equal(cfg.email, "staging-b@mcpemails.com");
        assert.equal(cfg.host, "imap.migadu.com");
        assert.equal(cfg.port, 993);
        const server = new FakeImapServer({
          mailboxes: [{ name: "INBOX", messages }],
          onCommand: (c) => commands.push(c),
        });
        return Promise.resolve(server.client() as C);
      },
    }, () => verifyDelivery("fixture", message));
  await check();
  assert(commands.some((c) => c.startsWith("EXAMINE ")));
  assert(
    commands.some((c) => c === 'UID SEARCH SUBJECT "' + message.subject + '"'),
  );
  assert(commands.some((c) => c.includes("BODY.PEEK")));
  messages.push({ ...messages[0], uid: 2 });
  await assert.rejects(check, /duplicate/);
  assert.equal(commands.filter((c) => c.includes("FETCH")).length, 1);
  assert(
    !commands.some((c) =>
      /^(?:UID )?(?:SELECT|STORE|APPEND|DELETE|MOVE|COPY|EXPUNGE)\b/.test(c)
    ),
  );
});
