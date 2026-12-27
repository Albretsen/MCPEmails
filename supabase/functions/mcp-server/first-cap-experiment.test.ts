import { assertEquals } from "jsr:@std/assert@1";
import type { ExperimentRow } from "./checkout-link.ts";
import { firstCapArm, type FirstCapIo } from "./first-cap-experiment.ts";

const KEY = "first_cap_experience";
const CONTROL = "55555555-5555-4555-8555-555555555555";
const RESUME = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
const SUBJECT = "aaaaaaaaaaaa4aaa8aaaaaaaaaaaaaaa";
const running: ExperimentRow = {
  key: KEY,
  status: "running",
  variants: [{ id: "control", weight: 50 }, { id: "resume", weight: 50 }],
  winner_variant_id: null,
};

function fake(row: ExperimentRow | null = running, prior: string | null = null, first = true) {
  const calls: string[][] = [];
  const io: FirstCapIo = {
    experiment(key) {
      calls.push(["experiment", key]);
      return Promise.resolve(row);
    },
    isFirstRefusal(workspaceId) {
      calls.push(["first", workspaceId]);
      return Promise.resolve(first);
    },
    prior(key, subject) {
      calls.push(["prior", key, subject]);
      return Promise.resolve(prior);
    },
    assign(key, subject, arm) {
      calls.push(["assign", key, subject, arm]);
      return Promise.resolve(prior ?? arm);
    },
  };
  return { io, calls };
}

Deno.test("first cap: hash and store a normalized workspace subject for either arm", async () => {
  const { io, calls } = fake();
  assertEquals(await firstCapArm(RESUME, true, io), "resume");
  assertEquals(calls, [["experiment", KEY], ["first", RESUME], ["assign", KEY, SUBJECT, "resume"]]);
  assertEquals(await firstCapArm(CONTROL, true, io), "control");
  assertEquals(calls.at(-1), ["assign", KEY, CONTROL.replaceAll("-", ""), "control"]);
});

Deno.test("first cap: new weights apply to new assignments, stored arm wins a race", async () => {
  const parked = { ...running, variants: [{ id: "control", weight: 100 }, { id: "resume", weight: 0 }] };
  assertEquals(await firstCapArm(RESUME, true, fake(parked).io), "control");
  const { io, calls } = fake(parked, "resume");
  assertEquals(await firstCapArm(RESUME, true, io), "resume");
  assertEquals(calls.at(-1), ["assign", KEY, SUBJECT, "control"]);
});

Deno.test("first cap: retries and unconfirmed event writes can only replay an existing assignment", async () => {
  for (const prior of [null, "control", "resume", "unknown"]) {
    const { io, calls } = fake(running, prior);
    assertEquals(await firstCapArm(RESUME, false, io), prior === "unknown" ? null : prior);
    assertEquals(calls, [["experiment", KEY], ["prior", KEY, SUBJECT]]);
  }
});

Deno.test("first cap: a new month or ambiguous concurrent refusals cannot enroll a repeater", async () => {
  for (const prior of [null, "control", "resume"]) {
    const { io, calls } = fake(running, prior, false);
    assertEquals(await firstCapArm(RESUME, true, io), prior);
    assertEquals(calls, [["experiment", KEY], ["first", RESUME], ["prior", KEY, SUBJECT]]);
  }
});

Deno.test("first cap: inactive experiments suppress prior assignments, conclusion serves only the winner", async () => {
  for (const row of [null, { ...running, status: "draft" }, { ...running, key: "other" }]) {
    const { io, calls } = fake(row, "resume");
    assertEquals(await firstCapArm(RESUME, false, io), null);
    assertEquals(calls, [["experiment", KEY]]);
  }
  for (const winner of ["resume", "control", "unknown", null]) {
    const { io, calls } = fake({ ...running, status: "concluded", winner_variant_id: winner });
    assertEquals(await firstCapArm(RESUME, true, io), winner === "unknown" ? null : winner);
    assertEquals(calls, [["experiment", KEY]]);
  }
});

Deno.test("first cap: no exposure on bad subjects, malformed variants or unconfirmed assignments", async () => {
  const { io, calls } = fake();
  assertEquals(await firstCapArm("invalid", true, io), null);
  assertEquals(calls, []);
  assertEquals(await firstCapArm(RESUME, true, fake({ ...running, variants: null }).io), null);
  for (const answer of ["", "other"]) {
    assertEquals(await firstCapArm(RESUME, true, fake(running, answer).io), null);
  }
});

Deno.test("first cap: DB failures leave the normal refusal intact", async () => {
  const fail = () => Promise.reject(new Error("database unavailable"));
  for (const method of ["experiment", "isFirstRefusal", "assign", "prior"]) {
    const { io } = fake();
    assertEquals(await firstCapArm(RESUME, method !== "prior", { ...io, [method]: fail }), null);
  }
});
