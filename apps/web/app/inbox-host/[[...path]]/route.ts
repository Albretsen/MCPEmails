import { handle } from '@/lib/inbox-host/router';

/**
 * Everything on inbox.mcpemails.com, the OAuth-only MCP endpoint's own host.
 * next.config.js rewrites that host here; on any other host it answers 404.
 * The routes themselves are listed in src/lib/inbox-host/router.ts.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export const GET = handle;
export const POST = handle;
export const OPTIONS = handle;
