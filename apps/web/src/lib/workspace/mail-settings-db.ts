import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';

// ---------------------------------------------------------------------------
// TYPING. Migration 20261201190000_workspace_instructions_and_company_signature
// adds public.workspace_mail_settings, users.signature_title/signature_phone
// and inboxes.workspace_instructions_opt_in. `npm run gen:types` reads the
// linked production project, which does not have them until the migration is
// applied there, so the generated types do not carry them yet. They are
// declared here in the generator's shape and merged into the generated public
// schema (the pattern lib/billing/pass.ts uses for user_passes): every other
// table keeps its generated types, and once the regenerated file carries these
// the two agree. The CI `db` job type-checks against types generated from the
// migrated schema, so a mismatch with the migration shows there.
// ---------------------------------------------------------------------------

interface WorkspaceMailSettingsTable {
  Row: {
    workspace_id: string;
    ai_instructions: string | null;
    signature_html: string | null;
    signature_text: string | null;
    updated_at: string;
    updated_by: string | null;
  };
  Insert: {
    workspace_id: string;
    ai_instructions?: string | null;
    signature_html?: string | null;
    signature_text?: string | null;
    updated_at?: string;
    updated_by?: string | null;
  };
  Update: Partial<WorkspaceMailSettingsTable['Insert']>;
  Relationships: [];
}

type Tables = Database['public']['Tables'];

interface UserSignatureColumns {
  signature_title: string | null;
  signature_phone: string | null;
}

interface InboxOptInColumn {
  workspace_instructions_opt_in: boolean;
}

type UsersTable = Omit<Tables['users'], 'Row' | 'Insert' | 'Update'> & {
  Row: Tables['users']['Row'] & UserSignatureColumns;
  Insert: Tables['users']['Insert'] & Partial<UserSignatureColumns>;
  Update: Tables['users']['Update'] & Partial<UserSignatureColumns>;
};

type InboxesTable = Omit<Tables['inboxes'], 'Row' | 'Insert' | 'Update'> & {
  Row: Tables['inboxes']['Row'] & InboxOptInColumn;
  Insert: Tables['inboxes']['Insert'] & Partial<InboxOptInColumn>;
  Update: Tables['inboxes']['Update'] & Partial<InboxOptInColumn>;
};

type MailSettingsSchema = Database['public'] & {
  Tables: Omit<Tables, 'users' | 'inboxes'> & {
    workspace_mail_settings: WorkspaceMailSettingsTable;
    users: UsersTable;
    inboxes: InboxesTable;
  };
};

type AnyClient = Pick<SupabaseClient<Database>, 'from'>;

/** The same client object, typed with the generated schema plus the declarations above. */
export function withMailSettingsSchema(db: AnyClient): SupabaseClient<Database, 'public', 'public', MailSettingsSchema> {
  return db as unknown as SupabaseClient<Database, 'public', 'public', MailSettingsSchema>;
}

/** 42P01 is Postgres' undefined_table; PGRST205 is PostgREST not finding it; 42703 an unknown column. */
export function isMissingSchema(error: { code?: string } | null | undefined): boolean {
  return Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || error.code === '42703'));
}
