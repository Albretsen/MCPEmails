/**
 * How each chip client gets MCPEmails, for the setup step and the dashboard
 * picker. The links, commands and values come from clients/install-links.mjs;
 * this adds the few apps that file has no action for, "Other app", and the
 * same setups with an API key.
 *
 * Pure and client-safe. Product names, commands and protocol names are written
 * here; sentences are not. An action made here carries `afterKey` (and its
 * facts `labelKey` / `valueKey`): message keys relative to
 * `steps.add_to_ai.apps` (onboarding) and `clients.apps` (dashboard).
 */
import { INSTALL_DISPLAY_NAME, INSTALL_SERVER_ID, getInstallAction } from '../clients/install-links.mjs';
import { MCP_URL } from '../clients/mcp-url.mjs';

const mcpServers = (server) => JSON.stringify({ mcpServers: { [INSTALL_SERVER_ID]: server } }, null, 2);

/**
 * Tools set up in the terminal that sign in through the browser. OpenClaw has a
 * command of its own for the sign-in: both lines go in one paste, and since
 * OpenClaw 2026.12.1 the Gateway can keep running.
 */
const COMMANDS = Object.freeze({
  openclaw: (url) => [
    `openclaw mcp add ${INSTALL_SERVER_ID} --url ${url} --transport streamable-http --auth oauth`,
    `openclaw mcp login ${INSTALL_SERVER_ID}`,
  ].join('\n'),
  hermes: (url) => `hermes mcp add ${INSTALL_SERVER_ID} --url ${url} --auth oauth`,
  copilot_cli: (url) => `copilot mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
});

/** GitHub's web page that opens the GitHub Copilot app on its "add this server" screen. */
function copilotAppHref(url) {
  const server = encodeURIComponent(JSON.stringify({ name: INSTALL_SERVER_ID, type: 'http', url }));
  return `https://github.com/copilot/app/launch?open=${encodeURIComponent(`ghapp://mcp/install?${server}`)}`;
}

/** Grok Bot with a message typed in, not sent. */
function grokBotHref(url) {
  return `https://cursor.com/grok-bot/link/v1/prompt?text=${encodeURIComponent(`Add this MCP server as a custom connector named ${INSTALL_DISPLAY_NAME}: ${url}`)}`;
}

/**
 * The install action for a chip id, or null when it is set up from a config
 * file or a form (configSnippet, step texts). Shapes, as in install-links.mjs:
 *
 *   link         a button (`href`, `label`), maybe `alt`, `copy` values, `config`
 *   command      what to paste in a terminal, one command per line
 *   copy         values to paste, maybe with a page to open (`href`, `openLabel`, `copyOnOpen`)
 *   unsupported  the app takes no server of ours; `afterKey` says what does work
 *
 * `desktop` marks an app that only runs on a computer.
 */
export function setupAction(client, { locale = 'en', mcpUrl = MCP_URL } = {}) {
  if (typeof client !== 'string') return null;
  // The /docs slug, so an action added there later is used from then on.
  const action = getInstallAction(client.replace(/_/g, '-'), { locale, mcpUrl });
  if (action) return action.kind === 'steps' ? null : action;
  // Borrowed for their labels, which that file has in every language.
  const command = () => getInstallAction('codex', { locale, mcpUrl }).label;
  const open = (name) => getInstallAction('grok', { locale, mcpUrl }).label.replace('Grok', name);
  switch (client) {
    case 'openclaw':
    case 'hermes':
    case 'copilot_cli':
      return { client, kind: 'command', command: COMMANDS[client](mcpUrl), label: command(), afterKey: client };
    case 'github_copilot':
      return {
        client,
        kind: 'link',
        href: copilotAppHref(mcpUrl),
        label: open('GitHub Copilot'),
        alt: { href: `https://vs-open.link/mcp-install?${encodeURIComponent(JSON.stringify({ name: INSTALL_SERVER_ID, type: 'http', url: mcpUrl }))}`, label: 'Visual Studio' },
        afterKey: client,
        desktop: true,
      };
    case 'grok_bot':
      return { client, kind: 'link', href: grokBotHref(mcpUrl), label: open('Grok Bot'), afterKey: client };
    case 'copilot':
      return { client, kind: 'unsupported', afterKey: client };
    case 'other':
      return {
        client,
        kind: 'copy',
        copy: [
          getInstallAction('gemini', { locale, mcpUrl }).copy[0],
          { ...getInstallAction('cherry-studio', { locale, mcpUrl }).copy[0], value: mcpServers({ type: 'http', url: mcpUrl }) },
        ],
        facts: [
          { labelKey: 'transport', value: 'Streamable HTTP' },
          { labelKey: 'auth', valueKey: 'oauth' },
        ],
        afterKey: client,
      };
    default:
      return null;
  }
}

/** Can this setup be done on a phone? A web page can, an app link, a command or a config file cannot. */
export function worksOnPhone(client, action) {
  if (client === 'other' || client === 'copilot') return true;
  if (!action || action.desktop) return false;
  return /^https:/i.test(action.href ?? '');
}

/**
 * The same setup with an API key filled in: { kind: 'json' | 'command', value },
 * or null for a client whose steps ask for the header instead (Cline,
 * JetBrains, curl).
 */
export function keyedSetup(client, { mcpUrl = MCP_URL, key }) {
  const authorization = `Bearer ${key}`;
  if (client === 'qwen_code') {
    return { kind: 'command', value: `qwen mcp add --transport http ${INSTALL_SERVER_ID} ${mcpUrl} --header "Authorization: ${authorization}"` };
  }
  if (client === 'qwen') return { kind: 'json', value: mcpServers({ type: 'streamable-http', url: mcpUrl, headers: { Authorization: authorization } }) };
  if (client === 'other') return { kind: 'json', value: mcpServers({ type: 'http', url: mcpUrl, headers: { Authorization: authorization } }) };
  return null;
}
