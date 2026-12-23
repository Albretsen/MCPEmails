import { readAutomation, setAutomationEnabled } from '@/lib/mobile/automations';
import { automationsReply } from '@/lib/mobile/automations-http';
import { readBody } from '../../settings/handler';

export const runtime = 'nodejs';
type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  return automationsReply(request, ctx => readAutomation(ctx, id));
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  return automationsReply(request, async ctx => setAutomationEnabled(ctx, id, await readBody(request, 1024)));
}
