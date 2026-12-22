const translation = {
  title: 'ChatGPT 이메일 연결: Yahoo, iCloud, Outlook, IMAP',
  description:
    'Gmail, Outlook, iCloud, Fastmail 등 IMAP 메일함을 커스텀 MCP 커넥터로 ChatGPT에, 권한을 제한한 키로 OpenAI Codex에 연결하는 단계별 안내입니다. 이메일은 저장하지 않습니다.',
  coverAlt:
    'MCPEmails로 ChatGPT와 OpenAI Codex를 Gmail, Outlook, iCloud, Fastmail, IMAP 이메일에 연결',
  content: `ChatGPT는 혼자서는 메일함에 닿을 수 없습니다. 이메일 앞에 MCP 서버가 있어야 하고, MCPEmails가 바로 그 서버입니다. 메일함을 한 번 연결하고 ChatGPT에 URL 하나만 알려 주면, 메일이 Gmail, Outlook 또는 Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, 직접 운영하는 IMAP 서버 어디에 있든 같은 이메일 도구를 쓸 수 있습니다.

OpenAI에는 두 가지 사용 환경이 있고 인증 방식이 서로 다릅니다. ChatGPT는 브라우저에서 OAuth 흐름을 진행하므로 붙여 넣을 API 키가 없습니다. OpenAI Codex는 터미널에서 실행되며 권한을 제한한 bearer 키를 대신 사용합니다. 엔드포인트와 도구는 같습니다.

**바로 가기:** [ChatGPT 설정](#2단계-chatgpt에-커넥터-추가) · [OpenAI Codex](#터미널에서-openai-codex-사용) · [문제 해결](#문제-해결)

## 준비물

- **웹에서 쓰는 ChatGPT 유료 요금제.** OpenAI의 [커스텀 MCP 서버 도움말 페이지](https://help.openai.com/en/articles/12584461)는 chatgpt.com의 Business와 Enterprise/Edu 워크스페이스에서 지원한다고 안내하며, Pro에서는 읽기와 가져오기 도구만 지원합니다. Go와 Plus는 언급하지 않습니다. 모바일 앱에서는 추가할 수 없습니다. Business와 Enterprise에서는 관리자나 소유자가 추가하고 워크스페이스에 게시합니다.
- **무료 MCPEmails 계정.** [여기에서 만드세요](/signup). 무료 요금제는 메일함 하나를 연결할 수 있고 카드 등록이 필요 없습니다.
- **메일함 하나.** Gmail, Outlook 또는 Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex를 비롯해 IMAP과 SMTP를 지원하는 서비스라면 무엇이든 됩니다.

사용 중인 ChatGPT 요금제에서 커스텀 MCP 서버를 추가할 수 없다면, 같은 메일함과 URL을 [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode)와 그 밖의 [지원 클라이언트](/docs/clients)에서 바로 쓸 수 있습니다.

## 1단계: MCPEmails에 메일함 연결

MCPEmails 대시보드에서 **메일함**을 열고 **메일함 연결**을 누른 다음 사용 중인 서비스를 선택합니다.

### Gmail과 Google Workspace

Gmail은 IMAP을 통해 Google 앱 비밀번호로 연결합니다. 2단계 인증을 켜고 myaccount.google.com/apppasswords에서 앱 비밀번호를 만든 다음, 16자리 글자를 Gmail 주소 전체와 함께 붙여 넣습니다. 평소 쓰는 Google 비밀번호는 통하지 않습니다. Google Workspace 관리자가 도메인에서 앱 비밀번호를 꺼 둘 수 있으므로, 해당 옵션이 보이지 않으면 관리자에게 문의하세요. 절차는 [Gmail 안내](/blog/connect-gmail-to-claude)에 있습니다.

### iCloud, Fastmail, Yahoo, Zoho

이 서비스들은 웹에서 입력하는 비밀번호가 아니라 앱 비밀번호를 요구합니다. 서비스에서 앱 비밀번호를 만들고, MCPEmails에서 해당 서비스를 선택한 다음 붙여 넣습니다. 정확한 절차는 [iCloud, Fastmail, IMAP 가이드](/blog/connect-icloud-fastmail-imap-to-claude)에 있습니다.

### Outlook과 Microsoft 365

Outlook은 앱 비밀번호가 아니라 Microsoft로 로그인 방식으로 연결합니다. **Outlook**을 선택하고 **Microsoft로 연결**을 클릭한 뒤 승인하면 됩니다. 개인용 Outlook.com, Hotmail, Live, MSN 계정은 바로 연결됩니다. 회사 또는 학교의 Microsoft 365 계정은 먼저 IT 관리자가 조직 전체에 대해 앱을 한 번 승인해야 할 수 있으며, 대시보드에서 관리자에게 보낼 링크를 제공합니다. 자세한 내용은 [Outlook 및 Microsoft 365 가이드](/blog/connect-outlook-microsoft-365-ai-agent-mcp)에 있습니다.

### 그 밖의 IMAP 메일함

**IMAP**을 선택하고 주소와 앱 비밀번호를 입력합니다. 일반적인 설정은 자동으로 감지됩니다. 자체 도메인은 서비스에서 안내하는 호스트, 포트, 보안 방식을 입력해야 할 수 있습니다. [서비스별 지원 표](/docs/providers)에 각 서비스가 지원하는 기능이 정리되어 있고, [연결 가이드](/connect) 아래에 [Gmail](/connect/gmail), [Outlook](/connect/outlook), [Microsoft 365](/connect/office365), [iCloud](/connect/icloud), [일반 IMAP](/connect/imap)을 비롯한 서비스별 페이지가 있습니다.

요금제가 허용한다면 메일함을 여러 개 연결하세요. ChatGPT가 \`inbox_list\`로 메일함을 찾아내므로 프롬프트에 메일함 ID를 붙여 넣을 일이 없습니다.

## 2단계: ChatGPT에 커넥터 추가

**가장 빠른 방법: 플러그인 디렉터리.** 2026년 11월 16일부터 MCPEmails는 ChatGPT 플러그인 디렉터리에 **Any Mailbox**라는 이름으로 등록되어 있습니다. ChatGPT에서 **Plugins**를 열고 Any Mailbox를 검색한 다음 **Install plugin**, **Connect**를 차례로 클릭하고 MCPEmails에 로그인합니다. Any Mailbox는 Free, Go, Plus를 포함한 모든 ChatGPT 요금제에서 설치할 수 있습니다. Business나 Enterprise 워크스페이스에서는 관리자가 먼저 허용해야 할 수 있습니다. 워크스페이스에서 허용되지 않는다면 아래 절차로 커스텀 MCP 서버를 추가하세요.

1. chatgpt.com에서 **Plugins**, **Personal**을 차례로 열고 오른쪽 위의 **Add**를 클릭합니다.
2. **Add custom MCP server**(커스텀 MCP 서버 추가)를 선택하고 이름을 MCPEmails로 정합니다.
3. **Connection** 아래에 다음 URL을 붙여 넣습니다.

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. **OAuth**를 선택하고 **I understand and want to continue**에 체크한 다음 **Create as a plugin**을 클릭합니다.
5. MCPEmails로 로그인하고 승인합니다.
6. 채팅에서 **@**를 입력하고 MCPEmails를 선택합니다. 선택은 해당 메시지에만 적용되므로, 이어지는 질문에 이메일이 필요하면 MCPEmails를 다시 @멘션하세요.

"인증 없음"이 아니라 OAuth를 선택하세요. 이 서버는 익명 호출을 거부합니다. 그래서 인증 없이 만든 커넥터는 설정할 때는 멀쩡해 보이다가 첫 도구 호출에서 실패하므로 원인을 알기 어렵습니다. OAuth를 선택하면 ChatGPT가 스스로 등록하고 PKCE를 사용하는 인가 코드 흐름을 완료합니다. 만들어야 할 클라이언트 ID도, 클라이언트 시크릿도 없습니다. OpenAI가 이 메뉴의 위치를 가끔 옮기므로 현재 경로는 [ChatGPT 설정 페이지](/docs/chatgpt)에서 확인하세요.

## 3단계: 필요한 권한만 승인

접근 허용 화면은 OpenAI가 아니라 MCPEmails의 화면입니다. ChatGPT는 나중에 추가 권한을 요청하러 돌아오지 않기 때문에, ChatGPT에서는 이 화면이 **전체 접근**이 선택된 상태로 열립니다. 더 좁은 수준을 원한다면 **접근 허용**을 클릭하기 전에 선택하세요. **읽기 전용**이면 분류, 요약, 찾기에 충분하고 되돌릴 수 없는 작업은 모두 제외됩니다. **권한 직접 선택**에는 아홉 가지 권한(읽기, 검색, 발송, 폴더, 삭제, 초안, 연락처, 예약 발송, 자동화)이 모두 나열됩니다. 또한 이 화면은 기본적으로 워크스페이스의 모든 메일함에 접근을 허용하며, 나중에 연결하는 메일함도 포함합니다. 범위를 줄이려면 그 화면에서 특정 메일함만 선택하세요.

권한을 너무 적게 줘도 바로잡을 수 있습니다. ChatGPT 연결에 없는 권한이 도구에 필요하면, 도구 결과가 어떤 권한이 빠졌는지 알려 주고 ChatGPT에 다시 연결하라고 요청합니다. 메일함 소유자는 대시보드에서 [사람의 승인](/blog/approve-ai-agent-email-sends)을 필수로 설정할 수도 있습니다. 그러면 모든 보내기, 답장, 전달, 초안 발송, 예약 발송이 사람이 풀어 줄 때까지 보류됩니다.

## 4단계: ChatGPT에 안전한 첫 작업 맡기기

읽기 전용으로 시작하세요.

> 읽지 않은 최신 이메일 세 통을 요약하고, 오늘 답장해야 하는 것이 있으면 표시해 줘. 아무것도 보내거나 옮기거나 삭제하지 마.

ChatGPT는 먼저 메일함을 찾은 다음 필요한 메일만 읽습니다. 잘 동작하면 다음도 시도해 보세요.

- "지난달 Stripe에서 온 청구서를 찾아서 금액을 알려 줘."
- "Alex가 보낸 최근 메일에 답장 초안을 써 줘. 초안으로만 남겨 둬."
- "이번 주에 온 뉴스레터 중 보관해도 되는 것을 보여 주고, 내 확인을 기다려 줘."

반복해서 쓸 루틴이 필요하면 [메일함 분류 플레이북](/blog/ai-agent-triage-summarize-inbox)이나 [워크플로 프롬프트 모음](/blog/ai-agent-email-workflows-and-prompts)에서 시작하세요.

## 연결 후 ChatGPT가 할 수 있는 일

MCPEmails는 ChatGPT에 비밀번호나 원시 IMAP 소켓이 아니라 용도가 분명한 도구를 제공합니다.

- **읽기와 검색:** \`email_read\`는 list, read, read_batch, search, attachment를 지원합니다. 검색은 보낸 사람, 제목, 날짜, 읽지 않음 상태 같은 구조화된 필드를 사용하며, Gmail 라벨은 폴더로 표시됩니다.
- **보내기, 답장, 전달:** \`email_compose\`는 사용자의 이메일 서비스와 주소로 발송합니다.
- **정리:** \`email_organize\`, \`email_search_and_move\`, \`email_delete\`.
- **초안, 폴더, 예약 발송:** \`draft\`, \`draft_list\`, \`folder\`, \`folder_list\`, \`schedule\`, \`schedule_list\`.
- **그 밖의 도구:** \`contact_search\`, \`signature_get\`, \`signature_set\`, 그리고 반복 규칙을 위한 \`automation\`과 \`automation_read\`.

미리 알아 둘 제한이 하나 있습니다. 채팅 안에서 ChatGPT는 메일이 도착하는 순간이 아니라 요청을 받았을 때 새 메일을 확인합니다. 커넥터에는 ChatGPT를 스스로 깨우는 기능이 없습니다. (직접 만든 코드는 깨울 수 있습니다. Pro와 Business 워크스페이스는 API 키에서 새 메일이 도착하면 지정한 URL로 POST하는 웹훅을 추가할 수 있습니다.)

## 터미널에서 OpenAI Codex 사용

Codex는 ChatGPT 커넥터와는 다른 사용 환경이며, 브라우저 OAuth 흐름을 쓰지 않습니다. 터미널 클라이언트는 bearer 토큰으로 인증합니다.

1. 대시보드에서 **API 키**를 열고 이 에이전트에 필요한 권한만 체크해서 키를 만듭니다.
2. 바로 복사하세요. 키는 \`mcpe_\` 뒤에 16진수 64자가 붙은 형태이며 한 번만 표시됩니다.
3. Codex의 MCP 설정에서 \`https://mcpemails.com/api/mcp\`를 streamable HTTP MCP 서버로 등록하고, 키를 \`Authorization: Bearer\` 헤더로 전달합니다.

키 연결과 OAuth 연결은 같은 엔드포인트를 사용하고 같은 도구 목록을 봅니다. 차이는 토큰이 어디에서 왔느냐뿐입니다. 엔드포인트를 먼저 점검하려면 [HTTP 직접 호출 가이드](/docs/curl)에 있는 한 줄짜리 \`tools/list\` 호출을 사용하세요. 각 방법이 언제 맞는지는 [OAuth와 API 키 비교](/blog/oauth-vs-api-keys-ai-email-access)에서 설명합니다.

키의 권한은 좁게 잡으세요. 코딩 에이전트에는 보통 읽기 전용이 맞습니다. 고객 지원 스레드를 요약할 수 있는 에이전트는 유용하지만, 지켜보는 사람 없이 메일을 보낼 수 있는 에이전트는 위험의 종류가 다릅니다.

## 문제 해결

- **커스텀 MCP 서버를 추가하는 옵션이 없습니다.** 커스텀 MCP 서버는 모바일 앱이 아니라 브라우저의 chatgpt.com에서 추가합니다. OpenAI는 Business와 Enterprise/Edu에서 지원하고 Pro에서는 읽기와 가져오기 도구만 지원한다고 안내하므로, Business 또는 Enterprise 워크스페이스에서는 관리자나 소유자가 추가해야 할 수 있습니다.
- **커넥터가 첫 도구 호출에서 실패합니다.** 인증 없이 만들었을 가능성이 큽니다. 삭제하고 OAuth로 다시 만드세요.
- **커넥터는 만들어졌지만 ChatGPT가 메일을 확인하지 않고 답합니다.** 해당 메시지에서 MCPEmails를 선택하지 않은 것입니다. **@**를 입력하고 MCPEmails를 선택한 뒤 다시 질문하세요.
- **서비스가 비밀번호를 거부합니다.** 웹 로그인 비밀번호가 아니라 서비스에서 생성한 앱 비밀번호를 사용하세요. 2단계 인증을 켠 뒤에만 앱 비밀번호를 발급하는 서비스도 있습니다.
- **커스텀 IMAP 연결이 시간 초과됩니다.** 호스트, 포트, TLS 방식을 확인하세요. 993 포트는 보통 암시적 TLS를, 143 포트는 보통 STARTTLS를 사용합니다.
- **ChatGPT가 연결되지만 메일이 보이지 않습니다.** 대시보드에서 메일함이 활성 상태인지, 연결에 \`read:email\` 권한이 있는지 확인하고, ChatGPT에 \`inbox_list\`를 먼저 호출하도록 요청하세요.

## 자주 묻는 질문

**ChatGPT가 제 이메일을 읽고 보낼 수 있나요?**
네, 커스텀 MCP 커넥터를 통해 가능합니다. 읽기, 검색, 보내기, 답장, 전달, 정리, 예약 발송을 할 수 있고, 모두 설정할 때 승인한 권한으로 제한됩니다.

**ChatGPT에 API 키가 필요한가요?**
아니요. OAuth를 선택하면 ChatGPT가 스스로 등록하고 흐름을 완료합니다. API 키는 Codex나 스크립트처럼 브라우저 흐름을 실행할 수 없는 클라이언트를 위한 것입니다.

**Codex도 같은 방식으로 설정하나요?**
아니요. Codex는 터미널 환경이므로 브라우저 OAuth 흐름 대신 \`Authorization: Bearer\` 헤더에 권한을 제한한 API 키를 사용합니다. 엔드포인트와 도구는 같습니다.

**제 이메일이 MCPEmails 서버에 저장되나요?**
아니요. 모든 메일은 요청이 있을 때 이메일 서비스에서 실시간으로 가져오고 바로 폐기합니다. 암호화된 서비스 자격 증명만 보관합니다. 그 이유는 [이메일을 저장하지 않는 것이 중요한 이유](/blog/why-email-never-stored-matters)에서 설명합니다.

**비용은 얼마인가요?**
Free는 메일함 하나를 연결할 수 있으며, 제한은 [요금 페이지](/pricing)에 나와 있습니다. 유료 요금제에서는 메일함을 더 연결할 수 있습니다.

## 다음 단계

[무료로 시작](/signup)하고, 메일함을 연결하고, ChatGPT에 \`https://mcpemails.com/api/mcp\`를 추가한 다음, 읽지 않은 메일을 요약해 달라고 요청해 보세요. 현재 클릭 경로는 [ChatGPT 설정 페이지](/docs/chatgpt)에, 전체 도구 레퍼런스는 [문서](/docs)에 있습니다.`,
};

export default translation;
