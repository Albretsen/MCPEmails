import { guideResponse } from '@/lib/llms/guide-response';

export async function GET(_request, { params }) {
  const { lang, file } = await params;
  return file.endsWith('.md')
    ? guideResponse(lang, file.slice(0, -3))
    : new Response(null, { status: 404 });
}
