import { NextResponse, type NextRequest } from 'next/server';
import { cloudProviderFromSlug } from '@/lib/cloud-storage/config';
import { startCloudStorageConnect } from '@/lib/cloud-storage/oauth';

/**
 * GET /auth/cloud-storage/google-drive and /auth/cloud-storage/onedrive
 *
 * Starts connecting the signed-in person's Google Drive or OneDrive for the
 * `email_save_to_cloud` MCP tool (MCPE-33). The provider sends them back to the
 * mail callback URI, which hands the `cs.` state to handleCloudStorageCallback.
 */

type Params = { params: Promise<{ provider: string }> };

export async function GET(_request: NextRequest, { params }: Params): Promise<NextResponse> {
  const provider = cloudProviderFromSlug((await params).provider);
  if (!provider) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  return startCloudStorageConnect(provider);
}
