import assert from "node:assert/strict";
import { gateway, ids, scope, workspace } from "./scope.ts";

Deno.test("all fixture job reads, sweeps and claims use the dedicated workspace and inboxes", () => {
  for (const method of ["GET", "PATCH", "HEAD", "DELETE"]) {
    for (const table of ["inboxes", "triage_rules", "scheduled_sends"]) {
      const req = new URL(
        gateway + "/rest/v1/" + table +
          "?workspace_id=eq.other&or=(status.eq.pending)",
      );
      const query = scope(req, method).searchParams;
      assert.deepEqual(query.getAll("workspace_id"), [
        "eq.other",
        "eq." + workspace,
      ]);
      assert.equal(
        query.get(table === "inboxes" ? "id" : "inbox_id"),
        "in.(" + ids.join(",") + ")",
      );
      assert.equal(query.get("or"), "(status.eq.pending)");
    }
  }
});
Deno.test("only the staging PostgREST route is available", () => {
  for (
    const path of [
      "https://staging.mcpemails.com/rest/v1/",
      "http://backend:8080/functions/v1",
      "http://other/rest/v1/",
      "http://backend:8080/rest/v1/../../auth/v1",
    ]
  ) {
    assert.throws(() => scope(new URL(path), "POST"));
  }
});
