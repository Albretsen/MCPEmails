const translation = {
  title: 'Conecte o e-mail de trabalho do seu domínio ao ChatGPT',
  description:
    'Conecte uma caixa de trabalho no seu próprio domínio ao ChatGPT com o Any Mailbox: descubra o provedor, informe os dados de IMAP, limite o acesso e teste.',
  coverAlt:
    'Conectar o ChatGPT e o OpenAI Codex ao Gmail, Outlook, iCloud, Fastmail e e-mail IMAP com o MCPEmails',
  content: `Para conectar ao ChatGPT um e-mail de trabalho no seu próprio domínio, adicione a caixa ao MCPEmails com as configurações de IMAP e SMTP do seu provedor de e-mail, depois abra o [Any Mailbox no ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), selecione **Connect** e faça login. O Any Mailbox é o plugin do MCPEmails no diretório de plugins do ChatGPT e pode ser instalado em todos os planos do ChatGPT. Os plugins próprios do ChatGPT para Gmail e Outlook alcançam caixas hospedadas pelo Google e pela Microsoft, então um endereço em uma hospedagem de sites ou no seu próprio servidor precisa deste caminho.

Este guia é para um endereço como orders@example.com. Para um endereço pessoal do Outlook.com, Hotmail, Yahoo, iCloud ou Gmail, use a [página de configuração do ChatGPT](/docs/chatgpt), que tem o link de um guia para cada um.

**Vá direto a:** [Descobrir o provedor](#passo-1-descobrir-quem-hospeda-a-caixa) · [Conectar a caixa](#passo-2-conectar-a-caixa-ao-mcpemails) · [Adicionar ao ChatGPT](#passo-3-abrir-o-any-mailbox-no-chatgpt) · [Solução de problemas](#solução-de-problemas)

## Como conectar seu e-mail de trabalho ao ChatGPT

Comece conferindo quais apps a sua empresa permite. Se você já tem acesso a um app de e-mail aprovado no ChatGPT, experimente primeiro com uma mensagem de teste. Para um endereço como orders@example.com hospedado fora do Gmail ou do Outlook, [identifique seu provedor de e-mail](/connect/custom-domain) e conecte, no passo 2, a caixa que recebe as mensagens. Escolha a [conexão com o ChatGPT](#passo-3-abrir-o-any-mailbox-no-chatgpt) que o seu espaço de trabalho permite.

Limite a primeira conexão a uma única caixa de trabalho. Se orders@ encaminha para o seu endereço pessoal, conectar essa caixa também pode expor mensagens que não têm relação com o trabalho. Peça à TI uma caixa separada antes de [montar uma fila compartilhada](/for/customer-support).

## O que você precisa

- **ChatGPT, em qualquer plano.** O Any Mailbox pode ser instalado em todos os planos do ChatGPT, inclusive Free, Go e Plus. Em um espaço de trabalho Business ou Enterprise, um administrador pode precisar liberar o plugin antes.
- **Uma conta gratuita no MCPEmails.** [Crie a sua aqui](/signup). O plano gratuito inclui uma caixa de entrada conectada e não pede cartão.
- **Os dados de acesso da caixa.** O endereço de e-mail completo, a senha dele ou uma senha de app, e os nomes dos servidores IMAP e SMTP do seu provedor de e-mail.

## Passo 1: descobrir quem hospeda a caixa

O domínio do seu endereço não diz onde a caixa fica. Três casos cobrem a maioria dos endereços de empresa:

- **Google Workspace.** A caixa é uma caixa do Gmail, e o plugin do Gmail do próprio ChatGPT pode ser tudo de que você precisa, se o seu espaço de trabalho permitir. Para usá-la pelo Any Mailbox, conecte com uma senha de app do Google. Veja a [configuração do Google Workspace](/connect/google-workspace).
- **Microsoft 365.** A OpenAI descreve o plugin próprio do Outlook para contas corporativas e de estudante, com a aprovação de um administrador. Pelo Any Mailbox, escolha **Outlook** e clique em **Conectar com a Microsoft**. Uma conta corporativa ou de estudante do Microsoft 365 pode exigir que um administrador de TI aprove o app uma vez para toda a organização; o painel fornece um link para você enviar a ele. Veja a [configuração do Microsoft 365](/connect/office365).
- **Uma hospedagem de sites ou o seu próprio servidor.** Uma caixa na IONOS, na STRATO, em uma hospedagem com cPanel ou em um servidor de e-mail da sua empresa é uma caixa IMAP. O ChatGPT não tem plugin próprio para ela. O restante deste guia trata desse caso.

Se você não sabe qual é o seu caso, digite o endereço na [busca de configurações de IMAP e SMTP](/tools/email-settings-lookup). Ela lê os registros MX do domínio e mostra qual provedor opera a caixa, com os nomes dos servidores e as portas.

## Passo 2: conectar a caixa ao MCPEmails

No painel do MCPEmails, abra **Caixas de entrada** e depois **Conectar caixa de entrada**. Escolha **IMAP / SMTP** e depois **Informar credenciais**. Confira os nomes dos servidores e as portas com as configurações do seu provedor. Use a senha da caixa ou uma senha de app, conforme o provedor exigir. Em **Configurações avançadas** você pode informar um nome de usuário diferente ou escolher **Somente receber**.

A [página do conector IMAP para o ChatGPT](/connect/imap/chatgpt) explica cada campo, e a [IONOS](/connect/ionos/chatgpt) e a [STRATO](/connect/strato/chatgpt) têm páginas com os próprios nomes de servidor. Todos os outros provedores estão nos [guias de configuração](/connect) e na [matriz de provedores](/docs/providers).

Conecte mais de uma caixa se o seu plano permitir. O ChatGPT as descobre com \`inbox_list\`, então você nunca cola o id de uma caixa em um prompt.

## Passo 3: abrir o Any Mailbox no ChatGPT

[**Abra o Any Mailbox no ChatGPT**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) e selecione **Connect** (ou **Install plugin** primeiro, se aparecer). Se você não estiver logado, o ChatGPT pede o login e traz você de volta à mesma página. O link também funciona no celular. No app para desktop, abra **Plugins** na barra lateral e procure Any Mailbox.

Em um espaço de trabalho Business ou Enterprise, um administrador pode precisar liberar o Any Mailbox antes. Se o espaço de trabalho não permitir, um administrador pode adicionar o MCPEmails como servidor MCP personalizado. A OpenAI oferece [servidores MCP personalizados](https://help.openai.com/en/articles/12584461) a espaços de trabalho Business, Enterprise e Edu, somente no chatgpt.com:

1. No chatgpt.com, abra **Plugins**, selecione o botão de mais e escolha **Adicionar servidor MCP personalizado**.
2. Dê o nome MCPEmails e cole esta URL em **Conexão**:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. Escolha **OAuth**, marque **Entendo e quero continuar** e clique em **Criar como plugin**.
4. Faça login com o MCPEmails e aprove.
5. Em um chat, digite **@** e escolha MCPEmails. A escolha vale para aquela mensagem, então mencione o MCPEmails com @ de novo quando uma pergunta seguinte precisar do seu e-mail.

A OpenAI muda esses menus de lugar de vez em quando, então confira o caminho atual na [página de configuração do ChatGPT](/docs/chatgpt).

## Passo 4: limitar o ChatGPT à caixa de trabalho

A tela de consentimento é nossa, não da OpenAI. Para o ChatGPT, ela abre em **Acesso total**, porque o ChatGPT não volta depois para pedir mais acesso. Em uma primeira conexão, escolha **Somente leitura** e **Caixas de entrada específicas**, desmarque todas as caixas menos o endereço de trabalho e clique em **Permitir acesso**. **Somente leitura** basta para triagem, resumos e buscas, e deixa toda ação irreversível fora de alcance. **Personalizar permissões** lista as nove permissões (leitura, pesquisa, envio, pastas, exclusão, rascunhos, contatos, agendamento e automações).

Conceder de menos tem conserto. Quando uma ferramenta precisa de uma permissão que a conexão do ChatGPT não tem, o resultado da ferramenta diz qual falta e pede ao ChatGPT para reconectar. O proprietário de uma caixa também pode exigir [aprovação humana](/blog/approve-ai-agent-email-sends) no painel, o que retém todo envio, resposta, encaminhamento, envio de rascunho e envio agendado até uma pessoa liberar.

## Passo 5: testar com uma mensagem

Envie do Outlook ou do webmail uma mensagem de teste para o endereço de trabalho, com um assunto único, e depois experimente isto em um chat novo.

> Pesquise somente em orders@example.com por "Order test 218". Mostre o remetente, a data e o assunto. Deixe a mensagem onde está e não faça nenhuma alteração.

Se o ChatGPT responder sem olhar o seu e-mail, digite **@** e escolha Any Mailbox. Quando a pesquisa funcionar, experimente:

- "Encontre a fatura da Stripe do mês passado e me diga o valor."
- "Escreva um rascunho de resposta à última mensagem do Alex, mas deixe como rascunho."
- "Mostre as newsletters desta semana que eu poderia arquivar e aguarde minha confirmação."

Para rotinas que se repetem, comece pelo [guia de triagem da caixa de entrada](/blog/ai-agent-triage-summarize-inbox) ou pela [coleção de prompts de fluxo de trabalho](/blog/ai-agent-email-workflows-and-prompts).

## O que o ChatGPT consegue fazer depois de conectado

Experimente estas tarefas em ordem. Cada uma exige as permissões correspondentes.

- **Somente leitura**. Pergunte quais caixas estão conectadas e depois pesquise em um endereço por remetente e assunto. Peça o texto de um anexo compatível.
- **Padrão**. Salve uma resposta como rascunho e revise no seu app de e-mail. Enviar também exige SMTP.
- **Acesso total ou permissões personalizadas**. Mova uma mensagem para uma pasta existente ou agende uma resposta. Confira as configurações de aprovação da caixa antes de contar com a entrega automática.

Um limite para ter em conta: dentro de um chat, o ChatGPT verifica se há e-mail novo quando você pede, não no instante em que a mensagem chega. Nada no conector acorda o ChatGPT sozinho. (O seu próprio código pode ser acordado: espaços de trabalho Pro e Business podem adicionar um webhook em Chaves de API que faz um POST para a sua URL quando chega e-mail novo.)

## Solução de problemas

- **O ChatGPT responde sem tocar no seu e-mail.** Digite **@** e selecione **Any Mailbox**, ou o nome que você deu ao seu servidor personalizado.
- **O Any Mailbox não pode ser instalado no seu espaço de trabalho.** Em um espaço de trabalho Business ou Enterprise, um administrador decide quais plugins os membros podem usar. Peça a ele para liberar.
- **Não há opção para adicionar um servidor MCP personalizado.** Servidores MCP personalizados são adicionados no chatgpt.com, em um navegador, não nos apps de celular, e a OpenAI os oferece a espaços de trabalho Business, Enterprise e Edu. Em um espaço de trabalho Business, só um administrador ou proprietário pode criar um.
- **O provedor rejeita sua senha.** Confira o nome de login e se o seu provedor exige uma senha de app. Alguns provedores só emitem uma depois que a autenticação de dois fatores está ativada.
- **Uma conexão IMAP personalizada expira por tempo.** Confirme o host, a porta e o modo TLS. A porta 993 normalmente usa TLS implícito; a porta 143 normalmente usa STARTTLS.
- **O ChatGPT conecta, mas não vê e-mails.** Confira se a caixa de entrada está ativa no painel, confirme que a conexão tem \`read:email\` e peça ao ChatGPT para chamar \`inbox_list\` primeiro.
- **O ChatGPT lê e-mails, mas não consegue enviar.** Confira se o SMTP está conectado para a caixa e se a conexão tem permissão de envio. Se a caixa exige aprovação, procure em Aprovações, no painel, um envio retido.

## Perguntas frequentes

**Posso conectar meu e-mail corporativo ao ChatGPT?**
Sim. Conecte a caixa ao MCPEmails, abra o Any Mailbox no ChatGPT e faça login. Funciona para um endereço no seu próprio domínio, esteja a caixa em uma hospedagem de sites, no Google Workspace ou no Microsoft 365.

**O ChatGPT funciona com e-mail IMAP?**
Sozinho, não. Os plugins de e-mail do próprio ChatGPT são para Gmail, Outlook e iCloud Mail. O Any Mailbox conecta qualquer caixa que fale IMAP e SMTP.

**Preciso de uma chave de API para o ChatGPT?**
Não. O Any Mailbox faz login com OAuth, e um servidor MCP personalizado também, quando você escolhe OAuth. Chaves de API são para scripts e para clientes que não conseguem fazer login pelo navegador. O OpenAI Codex tem a própria [página de configuração](/docs/codex).

**Meu e-mail fica armazenado nos seus servidores?**
O MCPEmails busca as mensagens no seu provedor quando elas são solicitadas. Ele criptografa as credenciais da caixa e pode reter o conteúdo necessário para recursos como aprovações pendentes e envios agendados. O ChatGPT recebe os resultados das ferramentas de acordo com as configurações de dados do seu espaço de trabalho.

**Quanto custa?**
O Free cobre uma caixa de entrada conectada. Os planos pagos adicionam caixas de entrada; veja a [página de preços](/pricing).

## Próximo passo

[Comece grátis](/signup), adicione a caixa e abra o Any Mailbox no ChatGPT. Pergunte a quais caixas de entrada ele tem acesso. Para outras caixas, veja o [guia de configuração do ChatGPT](/docs/chatgpt) ou a [referência de ferramentas](/docs).`,
};

export default translation;
