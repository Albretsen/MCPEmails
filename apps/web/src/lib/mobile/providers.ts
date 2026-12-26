import { productionWakeSecret } from './deployment';
import { directStagingReady } from '@/lib/deploy/direct-staging';
import { managedStagingReady } from '@/lib/env/app-env';
import { createHash, sign } from 'node:crypto';
import http2 from 'node:http2';

export type Platform = 'ios' | 'android';
export type Review = { userId: string; workspaceId: string; id: string; createdAt: string; revision: string };
export type Result = 'sent' | 'retry' | 'invalid';

const oauth = 'https://oauth2.googleapis.com/token';
const production = {
  host: 'https://api.push.apple.com', topic: 'com.mcpemails.mobile',
  project: 'mcpemails-mobile-prod', package: 'com.mcpemails.mobile',
};
const staging = {
  host: 'https://api.sandbox.push.apple.com', topic: 'com.mcpemails.staging',
  project: 'mcpemails-staging', package: 'com.mcpemails.mobile.dev',
};
const category = 'MCP_APPROVAL_REVIEW_V1';
const pem = (value: string) => value.replace(/\\n/g, '\n');
// Choose the entire sender from server-side pins, never a token, claim or
// client-provided bundle ID. No fallback to staging credentials in production.
function sender(platform: Platform) {
  const live = !!productionWakeSecret();
  if (!live && !directStagingReady() && !managedStagingReady()) return;
  const route = live ? production : staging;
  const prefix = live ? 'MOBILE_PRODUCTION_' : 'MOBILE_';
  const env = process.env;
  const team = env[prefix + 'APNS_TEAM_ID'];
  const keyId = env[prefix + 'APNS_KEY_ID'];
  const key = env[prefix + (platform === 'ios' ? 'APNS_KEY' : 'FCM_KEY')];
  const email = env[prefix + 'FCM_EMAIL'];
  if (!key) return;
  if (platform === 'ios') {
    if (!team || !keyId) return;
  } else if (env[prefix + 'FCM_PROJECT_ID'] !== route.project || !email ||
      !/^[a-z0-9-]+@/.test(email) || email.slice(email.indexOf('@')) !== '@' + route.project + '.iam.gserviceaccount.com') return;
  return { ...route, key, keyId, team, email };
}
type Sender = NonNullable<ReturnType<typeof sender>>;

export function configured(platform: Platform) {
  return !!sender(platform);
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function jwt(header: object, claims: object, key: string) {
  const value = encode(header) + '.' + encode(claims);
  const signature = sign('sha256', Buffer.from(value), { key: pem(key), dsaEncoding: 'ieee-p1363' });
  return value + '.' + signature.toString('base64url');
}

const cache: Partial<Record<Platform, { token: string; until: number; identity: string }>> = {};
async function authorization(platform: Platform, route: Sender) {
  const now = Math.floor(Date.now() / 1000);
  const current = cache[platform];
  const identity = createHash('sha256').update(JSON.stringify(route)).digest('hex');
  if (current?.identity === identity && current.until > now) return current.token;
  if (platform === 'ios') {
    const token = jwt({ alg: 'ES256', kid: route.keyId }, {
      iss: route.team, iat: now,
    }, route.key);
    cache.ios = { identity, token, until: now + 2700 };
    return token;
  }
  const assertion = jwt({ alg: 'RS256', typ: 'JWT' }, {
    iss: route.email, aud: oauth, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    iat: now, exp: now + 3600,
  }, route.key);
  const response = await fetch(oauth, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!response.ok) throw Error('Push unavailable');
  const data = await response.json();
  if (typeof data.access_token !== 'string' || !data.access_token) throw Error('Push unavailable');
  cache.android = { identity, token: data.access_token, until: now + Math.min(3000, Number(data.expires_in) - 60) };
  return data.access_token;
}

// A notice that is not an approval. Only opaque identifiers, like a review.
export type NoticeRef = { kind: 'connection'; userId: string; workspaceId: string; mailboxId: string };
// expiring: how many held emails this reminder covers. badge: the icon count.
// preview: sealed for this phone (preview.ts). widget: an iPhone that may show the
// count on its Home Screen.
type Extras = { badge?: number; expiring?: number; preview?: string; widget?: boolean };

// The English source doubles as the lookup key so older bundles without
// the localized resource have a readable fallback. Never include mail content:
// what a phone may say about the email is sealed, and it replaces this text itself.
const alerts = {
  review: 'An approval is ready for review.',
  test: 'Your test notification arrived.',
  expiring: 'An approval expires soon.',
  connection: 'A mailbox needs to be reconnected.',
};
export function iosAlert(kind: keyof typeof alerts, count = 1) {
  if (kind === 'expiring' && count > 1)
    return { title: 'MCPEmails', 'loc-key': '%@ approvals expire soon.', 'loc-args': [String(count)] };
  return { title: 'MCPEmails', 'loc-key': alerts[kind] };
}

// The count, and what lets the app's notification service run before iOS shows
// the alert: to open the preview, or to keep the count for the widget.
function counted({ badge, preview, widget }: Extras) {
  return { ...(badge === undefined ? {} : { badge }), ...(preview || (widget && badge !== undefined) ? { 'mutable-content': 1 } : {}) };
}

// Never spread a database row into a provider payload.
export function payloads(ref: Review, packageName = staging.package, extras: Extras = {}) {
  const { badge, expiring, preview } = extras;
  const { userId, workspaceId, id, createdAt, revision } = ref;
  const review = { userId, workspaceId, id, createdAt, revision };
  const collapse = createHash('sha256').update(JSON.stringify(review)).digest('hex');
  return {
    collapse,
    ios: { aps: { alert: expiring ? iosAlert('expiring', expiring) : iosAlert('review'), sound: 'default', category,
      ...counted(extras) }, review, ...(expiring ? { expiring: String(expiring) } : {}), ...(preview ? { preview } : {}) },
    android: { data: { review: JSON.stringify(review), ...(expiring ? { expiring: String(expiring) } : {}),
      ...(badge === undefined ? {} : { badge: String(badge) }), ...(preview ? { preview } : {}) }, android: {
      priority: 'high', ttl: '60s', collapse_key: collapse, restricted_package_name: packageName,
    } },
  };
}

export function noticePayloads(ref: NoticeRef, job: string, packageName = staging.package, badge?: number, ttl = 3600, widget = false) {
  const { kind, userId, workspaceId, mailboxId } = ref;
  const notice = { kind, userId, workspaceId, mailboxId };
  return {
    collapse: job, ttl,
    ios: { aps: { alert: iosAlert(kind), sound: 'default', category: 'MCP_NOTICE_V1', ...counted({ badge, widget }) }, notice },
    android: { data: { notice: JSON.stringify(notice) }, android: {
      priority: 'high', ttl: ttl + 's', collapse_key: job, restricted_package_name: packageName,
    } },
  };
}

type Message = Review | { test: string } | { notice: NoticeRef; job: string; badge?: number; ttl?: number } | { badge: number };
type Body = { collapse: string; ttl?: number; priority?: '5' | '10'; ios: object; android?: object };
function bodyOf(ref: Message, packageName: string, extras?: Extras): Body {
  if ('test' in ref) return {
    collapse: ref.test,
    ios: { aps: { alert: iosAlert('test'), sound: 'default' }, test: ref.test },
    android: { data: { test: ref.test }, android: { priority: 'high', ttl: '60s', restricted_package_name: packageName } },
  };
  if ('notice' in ref) return noticePayloads(ref.notice, ref.job, packageName, ref.badge, ref.ttl, extras?.widget);
  // No alert and no sound: iOS only repaints the icon. Android has no such push.
  // `content-available` also lets iOS wake the app, to draw its widget again. The
  // push type stays `alert`: a badge is something a person sees, and Apple may drop
  // a `background` push that carries one. Priority 5 is what Apple asks for in both,
  // when nothing is urgent.
  if (!('id' in ref)) return { collapse: 'badge', ttl: 3600, priority: '5',
    ios: { aps: { badge: ref.badge, ...(extras?.widget ? { 'content-available': 1 } : {}) } } };
  return payloads(ref, packageName, extras);
}

export async function deliver(platform: Platform, token: string, ref: Message, extras?: Extras): Promise<Result> {
  const route = sender(platform);
  if (!route) throw new Error('Mobile sender unavailable');
  const body = bodyOf(ref, route.package, extras);
  if (platform === 'android' && !body.android) return 'sent';
  const auth = 'Bearer ' + await authorization(platform, route);
  if (platform === 'android') {
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${route.project}/messages:send`, {
      method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, ...body.android } }),
      redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    if (response.ok) return 'sent';
    const data = await response.json();
    return data.error?.details?.some((d: { errorCode?: string }) => d.errorCode === 'UNREGISTERED') ? 'invalid' : 'retry';
  }
  return new Promise(resolve => {
    const client = http2.connect(route.host);
    function finish(result: Result) {
      clearTimeout(timer);
      resolve(result);
      client.destroy();
    }
    const timer = setTimeout(() => finish('retry'), 6000);
    client.on('error', () => finish('retry'));
    const req = client.request({
      ':method': 'POST', ':path': '/3/device/' + token, authorization: auth,
      'apns-topic': route.topic, 'apns-push-type': 'alert', 'apns-priority': body.priority ?? '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + (body.ttl ?? 60)), 'apns-collapse-id': body.collapse,
    });
    req.on('error', () => finish('retry'));
    req.on('response', headers => {
      const status = headers[':status'];
      finish(status === 200 ? 'sent' : status === 410 ? 'invalid' : 'retry');
    });
    req.end(JSON.stringify(body.ios));
  });
}
