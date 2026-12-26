const translation = {
  title: 'Conectar várias contas do Gmail ao Claude e ao ChatGPT',
  description:
    'Conecte várias contas do Gmail ao Claude com Add another account. Quando o conector do Claude basta e quando um conector MCP para todas as caixas é melhor.',
  coverAlt:
    'Várias contas de e-mail pessoais e de trabalho conectadas ao Claude e ao ChatGPT por meio de um único conector MCP',
  content: `**Sim, você pode conectar várias contas do Gmail ao Claude.** Desde 16 de dezembro de 2026, o conector do Gmail do próprio Claude aceita mais de uma conta Google: em **Personalizar**, abra **Gmail** e escolha **Add another account** (adicionar outra conta). O plugin do Gmail do ChatGPT faz o mesmo desde agosto de 2026. Se todas as suas caixas são contas do Gmail, você não precisa de mais nada.

Este guia começa por esses passos. Depois trata do que os conectores integrados deixam de fora: seu próprio endereço, contato@, vendas@ e a caixa de notas fiscais em provedores diferentes, com resposta em uma só conversa e nos dois assistentes.

**Ir para:** [Várias contas do Gmail no Claude](#conectar-várias-contas-do-gmail-ao-claude) · [Conectores integrados](#o-que-os-conectores-integrados-fazem) · [Um conector para todas as caixas](#um-conector-para-todas-as-caixas) · [Configuração no Claude](#adicionar-ao-claude) · [Configuração no ChatGPT](#adicionar-ao-chatgpt) · [Planos](#quantas-caixas-cada-plano-conecta)

## Conectar várias contas do Gmail ao Claude

1. No Claude, abra **Personalizar** e depois **Gmail**.
2. Escolha **Add another account** (adicionar outra conta) e entre com a próxima conta Google.
3. Em uma conversa, pergunte sobre todas de uma vez, por exemplo "procure a fatura da Hetzner no meu Gmail de trabalho e no pessoal".

[O changelog da Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) lista isso como beta para os planos individuais Free, Pro e Max, no claude.ai, no aplicativo para desktop, no iOS e no Android. O mesmo passo adiciona mais contas do Google Calendar e do Google Drive.

**Para quem isso basta.** Para quem tem todo o e-mail no Gmail e só precisa dele no Claude. Não há nada para instalar.

**Quando o MCPEmails é a melhor opção:**

- **Gmail ao lado de outros provedores.** Outlook.com, iCloud, Yahoo ou uma caixa da empresa em domínio próprio ou em qualquer servidor IMAP, na mesma conversa que o Gmail.
- **As mesmas caixas em todos os assistentes.** Uma só conexão funciona no Claude, no ChatGPT, no Cursor e em outros clientes MCP.
- **Mais controle sobre os envios.** Um envio pode esperar sua aprovação em mcpemails.com, fora da conversa. Uma conexão pode ser somente leitura. Os envios podem ser agendados para depois.

## O que os conectores integrados fazem

Os dois assistentes trazem conectores de e-mail próprios, e eles mudaram rápido, então aqui está o cenário em dezembro de 2026.

- **ChatGPT.** Desde o fim de agosto de 2026, os plugins próprios de Gmail, Google Agenda e Contatos do Google aceitam mais de uma conta nos planos Plus, Pro, Business e Enterprise, então um Gmail pessoal e um de trabalho podem estar na mesma conversa. Em setembro, a OpenAI estendeu as múltiplas contas a outros plugins. Se todas as suas caixas de e-mail são contas Google, o plugin do próprio ChatGPT pode ser tudo de que você precisa.
- **Claude.** Desde 16 de dezembro de 2026, o conector do Gmail aceita mais de uma conta Google, como beta nos planos individuais Free, Pro e Max. Os [passos estão acima](#conectar-várias-contas-do-gmail-ao-claude).

Nenhum dos dois foi feito para a caixa de e-mail que uma empresa realmente usa no próprio domínio quando esse domínio não está no Google nem na Microsoft: IONOS, Zoho Mail, Namecheap Private Email, STRATO, Migadu, uma hospedagem com cPanel ou o seu próprio servidor. Essas caixas falam IMAP e SMTP, e alcançá-las exige algo que fale IMAP. [Como conectar qualquer conta de e-mail ao Claude ou ao ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) lista todos os caminhos, incluindo os outros serviços hospedados e os auto-hospedados.

## Um conector para todas as caixas

O MCPEmails é um servidor MCP hospedado. Você conecta cada caixa de e-mail a ele uma vez, e seu cliente de IA alcança todas por uma única URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Qualquer combinação de provedores.** Gmail e Google Workspace (senha de app do Google), Outlook e Microsoft 365 (Entrar com a Microsoft), iCloud, Fastmail, Yahoo, Zoho, Yandex e qualquer caixa de e-mail que fale IMAP e SMTP. Há uma página por provedor em [connect](/connect), incluindo [IONOS](/connect/ionos), [Zoho Mail](/connect/zoho), [Namecheap](/connect/namecheap), [STRATO](/connect/strato), [Migadu](/connect/migadu), [Google Workspace](/connect/google-workspace) e [Microsoft 365](/connect/office365).
- **As mesmas caixas nos dois assistentes.** É um servidor MCP padrão, então a mesma conexão funciona no Claude e no ChatGPT, e também no Cursor, no VS Code e em outros clientes MCP. Adicione uma caixa de e-mail uma vez e todos os clientes a enxergam.
- **O agente sabe qual caixa é qual.** Ele chama \`inbox_list\` e recebe todos os endereços conectados com o nome de exibição de cada um. Todas as outras ferramentas nomeiam a caixa em que atuam, então basta dizer "em vendas@" em linguagem natural.
- **As respostas saem do endereço certo.** Cada caixa envia pelo próprio provedor ou servidor SMTP, com o próprio nome de remetente e assinatura. Uma resposta a uma conversa em suporte@ sai de suporte@.

Os e-mails que um assistente lê são buscados ao vivo a cada requisição e não são armazenados. O que fica guardado é o que precisa esperar ou o que um recurso que você ativa precisa, como uma mensagem que você agenda para mais tarde ou um envio retido para a sua aprovação.

## Conectar as caixas de e-mail

No painel do MCPEmails, abra **Caixas de entrada** e depois **Conectar caixa de entrada**, uma vez por caixa:

- **Caixa da empresa em domínio próprio.** Escolha **IMAP** e digite o endereço. Os provedores comuns são reconhecidos pelo endereço, e um domínio do Google Workspace é reconhecido pelos registros de e-mail, então as configurações se preenchem sozinhas. Use a senha ou a senha de app que o seu provedor exige.
- **Gmail ou Google Workspace.** Uma senha de app do Google por IMAP. O Google só oferece uma depois que a verificação em duas etapas está ativada, e no Workspace o administrador pode desativar senhas de app e IMAP.
- **Outlook ou Microsoft 365.** Entrar com a Microsoft. Uma conta corporativa ou de estudante pode precisar que o administrador de TI aprove o app uma vez para toda a organização.

Dê a cada caixa um nome de exibição claro, como "Acme Vendas" em vez de "trabalho2". É o que o agente lê para distingui-las, e é o nome que os destinatários veem.

## Adicionar ao Claude

No claude.ai ou no Claude Desktop:

1. Abra **Personalizar → Conectores**.
2. Clique em **+ Adicionar** e depois em **Adicionar conector personalizado**. Dê o nome MCPEmails, cole \`https://mcpemails.com/api/mcp\` e clique em **Continuar**.
3. Mantenha as configurações de login detectadas, clique em **Adicionar**, faça login no MCPEmails e aprove.
4. Em um chat, clique em **+** no canto inferior esquerdo, escolha **Conectores** e ative o MCPEmails.

O plano Free do Claude permite um conector personalizado, e Pro e Max não têm limite. No Team e no Enterprise, um Owner adiciona o conector em **Configurações da organização → Conectores** e os membros clicam em **Conectar** em **Personalizar → Conectores**.

Todas as caixas que você conectou estão disponíveis agora. O [guia do Claude](/blog/connect-claude-to-email) tem os detalhes.

Para duas contas corporativas do Outlook, veja [como conectar várias contas do Microsoft 365 ao Claude](/blog/multiple-microsoft-365-accounts-in-claude). O passo a passo inclui um teste para cada endereço e um caminho separado para caixas delegadas.

## Adicionar ao ChatGPT

**Caminho mais rápido: o diretório de plugins.** Desde 16 de novembro de 2026, o MCPEmails está no diretório de plugins do ChatGPT como **Any Mailbox**. No ChatGPT, abra **Plugins**, procure Any Mailbox, clique em **Install plugin** e depois em **Connect**, e entre no MCPEmails. O Any Mailbox pode ser instalado em todos os planos do ChatGPT, inclusive Free, Go e Plus. Em um espaço de trabalho Business ou Enterprise, talvez um administrador precise liberá-lo antes. Se o seu espaço de trabalho não permitir, adicione um servidor MCP personalizado com os passos abaixo.

Um plano pago do ChatGPT pode adicionar um servidor MCP personalizado em chatgpt.com no navegador; o app para celular não consegue. A página de ajuda da OpenAI lista Business e Enterprise/Edu, em que um administrador ou proprietário o adiciona para o espaço de trabalho, e ferramentas de leitura e busca apenas no Pro; Go e Plus não são mencionados.

1. Abra **Plugins**, depois **Personal** (Pessoais), clique em **Add** (Adicionar) no canto superior direito e escolha **Adicionar servidor MCP personalizado**.
2. Dê o nome MCPEmails, cole \`https://mcpemails.com/api/mcp\` em **Conexão**, escolha **OAuth**, marque **Entendo e quero continuar** e clique em **Criar como plugin**.
3. Faça login com o MCPEmails e aprove.
4. Em um chat, digite **@** e escolha MCPEmails. A escolha vale para aquela mensagem, então mencione com @ de novo quando uma mensagem seguinte precisar do seu e-mail.

O [guia do ChatGPT](/blog/connect-chatgpt-to-email) cobre os menus e os erros mais comuns.

## Prompts que usam várias caixas

> Passe por vendas@ e contato@ e liste todos os pedidos de informação desta semana que ninguém respondeu. Uma única lista combinada, marcando de qual caixa cada um veio. Não envie nem mova nada.

> Encontre a fatura da Hetzner de agosto. Procure em todas as caixas conectadas e me diga em qual delas está.

> Escreva um rascunho de resposta de suporte@ para a reclamação de entrega mais recente. Me mostre antes de enviar.

No Pro e no Business, uma única chamada pode pesquisar todas as caixas de uma vez. No Free e no Personal, uma chamada alcança uma caixa, então "procure em todas as caixas" é o agente rodando a busca uma vez por caixa e juntando as respostas. Peça uma única lista combinada, ou você pode receber um relatório por conta. [Gerenciar várias contas de e-mail com IA](/blog/manage-multiple-email-accounts-with-ai) aprofunda o escopo, a identidade do remetente e a revisão por caixa.

## Mantenha uma pessoa no botão de enviar

Defina a **Regra de envio** de uma caixa como **Revisar antes de enviar** e todo envio, resposta, encaminhamento, envio de rascunho e envio agendado a partir dela espera uma aprovação com login: na página **Aprovações** do painel, pelo e-mail de aprovação ou no app do MCPEmails para celular. A configuração é por caixa, então a caixa de notas fiscais pode ficar retida enquanto a sua envia livremente. Está incluída em todos os planos, inclusive no Free. Veja [aprovação humana para envios de e-mail por IA](/blog/approve-ai-agent-email-sends).

## Quantas caixas cada plano conecta

- **Free:** uma caixa de e-mail.
- **Personal:** algumas caixas de e-mail, para uma pessoa.
- **Pro:** mais caixas de e-mail, ainda em um único login.
- **Business:** um conjunto de caixas incluídas e um valor por caixa extra, e para quando uma segunda pessoa precisa de um login próprio.

Uma empresa com contato@, vendas@ e notasfiscais@ mais o seu próprio endereço são quatro caixas, o que coloca você no Pro. O número de caixas e os preços atuais estão na [página de preços](/pricing), e [MCPEmails para empresas](/for/business) mostra como uma pessoa administra todas as caixas da empresa a partir de um único agente.

Se duas pessoas respondem no support@, [dê a cada uma as próprias permissões na caixa](/blog/shared-inbox-chatgpt-claude).

## Perguntas frequentes

**Como conecto várias contas do Gmail ao Claude?**
No Claude, abra **Personalizar**, depois **Gmail**, escolha **Add another account** (adicionar outra conta) e entre com a próxima conta Google. A Anthropic lista isso como beta para os planos individuais Free, Pro e Max.

**O Claude consegue usar mais de uma conta de e-mail ao mesmo tempo?**
Sim. O conector do Gmail do próprio Claude aceita várias contas Google. Para outros provedores, ou uma mistura, conecte cada caixa de e-mail ao MCPEmails, adicione um conector personalizado ao Claude, e o Claude enxerga todas e nomeia a caixa em cada chamada.

**O ChatGPT consegue usar mais de uma conta de e-mail?**
O plugin próprio do Gmail agora aceita várias contas Google. Para caixas que não estão no Google, como um endereço da empresa na IONOS, na Zoho ou em uma hospedagem com cPanel, instale o MCPEmails como o plugin Any Mailbox e todas as caixas conectadas ficam disponíveis.

**Preciso de um conector separado para cada caixa?**
Não. Uma única URL de conector cobre todas as caixas do seu espaço de trabalho no MCPEmails, e a mesma URL funciona no Claude, no ChatGPT e em outros clientes MCP.

**A resposta vai sair do endereço certo?**
Sim. Cada caixa envia pelo próprio provedor ou servidor de e-mail, com o próprio nome de exibição e assinatura. Para enviar de outro endereço em uma caixa IMAP, adicione-o nas configurações dessa caixa no painel e verifique com o código enviado por e-mail para esse endereço. O Outlook envia do endereço conectado, e um endereço de remetente não verificado é recusado.

**Os e-mails de todas essas contas ficam armazenados?**
Os e-mails que um assistente lê não ficam: são buscados ao vivo no seu provedor a cada requisição e descartados. A credencial criptografada de cada caixa fica guardada, além do que um recurso que você ativa precisa, como uma mensagem agendada. Veja [segurança](/security).

## Próximo passo

[Comece grátis](/signup) com a sua caixa mais movimentada, adicione o conector do MCPEmails ao Claude ou ao ChatGPT e pergunte o que precisa de resposta hoje. Adicione as outras caixas quando quiser uma resposta só em vez de várias.`,
};

export default translation;
