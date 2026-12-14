// Shared by the web callback, health checks, scheduled rotation and both mail
// functions. Bind the mailbox *inside* each AES-GCM ciphertext. A Graph bearer
// can be identical for several inboxes and must never be a routing key.
export const SHARED_SCOPES = [
  "Mail.ReadWrite.Shared",
  "Mail.Send.Shared",
  "offline_access",
  "openid",
  "profile",
  "email",
];

export function mailboxAddress(input: string): string {
  const address = input.trim().toLowerCase();
  if (
    address.length > 254 || address.includes("..") ||
    !/^[a-z0-9_+-][a-z0-9._+-]{0,63}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
      .test(address)
  ) {
    throw new Error("Invalid Microsoft mailbox address");
  }
  return address;
}

export function sharedGrant(scope: string | null): boolean {
  const grants = new Set(
    scope?.toLowerCase().split(/\s+/).map((s) =>
      s.replace(/^https:\/\/graph\.microsoft\.com\//, "")
    ),
  );
  return grants.has("mail.readwrite.shared") && grants.has("mail.send.shared");
}

export type Delegation = { target: string; principal: string };
const PREFIX = "m365-shared:";

export function bindMailbox(token: string, delegation?: Delegation): string {
  if (!token || token.startsWith(PREFIX)) {
    throw new Error("Invalid Outlook credential");
  }
  return delegation ? PREFIX + JSON.stringify({ ...delegation, token }) : token;
}

export function outlookCredential(
  value: string,
  expectedAddress?: string,
): { token: string; delegation?: Delegation } {
  if (!value.startsWith(PREFIX)) return { token: value };
  const data = JSON.parse(value.slice(PREFIX.length));
  const target = mailboxAddress(data.target);
  if (
    !data.principal || typeof data.principal !== "string" || !data.token ||
    typeof data.token !== "string" ||
    (expectedAddress !== undefined && expectedAddress.toLowerCase() !== target)
  ) {
    throw new Error("Invalid Outlook mailbox binding");
  }
  return {
    token: data.token,
    delegation: { target, principal: data.principal },
  };
}

export function mailboxRoot(target: string): string {
  return "/users/" + encodeURIComponent(mailboxAddress(target));
}

// Only internally constructed relative /me paths may be retargeted. Absolute
// continuations must already address this mailbox and the Graph v1 endpoint.
export function mailboxPath(path: string, target?: string): string {
  const root = target ? mailboxRoot(target) : "/me";
  const absolute = /^https:\/\//i.test(path);
  if (!absolute && !path.startsWith("/me/")) throw new Error("Invalid Outlook mailbox path");
  const url = new URL(
    absolute ? path : "https://graph.microsoft.com/v1.0" + path,
  );
  const prefix = "/v1.0" + (absolute ? root : "/me");
  const rawPath = path.split("?")[0];
  if (
    url.origin !== "https://graph.microsoft.com" || url.username ||
    url.password || url.hash ||
    /\\|(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(rawPath) ||
    !decodeURIComponent(url.pathname).toLowerCase().startsWith(
      decodeURIComponent(prefix).toLowerCase() + "/",
    )
  ) {
    throw new Error("Invalid Outlook mailbox path");
  }
  return absolute ? path : root + path.slice(3);
}
