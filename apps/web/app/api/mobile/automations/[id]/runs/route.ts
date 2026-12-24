import { readAutomationRuns } from '@/lib/mobile/automations';
import { automationsReply } from '@/lib/mobile/automations-http';

export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return automationsReply(request, ctx => readAutomationRuns(ctx, id, new URL(request.url).searchParams.get('before')));
}
