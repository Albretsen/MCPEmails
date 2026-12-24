import { listAutomations } from '@/lib/mobile/automations';
import { automationsReply } from '@/lib/mobile/automations-http';

export const runtime = 'nodejs';

export const GET = (request: Request) => automationsReply(request, listAutomations);
