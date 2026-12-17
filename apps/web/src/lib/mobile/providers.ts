import { createHash, sign } from 'node:crypto';
import { connect } from 'node:http2';

export type Platform = 'ios' | 'android';
export type Review = { userId: string; workspaceId: string; id: string; createdAt: string; revision: string };
type Result = 'sent' | 'retry' | 'invalid';

const oauth = 'https://oauth2.googleapis.com/token';
const topic = 'com.mcpemails.staging';
const category = 'MCP_APPROVAL_REVIEW_V1';
const pem = (value: string) => value.replace(/\\n/g, '\n');
export function configured(platform: Platform) {
  const env = process.env;
  return platform === 'ios'
    ? !!(env.MOBILE_APNS_TEAM_ID && env.MOBILE_APNS_KEY_ID && env.MOBILE_APNS_KEY)
    : !!env.MOBILE_FCM_KEY && env.MOBILE_FCM_PROJECT_ID === 'mcpemails-staging' &&
      /^[a-z0-9-]+@mcpemails-staging\.iam\.gserviceaccount\.com$/.test(env.MOBILE_FCM_EMAIL ?? '');
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function jwt(header: object, claims: object, key: string) {
  const value = encode(header) + '.' + encode(claims);
  const signature = sign('sha256', Buffer.from(value), { key: pem(key), dsaEncoding: 'ieee-p1363' });
  return value + '.' + signature.toString('base64url');
}

const cache: Partial<Record<Platform, { token: string; until: number }>> = {};
async function authorization(platform: Platform) {
  const now = Math.floor(Date.now() / 1000);
  const current = cache[platform];
  if (current && current.until > now) return current.token;
  const env = process.env;
  if (platform === 'ios') {
    const token = jwt({ alg: 'ES256', kid: env.MOBILE_APNS_KEY_ID }, {
      iss: env.MOBILE_APNS_TEAM_ID, iat: now,
    }, env.MOBILE_APNS_KEY!);
    cache.ios = { token, until: now + 2700 };
    return token;
  }
  const assertion = jwt({ alg: 'RS256', typ: 'JWT' }, {
    iss: env.MOBILE_FCM_EMAIL, aud: oauth, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    iat: now, exp: now + 3600,
  }, env.MOBILE_FCM_KEY!);
  const response = await fetch(oauth, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!response.ok) throw Error('Push unavailable');
  const data = await response.json();
  if (typeof data.access_token !== 'string' || !data.access_token) throw Error('Push unavailable');
  cache.android = { token: data.access_token, until: now + Math.min(3000, Number(data.expires_in) - 60) };
  return data.access_token;
}

// Never spread a database row into a provider payload.
export function payloads(ref: Review) {
  const { userId, workspaceId, id, createdAt, revision } = ref;
  const review = { userId, workspaceId, id, createdAt, revision };
  const collapse = createHash('sha256').update(JSON.stringify(review)).digest('hex');
  return {
    collapse,
    ios: { aps: { alert: { title: 'MCPEmails', body: 'An approval is ready for review.' }, sound: 'default', category }, review },
    android: { data: { review: JSON.stringify(review) }, android: {
      priority: 'high', ttl: '60s', collapse_key: collapse, restricted_package_name: 'com.mcpemails.mobile.dev',
    } },
  };
}

export async function deliver(platform: Platform, token: string, ref: Review): Promise<Result> {
  if (!configured(platform)) throw new Error('Mobile sender unavailable');
  const body = payloads(ref);
  const auth = 'Bearer ' + await authorization(platform);
  if (platform === 'android') {
    const response = await fetch('https://fcm.googleapis.com/v1/projects/mcpemails-staging/messages:send', {
      method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, ...body.android } }),
      redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    if (response.ok) return 'sent';
    const data = await response.json();
    return data.error?.details?.some((d: { errorCode?: string }) => d.errorCode === 'UNREGISTERED') ? 'invalid' : 'retry';
  }
  return new Promise(resolve => {
    const client = connect('https://api.sandbox.push.apple.com');
    function finish(result: Result) {
      clearTimeout(timer);
      resolve(result);
      client.destroy();
    }
    const timer = setTimeout(() => finish('retry'), 6000);
    client.on('error', () => finish('retry'));
    const req = client.request({
      ':method': 'POST', ':path': '/3/device/' + token, authorization: auth,
      'apns-topic': topic, 'apns-push-type': 'alert', 'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 60), 'apns-collapse-id': body.collapse,
    });
    req.on('error', () => finish('retry'));
    req.on('response', headers => {
      const status = headers[':status'];
      finish(status === 200 ? 'sent' : status === 410 ? 'invalid' : 'retry');
    });
    req.end(JSON.stringify(body.ios));
  });
}
