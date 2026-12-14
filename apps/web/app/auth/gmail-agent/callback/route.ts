import type { NextRequest } from 'next/server';
import { gmailAgentCheck } from '@/lib/oauth/gmail-agent';

export function GET(request: NextRequest) {
  return gmailAgentCheck(request, 'callback');
}
