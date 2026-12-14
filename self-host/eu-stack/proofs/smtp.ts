// Authentication probe only. The normal shared send path continues to
// MAIL FROM, so do not call it. No envelope or message is ever submitted.
import { connectGuardedTcp } from "../../../supabase/functions/mcp-server/host-guard.ts";
import { restrictDiagnostics } from "../../../supabase/functions/mcp-server/core-diagnostics.ts";
const report = console.log.bind(console);
restrictDiagnostics(console);
let step = "credential";
try {
  const password = await new Response(Deno.stdin.readable).text();
  if (
    !password || password.length > 512 || /[\r\n]/.test(password) ||
    password.includes("\0")
  ) throw Error();
  const host = "smtp.migadu.com";
  step = "TLS";
  const socket = await connectGuardedTcp({ host, port: 465, protocol: "smtp" });
  const tls = await Deno.startTls(socket, { hostname: host });
  try {
    const writer = tls.writable.getWriter();
    const reader = tls.readable.pipeThrough(new TextDecoderStream())
      .getReader();
    let pending = "";
    const reply = async (status: number) => {
      let size = 0;
      const lines = [];
      while (true) {
        while (!pending.includes("\r\n")) {
          const { done, value } = await reader.read();
          if (done || (size += value.length) > 16384) throw Error();
          pending += value;
        }
        const line = pending.slice(0, pending.indexOf("\r\n"));
        pending = pending.slice(line.length + 2);
        if (!line.startsWith(String(status))) throw Error();
        lines.push(line.slice(4));
        if (line[3] === " " || line.length === 3) return lines;
        if (line[3] !== "-") throw Error();
      }
    };
    const send = (command: string) =>
      writer.write(new TextEncoder().encode(command + "\r\n"));
    await reply(220);
    step = "EHLO";
    await send("EHLO probe.fixture.invalid");
    if (!(await reply(250)).some((l) => /^AUTH\s.*\bPLAIN\b/i.test(l))) {
      throw Error();
    }
    step = "AUTH";
    await send("AUTH PLAIN " + btoa("\0staging-b@mcpemails.com\0" + password));
    await reply(235);
    step = "QUIT";
    await send("QUIT");
    await reply(221);
  } finally {
    tls.close();
  }
  report("PASS Migadu SMTP TLS, authentication and quit without delivery");
} catch {
  report("FAIL SMTP " + step);
  Deno.exit(1);
}
