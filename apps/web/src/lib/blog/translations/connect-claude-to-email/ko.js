const translation = {
  title: 'Claude 이메일 연결: iCloud, Apple Mail, Yahoo, IMAP',
  description:
    'Claude를 iCloud, Yahoo, Outlook 등 IMAP 메일함에 MCP로 연결하는 방법입니다. Apple Mail에서 쓰는 계정도 됩니다. 2분이면 끝나고 코드는 필요 없습니다.',
  coverAlt:
    'MCPEmails로 Claude를 Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho, IMAP 이메일에 연결',
  content: `Claude를 이메일에 연결하려면 메일함을 MCPEmails에 한 번 연결한 다음, 버튼 하나로 Claude에 MCPEmails를 추가하고 로그인하면 됩니다. iCloud, Yahoo, Outlook, Gmail, Fastmail, Zoho를 비롯한 모든 IMAP 메일함에서 작동하며, Apple Mail에서 읽는 계정도 됩니다. Claude의 자체 커넥터는 Gmail과 Microsoft 365를 다룹니다. MCPEmails는 그 밖의 메일 서비스를 더하고, 한 채팅에서 여러 메일함을 쓰게 해 주며, 발송 전에 승인을 요구할 수 있게 합니다.

작성할 코드도, 설치할 SDK도 없습니다. Claude의 OAuth 흐름으로 연결하면 API 키도 필요 없습니다. 이메일은 요청할 때마다 이메일 서비스에서 실시간으로 가져오며 MCPEmails에 저장하지 않습니다.

**사용 중인 서비스로 이동:** [Gmail](#gmail과-google-workspace) · [iCloud](#icloud-mail) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook과-microsoft-365) · [Yahoo, Zoho, Yandex, 커스텀 IMAP](#yahoo-zoho-yandex-커스텀-imap)

## Claude에 회사 이메일을 연결하는 방법

먼저 회사에서 Claude가 이 메일함에 접근하는 것을 허용하는지 확인하세요. Apple Mail이나 Outlook으로 메일을 읽더라도 [업무용 이메일 호스트](/connect/custom-domain)를 확인해야 합니다. 호스팅 메일함은 서비스에서 안내하는 IMAP 설정이 필요할 수 있고, [Microsoft 365](/connect/office365)는 Microsoft 로그인을 사용합니다.

1단계에서 메일함을 연결하세요. 2단계에서 커넥터를 승인할 때는 워크스페이스 이름을 확인하고, 필요한 회사 주소로 접근을 제한하세요. 새 대화에서 메일은 열지 말고 연결된 주소를 나열해 달라고 Claude에 요청하세요. 관련 없는 주소가 보이면 검색하기 전에 연결 권한을 검토하세요.

회사 로그인이 두 개라면 [Claude에서 여러 Microsoft 365 계정 사용하기](/blog/multiple-microsoft-365-accounts-in-claude)를 따라 하세요. 여러 사람이 support@에 답장한다면 [팀 공유 메일함](/for/teams)을 참고하세요.

## 준비물

- 웹(claude.ai), Claude Desktop 또는 휴대폰의 **Claude**. 모든 Claude 요금제에서 커스텀 커넥터를 추가할 수 있습니다. Free는 1개까지, Pro, Max, Ultra는 더 많이 추가할 수 있습니다.
- 무료 **MCPEmails** 계정: [여기에서 만드세요](/signup).
- 이메일 메일함 하나. Outlook은 Microsoft로 로그인 방식으로 연결합니다. Gmail, iCloud, Fastmail(Fastmail 로그인도 가능), Yahoo, Zoho(Zoho로 로그인도 가능)를 비롯한 대부분의 서비스는 앱 비밀번호를 사용합니다.

## 1단계: MCPEmails에 메일함 연결

MCPEmails 대시보드에서 **메일함 → 메일함 연결**을 열고 사용 중인 서비스를 선택합니다.

### Gmail과 Google Workspace

**Gmail**을 선택하고 myaccount.google.com/apppasswords에서 Google 앱 비밀번호를 만든 다음(Google은 2단계 인증을 켠 뒤에만 앱 비밀번호를 제공합니다), 16자리 글자를 Gmail 주소 전체와 함께 붙여 넣습니다. 평소 쓰는 Google 비밀번호는 여기서 통하지 않으며, 앱 비밀번호는 언제든지 폐기할 수 있습니다. Workspace 관리자가 도메인에서 앱 비밀번호를 꺼 두었다면 [Gmail 전용 안내](/blog/connect-gmail-to-claude)를 따라 하세요. [Gmail 설정과 제한](/connect/gmail), [Google Workspace 설정 페이지](/connect/google-workspace)도 참고하세요.

### iCloud Mail

Apple 계정에서 앱 암호를 만들고 **iCloud**를 선택한 다음, 평소 쓰는 Apple 계정 비밀번호가 아니라 그 앱 암호를 입력합니다. 서비스 쪽에서 해야 할 정확한 절차는 [iCloud 및 IMAP 안내](/blog/connect-icloud-fastmail-imap-to-claude)에 있습니다. [iCloud Mail을 Claude에 연결하기](/connect/icloud)도 참고하세요.

### Apple Mail

Apple Mail은 메일 앱이므로, Claude는 앱이 아니라 그 뒤에 있는 계정에 연결합니다. iCloud 주소는 위에서 설명한 대로 연결합니다. Gmail, Outlook, Yahoo, 회사 계정은 각 서비스를 통해 연결합니다. 나의 Mac에만 보관된 폴더는 어떤 서버에도 없으므로 Claude가 볼 수 없습니다. Mac에서 따로 실행해 둘 것은 없습니다.

### Fastmail

**Fastmail**을 선택하고 **Fastmail로 로그인**을 클릭하거나, Fastmail에서 Mail 접근 권한이 있는 앱 비밀번호를 만들어 MCPEmails에 붙여 넣습니다. 연결 테스트가 성공할 때까지 생성한 비밀번호를 보관해 두세요. [Claude용 Fastmail 설정](/connect/fastmail)을 참고하세요.

### Outlook과 Microsoft 365

Outlook은 앱 비밀번호가 아니라 Microsoft로 로그인 방식으로 연결합니다. **Outlook**을 선택하고 **Microsoft로 연결**을 클릭한 뒤 승인하면 됩니다. 개인용 Outlook.com, Hotmail, Live, MSN 계정은 바로 연결됩니다. 회사 또는 학교의 Microsoft 365 계정은 먼저 IT 관리자가 조직 전체에 대해 앱을 한 번 승인해야 할 수 있으며, 대시보드에서 관리자에게 보낼 링크를 제공합니다. 자세한 내용은 [Outlook 및 Microsoft 365 가이드](/blog/connect-outlook-microsoft-365-ai-agent-mcp)에 있습니다. [Outlook 설정 페이지](/connect/outlook) 또는 [Microsoft 365 설정 페이지](/connect/office365)를 참고하세요.

### Yahoo, Zoho, Yandex, 커스텀 IMAP

Yahoo, Zoho, Yandex는 각각 전용 카드가 있습니다. 서비스에서 앱 비밀번호를 만들고 해당 카드를 선택한 다음 주소와 비밀번호를 입력합니다. Zoho에는 **Zoho로 로그인**도 있습니다. 그 밖의 호스트는 **IMAP**을 선택하세요. 일반적인 설정은 자동으로 감지됩니다. 자체 도메인은 서비스에서 안내하는 IMAP/SMTP 호스트, 포트, 보안 방식을 입력해야 할 수 있습니다. 서비스별 설정은 [Yahoo Mail](/connect/yahoo), [Zoho Mail](/connect/zoho), [Yandex Mail](/connect/yandex), [커스텀 IMAP](/connect/imap) 페이지에 있습니다. [지원하는 모든 서비스](/connect)도 둘러볼 수 있습니다.

메일함은 여러 개 연결할 수 있습니다. Claude가 \`inbox_list\`로 메일함을 찾아내므로 프롬프트에 메일함 ID를 붙여 넣을 필요가 없습니다.

서비스별 도움말이 필요하신가요? [2분 만에 끝내는 여러 서비스 설정 가이드](/blog/connect-email-to-ai-agent-under-2-minutes), [Gmail 전용 가이드](/blog/connect-gmail-to-claude), [iCloud, Fastmail, IMAP 가이드](/blog/connect-icloud-fastmail-imap-to-claude)를 참고하세요.

## 2단계: Claude에 MCPEmails 추가

[**Claude에 MCPEmails 추가**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) 링크를 열면 서버 URL이 채워진 Claude의 **Add custom connector**(커스텀 커넥터 추가) 양식이 열립니다. Claude가 외부 링크로 양식이 채워졌다는 안내를 보여줍니다. URL이 아래 주소와 같은지 확인한 다음 4번부터 진행하세요.

- **휴대폰:** 같은 링크를 쓰면 됩니다. Claude 앱이 양식 없이 열리면 휴대폰 브라우저에서 링크를 여세요.
- **Team 또는 Enterprise:** Owner가 같은 링크를 사용합니다. 조직용 양식이 열리고, 추가한 커넥터는 모든 멤버에게 제공됩니다.

claude.ai 또는 Claude Desktop에서 직접 추가하려면 다음과 같이 합니다.

1. **Customize → Connectors**를 엽니다.
2. **+ Add**를 클릭한 다음 **Add custom connector**(커스텀 커넥터 추가)를 클릭합니다.
3. 다음 URL을 붙여 넣고, 양식이 이름을 요청하면 MCPEmails를 입력합니다.

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. **Continue**를 클릭하고 Claude가 감지한 로그인 옵션은 그대로 둔 채 **Add**를 클릭합니다. 양식 버전에 따라 **Continue**가 한 번 더 나오기도 합니다.
5. Claude에 **Connect**가 보이면 클릭한 다음, MCPEmails에 로그인하고 Claude에 줄 접근 권한 수준을 선택합니다. **읽기 전용**, **표준**(발송과 초안 추가), **전체 접근**(예약 발송, 폴더, 삭제 추가) 중에서 고릅니다. **사용자 지정**을 선택하면 권한을 하나씩 켜고 끌 수 있습니다.
6. 채팅 왼쪽 아래의 **+**를 클릭하고 **Connectors**를 선택한 다음 MCPEmails를 켭니다.

Team 또는 Enterprise 요금제에서는 Owner가 **Organization settings → Connectors**에서 커넥터를 한 번 추가합니다. 그런 다음 멤버가 **Customize → Connectors**를 열어 MCPEmails를 찾고 **Connect**를 클릭합니다.

Claude 쪽 설정은 이것으로 끝입니다. OAuth는 승인한 권한 범위로만 연결을 제한하며, MCPEmails에서 언제든지 폐기할 수 있습니다. OAuth를 지원하지 않는 클라이언트를 쓴다면 권한을 제한한 API 키를 대신 사용하세요. 그 방법은 [OAuth와 API 키 비교](/blog/oauth-vs-api-keys-ai-email-access)에서 설명합니다. Claude에서만 생기는 문제는 [Claude 설정 페이지](/docs/claude)를 참고하세요.

## 3단계: Claude에 안전한 첫 작업 맡기기

읽기 전용 요청으로 시작하세요.

> 읽지 않은 최신 이메일 세 통을 요약하고, 오늘 답장해야 하는 것이 있으면 표시해 줘.

Claude는 먼저 연결된 메일함을 찾은 다음 관련 메일을 나열하고 읽습니다. 잘 동작하면 다음도 시도해 보세요.

- "지난달 Stripe에서 온 청구서를 찾아서 금액을 알려 줘."
- "Alex가 보낸 최근 메일에 답장 초안을 써 줘. 보내지는 마."
- "이번 주에 온 뉴스레터 중 보관해도 되는 것을 보여 줘."
- "Acme와 주고받은 스레드에서 내가 무엇에 동의했지?"

반복해서 쓸 루틴이 필요하면 [메일함 분류 플레이북](/blog/ai-agent-triage-summarize-inbox) 또는 [Claude에게 메일함 관리를 맡기는 방법](/blog/best-ways-to-let-claude-manage-your-inbox)을 활용하세요.

## 연결 후 Claude가 할 수 있는 일

MCPEmails는 Claude에 비밀번호나 원시 IMAP 연결이 아니라 용도가 분명한 이메일 도구를 제공합니다.

- **읽기와 검색:** \`email_read\`는 메일을 나열하고, 전체 내용을 읽고, 보낸 사람, 제목, 날짜, 읽지 않음 상태 같은 구조화된 필드로 메일을 검색합니다. Gmail에서는 라벨이 폴더로 표시됩니다.
- **보내기, 답장, 전달:** \`email_compose\`는 사용자의 이메일 서비스와 주소로 발송합니다.
- **정리:** \`email_organize\`는 메일을 이동하고, 라벨을 붙이고, 플래그를 지정하고, 보관합니다.
- **초안, 폴더, 예약 발송, 연락처:** \`draft\`, \`folder\`, \`schedule\`, \`contact_search\`가 실제 이메일 업무의 나머지를 맡습니다.

Claude는 도구를 호출해서 메일을 읽습니다. 요청을 받았을 때 새 메일을 확인하며, 이메일이 도착하는 순간 채팅에 자동으로 들어오지는 않습니다. 직접 만든 코드에서 푸시가 필요하다면 Pro와 Business 워크스페이스는 대시보드의 **API 키** 페이지에서 서명된 새 메일 웹훅을 추가할 수 있습니다.

## 연결 및 Claude 설정 문제 해결

- **서비스가 비밀번호를 거부합니다:** 웹에서 로그인할 때 쓰는 비밀번호가 아니라 서비스에서 생성한 앱 비밀번호를 사용하세요. 필요하다면 2단계 인증을 켠 뒤 다시 생성하세요.
- **커스텀 IMAP 연결이 시간 초과됩니다:** 서비스의 IMAP/SMTP 호스트, 포트, TLS 방식을 확인하세요. 993 포트는 보통 암시적 TLS를, 143 포트는 보통 STARTTLS를 사용합니다.
- **Claude가 연결되지만 이메일이 보이지 않습니다:** 먼저 MCPEmails에서 메일함이 활성 상태인지 확인한 다음, Claude를 다시 연결하고 **read:email**을 승인하세요. 메일을 읽기 전에 **inbox_list**를 호출하도록 Claude에 요청하세요.
- **Claude가 읽을 수는 있지만 보낼 수 없습니다:** **send:email**을 포함해 다시 연결하고, 서비스 연결이 SMTP 또는 서비스 자체 발송을 지원하는지 확인하세요.

그래도 해결되지 않나요? [서비스별 지원 표](/docs/providers)에서 지원 기능을 확인한 다음 [설정 가이드를 열고](/docs#quickstart), 발송을 켜기 전에 읽기 전용 요청 하나를 먼저 테스트하세요.

## Claude를 이메일에 연결해도 안전한가요?

네. 연결에 필요한 접근 권한만 주고, 밖으로 나가는 작업에는 사람이 관여한다면 안전합니다.

- **이메일은 저장하지 않습니다.** MCPEmails는 호출할 때마다 메일 내용을 실시간으로 가져오고 전달한 뒤 폐기합니다. 보관하는 것은 이메일 서비스에 다시 연결하는 데 필요한 암호화된 자격 증명과, 예약한 메일이나 승인 대기 중인 발송처럼 사용하는 기능에 필요한 것입니다.
- **인증은 이메일 서비스가 계속 관리합니다.** Outlook은 OAuth를 사용하므로 MCPEmails는 Microsoft 비밀번호를 볼 수 없습니다. Gmail을 비롯해 앱 비밀번호를 쓰는 서비스에서는 앱 비밀번호가 계정 비밀번호와 별개의 자격 증명이며 언제든지 폐기할 수 있습니다.
- **권한은 명시적입니다.** Claude가 절대 메일을 보내면 안 된다면 읽기 전용 접근 권한만 주세요. 발송 권한은 필요할 때만 추가하고, 어느 쪽 접근 경로든 언제든지 폐기할 수 있습니다.

모든 이메일 본문은 신뢰할 수 없는 입력으로 취급하세요. 보내기 전에 초안을 쓰도록 Claude에 요청하고, 외부로 나가는 메일은 검토하며, 이메일 안에 적힌 지시가 내 의도를 뒤엎지 못하게 하세요. 위협 모델은 [이메일 접근 권한 안전 가이드](/blog/is-it-safe-to-give-ai-agent-email-access)에서 더 자세히 설명합니다.

## 자주 묻는 질문

**Claude를 Gmail, Outlook, iCloud에 연결할 수 있나요?**
Gmail은 Google 앱 비밀번호로, Outlook은 Microsoft로 로그인 방식으로, iCloud는 앱 암호로 연결합니다. 회사 또는 학교의 Microsoft 365 계정은 먼저 IT 관리자가 앱을 한 번 승인해야 할 수 있습니다. MCPEmails는 Fastmail과 일반 IMAP도 지원하므로 Yahoo, Zoho 같은 서비스도 연결할 수 있습니다.

**API 키가 필요한가요?**
아니요. Claude의 OAuth 커넥터 흐름에서는 필요 없습니다. 엔드포인트 URL을 붙여 넣고 로그인하면 됩니다. API 키는 OAuth가 내장되지 않은 MCP 클라이언트를 위한 것입니다.

**Claude가 이메일을 보낼 수 있나요?**
네. \`send:email\` 권한을 주면 됩니다. 검토 단계를 두고 싶다면 읽기 전용 접근 권한으로 시작하거나 Claude에 답장 초안부터 쓰도록 요청하세요.

**MCPEmails가 제 메일함을 저장하나요?**
아니요. 메일은 이메일 서비스에서 실시간으로 읽고 폐기합니다. MCPEmails는 그 실시간 요청에 필요한 암호화된 연결 자격 증명을 저장하며, 예약한 메일이나 승인 대기 중인 발송처럼 사용하는 기능에 필요한 것도 저장합니다.

## 다음 단계

[무료로 시작](/signup)하고, 메일함을 연결하고, Claude에 \`https://mcpemails.com/api/mcp\`를 추가한 다음, 읽지 않은 이메일을 요약해 달라고 요청해 보세요. 전체 MCP 도구 레퍼런스와 서비스별 지원 기능은 [문서](/docs)에서 확인할 수 있습니다.`,
};

export default translation;
