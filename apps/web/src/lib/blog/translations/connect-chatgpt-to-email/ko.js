const translation = {
  title: '자체 도메인 회사 이메일을 ChatGPT에 연결하기',
  description:
    'Any Mailbox로 자체 도메인의 회사 메일함을 ChatGPT에 연결하는 방법입니다. 메일 호스팅 업체를 확인하고, IMAP 설정을 입력하고, 메일함 하나로 접근을 제한한 뒤 테스트합니다.',
  coverAlt:
    'MCPEmails로 ChatGPT와 OpenAI Codex를 Gmail, Outlook, iCloud, Fastmail, IMAP 이메일에 연결',
  content: `자체 도메인의 회사 이메일을 ChatGPT에 연결하려면 메일 호스팅 업체의 IMAP 및 SMTP 설정으로 메일함을 MCPEmails에 추가한 다음, [ChatGPT에서 Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e)를 열고 **Connect**를 선택해 로그인하세요. Any Mailbox는 ChatGPT 플러그인 디렉터리에 있는 MCPEmails 플러그인이며 모든 ChatGPT 요금제에서 설치할 수 있습니다. ChatGPT의 자체 Gmail 및 Outlook 플러그인은 Google과 Microsoft가 호스팅하는 메일함에 접근하므로, 웹 호스팅 업체나 자체 서버에 있는 주소는 이 방법이 필요합니다.

이 가이드는 orders@example.com 같은 주소를 위한 것입니다. 개인 Outlook.com, Hotmail, Yahoo, iCloud, Gmail 주소라면 서비스별 가이드로 연결되는 [ChatGPT 설정 페이지](/docs/chatgpt)를 이용하세요.

**바로 가기:** [메일 호스팅 업체 확인](#1단계-메일함이-어디에-호스팅되어-있는지-확인) · [메일함 연결](#2단계-mcpemails에-메일함-연결) · [ChatGPT에 추가](#3단계-chatgpt에서-any-mailbox-열기) · [문제 해결](#문제-해결)

## 회사 이메일을 ChatGPT에 연결하는 방법

먼저 회사에서 허용하는 앱을 확인하세요. ChatGPT에서 이미 승인된 이메일 앱을 쓸 수 있다면 테스트 메시지로 먼저 시험해 보세요. Gmail이나 Outlook 밖에서 호스팅되는 orders@example.com 같은 주소라면 [메일 서비스를 확인](/connect/custom-domain)하고 2단계에서 메일을 받는 메일함을 연결하세요. 워크스페이스에서 허용하는 [ChatGPT 연결 방식](#3단계-chatgpt에서-any-mailbox-열기)을 선택하세요.

첫 연결은 회사 메일함 하나로 제한하세요. orders@ 주소가 개인 주소로 전달되도록 설정되어 있다면, 그 메일함을 연결할 때 관련 없는 메시지까지 노출될 수 있습니다. [공유 대기열을 설정](/for/customer-support)하기 전에 IT 부서에 별도 메일함을 요청하세요.

## 준비물

- **ChatGPT, 요금제 무관.** Any Mailbox는 Free, Go, Plus를 포함한 모든 ChatGPT 요금제에서 설치할 수 있습니다. Business나 Enterprise 워크스페이스에서는 관리자가 먼저 허용해야 할 수 있습니다.
- **무료 MCPEmails 계정.** [여기에서 만드세요](/signup). 무료 요금제는 메일함 하나를 연결할 수 있고 카드 등록이 필요 없습니다.
- **메일함 로그인 정보.** 전체 이메일 주소, 비밀번호 또는 앱 비밀번호, 그리고 메일 호스팅 업체의 IMAP 및 SMTP 서버 이름입니다.

## 1단계: 메일함이 어디에 호스팅되어 있는지 확인

주소의 도메인만으로는 메일함이 어디에 있는지 알 수 없습니다. 회사 주소는 대부분 다음 세 가지 경우에 해당합니다.

- **Google Workspace.** 이 메일함은 Gmail 메일함이며, 워크스페이스에서 허용한다면 ChatGPT의 자체 Gmail 플러그인만으로 충분할 수 있습니다. Any Mailbox로 쓰려면 Google 앱 비밀번호로 연결하세요. [Google Workspace 설정](/connect/google-workspace)을 참고하세요.
- **Microsoft 365.** OpenAI는 자사 Outlook 플러그인을 회사 및 학교 계정용으로 설명하며, 관리자의 승인이 필요하다고 안내합니다. Any Mailbox에서는 **Outlook**을 선택하고 **Microsoft로 연결**을 클릭하세요. 회사 또는 학교 Microsoft 365 계정은 IT 관리자가 조직 전체에 대해 앱을 한 번 승인해야 할 수 있습니다. 대시보드에서 관리자에게 보낼 링크를 받을 수 있습니다. [Microsoft 365 설정](/connect/office365)을 참고하세요.
- **웹 호스팅 업체 또는 자체 서버.** IONOS, STRATO, cPanel 호스팅, 회사가 직접 운영하는 메일 서버에 있는 메일함은 IMAP 메일함입니다. ChatGPT에는 이를 위한 자체 플러그인이 없습니다. 이 가이드의 나머지는 이 경우를 다룹니다.

어느 경우인지 모르겠다면 [IMAP 및 SMTP 설정 조회](/tools/email-settings-lookup)에 주소를 입력하세요. 도메인의 MX 레코드를 읽어 어떤 서비스가 메일함을 운영하는지, 서버 이름과 포트는 무엇인지 보여줍니다.

## 2단계: MCPEmails에 메일함 연결

MCPEmails 대시보드에서 **메일함**을 열고 **메일함 연결**을 클릭합니다. **IMAP / SMTP**를 선택한 다음 **로그인 정보 입력**을 선택합니다. 서버 이름과 포트를 호스팅 업체의 설정과 대조해 확인하세요. 필요에 따라 메일함 비밀번호나 앱 비밀번호를 사용합니다. **고급 설정**에서 별도의 사용자 이름을 입력하거나 **수신 전용**을 선택할 수 있습니다.

[ChatGPT IMAP 커넥터 페이지](/connect/imap/chatgpt)에서 각 입력란을 설명하며, [IONOS](/connect/ionos/chatgpt)와 [STRATO](/connect/strato/chatgpt)는 자체 서버 이름을 안내하는 페이지가 있습니다. 그 밖의 서비스는 모두 [설정 가이드](/connect)와 [서비스별 지원 현황](/docs/providers)에 있습니다.

요금제가 허용한다면 메일함을 여러 개 연결하세요. ChatGPT가 \`inbox_list\`로 메일함을 찾으므로 프롬프트에 메일함 ID를 붙여 넣을 일이 없습니다.

## 3단계: ChatGPT에서 Any Mailbox 열기

[**ChatGPT에서 Any Mailbox 열기**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) 링크를 열고 **Connect**를 선택하세요. **Install plugin**이 보이면 그것부터 선택합니다. 로그아웃 상태라면 ChatGPT가 로그인을 요청한 뒤 같은 페이지로 다시 데려옵니다. 이 링크는 휴대폰에서도 작동합니다. 데스크톱 앱에서는 사이드바의 **Plugins**를 열고 Any Mailbox를 검색하세요.

Business나 Enterprise 워크스페이스에서는 관리자가 먼저 Any Mailbox를 허용해야 할 수 있습니다. 워크스페이스에서 허용하지 않는다면 관리자가 MCPEmails를 커스텀 MCP 서버로 추가할 수 있습니다. OpenAI는 [커스텀 MCP 서버](https://help.openai.com/en/articles/12584461)를 Business, Enterprise, Edu 워크스페이스에 chatgpt.com에서만 제공합니다.

1. chatgpt.com에서 **Plugins**를 열고 더하기 버튼을 선택한 다음 **Add custom MCP server**를 선택합니다.
2. 이름을 MCPEmails로 정하고 **Connection** 아래에 다음 URL을 붙여 넣습니다.

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. **OAuth**를 선택하고 **I understand and want to continue**에 체크한 다음 **Create as a plugin**을 클릭합니다.
4. MCPEmails로 로그인하고 승인합니다.
5. 채팅에서 **@**를 입력하고 MCPEmails를 선택합니다. 선택은 해당 메시지에만 적용되므로, 이어지는 질문에 이메일이 필요하면 MCPEmails를 다시 @로 멘션하세요.

OpenAI가 이 메뉴 위치를 가끔 바꾸므로, 최신 경로는 [ChatGPT 설정 페이지](/docs/chatgpt)에서 확인하세요.

## 4단계: ChatGPT의 접근을 회사 메일함으로 제한

접근 허용 화면은 OpenAI가 아니라 MCPEmails의 화면입니다. ChatGPT는 나중에 추가 권한을 다시 요청하지 않기 때문에, ChatGPT의 경우 이 화면은 **전체 접근**이 선택된 상태로 열립니다. 첫 연결에서는 **읽기 전용**과 **특정 메일함**을 선택하고, 회사 주소를 뺀 모든 메일함의 체크를 해제한 다음 **접근 허용**을 클릭하세요. **읽기 전용**은 분류, 요약, 검색에 충분하며 되돌릴 수 없는 작업을 모두 막습니다. **권한 직접 선택**에는 아홉 가지 권한(읽기, 검색, 발송, 폴더, 삭제, 초안, 연락처, 예약, 자동화)이 모두 나옵니다.

권한을 너무 적게 줘도 나중에 바로잡을 수 있습니다. 도구에 필요한 권한이 ChatGPT의 연결에 없으면, 도구 결과가 어떤 권한이 빠졌는지 알려 주고 ChatGPT에 다시 연결하라고 요청합니다. 메일함 소유자는 대시보드에서 [사람의 승인](/blog/approve-ai-agent-email-sends)을 필수로 설정할 수도 있습니다. 그러면 모든 발송, 답장, 전달, 초안 발송, 예약 발송이 사람이 승인할 때까지 보류됩니다.

## 5단계: 메시지 하나로 확인

Outlook이나 웹메일에서 고유한 제목을 붙인 테스트 메시지를 회사 주소로 보낸 다음, 새 채팅에서 다음과 같이 요청해 보세요.

> orders@example.com에서만 “주문 테스트 218”을 검색해 줘. 보낸 사람, 날짜, 제목을 보여 줘. 메시지는 그대로 두고 아무것도 변경하지 마.

ChatGPT가 메일을 확인하지 않고 답한다면 **@**를 입력하고 Any Mailbox를 선택하세요. 검색이 되면 다음도 시도해 보세요.

- "지난달 Stripe에서 온 청구서를 찾아서 금액을 알려 줘."
- "Alex가 보낸 최근 메시지에 답장을 작성하되, 초안으로만 남겨 둬."
- "이번 주 뉴스레터 중 보관해도 될 만한 것을 보여 주고, 내가 확인할 때까지 기다려 줘."

반복해서 쓸 루틴은 [메일함 분류 플레이북](/blog/ai-agent-triage-summarize-inbox)이나 [워크플로 프롬프트 모음](/blog/ai-agent-email-workflows-and-prompts)에서 시작하세요.

## 연결 후 ChatGPT가 할 수 있는 일

다음 작업을 순서대로 시도해 보세요. 각 작업에는 그에 맞는 권한이 필요합니다.

- **읽기 전용**. 어떤 메일함이 연결되어 있는지 물어본 다음, 한 주소에서 보낸 사람과 제목으로 검색합니다. 지원되는 첨부 파일의 텍스트를 요청합니다.
- **표준**. 답장을 초안으로 저장하고 메일 앱에서 검토합니다. 발송하려면 SMTP도 필요합니다.
- **전체 접근 또는 사용자 지정 권한**. 메시지를 기존 폴더로 옮기거나 답장을 예약합니다. 자동 발송에 의존하기 전에 메일함의 승인 설정을 확인하세요.

염두에 둘 한계가 하나 있습니다. 채팅 안에서 ChatGPT는 메시지가 도착하는 순간이 아니라 사용자가 요청할 때 새 메일을 확인합니다. 커넥터에는 ChatGPT를 스스로 깨우는 기능이 없습니다. (직접 작성한 코드는 깨울 수 있습니다. Pro와 Business 워크스페이스는 API 키에서 웹훅을 추가해 새 메일이 도착하면 지정한 URL로 POST 요청을 받을 수 있습니다.)

## 문제 해결

- **ChatGPT가 메일을 확인하지 않고 답합니다.** **@**를 입력하고 **Any Mailbox**를 선택하세요. 커스텀 서버라면 직접 정한 이름을 선택합니다.
- **워크스페이스에서 Any Mailbox를 설치할 수 없습니다.** Business나 Enterprise 워크스페이스에서는 멤버가 쓸 수 있는 플러그인을 관리자가 정합니다. 관리자에게 허용을 요청하세요.
- **커스텀 MCP 서버를 추가하는 옵션이 없습니다.** 커스텀 MCP 서버는 휴대폰 앱이 아니라 브라우저의 chatgpt.com에서 추가하며, OpenAI는 Business, Enterprise, Edu 워크스페이스에 제공합니다. Business 워크스페이스에서는 관리자나 소유자만 만들 수 있습니다.
- **서비스가 비밀번호를 거부합니다.** 로그인 이름을 확인하고, 서비스가 앱 비밀번호를 요구하는지 확인하세요. 2단계 인증을 켠 뒤에만 앱 비밀번호를 발급하는 서비스도 있습니다.
- **커스텀 IMAP 연결이 시간 초과됩니다.** 호스트, 포트, TLS 방식을 확인하세요. 993 포트는 보통 암시적 TLS를, 143 포트는 보통 STARTTLS를 사용합니다.
- **ChatGPT가 연결되지만 메일이 보이지 않습니다.** 대시보드에서 메일함이 활성 상태인지, 연결에 \`read:email\` 권한이 있는지 확인하고, ChatGPT에 \`inbox_list\`를 먼저 호출하라고 요청하세요.
- **ChatGPT가 메일을 읽지만 보내지 못합니다.** 메일함에 SMTP가 연결되어 있는지, 연결에 발송 권한이 있는지 확인하세요. 메일함이 승인을 요구한다면 대시보드의 승인에서 보류된 발송을 확인하세요.

## 자주 묻는 질문

**회사 이메일을 ChatGPT에 연결할 수 있나요?**
네. 메일함을 MCPEmails에 연결하고 ChatGPT에서 Any Mailbox를 열어 로그인하세요. 메일함이 웹 호스팅 업체, Google Workspace, Microsoft 365 중 어디에 있든 자체 도메인 주소에서 작동합니다.

**ChatGPT가 IMAP 이메일을 지원하나요?**
ChatGPT만으로는 안 됩니다. ChatGPT의 자체 메일 플러그인은 Gmail, Outlook, iCloud Mail용입니다. Any Mailbox는 IMAP과 SMTP를 지원하는 모든 메일함을 연결합니다.

**ChatGPT에 API 키가 필요한가요?**
아니요. Any Mailbox는 OAuth로 로그인하며, 커스텀 MCP 서버도 OAuth를 선택하면 마찬가지입니다. API 키는 스크립트와 브라우저 로그인을 할 수 없는 클라이언트를 위한 것입니다. OpenAI Codex는 별도의 [설정 페이지](/docs/codex)가 있습니다.

**제 이메일이 MCPEmails 서버에 저장되나요?**
MCPEmails는 요청이 있을 때 이메일 서비스에서 메시지를 가져옵니다. 메일함 로그인 정보는 암호화하며, 승인 대기나 예약 발송 같은 기능에 필요한 내용은 보관할 수 있습니다. ChatGPT는 워크스페이스의 데이터 설정에 따라 도구 결과를 받습니다.

**비용은 얼마인가요?**
Free 요금제로 메일함 하나를 연결할 수 있습니다. 유료 요금제는 메일함을 더 추가할 수 있습니다. [요금 페이지](/pricing)를 참고하세요.

## 다음 단계

[무료로 시작](/signup)해 메일함을 추가하고 ChatGPT에서 Any Mailbox를 여세요. 어떤 메일함에 접근할 수 있는지 물어보세요. 다른 메일함은 [ChatGPT 설정 가이드](/docs/chatgpt)나 [도구 레퍼런스](/docs)를 참고하세요.`,
};

export default translation;
