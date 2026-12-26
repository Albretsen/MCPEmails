/**
 * One-click install actions per AI client: the single source of truth.
 *
 *   getInstallAction('cursor')
 *   // { client: 'cursor', kind: 'link', href: 'cursor://anysphere.cursor-deeplink/mcp/install?...', label: 'Add to Cursor' }
 *
 * Every link and command is built from MCP_URL (mcp-url.mjs), never from a
 * second copy of the URL. Framework-free and dependency-free: the dashboard
 * guide, the /onboarding flow and the daily drift check
 * (scripts/client-docs-drift.mjs) all import this file as is.
 *
 * kind:
 *   'link'     href opens the client with our server filled in. `alt` is an
 *              optional second link (VS Code Insiders).
 *   'command'  one terminal line to copy.
 *   'steps'    no deep link exists; show the manual steps under `stepsKey`
 *              (a key prefix in messages/<locale>/dashboard.json).
 * `note` is an optional caveat line shown under the button.
 *
 * Link formats, each checked against the vendor's own docs on 2026-10-26 (the
 * drift check re-reads those pages daily and opens an issue when they change):
 *   Claude   https://claude.com/docs/connectors/building/directory-vs-custom.md
 *            claude.ai/customize/connectors?modal=add-custom-connector&connectorName=..&connectorUrl=<encoded>
 *            Works on Free; a signed-out user signs in first.
 *   Cursor   https://cursor.com/docs/mcp/install-links
 *            cursor://anysphere.cursor-deeplink/mcp/install?name=..&config=<base64 of the server JSON>
 *            The config is the server object only ({"url": ...}), not wrapped in mcpServers.
 *   VS Code  https://code.visualstudio.com/api/extension-guides/ai/mcp
 *            vscode:mcp/install?<encodeURIComponent(JSON.stringify({name, type, url}))>
 *            vscode-insiders: for Insiders.
 *   Goose    https://goose-docs.ai/docs/getting-started/using-extensions
 *            goose://extension?url=..&type=streamable_http&id=..&name=..&description=..&timeout=..
 *   ChatGPT  no prefill link exists for a custom MCP server (help.openai.com 12584461).
 *
 * Slugs: the onboarding / funnel ids (`claude_code`, `curl`) and the /docs
 * slugs (`claude-code`, `gemini-cli`) are both accepted. `gemini` means Gemini
 * CLI here, as in the dashboard guide and the onboarding chip; the Gemini app
 * has no install action.
 */
import { MCP_URL } from './mcp-url.mjs';

/** Display name the client shows. */
export const INSTALL_DISPLAY_NAME = 'MCPEmails';
/** Server id written into client configs: lowercase, as in every snippet we publish. */
export const INSTALL_SERVER_ID = INSTALL_DISPLAY_NAME.toLowerCase();

const LOCALES = ['en', 'de', 'pt', 'ja', 'it', 'ko', 'fr', 'es', 'nb', 'zh'];

/**
 * Button labels and notes. Product names stay untranslated. Kept here rather
 * than in messages/: the dashboard and /onboarding load different namespaces,
 * and this file has to work in both without either shipping the other's copy.
 */
const COPY = {
  en: {
    cursorNote: `If Cursor doesn’t open, add ${INSTALL_SERVER_ID} under mcpServers in ~/.cursor/mcp.json and set url to the MCPEmails server URL.`,
    vscodeNote: `If VS Code doesn’t open, press F1 in VS Code, run “MCP: Add Server”, choose HTTP and paste the server URL. Enter ${INSTALL_SERVER_ID} as the ID.`,
    gooseNote: 'If Goose doesn’t open, go to Extensions → Add custom extension. Choose Streamable HTTP and enter MCPEmails and the server URL.',
    claudeCodeNote: `In Claude Code, type /mcp, choose ${INSTALL_SERVER_ID} and sign in to MCPEmails in your browser.`,
    codexNote: `Sign in to MCPEmails in your browser. If it doesn’t open, run codex mcp login ${INSTALL_SERVER_ID}.`,
    addTo: (name) => `Add to ${name}`,
    installIn: (name) => `Install in ${name}`,
    command: 'Run this in your terminal',
    steps: 'Follow these steps',
    claudeFreeNote: 'Claude Free allows one custom connector. If you already have one, remove it first.',
  },
  de: {
    cursorNote: `Falls Cursor nicht startet, füge in ~/.cursor/mcp.json unter mcpServers den Eintrag ${INSTALL_SERVER_ID} hinzu und setze url auf die Server-URL von MCPEmails.`,
    vscodeNote: `Falls VS Code nicht startet, drücke in VS Code F1, führe „MCP: Add Server“ aus, wähle HTTP und füge die Server-URL ein. Verwende ${INSTALL_SERVER_ID} als ID.`,
    gooseNote: 'Falls Goose nicht startet, öffne Extensions → Add custom extension. Wähle Streamable HTTP und gib MCPEmails und die Server-URL ein.',
    claudeCodeNote: `Gib in Claude Code /mcp ein, wähle ${INSTALL_SERVER_ID} und melde dich im Browser bei MCPEmails an.`,
    codexNote: `Melde dich im Browser bei MCPEmails an. Falls der Browser nicht startet, führe codex mcp login ${INSTALL_SERVER_ID} aus.`,
    addTo: (name) => `Zu ${name} hinzufügen`,
    installIn: (name) => `In ${name} installieren`,
    command: 'Im Terminal ausführen',
    steps: 'Folgen Sie diesen Schritten',
    claudeFreeNote: 'Claude Free erlaubt einen benutzerdefinierten Konnektor. Wenn Sie schon einen haben, entfernen Sie ihn zuerst.',
  },
  pt: {
    cursorNote: `Se o Cursor não abrir, adicione ${INSTALL_SERVER_ID} em mcpServers no arquivo ~/.cursor/mcp.json e defina url como a URL do servidor MCPEmails.`,
    vscodeNote: `Se o VS Code não abrir, pressione F1 no VS Code, execute “MCP: Add Server”, escolha HTTP e cole a URL do servidor. Use ${INSTALL_SERVER_ID} como ID.`,
    gooseNote: 'Se o Goose não abrir, acesse Extensions → Add custom extension. Escolha Streamable HTTP e informe MCPEmails e a URL do servidor.',
    claudeCodeNote: `No Claude Code, digite /mcp, escolha ${INSTALL_SERVER_ID} e entre no MCPEmails pelo navegador.`,
    codexNote: `Entre no MCPEmails pelo navegador. Se ele não abrir, execute codex mcp login ${INSTALL_SERVER_ID}.`,
    addTo: (name) => `Adicionar ao ${name}`,
    installIn: (name) => `Instalar no ${name}`,
    command: 'Rode isto no seu terminal',
    steps: 'Siga estes passos',
    claudeFreeNote: 'O Claude Free permite um conector personalizado. Se você já tem um, remova-o primeiro.',
  },
  ja: {
    cursorNote: `Cursor が開かない場合は、~/.cursor/mcp.json の mcpServers に ${INSTALL_SERVER_ID} を追加し、url に MCPEmails のサーバー URL を設定します。`,
    vscodeNote: `VS Code が開かない場合は、VS Code で F1 を押し、「MCP: Add Server」を実行します。HTTP を選び、サーバー URL を貼り付け、ID に ${INSTALL_SERVER_ID} と入力します。`,
    gooseNote: 'Goose が開かない場合は、Extensions → Add custom extension で Streamable HTTP を選び、MCPEmails とサーバー URL を入力します。',
    claudeCodeNote: `Claude Code で /mcp と入力し、${INSTALL_SERVER_ID} を選んでブラウザーで MCPEmails にサインインします。`,
    codexNote: `ブラウザーで MCPEmails にサインインします。ブラウザーが開かない場合は codex mcp login ${INSTALL_SERVER_ID} を実行します。`,
    addTo: (name) => `${name}に追加`,
    installIn: (name) => `${name}にインストール`,
    command: 'ターミナルで実行',
    steps: '次の手順に従ってください',
    claudeFreeNote: 'Claude Freeで追加できるカスタムコネクタは1つです。すでに追加している場合は、先にそれを削除してください。',
  },
  it: {
    cursorNote: `Se Cursor non si apre, aggiungi ${INSTALL_SERVER_ID} sotto mcpServers in ~/.cursor/mcp.json e imposta url sull’URL del server MCPEmails.`,
    vscodeNote: `Se VS Code non si apre, premi F1 in VS Code, esegui “MCP: Add Server”, scegli HTTP e incolla l’URL del server. Usa ${INSTALL_SERVER_ID} come ID.`,
    gooseNote: 'Se Goose non si apre, vai su Extensions → Add custom extension. Scegli Streamable HTTP e inserisci MCPEmails e l’URL del server.',
    claudeCodeNote: `In Claude Code digita /mcp, scegli ${INSTALL_SERVER_ID} e accedi a MCPEmails nel browser.`,
    codexNote: `Accedi a MCPEmails nel browser. Se non si apre, esegui codex mcp login ${INSTALL_SERVER_ID}.`,
    addTo: (name) => `Aggiungi a ${name}`,
    installIn: (name) => `Installa in ${name}`,
    command: 'Esegui questo comando nel terminale',
    steps: 'Segui questi passaggi',
    claudeFreeNote: 'Claude Free consente un solo connettore personalizzato. Se ne hai già uno, rimuovilo prima.',
  },
  ko: {
    cursorNote: `Cursor가 열리지 않으면 ~/.cursor/mcp.json 파일의 mcpServers 아래에 ${INSTALL_SERVER_ID}를 추가하고 url에 MCPEmails 서버 URL을 입력하세요.`,
    vscodeNote: `VS Code가 열리지 않으면 VS Code에서 F1을 누르고 “MCP: Add Server”를 실행하세요. HTTP를 선택하고 서버 URL을 붙여 넣은 다음 ID로 ${INSTALL_SERVER_ID}를 입력하세요.`,
    gooseNote: 'Goose가 열리지 않으면 Extensions → Add custom extension에서 Streamable HTTP를 선택하고 MCPEmails와 서버 URL을 입력하세요.',
    claudeCodeNote: `Claude Code에서 /mcp를 입력하고 ${INSTALL_SERVER_ID}를 선택한 다음 브라우저에서 MCPEmails에 로그인하세요.`,
    codexNote: `브라우저에서 MCPEmails에 로그인하세요. 브라우저가 열리지 않으면 codex mcp login ${INSTALL_SERVER_ID} 명령을 실행하세요.`,
    addTo: (name) => `${name}에 추가`,
    installIn: (name) => `${name}에 설치`,
    command: '터미널에서 이 명령을 실행하세요',
    steps: '다음 단계를 따르세요',
    claudeFreeNote: 'Claude Free에서는 커스텀 커넥터를 하나만 추가할 수 있습니다. 이미 추가한 커넥터가 있다면 먼저 제거하세요.',
  },
  fr: {
    cursorNote: `Si Cursor ne s’ouvre pas, ajoutez ${INSTALL_SERVER_ID} sous mcpServers dans ~/.cursor/mcp.json et donnez à url la valeur de l’URL du serveur MCPEmails.`,
    vscodeNote: `Si VS Code ne s’ouvre pas, appuyez sur F1 dans VS Code, lancez « MCP: Add Server », choisissez HTTP et collez l’URL du serveur. Utilisez ${INSTALL_SERVER_ID} comme identifiant.`,
    gooseNote: 'Si Goose ne s’ouvre pas, allez dans Extensions → Add custom extension. Choisissez Streamable HTTP et saisissez MCPEmails et l’URL du serveur.',
    claudeCodeNote: `Dans Claude Code, tapez /mcp, sélectionnez ${INSTALL_SERVER_ID} et connectez-vous à MCPEmails dans votre navigateur.`,
    codexNote: `Connectez-vous à MCPEmails dans votre navigateur. S’il ne s’ouvre pas, lancez codex mcp login ${INSTALL_SERVER_ID}.`,
    addTo: (name) => `Ajouter à ${name}`,
    installIn: (name) => `Installer dans ${name}`,
    command: 'À exécuter dans votre terminal',
    steps: 'Suivez ces étapes',
    claudeFreeNote: "Claude Free n'autorise qu'un seul connecteur personnalisé. Si vous en avez déjà un, supprimez-le d'abord.",
  },
  es: {
    cursorNote: `Si Cursor no se abre, añade ${INSTALL_SERVER_ID} en mcpServers en ~/.cursor/mcp.json y asigna a url la URL del servidor de MCPEmails.`,
    vscodeNote: `Si VS Code no se abre, pulsa F1 en VS Code, ejecuta «MCP: Add Server», elige HTTP y pega la URL del servidor. Usa ${INSTALL_SERVER_ID} como ID.`,
    gooseNote: 'Si Goose no se abre, ve a Extensions → Add custom extension. Elige Streamable HTTP e introduce MCPEmails y la URL del servidor.',
    claudeCodeNote: `En Claude Code, escribe /mcp, selecciona ${INSTALL_SERVER_ID} e inicia sesión en MCPEmails en el navegador.`,
    codexNote: `Inicia sesión en MCPEmails en el navegador. Si no se abre, ejecuta codex mcp login ${INSTALL_SERVER_ID}.`,
    addTo: (name) => `Añadir a ${name}`,
    installIn: (name) => `Instalar en ${name}`,
    command: 'Ejecútalo en tu terminal',
    steps: 'Sigue estos pasos',
    claudeFreeNote: 'Claude Free permite un solo conector personalizado. Si ya tienes uno, elimínalo primero.',
  },
  nb: {
    cursorNote: `Hvis Cursor ikke åpnes, legger du til ${INSTALL_SERVER_ID} under mcpServers i ~/.cursor/mcp.json og setter url til serveradressen for MCPEmails.`,
    vscodeNote: `Hvis VS Code ikke åpnes, trykker du F1 i VS Code, kjører «MCP: Add Server», velger HTTP og limer inn serveradressen. Bruk ${INSTALL_SERVER_ID} som ID.`,
    gooseNote: 'Hvis Goose ikke åpnes, går du til Extensions → Add custom extension. Velg Streamable HTTP og oppgi MCPEmails og serveradressen.',
    claudeCodeNote: `Skriv /mcp i Claude Code, velg ${INSTALL_SERVER_ID} og logg på MCPEmails i nettleseren.`,
    codexNote: `Logg på MCPEmails i nettleseren. Hvis den ikke åpnes, kjører du codex mcp login ${INSTALL_SERVER_ID}.`,
    addTo: (name) => `Legg til i ${name}`,
    installIn: (name) => `Installer i ${name}`,
    command: 'Kjør dette i terminalen',
    steps: 'Følg disse stegene',
    claudeFreeNote: 'Claude Free tillater én egendefinert connector. Har du allerede en, fjerner du den først.',
  },
  zh: {
    cursorNote: `如果 Cursor 没有打开，请在 ~/.cursor/mcp.json 的 mcpServers 下添加 ${INSTALL_SERVER_ID}，并将 url 设为 MCPEmails 服务器地址。`,
    vscodeNote: `如果 VS Code 没有打开，请在 VS Code 中按 F1，运行“MCP: Add Server”，选择 HTTP 并粘贴服务器地址。将 ID 设为 ${INSTALL_SERVER_ID}。`,
    gooseNote: '如果 Goose 没有打开，请前往 Extensions → Add custom extension，选择 Streamable HTTP，输入 MCPEmails 和服务器地址。',
    claudeCodeNote: `在 Claude Code 中输入 /mcp，选择 ${INSTALL_SERVER_ID}，然后在浏览器中登录 MCPEmails。`,
    codexNote: `请在浏览器中登录 MCPEmails。如果浏览器没有打开，请运行 codex mcp login ${INSTALL_SERVER_ID}。`,
    addTo: (name) => `添加到 ${name}`,
    installIn: (name) => `在 ${name} 中安装`,
    command: '在终端中运行',
    steps: '按以下步骤操作',
    claudeFreeNote: 'Claude 免费版只能添加一个自定义连接器。如果你已经有一个，请先将其移除。',
  },
};

function copyFor(locale) {
  const base = typeof locale === 'string' ? locale.toLowerCase().split(/[-_]/)[0] : 'en';
  return COPY[LOCALES.includes(base) ? base : 'en'];
}

/** UTF-8 safe base64 with the platform btoa (browsers and Node 16+). */
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0)));

/** claude.ai prefill link for the Add custom connector dialog. */
export function claudeInstallHref(url = MCP_URL) {
  const q = new URLSearchParams({ modal: 'add-custom-connector', connectorName: INSTALL_DISPLAY_NAME, connectorUrl: url });
  return `https://claude.ai/customize/connectors?${q.toString()}`;
}

/**
 * Cursor deep link. The config is base64 of `{"url": ...}` and goes in raw, as
 * Cursor's docs show: a forum thread reports the generator breaking on
 * double-encoded configs. The production URL's base64 has no `+`, `/` or `=`.
 */
export function cursorInstallHref(url = MCP_URL) {
  const config = b64(JSON.stringify({ url }));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${INSTALL_SERVER_ID}&config=${config}`;
}

/** VS Code (or Insiders) install link. */
export function vscodeInstallHref(url = MCP_URL, { insiders = false } = {}) {
  const json = JSON.stringify({ name: INSTALL_SERVER_ID, type: 'http', url });
  return `${insiders ? 'vscode-insiders' : 'vscode'}:mcp/install?${encodeURIComponent(json)}`;
}

/**
 * https forms of the Cursor and VS Code links, for places that drop custom
 * schemes: GitHub strips cursor: and vscode: hrefs from a README. Each page
 * redirects to the app link above (checked 2026-10-29: Cursor's install-mcp
 * page, and vscode.dev's redirect answering 302 to vscode:mcp/install).
 * Not in Cursor's or VS Code's docs, so the README test pins them to
 * this file and a change shows up in one place.
 */
export function cursorWebInstallHref(url = MCP_URL, encode = b64) {
  return `https://cursor.com/install-mcp?name=${INSTALL_SERVER_ID}&config=${encodeURIComponent(encode(JSON.stringify({ url })))}`;
}

export function vscodeWebInstallHref(url = MCP_URL) {
  const q = new URLSearchParams({ name: INSTALL_SERVER_ID, config: JSON.stringify({ type: 'http', url }) });
  return `https://insiders.vscode.dev/redirect/mcp/install?${q.toString()}`;
}

/** Goose extension deep link for a remote Streamable HTTP server. */
export function gooseInstallHref(url = MCP_URL) {
  const q = new URLSearchParams({
    url,
    type: 'streamable_http',
    id: INSTALL_SERVER_ID,
    name: INSTALL_DISPLAY_NAME,
    description: 'Read, search, draft and send email',
    timeout: '300',
  });
  return `goose://extension?${q.toString()}`;
}

/** Terminal one-liners, keyed by canonical slug. */
export const INSTALL_COMMANDS = Object.freeze({
  'claude-code': (url) => `claude mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
  codex: (url) => `codex mcp add ${INSTALL_SERVER_ID} --url ${url}`,
  'gemini-cli': (url) => `gemini mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
});

const ALIASES = Object.freeze({
  claude_code: 'claude-code',
  gemini: 'gemini-cli',
  gemini_cli: 'gemini-cli',
  cowork: 'claude',
  code: 'vscode',
  'vs-code': 'vscode',
});

/** Canonical slug for any id the dashboard, onboarding or /docs uses. */
export function installSlug(clientSlug) {
  if (typeof clientSlug !== 'string') return null;
  const s = clientSlug.trim().toLowerCase();
  return ALIASES[s] ?? s;
}

/** Every slug that has an install action, canonical form. */
export const INSTALLABLE_CLIENTS = Object.freeze(['claude', 'cursor', 'vscode', 'goose', 'claude-code', 'codex', 'gemini-cli', 'chatgpt']);

/**
 * The install action for a client, or null when it has none (then show the
 * manual steps only).
 *
 * @param {string} clientSlug  e.g. 'claude', 'cursor', 'claude_code', 'gemini-cli'
 * @param {{ locale?: string, mcpUrl?: string }} [opts]
 * @returns {null | { client: string, kind: 'link'|'command'|'steps', href?: string, command?: string,
 *   stepsKey?: string, label: string, note?: string, config?: string, alt?: { href: string, label: string } }}
 */
export function getInstallAction(clientSlug, { locale = 'en', mcpUrl = MCP_URL } = {}) {
  const slug = installSlug(clientSlug);
  const c = copyFor(locale);
  switch (slug) {
    case 'claude':
      return { client: 'claude', kind: 'link', href: claudeInstallHref(mcpUrl), label: c.addTo('Claude'), note: c.claudeFreeNote };
    case 'cursor':
      return {
        client: 'cursor',
        kind: 'link',
        href: cursorInstallHref(mcpUrl),
        label: c.addTo('Cursor'),
        note: c.cursorNote,
        config: JSON.stringify({ mcpServers: { [INSTALL_SERVER_ID]: { url: mcpUrl } } }, null, 2),
      };
    case 'vscode':
      return {
        client: 'vscode',
        kind: 'link',
        href: vscodeInstallHref(mcpUrl),
        label: c.installIn('VS Code'),
        note: c.vscodeNote,
        alt: { href: vscodeInstallHref(mcpUrl, { insiders: true }), label: c.installIn('VS Code Insiders') },
      };
    case 'goose':
      return { client: 'goose', kind: 'link', href: gooseInstallHref(mcpUrl), label: c.addTo('Goose'), note: c.gooseNote };
    case 'claude-code':
    case 'codex':
    case 'gemini-cli': {
      const action = { client: slug, kind: 'command', command: INSTALL_COMMANDS[slug](mcpUrl), label: c.command };
      if (slug === 'claude-code') return { ...action, note: c.claudeCodeNote };
      if (slug === 'codex') return { ...action, note: c.codexNote };
      return action;
    }
    case 'chatgpt':
      return { client: 'chatgpt', kind: 'steps', stepsKey: 'clients.chatgpt', label: c.steps };
    default:
      return null;
  }
}

/**
 * The install action a public /docs/<slug> page shows in its hero, or null.
 * Only links and commands: ChatGPT's steps are already the page itself. The
 * docs slug `gemini` is the Gemini app, which has no install action, so it
 * must not fall through to the Gemini CLI alias.
 */
export function docsPageInstallAction(docsSlug, opts) {
  if (docsSlug === 'gemini') return null;
  const action = getInstallAction(docsSlug, opts);
  return action && (action.kind === 'link' || action.kind === 'command') ? action : null;
}

/**
 * The MCP URL a link or command installs, read back out of it. The tests and
 * the drift check use this to prove every action still points at the live
 * endpoint. Returns null for anything it cannot decode.
 */
export function decodeInstallTarget(action) {
  if (!action) return null;
  try {
    if (action.kind === 'command') {
      const m = action.command.match(/https?:\/\/\S+/);
      return m ? m[0] : null;
    }
    if (action.kind !== 'link') return null;
    const href = action.href;
    if (href.startsWith('https://claude.ai/')) return new URL(href).searchParams.get('connectorUrl');
    if (href.startsWith('cursor://')) {
      const config = href.match(/[?&]config=([^&]+)/)?.[1];
      return config ? JSON.parse(unb64(config)).url ?? null : null;
    }
    if (/^vscode(-insiders)?:mcp\/install\?/.test(href)) {
      return JSON.parse(decodeURIComponent(href.slice(href.indexOf('?') + 1))).url ?? null;
    }
    if (href.startsWith('goose://')) return new URL(href).searchParams.get('url');
  } catch {
    return null;
  }
  return null;
}
