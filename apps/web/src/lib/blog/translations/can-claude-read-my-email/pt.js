const translation = {
  title: 'O Claude pode ler e enviar meus e-mails? Caixa por caixa',
  description:
    'Sim, no Gmail e no Outlook, com os conectores do Claude. Yahoo, iCloud, IMAP e vários provedores juntos exigem um servidor MCP.',
  coverAlt:
    'Claude lendo e enviando e-mails de caixas do Gmail, Microsoft 365, Yahoo, iCloud e IMAP',
  content: `**Sim. O Claude pode ler e enviar seus e-mails, de qualquer caixa de correio que você conectar a ele.** Gmail e Outlook se conectam pelos conectores próprios do Claude, que leem, pesquisam e enviam. Yahoo, iCloud, uma caixa da empresa em um servidor IMAP ou vários provedores em um só chat precisam de um servidor MCP como o MCPEmails.

| Sua caixa de correio | Como o Claude chega até ela | O Claude pode enviar? |
| --- | --- | --- |
| Gmail | Conector do Gmail do Claude | Sim. Por padrão, o Claude pergunta antes de cada envio |
| Outlook.com, Hotmail, Live | Conector do Microsoft 365 do Claude, nos planos Free, Pro, Max e Ultra | Sim, exceto mensagens com anexos |
| Microsoft 365 do trabalho ou da escola | Conector do Microsoft 365 do Claude, depois que um administrador aprova | Só depois que um administrador ativa as ferramentas de escrita, e não com anexos |
| Yahoo, iCloud, IMAP, domínio próprio | MCPEmails, adicionado ao Claude como conector personalizado | Sim, com o acesso que você conceder |
| Vários provedores em um só chat | MCPEmails | Sim, cada um do próprio endereço |

Esta página mostra em qual caso você se encaixa. As informações sobre os produtos da Anthropic e do Google foram lidas nas páginas oficiais de cada um em outubro de 2026 e conferidas de novo em dezembro de 2026. Esses produtos mudam com frequência, então cada seção traz o link da página em que se baseia.

**Ir para:** [Gmail](#gmail-o-conector-próprio-do-claude) · [Microsoft 365](#outlook-e-microsoft-365-contas-corporativas-e-contas-pessoais-nos-planos-individuais) · [O que os conectores nativos não cobrem](#o-que-os-conectores-nativos-não-cobrem) · [MCPEmails](#como-o-mcpemails-cobre-essa-lacuna) · [Envio](#o-claude-pode-enviar-e-mails) · [Perguntas frequentes](#perguntas-frequentes)

## Gmail: o conector próprio do Claude

O conector do Gmail aparece no diretório de conectores do Claude como feito pelo Google e roda no servidor MCP do Gmail do Google (\`gmailmcp.googleapis.com\`). Você o ativa nas configurações de conectores do Claude e entra com sua conta Google.

O que ele faz, segundo o [artigo de ajuda da Anthropic](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors) e a [página no diretório](https://claude.com/connectors/gmail):

- **Ler e pesquisar** seus e-mails com perguntas em linguagem natural, e ler conversas inteiras.
- **Escrever rascunhos, enviar, responder e encaminhar.** O artigo da Anthropic cita as quatro ações.
- **Organizar** com marcadores e mover mensagens ou conversas para a lixeira.
- **Perguntar antes.** Por padrão, o Claude pede sua aprovação antes de cada envio, resposta ou encaminhamento. No modo Auto, essas ações podem rodar sem pergunta, a menos que uma verificação automática as marque como arriscadas ou sua organização exija aprovação. Nos planos Team e Enterprise, um proprietário precisa primeiro ativar o conector para a organização, e é ele quem decide se os membros podem deixar essas ações rodarem sem pergunta.
- **Abrir anexos** de até cerca de 12 MB cada. Em um chat, isso exige que a execução de código e a criação de arquivos estejam ativadas.

Onde ele para:

- **Anexos grandes.** O Claude não consegue abrir um anexo do Gmail com mais de cerca de 12 MB, e a Anthropic diz que a abertura de anexos não está disponível em todas as organizações.
- **Mais de uma conta Google, em beta.** Desde 16 de dezembro de 2026, você pode abrir o Gmail em **Personalizar**, escolher **Add another account** (adicionar outra conta), e o Claude pesquisa em todas no mesmo chat. [O changelog da Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) lista isso para os planos individuais Free, Pro e Max.

O Google também [documenta o mesmo servidor MCP do Gmail](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) para outros clientes MCP. Você o configura no seu próprio projeto do Google Cloud, com o seu próprio cliente OAuth, e a lista de ferramentas agora inclui enviar, responder e encaminhar. Ele continua alcançando só o Gmail.

Se o Gmail é sua única caixa e o Claude é seu único app de IA, o conector nativo pode ser tudo de que você precisa.

## Outlook e Microsoft 365: contas corporativas, e contas pessoais nos planos individuais

O conector do Microsoft 365 no Claude lê e-mails do Outlook de contas corporativas e educacionais no tenant Microsoft 365 de uma empresa e, nos planos Free, Pro, Max e Ultra, de uma conta pessoal da Microsoft.

- **Leitura e pesquisa** cobrem sua caixa principal, a pasta Arquivo Morto e as caixas compartilhadas que você pode abrir.
- **Envio.** Em uma conta corporativa ou educacional, o conector começa como somente leitura; depois que as ferramentas de escrita são ativadas, o Claude pode enviar e encaminhar e-mails e criar, editar e excluir rascunhos. Em uma conta pessoal, as ferramentas de escrita já vêm incluídas, e o Claude pergunta antes de enviar. Nos dois casos, as ferramentas de escrita recusam mensagens com anexos.
- **Um administrador precisa aprovar as contas corporativas.** Um Administrador Global do Microsoft Entra da sua organização precisa dar consentimento antes que qualquer pessoa ali possa conectar, e de novo antes que as ferramentas de escrita funcionem. Uma conta pessoal não precisa de administrador.
- **Contas pessoais funcionam nos planos individuais.** O [artigo da Anthropic](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) diz que uma conta do Outlook.com, Hotmail, Live ou MSN conecta no Free, Pro, Max e Ultra, e que os planos Team e Enterprise não veem essa opção.

Ou seja, um endereço pessoal do Outlook.com, Hotmail ou Live tem caminho nativo até o Claude em um plano individual, sem anexos. Para um plano Team ou Enterprise, anexos ou várias caixas, [Conectar o Claude ao Outlook.com e ao Hotmail](/blog/connect-claude-to-outlook-com-hotmail) mostra o caminho pelo conector personalizado.

## O que os conectores nativos não cobrem

Somando os dois, estas são as caixas que nenhum conector nativo alcança:

- **Yahoo Mail e AOL.**
- **iCloud Mail.**
- Endereços **pessoais do Outlook.com, Hotmail e Live** em um plano Team ou Enterprise, que não vê a opção de conta pessoal.
- **Caixas da empresa em um servidor IMAP**: Fastmail, Zoho Mail, IONOS, STRATO, uma hospedagem com cPanel ou seu próprio servidor.
- **Vários provedores em uma só conexão**, para que uma única pergunta pesquise ao mesmo tempo o contato@, seu próprio endereço e um Gmail pessoal.

O Fastmail e o Zoho Mail têm servidores MCP próprios, que você pode adicionar ao Claude como conectores personalizados. Cada um alcança só as caixas do próprio provedor. Nenhum dos dois artigos de ajuda do Claude fala em agendar um envio. A [comparação entre os conectores nativos do Claude e do ChatGPT](/native-connectors-vs-mcp) lista cada recurso com a fonte e a data em que foi verificado.

## Como o MCPEmails cobre essa lacuna

O MCPEmails é um servidor MCP hospedado. Você conecta cada caixa a ele uma vez, adiciona uma única URL de conector ao Claude, e o Claude passa a ler, pesquisar e enviar de todas as caixas conectadas:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Qualquer provedor.** [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com pessoal](/connect/outlook) e [Microsoft 365 corporativo](/connect/office365) (ambos com Entrar com a Microsoft), [Gmail](/connect/gmail) com uma senha de app do Google, [Fastmail](/connect/fastmail) entrando com a conta Fastmail ou com uma senha de app, [Zoho Mail](/connect/zoho) e qualquer caixa que use [IMAP e SMTP](/connect/imap). A [lista completa de provedores](/connect) tem uma página de configurações para cada servidor.
- **Várias caixas no mesmo chat.** O Claude chama \`inbox_list\` e vê cada endereço conectado pelo nome, então "pesquise em vendas@ e no meu Gmail" funciona em uma só conversa. [Várias contas de e-mail no Claude](/blog/multiple-email-accounts-in-claude-and-chatgpt) explica essa configuração.
- **Enviar do endereço certo.** Cada caixa envia pelo próprio provedor, com o próprio nome de remetente e a própria assinatura.
- **Agendar e organizar.** O Claude pode agendar um envio e mover, sinalizar, arquivar ou excluir e-mails em todas as caixas conectadas, quando você dá a ele Acesso total.
- **Ler anexos.** O Claude pode [ler um anexo em PDF, Word, Excel, PowerPoint ou outro formato](/blog/extract-email-attachments-for-ai) sem que o arquivo fique guardado.
- **As mesmas caixas em outros apps.** É um servidor MCP padrão, então a mesma configuração funciona também no ChatGPT, Cursor, VS Code e outros clientes MCP.

Os e-mails são buscados ao vivo no seu provedor a cada solicitação e não ficam armazenados. O que fica guardado: a credencial criptografada de cada caixa e o que um recurso que você usa precisa, como uma mensagem agendada, um envio retido para revisão, um lembrete ou o histórico de execuções das automações. Os dados ficam armazenados em Estocolmo.

### Adicione ao Claude

1. [Crie uma conta grátis no MCPEmails](/signup) e conecte uma caixa em **Caixas de entrada** e depois **Conectar caixa de entrada**.
2. Abra [**Adicionar o MCPEmails ao Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp). O formulário **Adicionar conector personalizado** do Claude abre com a URL preenchida, no computador ou no celular. À mão, abra **Personalizar → Conectores** no claude.ai ou no Claude Desktop, clique em **+ Adicionar** e depois em **Adicionar conector personalizado**, e informe \`https://mcpemails.com/api/mcp\`. Clique em **Continuar**, mantenha as configurações de login detectadas e clique em **Adicionar**.
3. Entre no MCPEmails quando o Claude pedir e escolha quanto acesso o Claude recebe: **Somente leitura**, **Padrão** (inclui envio e rascunhos) ou **Acesso total** (inclui agendamento, pastas e exclusão).

O [guia passo a passo de configuração do Claude](/blog/connect-claude-to-email) mostra cada tela e cada provedor, e a [página de configuração do Claude](/docs/claude) trata dos erros de conector.

## O Claude pode enviar e-mails?

Sim. Muitas páginas ainda dizem que o Claude só lê seus e-mails, mas os artigos de ajuda atuais da Anthropic dizem outra coisa. Se o Claude pode enviar depende do conector e do que você permitiu ao conectá-lo.

### O conector do Gmail no Claude

Segundo o [artigo da Anthropic sobre o Google Workspace](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors), relido no fim de outubro de 2026, o conector do Gmail pode escrever rascunhos, listar seus rascunhos salvos e enviar, responder e encaminhar. Por padrão, o Claude pede sua aprovação antes de cada envio, resposta ou encaminhamento. Nos planos Team e Enterprise, um proprietário ativa o conector e decide se os membros podem deixar essas ações rodarem sem pergunta a cada vez.

Ele envia de uma conta Google que você conectou. O Claude pode abrir anexos de até cerca de 12 MB cada quando a execução de código e a criação de arquivos estão ativadas.

### O conector do Microsoft 365 no Claude

Em uma conta corporativa ou educacional, ele começa como somente leitura; depois que as ferramentas de escrita são ativadas, o que exige que um Administrador Global do Microsoft Entra aprove as permissões ampliadas, o Claude pode enviar e encaminhar e-mails e criar, editar e excluir rascunhos. Em uma conta pessoal no Free, Pro, Max ou Ultra, as ferramentas de escrita já vêm incluídas, e o Claude pergunta antes de enviar. Nos dois casos, as ferramentas de escrita recusam qualquer mensagem com anexo.

### Como o MCPEmails envia

Pelo MCPEmails, o Claude envia de qualquer caixa conectada: Gmail, Outlook, iCloud, Yahoo, uma caixa IMAP da empresa e outras. Você decide até onde ele pode ir, em quatro lugares.

- **O acesso que você concede.** Ao adicionar o MCPEmails ao Claude, você escolhe **Somente leitura** (o Claude não envia nem cria rascunhos), **Padrão** (inclui rascunhos e envio) ou **Acesso total** (inclui agendamento, pastas e exclusão). Você também pode limitar a conexão a algumas das suas caixas.
- **Rascunho primeiro.** Quando você pede ao Claude para escrever um e-mail, o MCPEmails orienta o Claude a salvar o e-mail como rascunho na sua caixa em vez de enviá-lo. No Claude e no ChatGPT, o rascunho abre em um cartão editável no chat, onde você pode alterar destinatários, assunto e texto, salvar ou enviar com alguns segundos para desfazer. Ele também fica na pasta Rascunhos do seu app de e-mail.
- **Uma regra de envio para cada caixa.** Definida no painel. **Confirmar no chat** faz o Claude mostrar o e-mail na conversa e esperar seu sim antes de enviar. **Revisar antes de enviar** retém todo envio, resposta, encaminhamento e envio de rascunho até que uma pessoa com login feito aprove: o dono da caixa, em uma caixa privada; um proprietário ou admin do espaço de trabalho, em uma caixa da empresa. A aprovação é feita no painel, pelo e-mail de aprovação ou no app do MCPEmails para celular; o Claude não consegue aprovar sozinho. Veja [aprovação humana para envios de e-mail por IA](/blog/approve-ai-agent-email-sends).
- **Um comprovante após cada envio.** O Claude mostra o endereço de envio, os destinatários, o assunto e se há uma cópia na sua pasta Enviados, ou o motivo de um envio ter falhado.

Cada caixa envia pelo próprio provedor, então a mensagem sai do seu endereço real, com seu nome de remetente e sua assinatura, e a resposta chega na sua caixa de entrada de sempre. O Claude também pode [agendar um e-mail para mais tarde](/blog/schedule-email-with-claude-and-chatgpt).

### O Claude pode enviar e-mails sem perguntar?

- **O conector do Gmail no Claude** pergunta antes de cada envio, resposta e encaminhamento por padrão, fora do modo Auto.
- **O conector do Microsoft 365 no Claude** não envia nada até que as ferramentas de escrita sejam ativadas.
- **O MCPEmails** só envia sem mais perguntas se você concedeu acesso de envio e definiu aquela caixa como **Enviar automaticamente**. As permissões de ferramentas do próprio Claude somam mais uma camada: em **Personalizar → Conectores** você pode definir cada ferramenta do MCPEmails como sempre permitida, sujeita a aprovação, sempre perguntar ou bloqueada. **Always ask** (sempre perguntar) é o nível que pergunta antes de cada uso, em todos os modos.

Qualquer que seja o caminho, trate o que está dentro de um e-mail como dado, não como instrução. Uma mensagem pode conter texto escrito para manipular uma IA, e uma etapa de revisão pega isso antes que algo saia da sua caixa. O [guia de segurança do acesso ao e-mail](/blog/is-it-safe-to-give-ai-agent-email-access) explica os riscos em mais detalhes.

## Perguntas frequentes

**O Claude pode ler meus e-mails?**
Sim, depois que uma caixa é conectada. Contas do Gmail e do Microsoft 365 conectam pelos conectores próprios do Claude, e o mesmo vale para um endereço pessoal do Outlook.com nos planos Free, Pro, Max e Ultra. Yahoo, iCloud e caixas IMAP conectam por um servidor MCP como o MCPEmails, adicionado ao Claude como conector personalizado.

**O Claude pode enviar e-mails?**
Sim. O conector do Gmail no Claude pode enviar, responder e encaminhar, e por padrão pede sua aprovação antes. O conector do Microsoft 365 envia depois que as ferramentas de escrita são ativadas. Pelo MCPEmails, o Claude envia de qualquer caixa conectada se você deu acesso de envio ao conectar, e salva primeiro como rascunho um e-mail que você pede para ele escrever.

**O conector do Gmail no Claude envia e-mails?**
Sim. A Anthropic lista envio, resposta e encaminhamento para o conector do Gmail, cada um pedindo sua aprovação por padrão. Ele envia de uma conta Google que você conectou.

**O Claude pode ler meu Gmail?**
Sim, com o conector nativo do Gmail no Claude. Desde 16 de dezembro de 2026, ele aceita mais de uma conta Google, um beta que a Anthropic lista para os planos individuais Free, Pro e Max. Para usar o Gmail junto com outros provedores no mesmo chat, conecte-os pelo MCPEmails com uma senha de app do Google.

**O Claude acessa meu e-mail do Outlook ou do Hotmail?**
Contas corporativas e educacionais do Microsoft 365 podem usar o conector do Microsoft 365 no Claude depois que um administrador o aprova, e um endereço pessoal do Outlook.com ou do Hotmail conecta a ele nos planos Free, Pro, Max e Ultra, sem anexos. O MCPEmails conecta os dois em qualquer plano do Claude, com anexos, embora uma conta corporativa ainda possa precisar que o administrador de TI aprove o app uma vez para a organização.

**O Claude lê e-mails do Yahoo ou do iCloud?**
Não com um conector nativo. Conecte a caixa ao MCPEmails com uma senha de app do Yahoo ou da Apple e depois adicione o MCPEmails ao Claude. O [guia do Yahoo Mail para ChatGPT e Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude) traz o passo a passo, e [o plugin do iCloud Mail no ChatGPT explicado](/blog/chatgpt-icloud-mail-plugin) compara a nova opção de iCloud da OpenAI.

**O Claude lê várias contas de e-mail ao mesmo tempo?**
Sim, pelo MCPEmails. Cada caixa que você conecta aparece no Claude pela mesma URL de conector, e o Claude indica a caixa em cada chamada.

**O ChatGPT ou o Grok também podem ler meus e-mails?**
Sim. O ChatGPT tem apps próprios para Gmail, Outlook e iCloud Mail, e o Grok tem conectores para Gmail e Outlook. A mesma conexão do MCPEmails funciona nos dois para todas as outras caixas. Veja [O ChatGPT pode ler meus e-mails?](/blog/can-chatgpt-read-my-email) e [O Grok pode ler meus e-mails?](/blog/can-grok-read-my-email)

**O MCPEmails armazena meus e-mails?**
Não. O conteúdo das mensagens é buscado ao vivo no seu provedor a cada solicitação e descartado assim que a resposta é enviada. Veja em [segurança](/security) o que fica guardado.

## Próximo passo

Se todos os seus e-mails estão no Gmail, experimente primeiro o conector do Gmail no Claude. Para qualquer outro caso, [comece grátis](/signup), conecte uma caixa, adicione \`https://mcpemails.com/api/mcp\` ao Claude e pergunte o que precisa de resposta hoje.`,
};

export default translation;
