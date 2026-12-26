import { cimdDisplayHost, looksLikeUrlClientId } from '@/lib/oauth/cimd';
import { describeClientIdentity, vendorForName } from '@/lib/oauth/client-identity';
import { connectorBrand } from '@/lib/oauth/connector-brand';
import { neutralizeText } from '@/lib/textSafety';
import type { Database } from '@/types/database.types';
import type { MobileContext } from './auth';
import { clip } from './clip';

type Asker = Pick<Database['public']['Tables']['send_approvals']['Row'], 'api_key_id' | 'triage_rule_name'>;
/** What says who made each request, by the request's id. Collected while they are read. */
export type Askers = Map<string, Asker>;

type Key = {
  id: string; name: string | null;
  // The app behind an OAuth connection. All null for a key somebody made by hand.
  client_id: string | null; client_name: string | null; redirect_uris: string[] | null;
};
type KeyDB = {
  rpc(name: 'mobile_assistants', params: { p_workspace: string; p_keys: string[] }): PromiseLike<{ data: unknown }>;
};

/**
 * Who asks, by the request's id: the automation, or the assistant that is
 * connected. A request with no name for it is not in the answer. One query for
 * all of them, and no name is ever worth losing the requests over.
 */
export async function assistantNames(ctx: MobileContext, askers: Askers): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const { triage_rule_name: rule, api_key_id: key } of askers.values()) if (!rule && key) ids.add(key);
  const keys = new Map<string, string | undefined>();
  if (ids.size) try {
    const { data } = await (ctx.db as unknown as KeyDB).rpc('mobile_assistants', { p_workspace: ctx.workspaceId, p_keys: [...ids] });
    for (const key of Array.isArray(data) ? data as Key[] : []) keys.set(key.id, keyName(key));
  } catch { /* Shown without a name. */ }
  return new Map([...askers].flatMap(([id, { triage_rule_name: rule, api_key_id: key }]) => {
    const name = clip(neutralizeText(rule || keys.get(key ?? '') || '').replace(/\s+/g, ' ').trim(), 60).trim();
    return name ? [[id, name]] : [];
  }));
}

function keyName({ name, client_id: id, client_name: called, redirect_uris: addresses }: Key) {
  if (id) return clientName(id, called ?? '', addresses ?? []);
  // Its connection ended a month ago and is gone. Only the name on the key is left.
  const [, app] = /^OAuth: (.+?)(?: \(\d+\))?$/.exec(name ?? '') ?? [];
  return app ? unproven(app) : name ?? undefined;
}

// Nothing is left to check it by, so it may be anything but a known vendor's.
const unproven = (name: string) => vendorForName(name) ? undefined : name;

/**
 * The heading of the consent screen (client-identity.ts), with the plain name of
 * a vendor that is proven by where it is connected. The connection does not say
 * which of its registered addresses it came through, so the least trusted one
 * decides: adding a vendor's address to a registration never earns its name.
 */
function clientName(clientId: string, name: string, addresses: string[]) {
  const isCimd = looksLikeUrlClientId(clientId);
  // Two command line apps have a document of their own on their vendor's site.
  const tool = isCimd ? connectorBrand(clientId, 'http://localhost/')?.app : undefined;
  if (tool) return tool;
  // For the others with a document, the site it is on is the proof.
  const seen = (isCimd ? [clientId] : addresses).map(redirectUri => ({
    ...describeClientIdentity({ clientId, clientName: isCimd ? cimdDisplayHost(clientId) : name, isCimd, redirectUri }),
    vendor: connectorBrand(clientId, redirectUri)?.app,
  }));
  if (!seen.length) return unproven(name);
  const doubted = seen.find(one => one.verification === 'unverified') ?? seen.find(one => one.sharedPlatform);
  if (doubted) return doubted.displayName;
  const [{ vendor }] = seen;
  return vendor && seen.every(one => one.vendor === vendor) ? vendor : (seen.find(one => !one.vendor) ?? seen[0]).displayName;
}
