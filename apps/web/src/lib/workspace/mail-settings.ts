// Workspace AI instructions (MCPE-13) and the company signature (MCPE-15):
// the input rules the dashboard routes apply. Imported from the edge
// function's pure module, the same file mcp-server serves them with, so the
// caps and placeholders are one rule. Dependency-free, imported web -> edge
// like inbox-instructions.ts.
export {
  COMPANY_SIGNATURE_HTML_MAX_CHARS,
  COMPANY_SIGNATURE_PLACEHOLDERS,
  COMPANY_SIGNATURE_TEXT_MAX_CHARS,
  looksLikeHtml,
  normalizeSignatureField,
  renderCompanySignature,
  SIGNATURE_PHONE_MAX_CHARS,
  SIGNATURE_TITLE_MAX_CHARS,
  WORKSPACE_INSTRUCTIONS_MAX_CHARS,
} from '../../../../../supabase/functions/mcp-server/workspace-mail-settings.ts';
export { normalizeInboxInstructionsInput as normalizeWorkspaceInstructionsInput } from '../../../../../supabase/functions/mcp-server/inbox-instructions.ts';
