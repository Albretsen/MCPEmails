const translation = {
  title: 'Como conectar o ChatGPT ao seu e-mail: Yahoo, iCloud, Outlook, IMAP',
  description:
    'Conecte uma caixa de entrada que você já tem ao ChatGPT com o Any Mailbox, escolha as permissões e teste o acesso IMAP. Inclui a configuração MCP personalizada e instruções para o Codex.',
  coverAlt:
    'Conectar o ChatGPT e o OpenAI Codex ao Gmail, Outlook, iCloud, Fastmail e e-mail IMAP com o MCPEmails',
  content: `Para uma caixa de correio no seu próprio domínio, use o [conector IMAP do ChatGPT](/connect/imap/chatgpt). Adicione a caixa ao MCPEmails e depois escolha **Any Mailbox** no ChatGPT. No caso do Gmail ou do Outlook, veja se o seu espaço de trabalho já oferece o acesso de que você precisa.

Duas superfícies da OpenAI estão envolvidas, e elas são configuradas de formas diferentes. O ChatGPT executa um fluxo OAuth no navegador, então não há chave de API para colar. O OpenAI Codex roda no seu terminal e também faz login pelo navegador, depois de um único comando. Mesmo endpoint, mesmas ferramentas.

**Vá direto a:** [Configuração no ChatGPT](#passo-2-adicionar-o-conector-no-chatgpt) · [OpenAI Codex](#openai-codex-no-terminal) · [Solução de problemas](#solução-de-problemas)

## Como conectar seu e-mail de trabalho ao ChatGPT

Comece verificando quais aplicativos sua empresa permite. Se você já tem acesso a um app de e-mail aprovado no ChatGPT, teste-o primeiro com uma mensagem de teste. Para um endereço como orders@example.com hospedado fora do Gmail ou do Outlook, [identifique seu provedor de e-mail](/connect/custom-domain) e conecte a caixa que recebe as mensagens no passo 1. Escolha a [conexão com o ChatGPT](#passo-2-adicionar-o-conector-no-chatgpt) que o seu espaço de trabalho permite.

Limite a primeira conexão a uma caixa de trabalho. Envie uma mensagem de teste pelo Outlook ou pelo webmail com um assunto único e depois tente isto em um novo chat.

> Pesquise apenas em orders@example.com por “Order test 218”. Mostre o remetente, a data e o assunto. Deixe a mensagem onde está e não faça nenhuma alteração.

Se orders@ encaminha para o seu endereço pessoal, conectar essa caixa também pode expor mensagens sem relação. Peça à TI uma caixa separada antes de [montar uma fila compartilhada](/for/customer-support).

## O que você precisa

- **ChatGPT, em qualquer plano.** O Any Mailbox pode ser instalado em todos os planos do ChatGPT, inclusive Free, Go e Plus. Em um espaço de trabalho Business ou Enterprise, talvez um administrador precise liberá-lo antes. Os [servidores MCP personalizados](https://help.openai.com/en/articles/12584461) têm requisitos próprios.
- **Uma conta gratuita no MCPEmails.** [Crie a sua aqui](/signup). O plano gratuito comporta uma caixa de entrada conectada e não pede cartão.
- **Uma caixa de correio.** Gmail, Outlook ou Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex ou qualquer serviço que fale IMAP e SMTP.

Se o seu espaço de trabalho do ChatGPT não permite nem o Any Mailbox nem um servidor MCP personalizado, a mesma caixa de entrada e a mesma URL já funcionam no [Claude](/docs/claude), no [Cursor](/docs/cursor), no [VS Code](/docs/vscode) e nos outros [clientes compatíveis](/docs/clients).

## Passo 1: conectar sua caixa de entrada ao MCPEmails

No painel do MCPEmails, abra **Caixas de entrada**, depois **Conectar caixa de entrada**, e escolha seu provedor.

### Gmail e Google Workspace

O Gmail conecta com uma senha de app do Google via IMAP. Ative a verificação em duas etapas, crie a senha de app em myaccount.google.com/apppasswords e cole as 16 letras junto com seu endereço completo do Gmail; sua senha normal do Google não funciona. Um administrador do Google Workspace pode desativar as senhas de app no domínio, então fale com ele se a opção não aparecer. O [passo a passo do Gmail](/blog/connect-gmail-to-claude) traz as etapas.

### iCloud, Fastmail, Yahoo e Zoho

Esses provedores pedem uma senha específica de app, não a senha que você digita na web. Crie uma no provedor, escolha o provedor no MCPEmails e cole a senha. Fastmail e Zoho também têm um botão de login no próprio cartão: **Entrar com o Fastmail** e **Entrar com o Zoho**. O [guia de iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) traz as etapas exatas.

### Outlook e Microsoft 365

O Outlook conecta com Entrar com a Microsoft, não com senha de app: escolha **Outlook**, clique em **Conectar com a Microsoft** e aprove. Contas pessoais do Outlook.com, Hotmail, Live e MSN conectam na hora. Contas corporativas ou de estudante do Microsoft 365 podem exigir que um administrador de TI aprove o app uma vez para toda a organização antes; o painel fornece um link para você enviar a ele. O [guia de Outlook e Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) traz os detalhes.

### Qualquer outra caixa de correio IMAP

Escolha **IMAP / SMTP** e depois **Informar credenciais**. Confira os nomes dos servidores e as portas com as configurações da sua hospedagem. Use a senha da caixa ou uma senha de app, conforme o exigido. Em **Configurações avançadas**, você pode informar um nome de usuário separado ou escolher **Somente receber**. Veja a [matriz de provedores](/docs/providers) e os [guias de configuração](/connect).

Conecte mais de uma caixa de correio se o seu plano permitir. O ChatGPT as descobre com \`inbox_list\`, então você nunca cola um id de caixa de correio em um prompt.

## Passo 2: adicionar o conector no ChatGPT

**Caminho mais rápido: o diretório de plugins.** Desde 16 de novembro de 2026, o MCPEmails está no diretório de plugins do ChatGPT como **Any Mailbox**. Abra o [Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) no ChatGPT. O link também funciona no celular. No app para desktop, abra **Plugins** na barra lateral e procure Any Mailbox. Escolha **Install plugin** se aparecer, depois **Connect** quando solicitado, e entre no MCPEmails. O Any Mailbox pode ser instalado em todos os planos do ChatGPT, inclusive Free, Go e Plus. Em um espaço de trabalho Business ou Enterprise, talvez um administrador precise liberá-lo antes. Se o seu espaço de trabalho não permitir, adicione um servidor MCP personalizado com os passos abaixo.

1. No chatgpt.com, abra **Plugins**, selecione o botão de mais e escolha **Adicionar servidor MCP personalizado**. Em um espaço de trabalho Business, quem faz isso é um administrador ou proprietário.
2. Dê o nome MCPEmails.
3. Em **Conexão**, cole esta URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Escolha **OAuth**, marque **Entendo e quero continuar** e clique em **Criar como plugin**.
5. Faça login com o MCPEmails e aprove.
6. Instale o plugin que você acabou de criar, abra um chat novo, digite **@** e escolha MCPEmails. A escolha vale para aquela mensagem, então mencione o MCPEmails com @ de novo quando uma pergunta seguinte precisar do seu e-mail.

Escolha OAuth, não "sem autenticação". Este servidor recusa chamadas anônimas, então um conector criado sem autenticação parece bem na configuração e falha na primeira chamada de ferramenta, que é o jeito mais confuso de descobrir. Com OAuth, o ChatGPT se registra sozinho e completa um fluxo de código de autorização com PKCE: nenhum client id para criar, nenhum client secret em lugar nenhum. A OpenAI muda esses menus de lugar de tempos em tempos, então confira a [página de configuração do ChatGPT](/docs/chatgpt) para o caminho atual.

## Passo 3: aprovar só os escopos de que você precisa

A tela de consentimento é nossa, não da OpenAI. Para o ChatGPT, ela abre em **Acesso total**, porque o ChatGPT não volta depois para pedir mais acesso. Se quiser um nível mais restrito, escolha antes de clicar em **Permitir acesso**: **Somente leitura** basta para triagem, resumos e buscas, e deixa toda ação irreversível fora de alcance. **Personalizar permissões** lista as nove permissões (leitura, pesquisa, envio, pastas, exclusão, rascunhos, contatos, agendamento e automações). Por padrão, a tela também deixa todas as caixas de entrada do espaço de trabalho acessíveis, incluindo as que você conectar depois; escolha caixas específicas ali para limitar isso.

Conceder pouco demais tem conserto. Quando uma ferramenta precisa de uma permissão que a conexão do ChatGPT não tem, o resultado da ferramenta diz qual está faltando e pede ao ChatGPT que reconecte. Um proprietário ou admin do espaço de trabalho também pode exigir [aprovação humana](/blog/approve-ai-agent-email-sends) definindo uma caixa de entrada como **Revisar antes de enviar** no painel, o que segura todo envio, resposta, encaminhamento, envio de rascunho e envio agendado até que uma pessoa com login feito aprove.

## Passo 4: dar ao ChatGPT uma primeira tarefa segura

Comece em modo somente leitura:

> Resuma meus três e-mails não lidos mais recentes e sinalize qualquer coisa que precise de resposta hoje. Não envie, mova nem exclua nada.

O ChatGPT encontra a caixa de entrada primeiro e depois lê só as mensagens de que precisa. Quando isso funcionar, experimente:

- "Encontre a fatura da Stripe do mês passado e me diga o valor."
- "Escreva um rascunho de resposta à última mensagem do Alex, mas deixe como rascunho."
- "Mostre as newsletters desta semana que eu poderia arquivar e aguarde minha confirmação."

Para rotinas repetíveis, comece pelo [playbook de triagem da caixa de entrada](/blog/ai-agent-triage-summarize-inbox) ou pela [coleção de prompts de fluxo de trabalho](/blog/ai-agent-email-workflows-and-prompts).

## O que o ChatGPT consegue fazer depois de conectado

Experimente estas tarefas em ordem. Cada uma exige as permissões correspondentes.

- **Somente leitura**. Pergunte quais caixas de entrada estão conectadas e depois pesquise um endereço por remetente e assunto. Peça o texto de um anexo compatível.
- **Padrão**. Salve uma resposta como rascunho e revise-a no seu app de e-mail. Enviar também exige SMTP.
- **Acesso total ou permissões personalizadas**. Mova uma mensagem para uma pasta existente ou agende uma resposta. Confira a regra de envio da caixa antes de contar com o envio automático.

Um limite para levar em conta: dentro de um chat, o ChatGPT verifica se há e-mails novos quando você pede, e não no momento em que uma mensagem chega. Nada no conector acorda o ChatGPT sozinho. (O seu próprio código pode ser acordado: os espaços de trabalho Pro e Business podem adicionar em Chaves de API um webhook que faz um POST para a sua URL quando chega e-mail novo.)

## OpenAI Codex no terminal

O Codex é uma superfície diferente do ChatGPT na web e é configurado com um comando. O terminal agora faz login pelo navegador, então não há chave para criar:

1. Rode \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`. O Codex detecta que o servidor aceita OAuth e abre o seu navegador.
2. Entre no MCPEmails, escolha na tela de consentimento quanto acesso o Codex recebe e clique em **Permitir acesso**.
3. Se o navegador não abrir, rode \`codex mcp login mcpemails\`.

Em uma máquina sem navegador, o caminho continua sendo uma chave em um cabeçalho Bearer. No painel, abra **Chaves de API** e crie uma chave, marcando apenas os escopos de que esse agente precisa. Coloque-a em uma variável de ambiente e passe o nome dessa variável para \`codex mcp add\` com \`--bearer-token-env-var\`. O Codex então envia a chave no cabeçalho \`Authorization: Bearer\`. Conexões por chave e por OAuth chegam ao mesmo endpoint e veem o mesmo catálogo de ferramentas. A única diferença é de onde o token veio. Para testar o endpoint antes, o [guia de HTTP bruto](/docs/curl) tem uma chamada \`tools/list\` de uma linha, e [OAuth ou chaves de API](/blog/oauth-vs-api-keys-ai-email-access) explica quando cada caminho faz sentido.

Limite bem o acesso. Somente leitura costuma ser o certo para um agente de código: um que consegue resumir uma conversa de suporte é útil, um que consegue enviar e-mails sem supervisão está em outra categoria de risco.

## Solução de problemas

- **Não aparece a opção de adicionar um servidor MCP personalizado.** Servidores MCP personalizados são adicionados no chatgpt.com em um navegador, não no aplicativo de celular. A OpenAI os oferece apenas a espaços de trabalho Business, Enterprise e Edu, e em um espaço de trabalho Business quem cria é um administrador ou proprietário. Nos outros planos, use o Any Mailbox.
- **O conector falha na primeira chamada de ferramenta.** Provavelmente foi criado sem autenticação. Exclua e crie de novo com OAuth.
- **O conector foi criado, mas o ChatGPT responde sem tocar no seu e-mail.** Digite **@** e selecione **Any Mailbox**, ou o nome que você deu ao seu servidor personalizado.
- **O provedor rejeita sua senha.** Confira o nome de login e se o provedor exige uma senha de app. Alguns provedores só emitem uma depois que a autenticação de dois fatores está ativada.
- **Uma conexão IMAP personalizada expira por tempo.** Confirme o host, a porta e o modo TLS. A porta 993 normalmente usa TLS implícito; a porta 143 normalmente usa STARTTLS.
- **O ChatGPT conecta, mas não vê e-mails.** Confira se a caixa de entrada está ativa no painel, confirme que a conexão tem \`read:email\` e peça ao ChatGPT para chamar \`inbox_list\` primeiro.

## Perguntas frequentes

**O ChatGPT consegue ler e enviar meus e-mails?**
Pelo plugin Any Mailbox ou por um servidor MCP personalizado, sim: ler, pesquisar, enviar, responder, encaminhar, organizar e agendar, tudo limitado aos escopos que você aprova na configuração.

**Preciso de uma chave de API para o ChatGPT?**
Não. Escolha OAuth e o ChatGPT se registra sozinho e completa o fluxo. As chaves de API são para scripts e para máquinas sem navegador.

**O Codex é configurado do mesmo jeito?**
Não. O Codex é configurado pelo terminal: rode \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\` e o Codex abre o navegador para o mesmo login. Uma chave de API de escopo limitado em um cabeçalho \`Authorization: Bearer\` é para máquinas sem navegador. Mesmo endpoint, mesmas ferramentas.

**Meu e-mail fica armazenado nos seus servidores?**
O MCPEmails busca as mensagens no seu provedor quando solicitado. Ele criptografa as credenciais da caixa e pode guardar o conteúdo necessário para recursos como aprovações pendentes e envios agendados. O ChatGPT recebe os resultados das ferramentas conforme as configurações de dados do seu espaço de trabalho.

**Quanto custa?**
O Free cobre uma caixa de entrada conectada, com os limites listados na [página de preços](/pricing). Os planos pagos adicionam caixas de entrada.

## Próximo passo

[Comece grátis](/signup), adicione a caixa de correio e abra o Any Mailbox no ChatGPT. Pergunte quais caixas de entrada ele consegue acessar. Veja o [guia de configuração do ChatGPT](/docs/chatgpt) ou a [referência das ferramentas](/docs).`,
};

export default translation;
