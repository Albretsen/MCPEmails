/** POST only: see src/lib/newsletters/page.ts for every check. Other methods are a 405. */
import type { NextRequest } from 'next/server';
import { newsletterAction } from '@/lib/newsletters/page';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return newsletterAction(request, (await params).id, 'approve');
}
