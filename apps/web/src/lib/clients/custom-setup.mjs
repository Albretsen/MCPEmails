import { PRODUCTION_MCP_URL } from './mcp-url.mjs';

// The directory listing always connects to production. Other endpoints need
// a custom plugin. Both setup surfaces use the same steps and the live URL.
// https://help.openai.com/en/articles/12584461
// https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/
const instructions = {
  en: [
    'In ChatGPT on the web, open Plugins and choose + → Add custom MCP server. Name it MCPEmails.',
    'Under Connection, paste the MCP server URL and choose OAuth.',
    'Review the warning. If you agree, check the box and select Create as a plugin. Review the tools and install the plugin. In a new chat, type @ and select it. Sign in to MCPEmails when prompted.',
    'If the + option is missing, check your plan or ask your workspace admin for access.',
  ],
  nb: [
    'Åpne Plugins i nettversjonen av ChatGPT og velg + → Add custom MCP server. Gi den navnet MCPEmails.',
    'Lim inn URL-en til MCP-serveren under Connection og velg OAuth.',
    'Les advarselen. Hvis du godtar den, merk av og velg Create as a plugin. Sjekk verktøyene og installer pluginen. Skriv @ i en ny chat og velg pluginen. Logg inn på MCPEmails når du blir bedt om det.',
    'Mangler plussknappen? Sjekk abonnementet ditt eller be administratoren om tilgang.',
  ],
  de: [
    'Öffnen Sie in ChatGPT im Browser Plugins und wählen Sie + → Add custom MCP server. Geben Sie MCPEmails als Namen ein.',
    'Fügen Sie unter Connection die MCP-Server-URL ein und wählen Sie OAuth.',
    'Lesen Sie die Warnung. Bei Zustimmung setzen Sie das Häkchen und wählen Create as a plugin. Prüfen Sie die Tools und installieren Sie das Plugin. Tippen Sie in einem neuen Chat @ und wählen Sie es aus. Melden Sie sich bei Aufforderung bei MCPEmails an.',
    'Fehlt das Pluszeichen? Prüfen Sie Ihren Tarif oder bitten Sie die Administration Ihres Arbeitsbereichs um Zugriff.',
  ],
  fr: [
    'Dans ChatGPT sur le Web, ouvrez Plugins et choisissez + → Add custom MCP server. Nommez-le MCPEmails.',
    'Sous Connection, collez l’URL du serveur MCP et choisissez OAuth.',
    'Lisez la mise en garde. Si vous acceptez, cochez la case et choisissez Create as a plugin. Vérifiez les outils et installez le plugin. Dans une nouvelle conversation, tapez @ et sélectionnez le plugin. Connectez-vous à MCPEmails sur demande.',
    'Si le bouton + manque, vérifiez votre abonnement ou demandez l’accès à votre administrateur.',
  ],
  es: [
    'En ChatGPT en la web, abre Plugins y elige + → Add custom MCP server. Ponle el nombre MCPEmails.',
    'En Connection, pega la URL del servidor MCP y elige OAuth.',
    'Lee el aviso. Si estás de acuerdo, marca la casilla y elige Create as a plugin. Revisa las herramientas e instala el plugin. En un chat nuevo, escribe @ y selecciónalo. Inicia sesión en MCPEmails cuando se solicite.',
    'Si no aparece el botón +, revisa tu plan o pide acceso al administrador de tu espacio.',
  ],
  pt: [
    'No ChatGPT na web, abra Plugins e escolha + → Add custom MCP server. Dê o nome MCPEmails.',
    'Em Connection, cole a URL do servidor MCP e escolha OAuth.',
    'Leia o aviso. Se concordar, marque a caixa e escolha Create as a plugin. Confira as ferramentas e instale o plugin. Em um novo chat, digite @ e selecione o plugin. Entre no MCPEmails quando solicitado.',
    'Se o botão + não aparecer, confira seu plano ou peça acesso ao administrador do espaço.',
  ],
  it: [
    'In ChatGPT sul web, apri Plugins e scegli + → Add custom MCP server. Inserisci MCPEmails come nome.',
    'In Connection, incolla l’URL del server MCP e scegli OAuth.',
    'Leggi l’avviso. Se accetti, spunta la casella e scegli Create as a plugin. Controlla gli strumenti e installa il plugin. In una nuova chat digita @ e selezionalo. Accedi a MCPEmails quando richiesto.',
    'Se il pulsante + non compare, verifica il piano o chiedi accesso all’amministratore dello spazio.',
  ],
  ja: [
    'ブラウザで ChatGPT の Plugins を開き、+ → Add custom MCP server を選んで、名前に MCPEmails と入力します。',
    'Connection に MCP サーバーの URL を貼り付け、OAuth を選びます。',
    '警告を読み、同意する場合はチェックを入れて Create as a plugin を選びます。ツールを確認し、プラグインをインストールします。新しいチャットで @ を入力し、プラグインを選択します。求められたら MCPEmails にログインします。',
    '＋ボタンがない場合は、プランを確認するか、ワークスペースの管理者にアクセスを依頼してください。',
  ],
  ko: [
    '웹에서 ChatGPT의 Plugins를 열고 + → Add custom MCP server를 선택하세요. 이름에 MCPEmails를 입력하세요.',
    'Connection에 MCP 서버 URL을 붙여넣고 OAuth를 선택하세요.',
    '경고를 읽고 동의하면 확인란을 선택하고 Create as a plugin을 누르세요. 도구를 확인하고 플러그인을 설치하세요. 새 채팅에서 @를 입력하고 플러그인을 선택하세요. 메시지가 표시되면 MCPEmails에 로그인하세요.',
    '+ 버튼이 없으면 요금제를 확인하거나 워크스페이스 관리자에게 권한을 요청하세요.',
  ],
  zh: [
    '在网页版 ChatGPT 中打开 Plugins，选择 + → Add custom MCP server，名称填写 MCPEmails。',
    '在 Connection 下粘贴 MCP 服务器网址，选择 OAuth。',
    '阅读警告。如果同意，请勾选复选框并选择 Create as a plugin。检查工具并安装插件。在新聊天中输入 @ 并选择插件。出现提示时登录 MCPEmails。',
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
    steps: [process.env.EXPO_PUBLIC_MOBILE_PROFILE !== 'production-release' && mcpUrl === 'https://staging.mcpemails.com/api/mcp'
      ? copy[0].replace('MCPEmails', 'MCPEmails STAGING') : copy[0], copy[1], copy[2]],
    note: copy[3],
  };
}
