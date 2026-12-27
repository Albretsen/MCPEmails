// Store only closed categories and booleans. No queries, addresses, provider
// responses, connection IDs or labels. A match is measured before pagination.
export type BookFailure =
  | "access_check"
  | "query"
  | "credentials"
  | "provider"
  | "timeout"
  | "dav_auth"
  | "dav_limit"
  | "dav_discovery"
  | "dav_report"
  | "dav_size";

export class BookReadError extends Error {
  readonly category: BookFailure;
  constructor(category: BookFailure) {
    super("Address book read failed.");
    this.category = category;
  }
}

export function classifyReadError(error: unknown): BookFailure {
  if (error instanceof BookReadError) return error.category;
  return error instanceof Error && error.name === "TimeoutError"
    ? "timeout"
    : "provider";
}

type Directory = {
  contacts: readonly unknown[];
  unavailable: boolean;
  partial: boolean;
  failure?: BookFailure;
};

export function contactSearchAudit(
  requested: unknown,
  sources: { mail: boolean; directory: boolean },
  results: PromiseSettledResult<
    { hits: readonly unknown[]; capped: boolean }
  >[],
  truncated: boolean,
  directory: Directory | null,
) {
  const successful = results.flatMap((r) =>
    r.status === "fulfilled" ? [r.value] : []
  );
  return {
    phase: "contact_search",
    requested: requested === "mail"
      ? "mail"
      : requested === "address_book"
      ? "address_book"
      : "all",
    mail: !sources.mail
      ? "skipped"
      : !results.length
      ? "none"
      : !successful.length
      ? "failed"
      : truncated || successful.length < results.length ||
          successful.some((r) => r.capped)
      ? "partial"
      : "ok",
    address_book: !sources.directory
      ? "skipped"
      : !directory
      ? "none"
      : directory.unavailable
      ? "failed"
      : directory.partial
      ? "partial"
      : "ok",
    mail_match: successful.some((r) => r.hits.length > 0),
    book_match: !!directory?.contacts.length,
    ...(directory?.failure ? { book_failure: directory.failure } : {}),
  } as const;
}

export function bookFailureMessage(
  failure: BookFailure | undefined,
  app: string,
) {
  const link = app + "/dashboard/contacts";
  switch (failure) {
    case "query":
      return "Use 2–100 characters to search saved contacts.";
    case "credentials":
    case "dav_auth":
      return "Address book authorization failed. Check the account and update its permissions in Contacts. Never share credentials in chat: " +
        link;
    case "dav_size":
      return "The address book exceeded the read limit. Search in the provider’s contacts app instead.";
    case "dav_limit":
      return "The contacts provider is rate limiting requests. Wait before searching again.";
    case "timeout":
    case "provider":
    case "dav_report":
    case "dav_discovery":
      return "The connected address book could not be read. Treat this search as incomplete. Try again later or check the account in Contacts: " +
        link;
    case "access_check":
      return "Could not verify address book access. Try again later.";
    default:
      return "No authorized address book is available for this selection. Connect an address book to the same MCP key or check the selected connection before retrying: " +
        link;
  }
}
