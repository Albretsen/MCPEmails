import { PRODUCTION_MCP_URL } from './mcp-url.mjs';

// The directory listing always connects to production. Other endpoints need
// a custom plugin. Both setup surfaces use the same steps and the live URL.
// https://help.openai.com/en/articles/12584461
const instructions = {
  en: [
    'In ChatGPT on the web, open Plugins and choose + → Add custom MCP server. Name it MCPEmails.',
    'Under Connection, paste the MCP server URL and choose OAuth.',
    'Review the warning. If you agree, select Create as a plugin, review the tools and sign in to MCPEmails.',
    'If the + option is missing, check your plan or ask your workspace admin for access.',
  ],
  nb: [
    'Åpne Plugins i nettversjonen av ChatGPT og velg + → Add custom MCP server. Gi den navnet MCPEmails.',
    'Lim inn URL-en til MCP-serveren under Connection og velg OAuth.',
    'Les advarselen. Hvis du godtar vilkårene, velger du Create as a plugin, sjekker verktøyene og logger inn på MCPEmails.',
    'Mangler plussknappen? Sjekk abonnementet ditt eller be administratoren om tilgang.',
  ],
  de: [
    'Öffnen Sie in ChatGPT im Browser Plugins und wählen Sie + → Add custom MCP server. Geben Sie MCPEmails als Namen ein.',
    'Fügen Sie unter Connection die MCP-Server-URL ein und wählen Sie OAuth.',
    'Lesen Sie den Warnhinweis. Wenn Sie zustimmen, wählen Sie Create as a plugin, prüfen Sie die Tools und melden Sie sich bei MCPEmails an.',
    'Fehlt das Pluszeichen? Prüfen Sie Ihren Tarif oder bitten Sie die Administration Ihres Arbeitsbereichs um Zugriff.',
  ],
  fr: [
    'Dans ChatGPT sur le Web, ouvrez Plugins et choisissez + → Add custom MCP server. Nommez-le MCPEmails.',
    'Sous Connection, collez l’URL du serveur MCP et choisissez OAuth.',
    'Lisez l’avertissement. Si vous acceptez, choisissez Create as a plugin, vérifiez les outils et connectez-vous à MCPEmails.',
    'Si le bouton + manque, vérifiez votre abonnement ou demandez l’accès à votre administrateur.',
  ],
  es: [
    'En ChatGPT en la web, abre Plugins y elige + → Add custom MCP server. Ponle el nombre MCPEmails.',
    'En Connection, pega la URL del servidor MCP y elige OAuth.',
    'Lee el aviso. Si estás de acuerdo, selecciona Create as a plugin, revisa las herramientas e inicia sesión en MCPEmails.',
    'Si no aparece el botón +, revisa tu plan o pide acceso al administrador de tu espacio.',
  ],
  pt: [
    'No ChatGPT na web, abra Plugins e escolha + → Add custom MCP server. Dê o nome MCPEmails.',
    'Em Connection, cole a URL do servidor MCP e escolha OAuth.',
    'Leia o aviso. Se concordar, escolha Create as a plugin, confira as ferramentas e entre no MCPEmails.',
    'Se o botão + não aparecer, confira seu plano ou peça acesso ao administrador do espaço.',
  ],
  it: [
    'In ChatGPT sul web, apri Plugins e scegli + → Add custom MCP server. Inserisci MCPEmails come nome.',
    'In Connection, incolla l’URL del server MCP e scegli OAuth.',
    'Leggi l’avviso. Se accetti, scegli Create as a plugin, verifica gli strumenti e accedi a MCPEmails.',
    'Se il pulsante + non compare, verifica il piano o chiedi accesso all’amministratore dello spazio.',
  ],
  ja: [
    'ブラウザで ChatGPT の Plugins を開き、+ → Add custom MCP server を選んで、名前に MCPEmails と入力します。',
    'Connection に MCP サーバーの URL を貼り付け、OAuth を選びます。',
    '警告を読み、同意する場合は Create as a plugin を選び、ツールを確認して MCPEmails にログインします。',
    '＋ボタンがない場合は、プランを確認するか、ワークスペースの管理者にアクセスを依頼してください。',
  ],
  ko: [
    '웹에서 ChatGPT의 Plugins를 열고 + → Add custom MCP server를 선택하세요. 이름에 MCPEmails를 입력하세요.',
    'Connection에 MCP 서버 URL을 붙여넣고 OAuth를 선택하세요.',
    '경고를 읽고 동의하면 Create as a plugin을 선택한 다음 도구를 확인하고 MCPEmails에 로그인하세요.',
    '+ 버튼이 없으면 요금제를 확인하거나 워크스페이스 관리자에게 권한을 요청하세요.',
  ],
  zh: [
    '在网页版 ChatGPT 中打开 Plugins，选择 + → Add custom MCP server，名称填写 MCPEmails。',
    '在 Connection 下粘贴 MCP 服务器网址，选择 OAuth。',
    '阅读警告。如果同意，请选择 Create as a plugin，检查工具并登录 MCPEmails。',
    '如果没有 + 按钮，请检查套餐或向工作区管理员申请权限。',
  ],
};

export function customChatGPTSetup(client, mcpUrl, locale) {
  if (client !== 'chatgpt' || !mcpUrl || mcpUrl === PRODUCTION_MCP_URL) return null;
  const language = locale?.toLowerCase().split(/[-_]/)[0];
  const copy = instructions[language] ?? instructions.en;
  return {
    kind: 'link',
    client: 'chatgpt',
    href: 'https://chatgpt.com/plugins',
    label: 'ChatGPT Plugins ↗',
    guide: 'https://help.openai.com/en/articles/12584461',
    // Keep the name consistent with the installed-plugin recovery guide.
    steps: [mcpUrl === 'https://staging.mcpemails.com/api/mcp'
      ? copy[0].replace('MCPEmails', 'MCPEmails STAGING') : copy[0], copy[1], copy[2]],
    note: copy[3],
  };
}
