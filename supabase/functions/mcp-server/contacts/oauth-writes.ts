import { request, requireValid } from "../calendar/request.ts";
import {
  type Change,
  type Prepared,
  submit,
  type Transport,
  uniqueRecord,
} from "./write-model.ts";

const googleRoot = "https://people.googleapis.com/v1/people";
const graphRoot = "https://graph.microsoft.com/v1.0/me/contacts";
type RecordData = {
  id?: string;
  resourceName?: string;
  "@odata.etag"?: string;
  metadata?: { sources?: { type: string; id: string; etag: string }[] };
  names?: { displayName: string }[];
  displayName?: string;
  emailAddresses?: { address: string; value: string; type?: string }[];
};

// Resolve only saved personal records in the default book. Directory entries,
// Other Contacts and delegated folders are intentionally never write targets.
export async function prepareOAuth(
  provider: "google" | "graph",
  access: string,
  change: Change,
  transport: Transport = fetch,
): Promise<Prepared> {
  const google = provider === "google";
  const headers = { authorization: "Bearer " + access };
  const root = new URL(
    google
      ? googleRoot +
        "/me/connections?sources=READ_SOURCE_TYPE_CONTACT&personFields=metadata,names,emailAddresses&pageSize=200"
      : graphRoot + "?$select=id,displayName,emailAddresses,changeKey&$top=100",
  );
  let url = new URL(root);
  const records: RecordData[] = [];
  for (let page = 0;; page++) {
    requireValid(page < 5, "Too many contacts to safely check for duplicates.");
    requireValid(
      url.origin === root.origin && url.pathname === root.pathname &&
        !url.username && !url.password && !url.hash,
      "Invalid contacts page.",
    );
    const res = JSON.parse(
      (await request(url.href, { headers }, transport)).text,
    );
    const people = google ? res.connections ?? [] : res.value;
    requireValid(Array.isArray(people), "Invalid provider response.");
    records.push(...people);
    const next = google ? res.nextPageToken : res["@odata.nextLink"];
    if (!next) break;
    if (google) url.searchParams.set("pageToken", next);
    else url = new URL(next);
  }
  const record = uniqueRecord(
    records,
    change,
    (r) => (r.emailAddresses ?? []).map((e) => google ? e.value : e.address),
  );
  const address = record?.emailAddresses?.[0];
  const before = address
    ? {
      name: (google ? record?.names?.[0]?.displayName : record?.displayName) ??
        "",
      email: google ? address.value : address.address,
    }
    : undefined;
  const source = record?.metadata?.sources?.[0];
  const id = google ? record?.resourceName : record?.id;
  const version = google ? source?.etag : record?.["@odata.etag"];
  if (record) {
    requireValid(
      id && id.length <= 2048 && version && version.length <= 2048 &&
        (google
          ? /^people\/[a-zA-Z0-9_-]+$/.test(id) && source?.type === "CONTACT" &&
            !!source.id && record.metadata?.sources?.length === 1 &&
            (record.names?.length ?? 0) <= 1
          : /^[a-zA-Z0-9_=+/-]+$/.test(id) &&
            /^(?:W\/)?"[^"\r\n]+"$/.test(version)),
      "Cannot safely identify this contact. Use the provider app.",
    );
  }
  const { after, action } = change;
  let endpoint = google ? googleRoot + ":createContact" : graphRoot;
  if (record) {
    endpoint = google
      ? "https://people.googleapis.com/v1/" + id +
        (after ? ":updateContact" : ":deleteContact")
      : graphRoot + "/" + encodeURIComponent(id!);
  }
  if (google && action === "delete") {
    // deleteContact has no documented conditional parameter. Re-read the
    // individual contact too, since the paged connections view may lag edits.
    const live: RecordData = JSON.parse(
      (await request(
        "https://people.googleapis.com/v1/" + id +
          "?sources=READ_SOURCE_TYPE_CONTACT&personFields=metadata,names,emailAddresses",
        { headers },
        transport,
      )).text,
    );
    const current = live.metadata?.sources?.[0];
    requireValid(
      live.resourceName === id && live.metadata?.sources?.length === 1 &&
        current?.type === "CONTACT" && current.id === source?.id &&
        current.etag === version &&
        (live.names?.[0]?.displayName ?? "") === before?.name &&
        live.emailAddresses?.length === 1 &&
        live.emailAddresses[0].value === before?.email,
      "Contact changed. Request fresh approval.", "conflict",
    );
  }
  const fields: Record<string, unknown> = {};
  if (after && google) {
    if (before?.name !== after.name) {
      fields.names = [{ unstructuredName: after.name }];
    }
    if (before?.email !== after.email) {
      fields.emailAddresses = [{ value: after.email, type: address?.type }];
    }
    if (record) {
      endpoint += "?updatePersonFields=" + Object.keys(fields).join(",");
      fields.metadata = {
        sources: [{ type: "CONTACT", id: source!.id, etag: version }],
      };
    }
  } else if (after) {
    fields.displayName = after.name;
    fields.emailAddresses = [{ name: after.name, address: after.email }];
  }
  return {
    before,
    target: record
      ? { id: id!, version: version! }
      : { id: endpoint, version: "" },
    apply: () =>
      submit(() =>
        transport(endpoint, {
          method: action === "create" ? "POST" : after ? "PATCH" : "DELETE",
          redirect: "error",
          signal: AbortSignal.timeout(12000),
          headers: {
            ...headers,
            ...(after ? { "Content-Type": "application/json" } : {}),
            ...(!google && version ? { "If-Match": version } : {}),
          },
          body: after ? JSON.stringify(fields) : undefined,
        })
      ),
  };
}
