import { CalendarError, requireValid } from "../calendar/request.ts";
import { neutralizeText } from "../text-safety.ts";
import type { Person } from "./person.ts";

export type Transport = (url: string, init: RequestInit) => Promise<Response>;
export type Change = {
  action: "create" | "update" | "delete";
  currentEmail?: string;
  after?: Person;
};
export type Prepared = {
  before?: Person;
  target: { id: string; version: string };
  // Never persist credentials or full provider records in a proposal.
  apply: () => Promise<void>;
};

export function validEmail(value: unknown): asserts value is string {
  requireValid(
    typeof value === "string" && value.length <= 254 &&
      /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
        .test(value) &&
      value.indexOf("@") <= 64,
    "Supply one valid email address.",
  );
}

export function validPerson(person: Person, existing = false) {
  validEmail(person.email);
  const name = person.name;
  requireValid(
    typeof name === "string" && (existing || name.length > 0) &&
      name.length <= 200 && name.trim() === name &&
      !/[\r\n\t\u2028\u2029\p{Cs}]/u.test(name) &&
      neutralizeText(name) === name,
    "Use a single-line name of up to 200 visible characters.",
  );
}

export function checkChange(change: Change) {
  requireValid(
    ["create", "update", "delete"].includes(change.action) &&
      (change.action === "create") === (change.currentEmail === undefined) &&
      (change.action === "delete") === (change.after === undefined),
    "Invalid contact change.",
  );
  if (change.currentEmail !== undefined) validEmail(change.currentEmail);
  if (change.after !== undefined) validPerson(change.after);
}

// Never pick a first hit. Search all personal records in the write target,
// including addresses that would conflict with the proposed replacement.
export function uniqueRecord<T>(
  rows: T[],
  change: Change,
  addresses: (record: T) => string[],
) {
  const current = change.currentEmail?.toLowerCase();
  const next = change.after?.email.toLowerCase();
  let found: T | undefined;
  for (const row of rows) {
    const emails = addresses(row).map((e) => e.trim().toLowerCase());
    if (current && emails.includes(current)) {
      requireValid(
        !found && emails.length === 1,
        "Multiple matches or email addresses. Edit this contact in the provider app.",
      );
      found = row;
    } else {
      requireValid(!next || !emails.includes(next), "Email already saved.");
    }
  }
  requireValid(!current || found, "No matching personal contact.");
  return found;
}

// Do not retry on network failure. The mutation may have been accepted.
export async function submit(send: () => Promise<Response>) {
  let response: Response;
  try {
    response = await send();
  } catch {
    throw new CalendarError(
      "Outcome unknown. Check the contact before retrying.",
      "unknown_outcome",
    );
  }
  await response.body?.cancel().catch(() => {});
  requireValid(
    [200, 201, 204].includes(response.status),
    response.status === 412 || response.status === 409
      ? "Contact changed. Request fresh approval."
      : "Provider did not confirm the change. Check the contact before retrying.",
    response.status === 412 || response.status === 409
      ? "conflict"
      : response.status === 401 || response.status === 403
      ? "access"
      : response.status >= 500 || response.ok
      ? "unknown_outcome"
      : "provider",
  );
}
