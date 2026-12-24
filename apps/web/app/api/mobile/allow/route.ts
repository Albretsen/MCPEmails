import { allowAlways, allowOffer, allowRules, changeRule } from '@/lib/mobile/allow';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { checkRateLimit } from '@/lib/rate-limit';
import { createBearerClient } from '@/lib/supabase/bearer';
import { readBody } from '../settings/handler';

const headers = { 'Cache-Control': 'private, no-store', 'x-mcpemails-mobile': 'settings-v1', Vary: 'Authorization' };
const approval = ['id', 'mailboxId', 'createdAt', 'revision'];
const rule = ['ruleId', 'version'];
const fields: Record<string, string[]> = {
  list: [], offer: approval, create: [...approval, 'version', 'timeZone'], pause: rule, resume: rule, remove: rule,
};

/** No-approval rules on the phone. Refusals the app explains are a 200 with a `result`. */
export async function POST(request: Request) {
  try {
    if (!managedMobileReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    if (ctx.fixture) throw new MobileError(403);
    const body = await readBody(request, 2048) as Record<string, unknown> | null;
    const action = body?.action;
    if (!body || typeof action !== 'string' || !Object.hasOwn(fields, action) ||
        Object.keys(body).sort().join() !== ['action', 'workspaceId', ...fields[action]].sort().join()) throw new MobileError(400);
    if (body.workspaceId !== ctx.workspaceId) throw new MobileError(409);
    if (request.signal.aborted) throw new MobileError(408);
    const reply = (result: object) =>
      Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, ...result }, { headers });
    // The person's own session writes. The database checks their role again.
    const auth = createBearerClient(request.headers.get('authorization')!.slice(7));
    if (action === 'offer') return reply({ offer: await allowOffer(ctx, auth, body) });
    if (action !== 'list') {
      if (await checkRateLimit('mobile-allow:' + ctx.userId, 20, 60000)) throw new MobileError(429);
      if (action === 'create') return reply({ result: await allowAlways(ctx, auth, body) });
      const result = await changeRule(ctx, auth, body);
      return reply({ result, ...await allowRules(ctx) });
    }
    return reply(await allowRules(ctx));
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
