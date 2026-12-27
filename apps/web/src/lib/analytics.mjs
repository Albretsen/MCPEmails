import { track } from '@vercel/analytics';
import { CONNECT_ENTRY_POINTS } from './analytics/connect-entry-point.mjs';

// This is deliberately a closed schema: callers cannot accidentally attach an
// identifier, URL, request payload, or mailbox data to a product event.
export const EVENT_SCHEMA = Object.freeze({
  // signup_completed is a browser beacon and loses signups (Safari and iOS
  // drop most Google completions). The source of truth is the database: one
  // product_funnel_events row with stage 'signup_completed' per account,
  // written by an auth.users trigger (migration 20261026191717), category
  // email | google | github | microsoft | unknown.
  signup_started: { method: ['password', 'google', 'github', 'microsoft'] },
  signup_completed: { method: ['password', 'google', 'github', 'microsoft'] },
  // `entry_point` is which control opened the connect modal, the same closed
  // list the funnel rows carry (analytics/connect-entry-point.mjs).
  inbox_connect_started: { provider: ['gmail', 'outlook', 'fastmail', 'icloud', 'yahoo', 'zoho', 'yandex', 'imap'], entry_point: CONNECT_ENTRY_POINTS },
  // `connection_method` gained 'imap'. It was 'oauth' | 'app_password', and the
  // dashboard sent 'app_password' for the generic IMAP connector too, which is
  // the single largest provider bucket on this event: the split was wrong for
  // the majority of the rows it had. The generic connector takes an ordinary
  // mailbox password, not a generated app password, so it is its own method.
  inbox_connected: { provider: ['gmail', 'outlook', 'fastmail', 'icloud', 'yahoo', 'zoho', 'yandex', 'imap'], connection_method: ['oauth', 'app_password', 'imap'] },
  mcp_connection_started: { client: ['claude', 'chatgpt', 'cursor', 'vscode', 'cline', 'windsurf', 'gemini', 'zed', 'jetbrains', 'raycast', 'warp', 'muse', 'curl', 'unknown'] },
  mcp_connection_authorized: { client: ['claude', 'chatgpt', 'cursor', 'vscode', 'cline', 'windsurf', 'gemini', 'zed', 'jetbrains', 'raycast', 'warp', 'muse', 'curl', 'unknown'], scope_profile: ['read_only', 'read_send', 'custom'] },
  api_key_revealed: { scope_profile: ['read_only', 'read_send', 'custom'] },
  // A one-click install (install-links.mjs) used on a public page, before any
  // account exists. The dashboard and onboarding record theirs as activation
  // events instead. `client` is the install slug; `surface` is the page type.
  install_link_clicked: { client: ['claude', 'chatgpt', 'gemini', 'muse', 'grok', 'grok-bot', 'perplexity', 'cursor', 'vscode', 'github-copilot', 'copilot-cli', 'goose', 'claude-code', 'codex', 'gemini-cli', 'kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen-code', 'trae', 'cherry-studio'], surface: ['docs'] },
  first_mcp_tool_call: { tool_name: ['inbox_list', 'email_read', 'email_compose', 'email_organize', 'folder', 'draft', 'schedule', 'contact_search'], provider: ['gmail', 'outlook', 'fastmail', 'icloud', 'yahoo', 'zoho', 'yandex', 'imap', 'unknown'], client: ['claude', 'chatgpt', 'cursor', 'vscode', 'cline', 'windsurf', 'gemini', 'zed', 'jetbrains', 'raycast', 'warp', 'muse', 'curl', 'unknown'] },
  activation_completed: { activation_path: ['oauth', 'api_key'] },
});

const SENSITIVE_KEY = /(^|_)(id|email|address|token|secret|key|password|prompt|message|subject|body|attachment|url|uri|argument|payload)(_|$)/i;

export function assertSafeAnalyticsEvent(name, properties = {}) {
  const schema = EVENT_SCHEMA[name];
  if (!schema) throw new Error(`Analytics event is not allowlisted: ${name}`);
  const keys = Object.keys(properties);
  if (keys.length !== Object.keys(schema).length || keys.some((key) => !(key in schema))) {
    throw new Error(`Analytics properties do not match schema for: ${name}`);
  }
  for (const [key, value] of Object.entries(properties)) {
    // There is deliberately no regex screen on the VALUE. Every value must
    // already be a member of the frozen, hand-written enum above, so it cannot
    // carry user data no matter what it spells, and the enum check below is
    // what enforces that. The screen that used to be here matched /password/i
    // and so rejected the legitimate literal 'app_password', throwing on every
    // app-password connection: swallowed in production, and surfaced as a bogus
    // "network error" in dev, where trackProductEvent rethrows. It was
    // screening a set that cannot contain user input. The KEY is still
    // screened, because a key names something the enum cannot vouch for.
    if (SENSITIVE_KEY.test(key) || typeof value !== 'string' || !schema[key].includes(value)) {
      throw new Error(`Unsafe analytics property: ${key}`);
    }
  }
}

export function trackProductEvent(name, properties = {}) {
  try {
    assertSafeAnalyticsEvent(name, properties);
  } catch (error) {
    if (process.env.NODE_ENV !== 'production') throw error;
    return;
  }
  // Staging sends no product events; NEXT_PUBLIC_APP_ENV is inlined at build.
  if (process.env.NEXT_PUBLIC_APP_ENV === 'staging') return;
  track(name, properties);
}

export function scopeProfile(scopes = []) {
  const scopeSet = new Set(scopes);
  if ([...scopeSet].every((scope) => scope === 'read:email' || scope === 'search:email')) return 'read_only';
  if (scopeSet.has('read:email') && scopeSet.has('send:email') && scopeSet.size <= 3) return 'read_send';
  return 'custom';
}
