import { INBOX_CATALOG, type InboxToolDefinition } from '../../../../../../supabase/functions/mcp-server/inbox-catalog.ts';
import { INBOX_SCOPES, type InboxScope } from '../../../../../../supabase/functions/mcp-server/inbox-surface.ts';
import { SEND_MAX_BYTES, formatMb } from '../../../../../../supabase/functions/mcp-server/file-limits.ts';

/**
 * Everything the public pages say about tools, read from the catalog the
 * endpoint serves. A tool added, removed or re-annotated there changes the
 * docs with it; nothing about a single tool is typed by hand.
 */

export type ToolKind = 'reads' | 'changes' | 'sends' | 'deletes';

export const KIND_LABEL: Readonly<Record<ToolKind, string>> = {
  reads: 'Only reads',
  changes: 'Creates or changes',
  sends: 'Sends',
  deletes: 'Deletes',
};

/** A tool that sends reaches people outside the mailbox; a delete says so in its name. */
export function toolKind(tool: InboxToolDefinition): ToolKind {
  if (tool.annotations.readOnlyHint) return 'reads';
  if (tool.scope === 'send:email') return 'sends';
  return /(^|_)delete(_|$)/.test(tool.name) ? 'deletes' : 'changes';
}

export function toolsOfKind(kind: ToolKind): InboxToolDefinition[] {
  return INBOX_CATALOG.filter((tool) => toolKind(tool) === kind);
}

export function toolsOfScope(scope: InboxScope): InboxToolDefinition[] {
  return INBOX_CATALOG.filter((tool) => tool.scope === scope);
}

/**
 * The numeric ceilings a tool's own schema declares, in words. File sizes of
 * email_attachment and email_extract are in their descriptions: the first
 * depends on the client (about 10 MB in Claude), so no constant here states it.
 */
export function toolLimits(tool: InboxToolDefinition): string[] {
  const properties = (tool.inputSchema.properties ?? {}) as Record<string, Record<string, unknown>>;
  const limits: string[] = [];
  for (const [name, schema] of Object.entries(properties)) {
    if (name === 'attachments' && typeof schema.maxItems === 'number') {
      limits.push(`Up to ${schema.maxItems} attached files, ${formatMb(SEND_MAX_BYTES)} in total`);
    } else if (schema.type === 'array' && typeof schema.maxItems === 'number') {
      limits.push(`Up to ${schema.maxItems} in ${name}`);
    } else if (schema.type === 'integer' && typeof schema.maximum === 'number') {
      limits.push(`${name} up to ${schema.maximum}`);
    }
  }
  return limits;
}

/** What each permission is for. The tools under it come from the catalog. */
export const SCOPE_MEANING: Readonly<Record<InboxScope, string>> = {
  'read:email': 'List mailboxes and folders, list, search and read messages, and download or read attachments. Always part of a connection.',
  'manage:drafts': 'List, read, create, change and delete drafts. A draft is saved in the mailbox and is not sent.',
  'manage:folders': 'Move, copy, archive and mark messages, and create, rename and delete folders. Deleting a folder that holds mail also needs Delete mail.',
  'send:email': 'Send new emails, replies, forwards and saved drafts from the mailbox.',
  'delete:email': 'Move messages to Trash or delete them permanently. Unticked until you tick it.',
};

export const SCOPE_LABEL: Readonly<Record<InboxScope, string>> = {
  'read:email': 'Read mail',
  'manage:drafts': 'Manage drafts',
  'manage:folders': 'Organize mail',
  'send:email': 'Send mail',
  'delete:email': 'Delete mail',
};

export { INBOX_CATALOG, INBOX_SCOPES, SEND_MAX_BYTES, formatMb };
