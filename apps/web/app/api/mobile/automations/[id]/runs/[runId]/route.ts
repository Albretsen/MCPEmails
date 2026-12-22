import { readAutomationRun } from '@/lib/mobile/automations';
import { automationsReply } from '@/lib/mobile/automations-http';

export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ id: string; runId: string }> }) {
  const { id, runId } = await params;
  return automationsReply(request, ctx => readAutomationRun(ctx, id, runId));
}
