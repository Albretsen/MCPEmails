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
 *              optional second link (VS Code Insiders); `more` lists links that
 *              open other apps the same page is about (GitHub Copilot).
 *   'command'  one terminal line to copy.
 *   'copy'     the client has no form a link can fill in: `copy` lists the
 *              values to paste. `href` (optional) is the page they go into;
 *              `openLabel` names a button that copies `copyOnOpen` and opens it.
 *   'steps'    no deep link exists; show the manual steps under `stepsKey`
 *              (a key prefix in messages/<locale>/dashboard.json).
 * A link can carry `copy` too, for when the link does nothing.
 * `after` says what happens next, where the shared line ("opens with MCPEmails
 * filled in") would be wrong. `note` is an optional caveat line under it.
 * `desktop: true` marks an app that exists on computers only: on a phone show
 * `phoneNote` instead of the action.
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
 * slugs (`claude-code`, `gemini-cli`) are both accepted. `gemini` is the Gemini
 * app; Gemini CLI is `gemini_cli`.
 *
 * Added 2026-12-26, read or opened that day:
 *   Kimi     www.kimi.ai/?prefill_prompt=<encoded> (www.kimi.com for readers of
 *            Chinese). Fills the chat box, sends nothing. Kimi's help centre uses it.
 *   Gemini   gemini.google.com/customize/connectors?mcp_url=<encoded>
 *            Opens the Connect to an MCP server form. Not in Google's docs, so
 *            the URL is copyable next to it.
 *   ChatGPT  <our listing>?install&prompt=<encoded>, the form OpenAI's own plugin
 *            pages use. The listing always connects to production, so any other
 *            endpoint gets the steps (custom-setup.mjs).
 *   TRAE     https://docs.trae.ai/ide/mcp-server-install-links
 *            trae://trae.ai-ide/mcp-import?type=http&name=..&config=<base64 of the
 *            server JSON>; trae-cn:// is the China edition, a separate app.
 *   GitHub Copilot app  https://github.com/mcp/com.mcpemails/emails
 *            github.com/copilot/app/launch?open=<encoded ghapp://mcp/install?<encoded
 *            JSON {name, type, url}>>. GitHub's own registry page builds it; the app
 *            shows a form to confirm. Not in GitHub's list of deep links.
 *   Visual Studio  https://learn.microsoft.com/en-us/visualstudio/ide/mcp-servers
 *            vs-open.link/mcp-install?<encoded JSON {name, type, url}>
 *   Grok Bot https://docs.grok.com/grok-bot/deep-links
 *            cursor.com/grok-bot/link/v1/prompt?text=<encoded>. Fills the message
 *            box, sends nothing. A custom connector has no link of its own.
 *   Muse     muse.ai/?prompt=<encoded>. Fills the message box, sends nothing. Opened
 *            2026-12-26. Not in Meta's docs, so the message is copyable next to it.
 *   No link: grok.com, Perplexity, WorkBuddy, Doubao, DeepSeek Harness,
 *            QwenWork, Qwen. Cherry Studio's own code reads
 *            cherrystudio://mcp/install, but its docs do not mention it.
 *            Microsoft Copilot has no action at all: the personal app takes no
 *            custom server.
 */
import { MCP_URL, PRODUCTION_MCP_URL } from './mcp-url.mjs';
import { CHATGPT_APP_NAME, CHATGPT_DIRECTORY_LISTING_URL } from '../connect/chatgpt.mjs';

/** Display name the client shows. */
export const INSTALL_DISPLAY_NAME = 'MCPEmails';
/** Server id written into client configs: lowercase, as in every snippet we publish. */
export const INSTALL_SERVER_ID = INSTALL_DISPLAY_NAME.toLowerCase();

/** Names a product uses in one language only. The registry (clients.mjs) shows the same ones. */
export const LOCAL_NAMES = Object.freeze({
  zh: Object.freeze({ doubao: '豆包工作', qwenwork: '千问办公', qwen: '千问' }),
});

const LOCALES = ['en', 'de', 'pt', 'ja', 'it', 'ko', 'fr', 'es', 'nb', 'zh'];

/** In Chinese text a Latin name takes a space next to Chinese characters; a Chinese name (豆包工作) takes none. */
const zhLead = (name) => (/^[\x21-\x7e]/.test(name) ? ` ${name}` : name);
const zhTrail = (name) => (/[\x21-\x7e]$/.test(name) ? `${name} ` : name);

/**
 * Button labels and notes. Product names stay untranslated. Kept here rather
 * than in messages/: the dashboard and /onboarding load different namespaces,
 * and this file has to work in both without either shipping the other's copy.
 *
 * A key missing from a language falls back to English. `{url}` in a prompt is
 * filled in with the MCP URL.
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
    open: (name) => `Open ${name}`,
    useSite: (site) => `Use ${site} instead`,
    copyUrlAndOpen: (name) => `Copy the URL and open ${name}`,
    copyPromptAndOpen: (name) => `Copy the message and open ${name}`,
    copyInto: (name) => `Copy into ${name}`,
    phoneNote: (name) => `${name} connects from its app on a computer. Open this page there to add MCPEmails.`,
    fieldName: 'Name',
    fieldUrl: 'Server URL',
    fieldPrompt: 'Message',
    fieldJson: 'JSON configuration',
    kimiPrompt: 'Help me create a plugin. The requirement or source is: {url} (remote MCP server, Streamable HTTP, OAuth sign-in, no API key). Name it MCPEmails and add it to my personal plugins.',
    kimiAfter: 'Kimi opens with the message typed in. Pick K3.2 Flash in the model menu and send, click Install on the card in the answer, then approve on MCPEmails.',
    kimiNote: 'The sign-in window closes after two minutes, so create your account and connect your mailbox first.',
    geminiAfter: 'Gemini opens its form for a new server with the URL filled in. Continue there and sign in to MCPEmails.',
    geminiNote: 'Google’s help page lists personal accounts of adults in the US, in English, with History turned on. The option shows for many accounts elsewhere too. If the form does not open, choose Customize, then Connectors, then + Custom, and paste the URL. If + Custom is missing, it has not reached your account yet.',
    chatgptPrompt: 'Which emails from the last few days still need a reply from me?',
    chatgptAfter: `ChatGPT opens our plugin with a first question typed in. In ChatGPT the plugin is called ${CHATGPT_APP_NAME}. Install or connect it and sign in to MCPEmails.`,
    chatgptAlt: 'Open the plugin page only',
    grokAfter: 'In Grok, choose New Connector, then Custom. Enter the name, paste the URL and choose Add MCP. Then sign in to MCPEmails.',
    perplexityAfter: 'In Perplexity, choose Add custom, then Add MCP connector. Enter the name, paste the URL, tick the risk box and choose Add as plugin. Then choose Connect and sign in to MCPEmails.',
    perplexityNote: 'Custom connectors need a paid Perplexity plan. Sign in to that account first.',
    museAfter: 'Muse opens with the message typed in. Send it. Muse answers with a link to sign in to MCPEmails.',
    workbuddyPrompt: `Add a remote MCP connector for me. Name: ${INSTALL_SERVER_ID}. URL: {url}. Type: streamableHttp, OAuth sign-in, no API key. Keep my other connectors. Tell me when it is connected.`,
    workbuddyAfter: 'Paste the message into a new WorkBuddy task and send it. To do it by hand, open Connectors, choose Custom Connector and paste the JSON into the MCP configuration. Then connect, approve the sign-in to MCPEmails and start a new task.',
    doubaoAfter: 'Create a custom connector in the desktop app with this name and URL. Choose HTTP as the transport and leave the headers empty. Save, then authorize and sign in to MCPEmails.',
    deepseekAfter: 'In DeepSeek Harness, open Plugins and turn on Connectors under Experimental plugins. Press + and choose Add MCP server. Enter the name in lowercase, paste the URL and set Authentication to OAuth. Save, then choose Connect and sign in to MCPEmails.',
    qwenworkAfter: 'In QwenWork, open Extensions, then Connectors. Choose Add, then Paste JSON configuration. Paste this and choose Import. Sign in to MCPEmails in your browser, then start a new conversation.',
    qwenAfter: 'In the Qwen Chat desktop app, open Settings, then MCP, then My MCP. Choose Add MCP, then Add using JSON, and paste this. Replace mcpe_YOUR_API_KEY with an API key from your MCPEmails dashboard, then choose Save and enable.',
    qwenCodeNote: `Then start qwen, type /mcp, choose ${INSTALL_SERVER_ID}, then Authenticate, and sign in to MCPEmails in your browser.`,
    traeNote: 'If TRAE does not open, add an MCP server by hand in its settings and paste this JSON.',
    cherryStudioAfter: 'In Cherry Studio, open Settings, then MCP, then MCP Servers. Choose Add, then Import from JSON, and paste this. Choose Trust and Connect, then sign in to MCPEmails in your browser.',
    githubCopilotLabel: 'Install in the GitHub Copilot app',
    githubCopilotAfter: 'The app opens with MCPEmails filled in. Confirm it and sign in to MCPEmails in your browser. VS Code and Visual Studio have links of their own:',
    githubCopilotNote: 'Visual Studio starts with the new tools switched off. Turn them on in the tool picker in Copilot Chat.',
    copilotCliNote: `Then start copilot, type /mcp auth ${INSTALL_SERVER_ID} and sign in to MCPEmails in your browser.`,
    // The message on /docs/grok-bot (`prompt` in content/<locale>/grok-bot.json).
    grokBotPrompt: 'Add this MCP server as a custom connector named MCPEmails: {url}',
    grokBotLabel: 'Open in Grok Bot',
    grokBotAfter: 'On the page that opens, choose Open in Grok Bot. The app opens with the message typed in. Send it, and when your Bot asks you to authorize, sign in to MCPEmails.',
    grokBotNote: 'The link needs the Grok Bot app, installed and signed in. Grok Bot is part of the paid Premium, Super and Ultra plans.',
    // The setup prompt on /docs/muse (content/<locale>/muse.json) or in /onboarding.
    musePrompt: 'Create a custom connector called MCPEmails for the remote MCP server at {url} using Streamable HTTP and OAuth. Show me the sign-in link. Once connected, list my inboxes without opening or changing any mail.',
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
    open: (name) => `${name} öffnen`,
    useSite: (site) => `Stattdessen ${site} verwenden`,
    copyUrlAndOpen: (name) => `URL kopieren und ${name} öffnen`,
    copyPromptAndOpen: (name) => `Nachricht kopieren und ${name} öffnen`,
    copyInto: (name) => `Zum Einfügen in ${name}`,
    phoneNote: (name) => `${name} wird über die App auf einem Computer verbunden. Öffnen Sie diese Seite dort, um MCPEmails hinzuzufügen.`,
    fieldName: 'Name',
    fieldUrl: 'Server-URL',
    fieldPrompt: 'Nachricht',
    fieldJson: 'JSON-Konfiguration',
    // No kimiPrompt: the English one is sent, as on this language's /docs/kimi page.
    kimiAfter: 'Kimi öffnet sich mit der eingetippten Nachricht. Wählen Sie im Modellmenü K3.2 Flash und senden Sie, klicken Sie auf der Karte in der Antwort auf Install und geben Sie den Zugriff bei MCPEmails frei.',
    kimiNote: 'Das Anmeldefenster schließt sich nach zwei Minuten. Erstellen Sie deshalb zuerst Ihr Konto und verbinden Sie Ihr Postfach.',
    geminiAfter: 'Gemini öffnet das Formular für einen neuen Server, die URL ist schon eingetragen. Machen Sie dort weiter und melden Sie sich bei MCPEmails an.',
    geminiNote: 'Googles Hilfeseite nennt private Konten von Erwachsenen in den USA, auf Englisch, mit eingeschalteter Einstellung History. Die Option erscheint auch bei vielen Konten in anderen Ländern. Wenn sich das Formular nicht öffnet, wählen Sie Customize, dann Connectors, dann + Custom, und fügen Sie die URL ein. Fehlt + Custom, ist die Option bei Ihrem Konto noch nicht angekommen.',
    chatgptPrompt: 'Welche E-Mails der letzten Tage brauchen noch eine Antwort von mir?',
    chatgptAfter: `ChatGPT öffnet unser Plugin mit einer ersten eingetippten Frage. In ChatGPT heißt das Plugin ${CHATGPT_APP_NAME}. Installieren oder verbinden Sie es und melden Sie sich bei MCPEmails an.`,
    chatgptAlt: 'Nur die Plugin-Seite öffnen',
    grokAfter: 'Wählen Sie in Grok New Connector und dann Custom. Geben Sie den Namen ein, fügen Sie die URL ein und wählen Sie Add MCP. Melden Sie sich dann bei MCPEmails an.',
    perplexityAfter: 'Wählen Sie in Perplexity Add custom und dann Add MCP connector. Geben Sie den Namen ein, fügen Sie die URL ein, setzen Sie das Häkchen beim Risikohinweis und wählen Sie Add as plugin. Wählen Sie dann Connect und melden Sie sich bei MCPEmails an.',
    perplexityNote: 'Eigene Konnektoren brauchen einen kostenpflichtigen Perplexity-Tarif. Melden Sie sich zuerst in diesem Konto an.',
    museAfter: 'Muse öffnet sich mit der eingetippten Nachricht. Senden Sie sie. Muse antwortet mit einem Link zur Anmeldung bei MCPEmails.',
    workbuddyPrompt: `Füge für mich einen Remote-MCP-Konnektor hinzu. Name: ${INSTALL_SERVER_ID}. URL: {url}. Typ: streamableHttp, Anmeldung per OAuth, kein API-Schlüssel. Behalte meine anderen Konnektoren. Sag mir Bescheid, wenn er verbunden ist.`,
    workbuddyAfter: 'Fügen Sie die Nachricht in eine neue WorkBuddy-Aufgabe ein und senden Sie sie. Von Hand geht es so: Öffnen Sie Connectors, wählen Sie Custom Connector und fügen Sie das JSON in die MCP-Konfiguration ein. Verbinden Sie den Konnektor, bestätigen Sie die Anmeldung bei MCPEmails und starten Sie eine neue Aufgabe.',
    doubaoAfter: 'Erstellen Sie in der Desktop-App einen eigenen Konnektor mit diesem Namen und dieser URL. Wählen Sie HTTP als Transport und lassen Sie die Header leer. Speichern Sie, autorisieren Sie dann und melden Sie sich bei MCPEmails an.',
    deepseekAfter: 'Öffnen Sie in DeepSeek Harness Plugins und schalten Sie unter Experimental plugins Connectors ein. Drücken Sie + und wählen Sie Add MCP server. Geben Sie den Namen in Kleinbuchstaben ein, fügen Sie die URL ein und stellen Sie Authentication auf OAuth. Speichern Sie, wählen Sie Connect und melden Sie sich bei MCPEmails an.',
    qwenworkAfter: 'Öffnen Sie in QwenWork Extensions und dann Connectors. Wählen Sie Add und dann Paste JSON configuration. Fügen Sie dies ein und wählen Sie Import. Melden Sie sich im Browser bei MCPEmails an und beginnen Sie eine neue Unterhaltung.',
    qwenAfter: 'Öffnen Sie in der Desktop-App Qwen Chat Settings, dann MCP, dann My MCP. Wählen Sie Add MCP, dann Add using JSON, und fügen Sie dies ein. Ersetzen Sie mcpe_YOUR_API_KEY durch einen API-Schlüssel aus Ihrem MCPEmails-Dashboard und wählen Sie Save and enable.',
    qwenCodeNote: `Starten Sie dann qwen, geben Sie /mcp ein, wählen Sie ${INSTALL_SERVER_ID}, dann Authenticate, und melden Sie sich im Browser bei MCPEmails an.`,
    traeNote: 'Falls TRAE nicht startet, fügen Sie in den Einstellungen von Hand einen MCP-Server hinzu und fügen Sie dieses JSON ein.',
    cherryStudioAfter: 'Öffnen Sie in Cherry Studio Settings, dann MCP, dann MCP Servers. Wählen Sie Add, dann Import from JSON, und fügen Sie dies ein. Wählen Sie Trust and Connect und melden Sie sich im Browser bei MCPEmails an.',
    githubCopilotLabel: 'In der GitHub-Copilot-App installieren',
    githubCopilotAfter: 'Die App öffnet sich, MCPEmails ist schon eingetragen. Bestätigen Sie und melden Sie sich im Browser bei MCPEmails an. Für VS Code und Visual Studio gibt es eigene Links:',
    githubCopilotNote: 'In Visual Studio sind die neuen Tools anfangs ausgeschaltet. Schalten Sie sie in der Tool-Auswahl in Copilot Chat ein.',
    copilotCliNote: `Starten Sie dann copilot, geben Sie /mcp auth ${INSTALL_SERVER_ID} ein und melden Sie sich im Browser bei MCPEmails an.`,
    grokBotPrompt: 'Füge diesen MCP-Server als Custom Connector mit dem Namen MCPEmails hinzu: {url}',
    grokBotLabel: 'In Grok Bot öffnen',
    grokBotAfter: 'Wählen Sie auf der Seite, die sich öffnet, Open in Grok Bot. Die App öffnet sich mit der eingetippten Nachricht. Senden Sie sie und melden Sie sich bei MCPEmails an, wenn Ihr Bot Sie um die Autorisierung bittet.',
    grokBotNote: 'Der Link setzt die Grok-Bot-App voraus, installiert und angemeldet. Grok Bot gehört zu den kostenpflichtigen Tarifen Premium, Super und Ultra.',
    musePrompt: 'Erstelle einen eigenen Konnektor namens MCPEmails für den MCP-Remoteserver unter {url} mit Streamable HTTP und OAuth. Zeige mir den Anmeldelink. Liste nach der Verbindung meine Postfächer auf, ohne E-Mails zu öffnen oder zu ändern.',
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
    open: (name) => `Abrir o ${name}`,
    useSite: (site) => `Usar ${site} em vez disso`,
    copyUrlAndOpen: (name) => `Copiar a URL e abrir o ${name}`,
    copyPromptAndOpen: (name) => `Copiar a mensagem e abrir o ${name}`,
    copyInto: (name) => `Copie para o ${name}`,
    phoneNote: (name) => `O ${name} se conecta pelo app no computador. Abra esta página lá para adicionar o MCPEmails.`,
    fieldName: 'Nome',
    fieldUrl: 'URL do servidor',
    fieldPrompt: 'Mensagem',
    fieldJson: 'Configuração JSON',
    // No kimiPrompt: the English one is sent, as on this language's /docs/kimi page.
    kimiAfter: 'O Kimi abre com a mensagem já digitada. Escolha K3.2 Flash no menu de modelos e envie, clique em Install no cartão da resposta e aprove no MCPEmails.',
    kimiNote: 'A janela de login fecha depois de dois minutos, então crie sua conta e conecte sua caixa de entrada antes.',
    geminiAfter: 'O Gemini abre o formulário de novo servidor com a URL preenchida. Continue por lá e entre no MCPEmails.',
    geminiNote: 'A página de ajuda do Google cita contas pessoais de adultos nos EUA, em inglês, com History ativado. A opção também aparece em muitas contas de outros países. Se o formulário não abrir, escolha Customize, depois Connectors, depois + Custom, e cole a URL. Se + Custom não aparecer, a opção ainda não chegou à sua conta.',
    chatgptPrompt: 'Quais e-mails dos últimos dias ainda precisam de uma resposta minha?',
    chatgptAfter: `O ChatGPT abre nosso plugin com uma primeira pergunta já digitada. No ChatGPT, o plugin se chama ${CHATGPT_APP_NAME}. Instale ou conecte o plugin e entre no MCPEmails.`,
    chatgptAlt: 'Abrir só a página do plugin',
    grokAfter: 'No Grok, escolha New Connector e depois Custom. Digite o nome, cole a URL e escolha Add MCP. Depois entre no MCPEmails.',
    perplexityAfter: 'No Perplexity, escolha Add custom e depois Add MCP connector. Digite o nome, cole a URL, marque a caixa do aviso de risco e escolha Add as plugin. Depois escolha Connect e entre no MCPEmails.',
    perplexityNote: 'Conectores personalizados exigem um plano pago do Perplexity. Entre primeiro nessa conta.',
    museAfter: 'O Muse abre com a mensagem já digitada. Envie. O Muse responde com um link para você entrar no MCPEmails.',
    workbuddyPrompt: `Adicione um conector MCP remoto para mim. Nome: ${INSTALL_SERVER_ID}. URL: {url}. Tipo: streamableHttp, login com OAuth, sem chave de API. Mantenha meus outros conectores. Avise quando estiver conectado.`,
    workbuddyAfter: 'Cole a mensagem em uma nova tarefa do WorkBuddy e envie. Para fazer manualmente, abra Connectors, escolha Custom Connector e cole o JSON na configuração de MCP. Conecte, aprove o login no MCPEmails e comece uma nova tarefa.',
    doubaoAfter: 'Crie um conector personalizado no app de desktop com este nome e esta URL. Escolha HTTP como transporte e deixe os cabeçalhos vazios. Salve, depois autorize e entre no MCPEmails.',
    deepseekAfter: 'No DeepSeek Harness, abra Plugins e ative Connectors em Experimental plugins. Pressione + e escolha Add MCP server. Digite o nome em minúsculas, cole a URL e defina Authentication como OAuth. Salve, escolha Connect e entre no MCPEmails.',
    qwenworkAfter: 'No QwenWork, abra Extensions e depois Connectors. Escolha Add e depois Paste JSON configuration. Cole isto e escolha Import. Entre no MCPEmails pelo navegador e comece uma nova conversa.',
    qwenAfter: 'No app de desktop do Qwen Chat, abra Settings, depois MCP, depois My MCP. Escolha Add MCP, depois Add using JSON, e cole isto. Troque mcpe_YOUR_API_KEY por uma chave de API do seu painel do MCPEmails e escolha Save and enable.',
    qwenCodeNote: `Depois inicie o qwen, digite /mcp, escolha ${INSTALL_SERVER_ID}, depois Authenticate, e entre no MCPEmails pelo navegador.`,
    traeNote: 'Se o TRAE não abrir, adicione um servidor MCP manualmente nas configurações dele e cole este JSON.',
    cherryStudioAfter: 'No Cherry Studio, abra Settings, depois MCP, depois MCP Servers. Escolha Add, depois Import from JSON, e cole isto. Escolha Trust and Connect e entre no MCPEmails pelo navegador.',
    githubCopilotLabel: 'Instalar no app GitHub Copilot',
    githubCopilotAfter: 'O app abre com os dados do MCPEmails preenchidos. Confirme e entre no MCPEmails pelo navegador. O VS Code e o Visual Studio têm links próprios:',
    githubCopilotNote: 'No Visual Studio, as novas ferramentas começam desligadas. Ligue-as no seletor de ferramentas do Copilot Chat.',
    copilotCliNote: `Depois inicie o copilot, digite /mcp auth ${INSTALL_SERVER_ID} e entre no MCPEmails pelo navegador.`,
    grokBotPrompt: 'Adicione este servidor MCP como conector personalizado com o nome MCPEmails: {url}',
    grokBotLabel: 'Abrir no Grok Bot',
    grokBotAfter: 'Na página que abre, escolha Open in Grok Bot. O app abre com a mensagem já digitada. Envie e, quando o Bot pedir a sua autorização, entre no MCPEmails.',
    grokBotNote: 'O link precisa do app Grok Bot instalado e com login feito. O Grok Bot faz parte dos planos pagos Premium, Super e Ultra.',
    musePrompt: 'Crie um conector personalizado chamado MCPEmails para o servidor MCP remoto em {url} com Streamable HTTP e OAuth. Mostre o link de acesso. Após conectar, liste minhas caixas de entrada sem abrir nem alterar mensagens.',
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
    open: (name) => `${name}を開く`,
    useSite: (site) => `代わりに${site}を使う`,
    copyUrlAndOpen: (name) => `URLをコピーして${name}を開く`,
    copyPromptAndOpen: (name) => `メッセージをコピーして${name}を開く`,
    copyInto: (name) => `${name}に貼り付ける内容`,
    phoneNote: (name) => `${name}はパソコンのアプリから接続します。MCPEmailsを追加するには、パソコンでこのページを開いてください。`,
    fieldName: '名前',
    fieldUrl: 'サーバーURL',
    fieldPrompt: 'メッセージ',
    fieldJson: 'JSON設定',
    // No kimiPrompt: the English one is sent, as on this language's /docs/kimi page.
    kimiAfter: 'メッセージが入力された状態でKimiが開きます。モデルメニューでK3.2 Flashを選んで送信し、返信のカードでInstallをクリックして、MCPEmailsで承認します。',
    kimiNote: 'ログインウィンドウは2分で閉じるので、先にアカウントを作成してメールボックスを接続しておいてください。',
    geminiAfter: 'URLが入力された状態で、Geminiの新しいサーバー用フォームが開きます。そのまま進めて、MCPEmailsにログインします。',
    geminiNote: 'Googleのヘルプページには、米国の成人の個人アカウント、英語、Historyがオン、という条件が書かれています。それ以外の国でも多くのアカウントで表示されます。フォームが開かない場合は、Customize、Connectors、+ Customの順に選び、URLを貼り付けてください。+ Customがない場合、お使いのアカウントではまだ利用できません。',
    chatgptPrompt: 'ここ数日のメールのうち、まだ私の返信が必要なものはどれですか？',
    chatgptAfter: `最初の質問が入力された状態で、ChatGPTがMCPEmailsのプラグインを開きます。ChatGPTでの名前は${CHATGPT_APP_NAME}です。インストールまたは接続して、MCPEmailsにログインします。`,
    chatgptAlt: 'プラグインのページだけを開く',
    grokAfter: 'GrokでNew Connectorを選び、次にCustomを選びます。名前を入力し、URLを貼り付けて、Add MCPを選びます。そのあとMCPEmailsにログインします。',
    perplexityAfter: 'PerplexityでAdd customを選び、次にAdd MCP connectorを選びます。名前を入力し、URLを貼り付け、リスクに関するチェックボックスをオンにして、Add as pluginを選びます。そのあとConnectを選び、MCPEmailsにログインします。',
    perplexityNote: 'カスタムコネクタにはPerplexityの有料プランが必要です。先にそのアカウントでログインしてください。',
    museAfter: 'メッセージが入力された状態でMuseが開きます。送信すると、MuseがMCPEmailsにログインするためのリンクを返します。',
    workbuddyPrompt: `リモートMCPコネクタを追加してください。名前：${INSTALL_SERVER_ID}。URL：{url}。タイプ：streamableHttp、OAuthでログイン、APIキーは不要。ほかのコネクタはそのまま残してください。接続できたら知らせてください。`,
    workbuddyAfter: 'メッセージをWorkBuddyの新しいタスクに貼り付けて送信します。手動で行う場合は、Connectorsを開いてCustom Connectorを選び、MCP設定にJSONを貼り付けます。接続してMCPEmailsへのログインを承認し、新しいタスクを始めます。',
    doubaoAfter: 'デスクトップアプリで、この名前とURLを使ってカスタムコネクタを作成します。トランスポートにHTTPを選び、ヘッダーは空のままにします。保存したら、認可に進んでMCPEmailsにログインします。',
    deepseekAfter: 'DeepSeek HarnessでPluginsを開き、Experimental pluginsの下にあるConnectorsをオンにします。+を押してAdd MCP serverを選びます。名前を小文字で入力し、URLを貼り付けて、AuthenticationをOAuthにします。保存したらConnectを選び、MCPEmailsにログインします。',
    qwenworkAfter: 'QwenWorkでExtensions、Connectorsの順に開きます。Addを選び、次にPaste JSON configurationを選びます。これを貼り付けてImportを選びます。ブラウザーでMCPEmailsにログインし、新しい会話を始めます。',
    qwenAfter: 'Qwen ChatのデスクトップアプリでSettings、MCP、My MCPの順に開きます。Add MCP、Add using JSONの順に選び、これを貼り付けます。mcpe_YOUR_API_KEY をMCPEmailsダッシュボードのAPIキーに置き換えて、Save and enableを選びます。',
    qwenCodeNote: `次に qwen を起動して /mcp と入力し、${INSTALL_SERVER_ID}、Authenticateの順に選んで、ブラウザーでMCPEmailsにログインします。`,
    traeNote: 'TRAEが開かない場合は、TRAEの設定でMCPサーバーを手動で追加し、このJSONを貼り付けます。',
    cherryStudioAfter: 'Cherry StudioでSettings、MCP、MCP Serversの順に開きます。Add、Import from JSONの順に選び、これを貼り付けます。Trust and Connectを選び、ブラウザーでMCPEmailsにログインします。',
    githubCopilotLabel: 'GitHub Copilotアプリにインストール',
    githubCopilotAfter: 'MCPEmailsが入力された状態でアプリが開きます。承認して、ブラウザーでMCPEmailsにログインします。VS CodeとVisual Studioには専用のリンクがあります：',
    githubCopilotNote: 'Visual Studioでは、新しいツールが最初はオフになっています。Copilot Chatのツール選択でオンにしてください。',
    copilotCliNote: `次に copilot を起動して /mcp auth ${INSTALL_SERVER_ID} と入力し、ブラウザーでMCPEmailsにログインします。`,
    grokBotPrompt: 'このMCPサーバーを、MCPEmailsという名前のカスタムコネクタとして追加してください：{url}',
    grokBotLabel: 'Grok Botで開く',
    grokBotAfter: '開いたページでOpen in Grok Botを選ぶと、メッセージが入力された状態でアプリが開きます。送信し、Botから認可を求められたらMCPEmailsにログインします。',
    grokBotNote: 'このリンクを使うには、Grok Botアプリをインストールしてログインしておく必要があります。Grok Botは有料のPremium、Super、Ultraの各プランに含まれます。',
    musePrompt: '{url} のリモート MCP サーバー用に、Streamable HTTP と OAuth を使う MCPEmails というカスタムコネクタを作成してください。ログインリンクを表示してください。接続後、メールを開いたり変更したりせずに受信トレイの一覧を表示してください。',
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
    open: (name) => `Apri ${name}`,
    useSite: (site) => `Usa invece ${site}`,
    copyUrlAndOpen: (name) => `Copia l’URL e apri ${name}`,
    copyPromptAndOpen: (name) => `Copia il messaggio e apri ${name}`,
    copyInto: (name) => `Da copiare in ${name}`,
    phoneNote: (name) => `${name} si collega dalla sua app su computer. Apri questa pagina da lì per aggiungere MCPEmails.`,
    fieldName: 'Nome',
    fieldUrl: 'URL del server',
    fieldPrompt: 'Messaggio',
    fieldJson: 'Configurazione JSON',
    // No kimiPrompt: the English one is sent. Kimi's own opening line exists in English and Chinese only.
    kimiAfter: 'Kimi si apre con il messaggio già scritto. Scegli K3.2 Flash nel menu dei modelli e invia, clicca su Install nella scheda della risposta e approva su MCPEmails.',
    kimiNote: 'La finestra di accesso si chiude dopo due minuti, quindi crea prima il tuo account e collega la tua casella.',
    geminiAfter: 'Gemini apre il modulo per un nuovo server con l’URL già inserito. Prosegui da lì e accedi a MCPEmails.',
    geminiNote: 'La pagina di assistenza di Google indica gli account personali di adulti negli Stati Uniti, in inglese, con History attivo. L’opzione compare anche in molti account di altri paesi. Se il modulo non si apre, scegli Customize, poi Connectors, poi + Custom, e incolla l’URL. Se + Custom manca, l’opzione non è ancora arrivata sul tuo account.',
    chatgptPrompt: 'Quali email degli ultimi giorni aspettano ancora una mia risposta?',
    chatgptAfter: `ChatGPT apre il nostro plugin con una prima domanda già scritta. In ChatGPT il plugin si chiama ${CHATGPT_APP_NAME}. Installalo o collegalo e accedi a MCPEmails.`,
    chatgptAlt: 'Apri solo la pagina del plugin',
    grokAfter: 'In Grok, scegli New Connector, poi Custom. Inserisci il nome, incolla l’URL e scegli Add MCP. Poi accedi a MCPEmails.',
    perplexityAfter: 'In Perplexity, scegli Add custom, poi Add MCP connector. Inserisci il nome, incolla l’URL, spunta la casella sui rischi e scegli Add as plugin. Poi scegli Connect e accedi a MCPEmails.',
    perplexityNote: 'I connettori personalizzati richiedono un piano Perplexity a pagamento. Accedi prima a quell’account.',
    museAfter: 'Muse si apre con il messaggio già scritto. Invialo. Muse risponde con un link per accedere a MCPEmails.',
    workbuddyPrompt: `Aggiungi per me un connettore MCP remoto. Nome: ${INSTALL_SERVER_ID}. URL: {url}. Tipo: streamableHttp, accesso con OAuth, nessuna chiave API. Mantieni gli altri miei connettori. Avvisami quando è collegato.`,
    workbuddyAfter: 'Incolla il messaggio in una nuova attività di WorkBuddy e invialo. Per farlo a mano, apri Connectors, scegli Custom Connector e incolla il JSON nella configurazione MCP. Collegalo, approva l’accesso a MCPEmails e avvia una nuova attività.',
    doubaoAfter: 'Crea un connettore personalizzato nell’app desktop con questo nome e questo URL. Scegli HTTP come trasporto e lascia vuote le intestazioni. Salva, poi autorizza e accedi a MCPEmails.',
    deepseekAfter: 'In DeepSeek Harness, apri Plugins e attiva Connectors sotto Experimental plugins. Premi + e scegli Add MCP server. Inserisci il nome in minuscolo, incolla l’URL e imposta Authentication su OAuth. Salva, scegli Connect e accedi a MCPEmails.',
    qwenworkAfter: 'In QwenWork, apri Extensions, poi Connectors. Scegli Add, poi Paste JSON configuration. Incolla questo e scegli Import. Accedi a MCPEmails nel browser e avvia una nuova conversazione.',
    qwenAfter: 'Nell’app desktop Qwen Chat, apri Settings, poi MCP, poi My MCP. Scegli Add MCP, poi Add using JSON, e incolla questo. Sostituisci mcpe_YOUR_API_KEY con una chiave API della tua dashboard MCPEmails e scegli Save and enable.',
    qwenCodeNote: `Poi avvia qwen, digita /mcp, scegli ${INSTALL_SERVER_ID}, poi Authenticate, e accedi a MCPEmails nel browser.`,
    traeNote: 'Se TRAE non si apre, aggiungi a mano un server MCP nelle sue impostazioni e incolla questo JSON.',
    cherryStudioAfter: 'In Cherry Studio, apri Settings, poi MCP, poi MCP Servers. Scegli Add, poi Import from JSON, e incolla questo. Scegli Trust and Connect e accedi a MCPEmails nel browser.',
    githubCopilotLabel: 'Installa nell’app GitHub Copilot',
    githubCopilotAfter: 'L’app si apre con MCPEmails già inserito. Conferma e accedi a MCPEmails nel browser. VS Code e Visual Studio hanno un link a parte:',
    githubCopilotNote: 'In Visual Studio i nuovi strumenti sono inizialmente disattivati. Attivali nel selettore degli strumenti di Copilot Chat.',
    copilotCliNote: `Poi avvia copilot, digita /mcp auth ${INSTALL_SERVER_ID} e accedi a MCPEmails nel browser.`,
    // No grokBotPrompt: /docs/grok-bot has no page in this language, so the English one is sent.
    grokBotLabel: 'Apri in Grok Bot',
    grokBotAfter: 'Nella pagina che si apre, scegli Open in Grok Bot. L’app si apre con il messaggio già scritto. Invialo e, quando il Bot ti chiede l’autorizzazione, accedi a MCPEmails.',
    grokBotNote: 'Il link richiede l’app Grok Bot, installata e con accesso effettuato. Grok Bot è incluso nei piani a pagamento Premium, Super e Ultra.',
    musePrompt: 'Crea un connettore personalizzato chiamato MCPEmails per il server MCP remoto all’indirizzo {url} con Streamable HTTP e OAuth. Mostrami il link di accesso. Dopo la connessione, elenca le mie caselle senza aprire o modificare i messaggi.',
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
    open: (name) => `${name} 열기`,
    useSite: (site) => `대신 ${site} 사용`,
    copyUrlAndOpen: (name) => `URL 복사 후 ${name} 열기`,
    copyPromptAndOpen: (name) => `메시지 복사 후 ${name} 열기`,
    copyInto: (name) => `${name}에 붙여넣을 내용`,
    phoneNote: (name) => `${name} 연결은 컴퓨터용 앱에서 합니다. 컴퓨터에서 이 페이지를 열어 MCPEmails를 추가하세요.`,
    fieldName: '이름',
    fieldUrl: '서버 URL',
    fieldPrompt: '메시지',
    fieldJson: 'JSON 구성',
    // No kimiPrompt: the English one is sent, as on this language's /docs/kimi page.
    kimiAfter: '메시지가 입력된 상태로 Kimi가 열립니다. 모델 메뉴에서 K3.2 Flash를 선택해 보낸 다음, 답변의 카드에서 Install을 클릭하고 MCPEmails에서 승인하세요.',
    kimiNote: '로그인 창은 2분 뒤에 닫히니, 먼저 계정을 만들고 메일함을 연결해 두세요.',
    geminiAfter: 'URL이 입력된 상태로 Gemini의 새 서버 양식이 열립니다. 거기서 계속 진행하고 MCPEmails에 로그인하세요.',
    geminiNote: 'Google 도움말 페이지에는 미국 성인의 개인 계정, 영어, History 켜짐이 조건으로 나와 있습니다. 다른 나라의 많은 계정에도 이 옵션이 표시됩니다. 양식이 열리지 않으면 Customize, Connectors, + Custom을 차례로 선택하고 URL을 붙여넣으세요. + Custom이 없다면 아직 계정에 제공되지 않은 것입니다.',
    chatgptPrompt: '지난 며칠 동안 받은 이메일 중 아직 내 답장이 필요한 것은 무엇인가요?',
    chatgptAfter: `첫 질문이 입력된 상태로 ChatGPT에서 MCPEmails 플러그인이 열립니다. ChatGPT에서는 이 플러그인 이름이 ${CHATGPT_APP_NAME}입니다. 설치하거나 연결한 다음 MCPEmails에 로그인하세요.`,
    chatgptAlt: '플러그인 페이지만 열기',
    grokAfter: 'Grok에서 New Connector를 선택한 다음 Custom을 선택하세요. 이름을 입력하고 URL을 붙여넣은 뒤 Add MCP를 선택하세요. 그런 다음 MCPEmails에 로그인하세요.',
    perplexityAfter: 'Perplexity에서 Add custom을 선택한 다음 Add MCP connector를 선택하세요. 이름을 입력하고 URL을 붙여넣은 뒤 위험 안내 확인란을 선택하고 Add as plugin을 선택하세요. 그런 다음 Connect를 선택하고 MCPEmails에 로그인하세요.',
    perplexityNote: '사용자 지정 커넥터는 Perplexity 유료 요금제에서 쓸 수 있습니다. 먼저 해당 계정으로 로그인하세요.',
    museAfter: '메시지가 입력된 상태로 Muse가 열립니다. 메시지를 보내세요. Muse가 MCPEmails 로그인 링크를 답으로 보내 줍니다.',
    workbuddyPrompt: `원격 MCP 커넥터를 추가해 주세요. 이름: ${INSTALL_SERVER_ID}. URL: {url}. 유형: streamableHttp, OAuth 로그인, API 키 없음. 다른 커넥터는 그대로 두세요. 연결되면 알려 주세요.`,
    workbuddyAfter: '메시지를 WorkBuddy의 새 작업에 붙여넣고 보내세요. 직접 하려면 Connectors를 열고 Custom Connector를 선택한 다음 MCP 구성에 JSON을 붙여넣으세요. 연결하고 MCPEmails 로그인을 승인한 뒤 새 작업을 시작하세요.',
    doubaoAfter: '데스크톱 앱에서 이 이름과 URL로 사용자 지정 커넥터를 만드세요. 전송 방식은 HTTP를 선택하고 헤더는 비워 두세요. 저장한 다음 인증을 진행하고 MCPEmails에 로그인하세요.',
    deepseekAfter: 'DeepSeek Harness에서 Plugins를 열고 Experimental plugins 아래의 Connectors를 켜세요. +를 누르고 Add MCP server를 선택하세요. 이름을 소문자로 입력하고 URL을 붙여넣은 뒤 Authentication을 OAuth로 설정하세요. 저장한 다음 Connect를 선택하고 MCPEmails에 로그인하세요.',
    qwenworkAfter: 'QwenWork에서 Extensions, Connectors를 차례로 여세요. Add를 선택한 다음 Paste JSON configuration을 선택하세요. 이 내용을 붙여넣고 Import를 선택하세요. 브라우저에서 MCPEmails에 로그인한 뒤 새 대화를 시작하세요.',
    qwenAfter: 'Qwen Chat 데스크톱 앱에서 Settings, MCP, My MCP를 차례로 여세요. Add MCP, Add using JSON을 차례로 선택하고 이 내용을 붙여넣으세요. mcpe_YOUR_API_KEY를 MCPEmails 대시보드의 API 키로 바꾼 다음 Save and enable을 선택하세요.',
    qwenCodeNote: `그런 다음 qwen을 시작하고 /mcp를 입력해 ${INSTALL_SERVER_ID}, Authenticate를 차례로 선택한 뒤 브라우저에서 MCPEmails에 로그인하세요.`,
    traeNote: 'TRAE가 열리지 않으면 TRAE 설정에서 MCP 서버를 직접 추가하고 이 JSON을 붙여넣으세요.',
    cherryStudioAfter: 'Cherry Studio에서 Settings, MCP, MCP Servers를 차례로 여세요. Add, Import from JSON을 차례로 선택하고 이 내용을 붙여넣으세요. Trust and Connect를 선택하고 브라우저에서 MCPEmails에 로그인하세요.',
    githubCopilotLabel: 'GitHub Copilot 앱에 설치',
    githubCopilotAfter: 'MCPEmails가 입력된 상태로 앱이 열립니다. 확인한 다음 브라우저에서 MCPEmails에 로그인하세요. VS Code와 Visual Studio는 링크가 따로 있습니다:',
    githubCopilotNote: 'Visual Studio에서는 새 도구가 처음에 꺼져 있습니다. Copilot Chat의 도구 선택기에서 켜세요.',
    copilotCliNote: `그런 다음 copilot을 시작하고 /mcp auth ${INSTALL_SERVER_ID}를 입력한 뒤 브라우저에서 MCPEmails에 로그인하세요.`,
    // No grokBotPrompt: /docs/grok-bot has no page in this language, so the English one is sent.
    grokBotLabel: 'Grok Bot에서 열기',
    grokBotAfter: '열린 페이지에서 Open in Grok Bot을 선택하세요. 메시지가 입력된 상태로 앱이 열립니다. 메시지를 보낸 다음 Bot이 인증을 요청하면 MCPEmails에 로그인하세요.',
    grokBotNote: '이 링크를 쓰려면 Grok Bot 앱을 설치하고 로그인해 두어야 합니다. Grok Bot은 유료 Premium, Super, Ultra 요금제에 포함됩니다.',
    musePrompt: '{url}의 원격 MCP 서버에 Streamable HTTP와 OAuth로 연결하는 MCPEmails라는 사용자 지정 커넥터를 만들고 로그인 링크를 보여 주세요. 연결되면 메일을 열거나 변경하지 않고 받은편지함 목록을 보여 주세요.',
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
    open: (name) => `Ouvrir ${name}`,
    useSite: (site) => `Utiliser plutôt ${site}`,
    copyUrlAndOpen: (name) => `Copier l’URL et ouvrir ${name}`,
    copyPromptAndOpen: (name) => `Copier le message et ouvrir ${name}`,
    copyInto: (name) => `À copier dans ${name}`,
    phoneNote: (name) => `${name} se connecte depuis son application sur ordinateur. Ouvrez cette page sur un ordinateur pour ajouter MCPEmails.`,
    fieldName: 'Nom',
    fieldUrl: 'URL du serveur',
    fieldPrompt: 'Message',
    fieldJson: 'Configuration JSON',
    kimiPrompt: 'Aide-moi à créer un plugin. Le besoin ou la source est : {url} (serveur MCP distant, Streamable HTTP, connexion OAuth, sans clé API). Nomme-le MCPEmails et ajoute-le à mes plugins personnels.',
    kimiAfter: 'Kimi s’ouvre avec le message déjà saisi. Choisissez K3.2 Flash dans le menu des modèles et envoyez, cliquez sur Install sur la carte de la réponse, puis approuvez sur MCPEmails.',
    kimiNote: 'La fenêtre de connexion se ferme au bout de deux minutes : créez votre compte et connectez votre boîte mail avant.',
    geminiAfter: 'Gemini ouvre son formulaire d’ajout de serveur avec l’URL déjà remplie. Continuez sur cette page et connectez-vous à MCPEmails.',
    geminiNote: 'La page d’aide de Google mentionne les comptes personnels d’adultes aux États-Unis, en anglais, avec History activé. L’option apparaît aussi sur de nombreux comptes ailleurs. Si le formulaire ne s’ouvre pas, choisissez Customize, puis Connectors, puis + Custom, et collez l’URL. Si + Custom n’apparaît pas, l’option n’est pas encore arrivée sur votre compte.',
    chatgptPrompt: 'Quels e-mails de ces derniers jours attendent encore une réponse de ma part ?',
    chatgptAfter: `ChatGPT ouvre notre plugin avec une première question déjà saisie. Dans ChatGPT, le plugin s’appelle ${CHATGPT_APP_NAME}. Installez-le ou connectez-le, puis connectez-vous à MCPEmails.`,
    chatgptAlt: 'Ouvrir seulement la page du plugin',
    grokAfter: 'Dans Grok, choisissez New Connector, puis Custom. Saisissez le nom, collez l’URL et choisissez Add MCP. Connectez-vous ensuite à MCPEmails.',
    perplexityAfter: 'Dans Perplexity, choisissez Add custom, puis Add MCP connector. Saisissez le nom, collez l’URL, cochez la case sur les risques et choisissez Add as plugin. Choisissez ensuite Connect et connectez-vous à MCPEmails.',
    perplexityNote: 'Les connecteurs personnalisés demandent une formule Perplexity payante. Connectez-vous d’abord à ce compte.',
    museAfter: 'Muse s’ouvre avec le message déjà saisi. Envoyez-le. Muse répond avec un lien pour vous connecter à MCPEmails.',
    workbuddyPrompt: `Ajoute pour moi un connecteur MCP distant. Nom : ${INSTALL_SERVER_ID}. URL : {url}. Type : streamableHttp, connexion OAuth, sans clé API. Conserve mes autres connecteurs. Préviens-moi quand il est connecté.`,
    workbuddyAfter: 'Collez le message dans une nouvelle tâche WorkBuddy et envoyez-le. Pour le faire à la main, ouvrez Connectors, choisissez Custom Connector et collez le JSON dans la configuration MCP. Lancez la connexion, approuvez l’accès à MCPEmails, puis démarrez une nouvelle tâche.',
    doubaoAfter: 'Créez un connecteur personnalisé dans l’application de bureau avec ce nom et cette URL. Choisissez HTTP comme transport et laissez les en-têtes vides. Enregistrez, puis autorisez et connectez-vous à MCPEmails.',
    deepseekAfter: 'Dans DeepSeek Harness, ouvrez Plugins et activez Connectors sous Experimental plugins. Appuyez sur + et choisissez Add MCP server. Saisissez le nom en minuscules, collez l’URL et réglez Authentication sur OAuth. Enregistrez, choisissez Connect et connectez-vous à MCPEmails.',
    qwenworkAfter: 'Dans QwenWork, ouvrez Extensions, puis Connectors. Choisissez Add, puis Paste JSON configuration. Collez ceci et choisissez Import. Connectez-vous à MCPEmails dans votre navigateur, puis démarrez une nouvelle conversation.',
    qwenAfter: 'Dans l’application de bureau Qwen Chat, ouvrez Settings, puis MCP, puis My MCP. Choisissez Add MCP, puis Add using JSON, et collez ceci. Remplacez mcpe_YOUR_API_KEY par une clé API de votre tableau de bord MCPEmails, puis choisissez Save and enable.',
    qwenCodeNote: `Lancez ensuite qwen, tapez /mcp, choisissez ${INSTALL_SERVER_ID}, puis Authenticate, et connectez-vous à MCPEmails dans votre navigateur.`,
    traeNote: 'Si TRAE ne s’ouvre pas, ajoutez un serveur MCP à la main dans ses réglages et collez ce JSON.',
    cherryStudioAfter: 'Dans Cherry Studio, ouvrez Settings, puis MCP, puis MCP Servers. Choisissez Add, puis Import from JSON, et collez ceci. Choisissez Trust and Connect et connectez-vous à MCPEmails dans votre navigateur.',
    githubCopilotLabel: 'Installer dans l’application GitHub Copilot',
    githubCopilotAfter: 'L’application s’ouvre avec les informations de MCPEmails déjà remplies. Confirmez et connectez-vous à MCPEmails dans votre navigateur. VS Code et Visual Studio ont chacun leur lien :',
    githubCopilotNote: 'Dans Visual Studio, les nouveaux outils sont désactivés au départ. Activez-les dans le sélecteur d’outils de Copilot Chat.',
    copilotCliNote: `Lancez ensuite copilot, tapez /mcp auth ${INSTALL_SERVER_ID} et connectez-vous à MCPEmails dans votre navigateur.`,
    grokBotPrompt: 'Ajoute ce serveur MCP comme connecteur personnalisé nommé MCPEmails : {url}',
    grokBotLabel: 'Ouvrir dans Grok Bot',
    grokBotAfter: 'Sur la page qui s’ouvre, choisissez Open in Grok Bot. L’application s’ouvre avec le message déjà saisi. Envoyez-le et, quand votre Bot vous demande d’autoriser, connectez-vous à MCPEmails.',
    grokBotNote: 'Le lien demande l’application Grok Bot, installée et connectée. Grok Bot fait partie des offres payantes Premium, Super et Ultra.',
    musePrompt: 'Crée un connecteur personnalisé nommé MCPEmails pour le serveur MCP distant à l’adresse {url} avec Streamable HTTP et OAuth. Affiche le lien de connexion. Une fois la connexion établie, liste mes boîtes sans ouvrir ni modifier de message.',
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
    open: (name) => `Abrir ${name}`,
    useSite: (site) => `Usar ${site} en su lugar`,
    copyUrlAndOpen: (name) => `Copiar la URL y abrir ${name}`,
    copyPromptAndOpen: (name) => `Copiar el mensaje y abrir ${name}`,
    copyInto: (name) => `Para copiar en ${name}`,
    phoneNote: (name) => `${name} se conecta desde su aplicación en un ordenador. Abre esta página allí para añadir MCPEmails.`,
    fieldName: 'Nombre',
    fieldUrl: 'URL del servidor',
    fieldPrompt: 'Mensaje',
    fieldJson: 'Configuración JSON',
    kimiPrompt: 'Ayúdame a crear un plugin. El requisito o la fuente es: {url} (servidor MCP remoto, Streamable HTTP, inicio de sesión con OAuth, sin clave de API). Llámalo MCPEmails y añádelo a mis plugins personales.',
    kimiAfter: 'Kimi se abre con el mensaje ya escrito. Elige K3.2 Flash en el menú de modelos y envía, haz clic en Install en la tarjeta de la respuesta y aprueba en MCPEmails.',
    kimiNote: 'La ventana de inicio de sesión se cierra a los dos minutos, así que crea tu cuenta y conecta tu buzón antes.',
    geminiAfter: 'Gemini abre su formulario para un servidor nuevo con la URL ya puesta. Continúa allí e inicia sesión en MCPEmails.',
    geminiNote: 'La página de ayuda de Google menciona cuentas personales de adultos en EE. UU., en inglés y con History activado. La opción también aparece en muchas cuentas de otros países. Si el formulario no se abre, elige Customize, luego Connectors, luego + Custom, y pega la URL. Si falta + Custom, todavía no ha llegado a tu cuenta.',
    chatgptPrompt: '¿Qué correos de los últimos días siguen necesitando una respuesta mía?',
    chatgptAfter: `ChatGPT abre nuestro plugin con una primera pregunta ya escrita. En ChatGPT el plugin se llama ${CHATGPT_APP_NAME}. Instálalo o conéctalo e inicia sesión en MCPEmails.`,
    chatgptAlt: 'Abrir solo la página del plugin',
    grokAfter: 'En Grok, elige New Connector y luego Custom. Escribe el nombre, pega la URL y elige Add MCP. Después inicia sesión en MCPEmails.',
    perplexityAfter: 'En Perplexity, elige Add custom y luego Add MCP connector. Escribe el nombre, pega la URL, marca la casilla del aviso de riesgo y elige Add as plugin. Después elige Connect e inicia sesión en MCPEmails.',
    perplexityNote: 'Los conectores personalizados requieren un plan de pago de Perplexity. Inicia sesión primero en esa cuenta.',
    museAfter: 'Muse se abre con el mensaje ya escrito. Envíalo. Muse responde con un enlace para iniciar sesión en MCPEmails.',
    workbuddyPrompt: `Añade un conector MCP remoto por mí. Nombre: ${INSTALL_SERVER_ID}. URL: {url}. Tipo: streamableHttp, inicio de sesión con OAuth, sin clave de API. Conserva mis otros conectores. Avísame cuando esté conectado.`,
    workbuddyAfter: 'Pega el mensaje en una tarea nueva de WorkBuddy y envíalo. Para hacerlo a mano, abre Connectors, elige Custom Connector y pega el JSON en la configuración de MCP. Conéctalo, aprueba el inicio de sesión en MCPEmails y empieza una tarea nueva.',
    doubaoAfter: 'Crea un conector personalizado en la aplicación de escritorio con este nombre y esta URL. Elige HTTP como transporte y deja las cabeceras vacías. Guarda, autoriza e inicia sesión en MCPEmails.',
    deepseekAfter: 'En DeepSeek Harness, abre Plugins y activa Connectors en Experimental plugins. Pulsa + y elige Add MCP server. Escribe el nombre en minúsculas, pega la URL y pon Authentication en OAuth. Guarda, elige Connect e inicia sesión en MCPEmails.',
    qwenworkAfter: 'En QwenWork, abre Extensions y luego Connectors. Elige Add y luego Paste JSON configuration. Pega esto y elige Import. Inicia sesión en MCPEmails en el navegador y empieza una conversación nueva.',
    qwenAfter: 'En la aplicación de escritorio de Qwen Chat, abre Settings, luego MCP y luego My MCP. Elige Add MCP, luego Add using JSON, y pega esto. Sustituye mcpe_YOUR_API_KEY por una clave de API de tu panel de MCPEmails y elige Save and enable.',
    qwenCodeNote: `Después inicia qwen, escribe /mcp, elige ${INSTALL_SERVER_ID}, luego Authenticate, e inicia sesión en MCPEmails en el navegador.`,
    traeNote: 'Si TRAE no se abre, añade un servidor MCP a mano en sus ajustes y pega este JSON.',
    cherryStudioAfter: 'En Cherry Studio, abre Settings, luego MCP y luego MCP Servers. Elige Add, luego Import from JSON, y pega esto. Elige Trust and Connect e inicia sesión en MCPEmails en el navegador.',
    githubCopilotLabel: 'Instalar en la app de GitHub Copilot',
    githubCopilotAfter: 'La app se abre con los datos de MCPEmails ya puestos. Confirma e inicia sesión en MCPEmails en el navegador. VS Code y Visual Studio tienen su propio enlace:',
    githubCopilotNote: 'En Visual Studio, las herramientas nuevas empiezan desactivadas. Actívalas en el selector de herramientas de Copilot Chat.',
    copilotCliNote: `Después inicia copilot, escribe /mcp auth ${INSTALL_SERVER_ID} e inicia sesión en MCPEmails en el navegador.`,
    grokBotPrompt: 'Añade este servidor MCP como conector personalizado con el nombre MCPEmails: {url}',
    grokBotLabel: 'Abrir en Grok Bot',
    grokBotAfter: 'En la página que se abre, elige Open in Grok Bot. La app se abre con el mensaje ya escrito. Envíalo y, cuando tu Bot te pida autorizar, inicia sesión en MCPEmails.',
    grokBotNote: 'El enlace necesita la app de Grok Bot instalada y con la sesión iniciada. Grok Bot forma parte de los planes de pago Premium, Super y Ultra.',
    musePrompt: 'Crea un conector personalizado llamado MCPEmails para el servidor MCP remoto en {url} con Streamable HTTP y OAuth. Muéstrame el enlace para iniciar sesión. Una vez conectado, enumera mis buzones sin abrir ni modificar ningún correo.',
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
    open: (name) => `Åpne ${name}`,
    useSite: (site) => `Bruk ${site} i stedet`,
    copyUrlAndOpen: (name) => `Kopier URL-en og åpne ${name}`,
    copyPromptAndOpen: (name) => `Kopier meldingen og åpne ${name}`,
    copyInto: (name) => `Kopier til ${name}`,
    phoneNote: (name) => `${name} kobles til fra appen på en datamaskin. Åpne denne siden der for å legge til MCPEmails.`,
    fieldName: 'Navn',
    fieldUrl: 'Server-URL',
    fieldPrompt: 'Melding',
    fieldJson: 'JSON-konfigurasjon',
    kimiPrompt: 'Hjelp meg å lage en plugin. Kravet eller kilden er: {url} (ekstern MCP-server, Streamable HTTP, OAuth-innlogging, ingen API-nøkkel). Gi den navnet MCPEmails og legg den til i mine personlige plugins.',
    kimiAfter: 'Kimi åpnes med meldingen skrevet inn. Velg K3.2 Flash i modellmenyen og send, klikk Install på kortet i svaret, og godkjenn hos MCPEmails.',
    kimiNote: 'Innloggingsvinduet lukkes etter to minutter, så opprett kontoen og koble til innboksen din først.',
    geminiAfter: 'Gemini åpner skjemaet for en ny server med URL-en fylt inn. Fortsett der og logg inn på MCPEmails.',
    geminiNote: 'Googles hjelpeside nevner personlige kontoer for voksne i USA, på engelsk, med History slått på. Valget vises også for mange kontoer andre steder. Hvis skjemaet ikke åpnes, velger du Customize, så Connectors, så + Custom, og limer inn URL-en. Mangler + Custom, har det ikke kommet til kontoen din ennå.',
    chatgptPrompt: 'Hvilke e-poster fra de siste dagene trenger fortsatt svar fra meg?',
    chatgptAfter: `ChatGPT åpner pluginen vår med et første spørsmål skrevet inn. I ChatGPT heter pluginen ${CHATGPT_APP_NAME}. Installer den eller koble den til, og logg inn på MCPEmails.`,
    chatgptAlt: 'Åpne bare pluginsiden',
    grokAfter: 'I Grok velger du New Connector og så Custom. Skriv inn navnet, lim inn URL-en og velg Add MCP. Logg deretter inn på MCPEmails.',
    perplexityAfter: 'I Perplexity velger du Add custom og så Add MCP connector. Skriv inn navnet, lim inn URL-en, kryss av i boksen om risiko og velg Add as plugin. Velg deretter Connect og logg inn på MCPEmails.',
    perplexityNote: 'Egendefinerte koblinger krever et betalt Perplexity-abonnement. Logg inn på den kontoen først.',
    museAfter: 'Muse åpnes med meldingen skrevet inn. Send den. Muse svarer med en lenke for å logge inn på MCPEmails.',
    workbuddyPrompt: `Legg til en ekstern MCP-kobling for meg. Navn: ${INSTALL_SERVER_ID}. URL: {url}. Type: streamableHttp, OAuth-innlogging, ingen API-nøkkel. Behold de andre koblingene mine. Si fra når den er tilkoblet.`,
    workbuddyAfter: 'Lim inn meldingen i en ny oppgave i WorkBuddy og send den. Vil du gjøre det selv, åpner du Connectors, velger Custom Connector og limer inn JSON-en i MCP-konfigurasjonen. Koble til, godkjenn innloggingen til MCPEmails og start en ny oppgave.',
    doubaoAfter: 'Opprett en egendefinert kobling i skrivebordsappen med dette navnet og denne URL-en. Velg HTTP som transport og la headerne stå tomme. Lagre, autoriser og logg inn på MCPEmails.',
    deepseekAfter: 'I DeepSeek Harness åpner du Plugins og slår på Connectors under Experimental plugins. Trykk + og velg Add MCP server. Skriv navnet med små bokstaver, lim inn URL-en og sett Authentication til OAuth. Lagre, velg Connect og logg inn på MCPEmails.',
    qwenworkAfter: 'I QwenWork åpner du Extensions og så Connectors. Velg Add og så Paste JSON configuration. Lim inn dette og velg Import. Logg inn på MCPEmails i nettleseren, og start en ny samtale.',
    qwenAfter: 'I skrivebordsappen Qwen Chat åpner du Settings, så MCP, så My MCP. Velg Add MCP og så Add using JSON, og lim inn dette. Bytt ut mcpe_YOUR_API_KEY med en API-nøkkel fra MCPEmails-dashbordet, og velg Save and enable.',
    qwenCodeNote: `Start deretter qwen, skriv /mcp, velg ${INSTALL_SERVER_ID} og så Authenticate, og logg inn på MCPEmails i nettleseren.`,
    traeNote: 'Hvis TRAE ikke åpnes, legger du til en MCP-server manuelt i innstillingene og limer inn denne JSON-en.',
    cherryStudioAfter: 'I Cherry Studio åpner du Settings, så MCP, så MCP Servers. Velg Add og så Import from JSON, og lim inn dette. Velg Trust and Connect, og logg inn på MCPEmails i nettleseren.',
    githubCopilotLabel: 'Installer i GitHub Copilot-appen',
    githubCopilotAfter: 'Appen åpnes med opplysningene om MCPEmails fylt inn. Bekreft, og logg inn på MCPEmails i nettleseren. VS Code og Visual Studio har egne lenker:',
    githubCopilotNote: 'I Visual Studio er de nye verktøyene slått av i starten. Slå dem på i verktøyvelgeren i Copilot Chat.',
    copilotCliNote: `Start deretter copilot, skriv /mcp auth ${INSTALL_SERVER_ID} og logg inn på MCPEmails i nettleseren.`,
    grokBotPrompt: 'Legg til denne MCP-serveren som en egendefinert kobling med navnet MCPEmails: {url}',
    grokBotLabel: 'Åpne i Grok Bot',
    grokBotAfter: 'På siden som åpnes, velger du Open in Grok Bot. Appen åpnes med meldingen skrevet inn. Send den, og logg inn på MCPEmails når boten ber deg autorisere.',
    grokBotNote: 'Lenken krever at Grok Bot-appen er installert og innlogget. Grok Bot er en del av de betalte abonnementene Premium, Super og Ultra.',
    musePrompt: 'Lag en egendefinert kobling med navnet MCPEmails til den eksterne MCP-serveren på {url} med Streamable HTTP og OAuth. Vis meg innloggingslenken. Når tilkoblingen er klar, vis innboksene mine uten å åpne eller endre e-post.',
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
    musePrompt: '请创建一个名为 MCPEmails 的自定义连接器，连接远程 MCP 服务器 {url}，使用 Streamable HTTP 和 OAuth。请给我登录链接。连接后，只列出我的邮箱，不要打开或改动任何邮件。',
    open: (name) => `打开${zhLead(name)}`,
    useSite: (site) => `改用 ${site}`,
    copyUrlAndOpen: (name) => `复制地址并打开${zhLead(name)}`,
    copyPromptAndOpen: (name) => `复制提示词并打开${zhLead(name)}`,
    copyInto: (name) => `复制到${zhLead(name)}`,
    phoneNote: (name) => `${zhTrail(name)}要在电脑上的应用里连接。请在电脑上打开本页，再添加 MCPEmails。`,
    fieldName: '名称',
    fieldUrl: '服务器地址',
    fieldPrompt: '提示词',
    fieldJson: 'JSON 配置',
    kimiPrompt: '请帮我创建插件，需求或来源是：{url}（远程 MCP 服务，Streamable HTTP，OAuth 登录，不需要 API Key）。插件名称用 MCPEmails，并登记到我的个人插件。',
    kimiAfter: 'Kimi 打开后，提示词已经填在输入框里：在模型菜单里选 K3.2 Flash 再发送。点击回复末尾卡片上的“安装”，然后在 MCPEmails 页面确认授权；授权窗口没有自己弹出时，点击“连接”。',
    kimiNote: '授权窗口 2 分钟后会关闭，请先注册账户并连接邮箱。',
    geminiAfter: 'Gemini 会打开添加服务器的表单，地址已经填好。在那里继续，然后登录 MCPEmails。',
    geminiNote: 'Google 帮助页面列出的条件是：身在美国、成年、个人账户、英语界面、开启 History。其他地区的很多账户也能看到这个选项。如果表单没有打开，请进入“Customize”→“Connectors”→“+ Custom”，再粘贴地址。没有“+ Custom”，说明这个功能还没有向你的账户开放。',
    chatgptPrompt: '最近几天的邮件里，哪些还需要我回复？',
    chatgptAfter: `ChatGPT 会打开我们的插件，输入框里已经填好第一个问题。在 ChatGPT 中，这个插件叫 ${CHATGPT_APP_NAME}。安装或连接后，登录 MCPEmails。`,
    chatgptAlt: '只打开插件页面',
    grokAfter: '在 Grok 中点击“New Connector”，选择“Custom”。填入名称，粘贴地址，点击“Add MCP”，然后登录 MCPEmails。',
    perplexityAfter: '在 Perplexity 中点击“Add custom”，选择“Add MCP connector”。填入名称，粘贴地址，勾选风险提示，点击“Add as plugin”。然后点击“Connect”，登录 MCPEmails。',
    perplexityNote: '自定义连接器需要 Perplexity 付费套餐，请先登录对应的账户。',
    museAfter: 'Muse 打开后，提示词已经填在输入框里，直接发送。Muse 会回复一个链接，点击后登录 MCPEmails。',
    workbuddyPrompt: `请帮我添加一个远程 MCP 连接器。名称：${INSTALL_SERVER_ID}。地址：{url}。类型：streamableHttp，用 OAuth 登录授权，不需要 API Key。请保留我已有的其他连接器配置，不要覆盖。完成后告诉我是否连接成功。`,
    workbuddyAfter: '把提示词粘贴到 WorkBuddy 的新任务中并发送。也可以手动添加：在“专家·技能·连接器”的“连接器”页签点击“自定义连接器”，或者进入“插件”→“MCP 服务器”→“配置 MCP”，粘贴这段 JSON。提示需要信任确认时点击“信任”，状态显示“需要认证”时点击“连接”，在浏览器中确认授权，然后新建任务。',
    doubaoAfter: '在豆包工作电脑版的“插件·技能·伙伴”页面点击“+ 添加”，选择“新建自定义连接器”，填入这里的名称和地址。传输类型选 HTTP，自定义 Headers 留空。点击“保存”，再点击“去授权”，登录 MCPEmails。',
    deepseekAfter: '在 DeepSeek Harness 中打开“插件”，在“实验性插件”下开启“连接器”。点击 +，选择“添加 MCP 服务器”，名称用小写，粘贴地址，认证选 OAuth。点击“保存”，再点击“连接”，登录 MCPEmails。',
    qwenworkAfter: '在千问办公中进入“扩展”→“连接器”，点击“+ 添加”，选择“粘贴 JSON 配置”。粘贴这段配置，点击“导入”。在浏览器中登录 MCPEmails，然后新建对话。',
    qwenAfter: '在千问电脑版中点击“连接”，再点击“添加”，选择“粘贴JSON配置”，粘贴这段配置。把 mcpe_YOUR_API_KEY 换成你在 MCPEmails 控制台创建的 API 密钥，然后点击“导入”。',
    qwenCodeNote: `然后启动 qwen，输入 /mcp，选择 ${INSTALL_SERVER_ID}，再选择“认证”，在浏览器中登录 MCPEmails。`,
    traeNote: '如果 TRAE 没有打开，请在 TRAE 的设置中手动添加 MCP 服务器，并粘贴这段 JSON。',
    cherryStudioAfter: '在 Cherry Studio 中打开“设置”→“MCP”→“MCP 服务器”，点击“添加”，选择“从 JSON 导入”，粘贴这段配置。点击“信任并连接”，在浏览器中登录 MCPEmails。',
    githubCopilotLabel: '在 GitHub Copilot 应用中安装',
    githubCopilotAfter: '应用打开后，MCPEmails 已经填好。确认后，在浏览器中登录 MCPEmails。VS Code 和 Visual Studio 有各自的链接：',
    githubCopilotNote: 'Visual Studio 里，新工具默认是关闭的。请在 Copilot Chat 的工具选择器中开启。',
    copilotCliNote: `然后启动 copilot，输入 /mcp auth ${INSTALL_SERVER_ID}，在浏览器中登录 MCPEmails。`,
    // No grokBotPrompt: /docs/grok-bot has no page in this language, so the English one is sent.
    grokBotLabel: '在 Grok Bot 中打开',
    grokBotAfter: '在打开的页面上点击“Open in Grok Bot”，应用打开后，提示词已经填在输入框里。发送后，Bot 要求授权时登录 MCPEmails。',
    grokBotNote: '打开这个链接前，请先安装并登录 Grok Bot 应用。Grok Bot 包含在 Premium、Super 和 Ultra 付费套餐中。',
  },
};

function baseLocale(locale) {
  const base = typeof locale === 'string' ? locale.toLowerCase().split(/[-_]/)[0] : 'en';
  return LOCALES.includes(base) ? base : 'en';
}

const copyFor = (locale) => ({ ...COPY.en, ...COPY[baseLocale(locale)] });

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
  return `${insiders ? 'vscode-insiders' : 'vscode'}:mcp/install?${serverJson(url)}`;
}

/** The server as the VS Code, Visual Studio and GitHub Copilot app links carry it. */
const serverJson = (url) => encodeURIComponent(JSON.stringify({ name: INSTALL_SERVER_ID, type: 'http', url }));

const COPILOT_APP_LAUNCH = 'https://github.com/copilot/app/launch';
const COPILOT_APP_INSTALL = 'ghapp://mcp/install';

/** The GitHub Copilot app, through github.com, which opens the app link inside. */
export function githubCopilotInstallHref(url = MCP_URL) {
  return `${COPILOT_APP_LAUNCH}?open=${encodeURIComponent(`${COPILOT_APP_INSTALL}?${serverJson(url)}`)}`;
}

/** Visual Studio, through Microsoft's redirect to its own app link. */
export function visualStudioInstallHref(url = MCP_URL) {
  return `https://vs-open.link/mcp-install?${serverJson(url)}`;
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

const KIMI_SITES = Object.freeze({ international: 'www.kimi.ai', china: 'www.kimi.com' });

/** Kimi with a message typed into the chat box (not sent). */
export function kimiInstallHref(prompt, { china = false } = {}) {
  return `https://${china ? KIMI_SITES.china : KIMI_SITES.international}/?prefill_prompt=${encodeURIComponent(prompt)}`;
}

const MUSE_CHAT = 'https://muse.ai/';

/** Muse with a message typed into the chat box (not sent). */
export function museInstallHref(prompt) {
  return `${MUSE_CHAT}?prompt=${encodeURIComponent(prompt)}`;
}

const GROK_BOT_PROMPT = 'https://cursor.com/grok-bot/link/v1/prompt';

/** Grok Bot with a message typed into the chat box (not sent). */
export function grokBotInstallHref(prompt) {
  return `${GROK_BOT_PROMPT}?text=${encodeURIComponent(prompt)}`;
}

/** The Gemini app's "Connect to an MCP server" form, with the URL filled in. */
export function geminiInstallHref(url = MCP_URL) {
  return `https://gemini.google.com/customize/connectors?mcp_url=${encodeURIComponent(url)}`;
}

/** Our ChatGPT listing: install first, then a chat with `prompt` typed in. */
export function chatgptInstallHref(prompt) {
  return `${CHATGPT_DIRECTORY_LISTING_URL}?install&prompt=${encodeURIComponent(prompt)}`;
}

/** TRAE import link. The China edition is a separate app with its own scheme. */
export function traeInstallHref(url = MCP_URL, { china = false } = {}) {
  const config = encodeURIComponent(b64(JSON.stringify({ url })));
  return `${china ? 'trae-cn' : 'trae'}://trae.ai-ide/mcp-import?type=http&name=${INSTALL_SERVER_ID}&config=${config}`;
}

/** Terminal one-liners, keyed by canonical slug. */
export const INSTALL_COMMANDS = Object.freeze({
  'claude-code': (url) => `claude mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
  codex: (url) => `codex mcp add ${INSTALL_SERVER_ID} --url ${url}`,
  'gemini-cli': (url) => `gemini mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
  'qwen-code': (url) => `qwen mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
  'copilot-cli': (url) => `copilot mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
  // The terminal tools of WorkBuddy, Grok and Perplexity: a second way in on
  // those pages (`fallbackCommand` in clients.mjs), not their install action.
  codebuddy: (url) => `codebuddy mcp add --scope user --transport http ${INSTALL_SERVER_ID} ${url}`,
  grok: (url) => `grok mcp add --transport http ${INSTALL_SERVER_ID} ${url}`,
  perplexity: (url) => `perplexity computer connectors create "${INSTALL_DISPLAY_NAME}" --url ${url}`,
});

// `gemini` is the Gemini app; the CLI is `gemini-cli` or `gemini_cli`.
const ALIASES = Object.freeze({
  claude_code: 'claude-code',
  gemini_cli: 'gemini-cli',
  cowork: 'claude',
  code: 'vscode',
  'vs-code': 'vscode',
  qwen_code: 'qwen-code',
  cherry_studio: 'cherry-studio',
});

/** Canonical slug for any id the dashboard, onboarding or /docs uses. */
export function installSlug(clientSlug) {
  if (typeof clientSlug !== 'string') return null;
  const s = clientSlug.trim().toLowerCase();
  return ALIASES[s] ?? s;
}

/** Every slug that has an install action, canonical form. */
export const INSTALLABLE_CLIENTS = Object.freeze([
  'claude', 'cursor', 'vscode', 'goose', 'claude-code', 'codex', 'gemini-cli', 'chatgpt',
  'gemini', 'grok', 'grok-bot', 'perplexity', 'muse', 'github-copilot', 'copilot-cli',
  'kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen-code', 'trae', 'cherry-studio',
]);

/**
 * The install action for a client, or null when it has none (then show the
 * manual steps only).
 *
 * @param {string} clientSlug  e.g. 'claude', 'cursor', 'claude_code', 'gemini-cli'
 * @param {{ locale?: string, mcpUrl?: string }} [opts]
 * @returns {null | { client: string, kind: 'link'|'command'|'copy'|'steps', href?: string, command?: string,
 *   stepsKey?: string, label: string, after?: string, note?: string, config?: string,
 *   alt?: { href: string, label: string }, more?: { href: string, label: string }[],
 *   copy?: { key: string, label: string, value: string, code: boolean }[],
 *   openLabel?: string, copyOnOpen?: string, desktop?: boolean, phoneNote?: string }}
 */
export function getInstallAction(clientSlug, { locale = 'en', mcpUrl = MCP_URL } = {}) {
  const slug = installSlug(clientSlug);
  const c = copyFor(locale);
  const china = baseLocale(locale) === 'zh';
  const nameField = (value) => ({ key: 'name', label: c.fieldName, value, code: true });
  const urlField = { key: 'url', label: c.fieldUrl, value: mcpUrl, code: true };
  const jsonField = (server) => ({
    key: 'json',
    label: c.fieldJson,
    value: JSON.stringify({ mcpServers: { [INSTALL_SERVER_ID]: server } }, null, 2),
    code: true,
  });
  const promptField = (text) => ({ key: 'prompt', label: c.fieldPrompt, value: text.replaceAll('{url}', mcpUrl), code: false });
  /** Values to paste into a desktop app that no page of ours can open. */
  const pasteInto = (name, copy, after) => ({
    client: slug, kind: 'copy', label: c.copyInto(name), copy, after, desktop: true, phoneNote: c.phoneNote(name),
  });
  const localName = (name) => LOCAL_NAMES[baseLocale(locale)]?.[slug] ?? name;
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
    case 'github-copilot':
      return {
        client: 'github-copilot',
        kind: 'link',
        href: githubCopilotInstallHref(mcpUrl),
        label: c.githubCopilotLabel,
        after: c.githubCopilotAfter,
        note: c.githubCopilotNote,
        more: [
          { href: vscodeInstallHref(mcpUrl), label: c.installIn('VS Code') },
          { href: visualStudioInstallHref(mcpUrl), label: c.installIn('Visual Studio') },
        ],
        desktop: true,
        phoneNote: c.phoneNote('GitHub Copilot'),
      };
    case 'goose':
      return { client: 'goose', kind: 'link', href: gooseInstallHref(mcpUrl), label: c.addTo('Goose'), note: c.gooseNote };
    case 'claude-code':
    case 'codex':
    case 'gemini-cli':
    case 'copilot-cli':
    case 'qwen-code': {
      const action = { client: slug, kind: 'command', command: INSTALL_COMMANDS[slug](mcpUrl), label: c.command };
      if (slug === 'claude-code') return { ...action, note: c.claudeCodeNote };
      if (slug === 'codex') return { ...action, note: c.codexNote };
      if (slug === 'copilot-cli') return { ...action, note: c.copilotCliNote };
      if (slug === 'qwen-code') return { ...action, note: c.qwenCodeNote };
      return action;
    }
    case 'chatgpt':
      if (mcpUrl !== PRODUCTION_MCP_URL) return { client: 'chatgpt', kind: 'steps', stepsKey: 'clients.chatgpt', label: c.steps };
      return {
        client: 'chatgpt',
        kind: 'link',
        href: chatgptInstallHref(c.chatgptPrompt),
        label: c.addTo('ChatGPT'),
        after: c.chatgptAfter,
        alt: { href: CHATGPT_DIRECTORY_LISTING_URL, label: c.chatgptAlt },
      };
    case 'gemini':
      return {
        client: 'gemini', kind: 'link', href: geminiInstallHref(mcpUrl), label: c.addTo('Gemini'), after: c.geminiAfter, note: c.geminiNote, copy: [urlField],
      };
    case 'grok':
      return {
        client: 'grok',
        kind: 'copy',
        href: 'https://grok.com/connectors',
        label: c.open('Grok'),
        openLabel: c.copyUrlAndOpen('Grok'),
        copyOnOpen: mcpUrl,
        copy: [nameField(INSTALL_DISPLAY_NAME), urlField],
        after: c.grokAfter,
      };
    case 'grok-bot':
      return {
        client: 'grok-bot',
        kind: 'link',
        href: grokBotInstallHref(c.grokBotPrompt.replaceAll('{url}', mcpUrl)),
        label: c.grokBotLabel,
        after: c.grokBotAfter,
        note: c.grokBotNote,
      };
    case 'perplexity':
      return {
        client: 'perplexity',
        kind: 'copy',
        href: 'https://www.perplexity.ai/plugins',
        label: c.open('Perplexity'),
        openLabel: c.copyUrlAndOpen('Perplexity'),
        copyOnOpen: mcpUrl,
        copy: [nameField(INSTALL_DISPLAY_NAME), urlField],
        after: c.perplexityAfter,
        note: c.perplexityNote,
      };
    case 'muse': {
      const prompt = promptField(c.musePrompt);
      return {
        client: 'muse',
        kind: 'link',
        href: museInstallHref(prompt.value),
        label: c.addTo('Muse'),
        copy: [prompt],
        after: c.museAfter,
      };
    }
    case 'kimi': {
      const prompt = promptField(c.kimiPrompt);
      return {
        client: 'kimi',
        kind: 'link',
        href: kimiInstallHref(prompt.value, { china }),
        label: c.addTo('Kimi'),
        after: c.kimiAfter,
        note: c.kimiNote,
        alt: { href: kimiInstallHref(prompt.value, { china: !china }), label: c.useSite(china ? 'kimi.ai' : 'kimi.com') },
        copy: [prompt, urlField],
      };
    }
    case 'trae': {
      const editions = [
        { href: traeInstallHref(mcpUrl), label: c.addTo('TRAE') },
        { href: traeInstallHref(mcpUrl, { china: true }), label: c.addTo('TRAE CN') },
      ];
      const [first, alt] = china ? editions.reverse() : editions;
      return {
        client: 'trae', kind: 'link', ...first, alt, note: c.traeNote, copy: [jsonField({ url: mcpUrl })], desktop: true, phoneNote: c.phoneNote('TRAE'),
      };
    }
    case 'workbuddy':
      return pasteInto('WorkBuddy', [promptField(c.workbuddyPrompt), jsonField({ type: 'streamableHttp', url: mcpUrl })], c.workbuddyAfter);
    case 'doubao':
      return pasteInto(localName('Doubao'), [nameField(INSTALL_SERVER_ID), urlField], c.doubaoAfter);
    case 'deepseek':
      return pasteInto('DeepSeek Harness', [nameField(INSTALL_SERVER_ID), urlField], c.deepseekAfter);
    case 'qwenwork':
      return pasteInto(localName('QwenWork'), [jsonField({ type: 'streamable-http', url: mcpUrl })], c.qwenworkAfter);
    case 'qwen':
      return pasteInto(localName('Qwen'), [jsonField({
        type: 'streamable-http', url: mcpUrl, headers: { Authorization: 'Bearer mcpe_YOUR_API_KEY' },
      })], c.qwenAfter);
    case 'cherry-studio':
      return pasteInto('Cherry Studio', [jsonField({ type: 'streamableHttp', url: mcpUrl })], c.cherryStudioAfter);
    default:
      return null;
  }
}

/**
 * The action the setup flow, the dashboard picker and the phone setup show.
 * Their client list is the older one: `gemini` is Gemini CLI there, ChatGPT
 * shows its steps, and Muse has a prompt of its own.
 *
 * @param {string} client  an onboarding client id
 * @param {{ locale?: string, mcpUrl?: string }} [options]
 */
export function setupInstallAction(client, options = {}) {
  if (client === 'muse') return null;
  if (client === 'chatgpt') {
    return { client: 'chatgpt', kind: 'steps', stepsKey: 'clients.chatgpt', label: copyFor(options.locale ?? 'en').steps };
  }
  return getInstallAction(client === 'gemini' ? 'gemini_cli' : client, options);
}

/**
 * The install action a public /docs/<slug> page shows in its hero, or null.
 * Not the 'steps' kind: those are already the page itself.
 */
export function docsPageInstallAction(docsSlug, opts) {
  const action = getInstallAction(docsSlug, opts);
  return action && action.kind !== 'steps' ? action : null;
}

/** The one MCP URL written in a text a reader copies or sends, or null when there is none or two differ. */
function urlInText(text) {
  // Ends at a quote, bracket or the first non-ASCII character (Chinese writes no space after a URL).
  const found = new Set((text.match(/https?:\/\/[^\s"'<>()\u0080-\uffff]+/g) ?? []).map((u) => u.replace(/[.,;:]+$/, '')));
  return found.size === 1 ? [...found][0] : null;
}

/**
 * The MCP URL a link, command or set of copied values installs, read back out of it. The tests and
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
    if (action.kind === 'copy') return urlInText(action.copy.map((f) => f.value).join('\n'));
    if (action.kind !== 'link') return null;
    const href = action.href;
    // The listing has no server URL in it: OpenAI connects it to production.
    if (href === CHATGPT_DIRECTORY_LISTING_URL || href.startsWith(`${CHATGPT_DIRECTORY_LISTING_URL}?`)) return PRODUCTION_MCP_URL;
    if (Object.values(KIMI_SITES).some((host) => href.startsWith(`https://${host}/?`))) {
      return urlInText(new URL(href).searchParams.get('prefill_prompt') ?? '');
    }
    if (href.startsWith('https://gemini.google.com/')) return new URL(href).searchParams.get('mcp_url');
    if (/^trae(-cn)?:\/\//.test(href)) return JSON.parse(unb64(new URL(href).searchParams.get('config'))).url ?? null;
    if (href.startsWith('https://claude.ai/')) return new URL(href).searchParams.get('connectorUrl');
    if (href.startsWith('cursor://')) {
      const config = href.match(/[?&]config=([^&]+)/)?.[1];
      return config ? JSON.parse(unb64(config)).url ?? null : null;
    }
    if (/^(vscode(-insiders)?:mcp\/install|https:\/\/vs-open\.link\/mcp-install)\?/.test(href)) {
      return JSON.parse(decodeURIComponent(href.slice(href.indexOf('?') + 1))).url ?? null;
    }
    // The page a link opens, compared whole and not by how the link starts.
    const [page] = href.split('?');
    if (page === COPILOT_APP_LAUNCH) {
      const [app, server] = (new URL(href).searchParams.get('open') ?? '').split('?');
      return app === COPILOT_APP_INSTALL ? JSON.parse(decodeURIComponent(server)).url ?? null : null;
    }
    if (page === GROK_BOT_PROMPT) return urlInText(new URL(href).searchParams.get('text') ?? '');
    if (page === MUSE_CHAT) return urlInText(new URL(href).searchParams.get('prompt') ?? '');
    if (href.startsWith('goose://')) return new URL(href).searchParams.get('url');
  } catch {
    return null;
  }
  return null;
}
