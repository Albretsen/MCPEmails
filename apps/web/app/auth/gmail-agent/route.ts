import type { NextRequest } from 'next/server';
import { gmailAgentCheck } from '@/lib/oauth/gmail-agent';

// The operator must submit a same-origin confirmation. No prefetchable GET.
export function POST(request: NextRequest) {
  return gmailAgentCheck(request, 'start');
}
