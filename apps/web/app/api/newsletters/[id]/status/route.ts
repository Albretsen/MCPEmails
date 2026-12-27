import type { NextRequest } from 'next/server';
import { newsletterRequestStatus } from '@/lib/newsletters/page';

export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return newsletterRequestStatus((await params).id);
}
