import assert from "node:assert/strict";
import type { fixture } from "./deliver.ts";
// Neither container accepts a caller-provided recipient or arbitrary text.
// Validate the exact generated content both before and after the handoff.
export function check(message: ReturnType<typeof fixture>) {
  const id =
    /^EU staging receipt ([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/
      .exec(message.subject)?.[1];
  assert(id);
  assert.deepEqual(message, {
    to: ["staging-b@mcpemails.com"],
    subject: "EU staging receipt " + id,
    body: "Synthetic delivery check " + id,
    attachments: [{
      filename: "synthetic.txt",
      mime_type: "text/plain",
      data: btoa("Receipt " + id + "\n"),
    }],
  });
}
