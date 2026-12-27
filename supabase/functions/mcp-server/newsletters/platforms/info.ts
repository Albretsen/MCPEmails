/**
 * What each platform is called and can do. Plain data, safe to import in a
 * browser component: no platform code comes along.
 */
import type { PlatformId } from "../contract.ts";

/** Words the platform replaces while sending. Written into `href` or text exactly like this. */
export interface PlatformTags {
  unsubscribe: string;
  /** Opens the newsletter as a web page. Null: the platform has none we can rely on. */
  view: string | null;
  /** Replaced by the postal address on the platform account. Null: we write the address out. */
  address: string | null;
}

export interface PlatformInfo {
  id: PlatformId;
  name: string;
  /** `signin`: on the platform's own page. The others: the customer pastes what they made there. */
  connect: "signin" | "key" | "token" | "key_and_secret";
  /** The page where that is made. */
  keyUrl: string | null;
  /** Can send a test by API. */
  tests: boolean;
  /** Can send at a set time by API. */
  schedules: boolean;
  /** `file`: takes a picture file. `address`: takes a public address of it. `none`: only pictures that are already public. */
  pictures: "file" | "address" | "none";
  removals: boolean;
  tags: PlatformTags;
}

export const PLATFORM_INFO: Record<PlatformId, PlatformInfo> = {
  mailchimp: {
    id: "mailchimp", name: "Mailchimp", connect: "signin", keyUrl: null,
    tests: true, schedules: true, pictures: "file", removals: true,
    tags: { unsubscribe: "*|UNSUB|*", view: "*|ARCHIVE|*", address: null },
  },
  brevo: {
    id: "brevo", name: "Brevo", connect: "key", keyUrl: "https://app.brevo.com/settings/keys/api",
    tests: true, schedules: true, pictures: "address", removals: true,
    tags: { unsubscribe: "{{ unsubscribe }}", view: "{{ mirror }}", address: null },
  },
  mailerlite: {
    id: "mailerlite", name: "MailerLite", connect: "token", keyUrl: "https://dashboard.mailerlite.com/integrations/api",
    tests: false, schedules: true, pictures: "none", removals: true,
    tags: { unsubscribe: "{$unsubscribe}", view: "{$url}", address: null },
  },
  mailjet: {
    id: "mailjet", name: "Mailjet", connect: "key_and_secret", keyUrl: "https://app.mailjet.com/account/apikeys",
    tests: true, schedules: true, pictures: "none", removals: true,
    tags: { unsubscribe: "[[UNSUB_LINK_EN]]", view: "[[PERMALINK]]", address: null },
  },
  practice: {
    id: "practice", name: "Practice platform", connect: "key", keyUrl: null,
    tests: true, schedules: true, pictures: "file", removals: true,
    tags: { unsubscribe: "{{unsubscribe}}", view: "{{view}}", address: null },
  },
};

/** Brevo reviews apps before customers can sign in through them. Until our client id is set, they paste a key. */
export function connectMethod(id: PlatformId, env: (name: string) => string | undefined): PlatformInfo["connect"] {
  if (id === "brevo" && env("NEWSLETTER_BREVO_CLIENT_ID")) return "signin";
  return PLATFORM_INFO[id].connect;
}

/** A platform that connects by sign-in can be offered only when our app there is set up. */
export function canConnect(id: PlatformId, env: (name: string) => string | undefined): boolean {
  if (id !== "mailchimp") return true;
  return !!env("NEWSLETTER_MAILCHIMP_CLIENT_ID") && !!env("NEWSLETTER_MAILCHIMP_CLIENT_SECRET");
}
