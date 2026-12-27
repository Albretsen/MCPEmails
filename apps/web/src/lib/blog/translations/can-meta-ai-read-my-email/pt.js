const translation = {
  title: 'A Meta AI pode ler meu e-mail? Meta AI, Muse e WhatsApp',
  description:
    'A Meta AI conecta apps de uma lista fixa. O Muse, app de agente da Meta, tem conectores de Gmail e Outlook e aceita um personalizado para Yahoo, iCloud e IMAP.',
  coverAlt:
    'Meta AI, Muse e WhatsApp ao lado de caixas de correio do Gmail, Outlook, Yahoo, iCloud e IMAP',
  content: `**A Meta AI, a assistente do app próprio e de dentro do WhatsApp, Instagram e Messenger, só lê e-mails dos apps da lista fixa dela e não consegue adicionar outro serviço de e-mail.** O Muse, o app de agente separado da Meta, tem conectores próprios para Gmail e Outlook Mail e também aceita um conector personalizado. É assim que ele chega ao Yahoo, ao iCloud ou a qualquer caixa IMAP pelo MCPEmails. No WhatsApp você pode conversar com o Muse, mas um conector personalizado só pode ser conectado no app Muse.

**Vá direto a:** [Meta AI](#meta-ai-uma-lista-fixa-de-apps) · [Muse](#muse-gmail-outlook-mail-e-conectores-personalizados) · [WhatsApp](#whatsapp-instagram-e-messenger) · [Outras caixas](#conecte-qualquer-caixa-de-correio-ao-muse) · [Envio](#o-muse-pode-enviar-e-mails) · [Perguntas frequentes](#perguntas-frequentes)

## Meta AI: uma lista fixa de apps

A Meta AI é a assistente em meta.ai, no app Meta AI e dentro do WhatsApp, Instagram, Messenger e Facebook. A [página de ajuda da Meta sobre conectar apps à Meta AI](https://www.meta.com/help/artificial-intelligence/1066348732357744/) trata de agendas, e-mail e outros apps de terceiros. Todos vêm da lista que a Meta mostra para você:

- **No app:** abra o menu, depois **Settings**, **Apps**, escolha um app, toque em **Connect** e depois em **Yes, connect**.
- **Na web:** clique na sua foto de perfil, depois em **Settings**, **Apps**, e conecte do mesmo jeito.

A página não descreve nenhuma forma de adicionar um serviço que não esteja nessa lista: não há endereço de servidor para informar nem conector personalizado. Se o seu provedor de e-mail não está na lista da sua conta, a Meta AI não consegue ler essa caixa, e o MCPEmails não pode ser adicionado à Meta AI.

## Muse: Gmail, Outlook Mail e conectores personalizados

O Muse é um produto diferente da Meta AI. É o app de agente da Meta, em muse.ai e no celular. Os dois mantêm conexões separadas: um serviço que você conectou na Meta AI não está conectado no Muse, e vice-versa.

O Muse lista os conectores integrados em **Settings** e depois **Connectors**. Para e-mail, são **Gmail** e **Outlook Mail**. Se todo o seu e-mail está em um deles, conecte por ali primeiro.

O Muse também aceita **conectores personalizados**. A [página de ajuda da Meta sobre conectores do Muse](https://www.meta.com/help/superintelligence/1687253048996149/) diz que você cria um pedindo ao Muse em uma conversa, e que a Meta não revisa conectores personalizados. Esse é o caminho para os e-mails para os quais o Muse não tem conector:

- **Yahoo Mail e AOL.**
- **iCloud Mail.**
- **Caixas de empresa em um servidor IMAP**: Fastmail, IONOS, STRATO, GMX, uma hospedagem com cPanel ou o seu próprio servidor.
- **Várias caixas de provedores diferentes em uma só conversa.**

A Meta oferece o Muse a adultos nos EUA, no Canadá, no Reino Unido, na UE, na Noruega, na Suíça, no Japão, na Coreia, no Brasil, no México, na Austrália e em outros mercados. Ela diz que os conectores que você vê variam conforme o mercado e a conta.

## WhatsApp, Instagram e Messenger

Dois assistentes diferentes podem aparecer no WhatsApp, e é fácil confundir um com o outro.

- **A Meta AI no WhatsApp** é a assistente com a lista fixa de apps descrita acima.
- **O Muse no WhatsApp** é uma conversa com o seu agente Muse. A [página de ajuda do WhatsApp](https://faq.whatsapp.com/1135041965850388/) diz que, por enquanto, conectores personalizados só podem ser conectados no app Muse, e que o Muse no WhatsApp ainda está sendo testado em um número limitado de países.

Por isso a configuração abaixo começa no app Muse ou em muse.ai, nunca dentro do WhatsApp. A Meta diz que o Muse também pode ser usado em mensagens do Messenger e do Instagram. Em qualquer caso, faça a configuração no app Muse.

## Conecte qualquer caixa de correio ao Muse

O MCPEmails é um servidor MCP hospedado para e-mail. Você conecta cada caixa a ele uma vez, e o Muse chega a todas por um único conector personalizado. Este é o prompt de que o Muse precisa:

\`\`\`
Crie um conector personalizado chamado MCPEmails para o servidor MCP remoto em https://mcpemails.com/api/mcp com Streamable HTTP e OAuth. Mostre o link de acesso.
\`\`\`

1. [Crie uma conta gratuita no MCPEmails](/signup) e conecte uma caixa em **Caixas de entrada**, depois **Conectar caixa de entrada**.
2. Abra uma nova conversa no app Muse ou em muse.ai e cole o prompt acima.
3. O Muse publica um cartão do conector. Clique em **Connect**. A Meta mostra um aviso de que não revisa conectores personalizados.
4. Confira se a página de login está em mcpemails.com, entre e escolha quanto acesso o Muse recebe: **Somente leitura**, **Padrão** (inclui rascunhos e envio) ou **Acesso total** (inclui agendamento, pastas e exclusão). Escolha **Caixas de entrada específicas** para compartilhar só algumas das suas caixas.
5. De volta ao Muse, pergunte quais caixas de entrada ele vê. A cada pedido de ferramenta, o Muse pede que você escolha **Allow once**, **Always allow** ou **Deny**.

Deixe as senhas das caixas fora da conversa. Se o Muse pedir uma senha ou uma chave, peça a ele o link de login por OAuth. Para remover a conexão, abra **Settings** e depois **Connectors** no Muse.

Há um guia por caixa de correio: [Yahoo Mail no Muse](/connect/yahoo/muse), [iCloud Mail no Muse](/connect/icloud/muse) e [qualquer caixa IMAP no Muse](/connect/imap/muse). A [página de configuração do Muse](/docs/muse) também trata do Muse Code no terminal.

### O que o MCPEmails acrescenta

- **Qualquer provedor.** [Yahoo Mail](/connect/yahoo) e [iCloud Mail](/connect/icloud) com uma senha de app, [Outlook.com](/connect/outlook) e [Microsoft 365 do trabalho](/connect/office365) com Entrar com a Microsoft, [Gmail](/connect/gmail) com uma senha de app do Google e qualquer caixa que fale [IMAP e SMTP](/connect/imap).
- **Várias caixas em uma só conversa.** Todos os endereços conectados ficam disponíveis pelo mesmo conector, e o Muse indica a caixa em cada pedido.
- **O acesso que você escolhe.** Somente leitura, Padrão ou Acesso total, limitado às caixas que você selecionar, com uma etapa de revisão por caixa antes de qualquer envio.
- **As mesmas caixas em outros apps.** Uma única configuração também funciona no [Claude](/docs/claude), no [ChatGPT](/docs/chatgpt), no [Gemini](/docs/gemini) e no [Grok](/docs/grok).

Os e-mails são buscados ao vivo no seu provedor a cada solicitação e não ficam armazenados. O que fica guardado: a credencial criptografada de cada caixa e o que um recurso que você usa precisa, como uma mensagem agendada, um envio retido para revisão, um lembrete ou o histórico de execuções das automações. Os dados ficam armazenados em Estocolmo.

## O Muse pode enviar e-mails?

Pelo MCPEmails, sim, de qualquer caixa conectada, pelo provedor da própria caixa. Você decide até onde isso vai:

- **O acesso que você concede.** Somente leitura não envia nem cria rascunhos. Padrão inclui rascunhos e envio.
- **Rascunho primeiro.** Quando você pede ao Muse para escrever um e-mail, o MCPEmails orienta o Muse a salvar um rascunho na sua caixa em vez de enviar.
- **Uma regra de envio para cada caixa.** Definida no painel. **Confirmar no chat** faz o Muse mostrar o e-mail e esperar o seu sim. **Revisar antes de enviar** retém todo envio até que uma pessoa com login feito aprove: o dono da caixa, em uma caixa privada; um proprietário ou admin do espaço de trabalho, em uma caixa da empresa. O Muse não consegue aprovar sozinho. Veja [aprovação humana para envios de e-mail por IA](/blog/approve-ai-agent-email-sends).
- **A pergunta do próprio Muse.** O Muse pede que você permita cada pedido de ferramenta, a menos que você tenha escolhido Always allow.

Para saber o que os conectores próprios do Muse para Gmail e Outlook Mail podem fazer, abra o conector no Muse em **Settings**, **Connectors**.

Trate o texto dentro de um e-mail como dado, não como instrução: uma mensagem pode ser escrita para manipular uma IA, e uma etapa de revisão pega isso antes que algo saia da sua caixa. O [guia de segurança do acesso ao e-mail](/blog/is-it-safe-to-give-ai-agent-email-access) explica os riscos.

## Perguntas frequentes

**A Meta AI pode ler meu e-mail?**
Só de um app da lista da própria Meta AI, conectado em Settings, Apps. A Meta AI não tem como adicionar outro serviço de e-mail. O Muse, o app de agente separado da Meta, tem conectores de Gmail e Outlook Mail e aceita conectores personalizados para outras caixas.

**O Muse é o mesmo que a Meta AI?**
Não. São produtos separados, com conexões separadas. Conectar um serviço em um não o conecta no outro.

**Posso conectar meu e-mail à Meta AI no WhatsApp?**
A Meta AI no WhatsApp usa a mesma lista fixa de apps do app Meta AI. O Muse no WhatsApp é uma conversa separada, e a página de ajuda do WhatsApp diz que, por enquanto, um conector personalizado só pode ser conectado no app Muse.

**O Muse pode ler o Gmail e o Outlook?**
Sim. Gmail e Outlook Mail são conectores integrados do Muse, em Settings, Connectors.

**O Muse pode ler e-mails do Yahoo ou do iCloud?**
Sozinho, não. Conecte a caixa ao MCPEmails com uma senha de app do Yahoo ou da Apple e depois peça ao Muse para criar um conector personalizado para o MCPEmails.

**Onde o Muse está disponível?**
A Meta oferece o Muse a adultos nos EUA, no Canadá, no Reino Unido, na UE, na Noruega, na Suíça, no Japão, na Coreia, no Brasil, no México, na Austrália e em outros mercados. Os conectores variam conforme o mercado e a conta.

**O MCPEmails armazena meus e-mails?**
Não. O conteúdo das mensagens é buscado ao vivo no seu provedor a cada solicitação e descartado assim que a resposta é enviada. Veja em [segurança](/security) o que fica guardado.

## Próximo passo

Se todo o seu e-mail está no Gmail ou no Outlook, experimente primeiro o conector do próprio Muse. Para todo o resto, [comece grátis](/signup), conecte uma caixa, cole o prompt no Muse e pergunte o que precisa de resposta hoje.`,
};

export default translation;
