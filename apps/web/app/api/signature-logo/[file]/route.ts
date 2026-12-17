import { isStaging, limitedStagingFeatures } from '@/lib/env/app-env';
import { createServiceRoleClient } from '@/lib/supabase/service';

// Only newly shared, unguessable staging logos. Never proxy arbitrary object keys.
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const missing = () => new Response(null, { status: 404 });
  if (!isStaging() || limitedStagingFeatures() ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(png|jpe?g|gif|webp)$/.test(file)) return missing();
  const { data } = await createServiceRoleClient().storage.from('signature-assets').download('logos/' + file);
  if (!data || !/^image\/(png|jpeg|gif|webp)$/.test(data.type)) return missing();
  return new Response(data, { headers: {
    'Content-Type': data.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  } });
}
