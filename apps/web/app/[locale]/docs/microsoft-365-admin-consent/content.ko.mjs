// Korean copy for /docs/microsoft-365-admin-consent. Same shape as `en` in
// content.mjs; the source notes for every claim are there.
// Microsoft's "Need admin approval" stays in English with the Korean meaning
// in brackets once, in the title. The Entra role names and the admin center labels (Entra
// ID, Enterprise apps, All applications, Permissions, Grant admin consent,
// Assignment required) stay in English as the English page shows them: they
// were not read against the Korean portal. MCPEmails dashboard labels follow
// messages/ko/dashboardChrome.json.

import { MS_GRANT, MS_ASSIGN, CLAUDE_M365 } from './links.mjs';

const ko = {
  meta: {
    title: 'Microsoft 365 관리자 승인이 필요할 때: MCPEmails 승인 방법',
    description:
      '회사 Outlook 또는 Microsoft 365 메일함을 Claude나 ChatGPT에 연결할 때 Microsoft가 "Need admin approval"을 표시하는 이유와 IT 관리자에게 보낼 링크를 안내합니다.',
  },
  breadcrumb: 'Microsoft 365 관리자 승인',
  eyebrow: '문서',
  title: 'Microsoft 365: "Need admin approval"(관리자 승인 필요)',
  lead:
    '조직에서 직원이 앱의 메일 접근을 직접 승인하지 못하게 해 두면 Microsoft가 "Need admin approval"을 표시합니다. IT 관리자가 MCPEmails를 한 번 승인하면 조직의 모든 구성원이 자신의 메일함을 연결할 수 있습니다. 이 페이지는 메일함을 연결하는 사람이 할 일과 관리자가 승인하는 내용을 함께 설명합니다.',
  sections: [
    {
      id: 'why',
      h: 'Microsoft가 관리자를 요구하는 이유',
      items: [
        '2025년 말부터 회사 및 학교 테넌트에 적용되는 Microsoft의 기본 동의 정책은 직원이 앱에 `Mail.Read`, `Mail.ReadWrite` 같은 메일 권한을 승인하지 못하게 합니다. 이 경우 Microsoft는 일반적인 동의 화면 대신 **Need admin approval**을 표시합니다.',
        '이 설정은 사용자 계정이나 MCPEmails가 아니라 조직이 정합니다. 확인된 게시자라고 해서 앱이 이 단계를 건너뛸 수는 없으며, 모든 앱에 대해 사용자 동의를 꺼 둔 조직도 있습니다.',
        '개인 Microsoft 계정(Outlook.com, Hotmail, Live)은 조직도 관리자도 없으므로 이 화면이 나타나지 않습니다.',
        `Claude의 자체 Microsoft 365 커넥터에도 같은 요건이 있습니다. [Anthropic 도움말 문서](${CLAUDE_M365})에 따르면 Microsoft Entra Global Administrator(전역 관리자)가 먼저 동의해야 조직 구성원이 커넥터를 사용할 수 있습니다. 아래 단계는 메일함을 Claude, ChatGPT 및 기타 MCP 클라이언트에 연결하는 MCPEmails에 대한 것입니다.`,
      ],
    },
    {
      id: 'connecting',
      h: '메일함을 연결하는 경우',
      ordered: true,
      items: [
        'MCPEmails 대시보드에서 **메일함**을 열고 **메일함 연결**을 누른 다음, Outlook을 선택하고 **Microsoft로 연결**을 클릭하세요.',
        'Microsoft가 **Need admin approval**을 표시하면 대시보드로 돌아오세요. 대시보드에 조직의 메일함 접근 승인이 필요하다는 안내와 함께 **IT 관리자용 링크 받기**가 표시됩니다. 연결 창의 Outlook 항목에서도 **관리자용 승인 링크 받기**로 같은 링크를 받을 수 있습니다.',
        '링크를 복사해 이메일이나 채팅으로 IT 관리자에게 보내세요. 링크는 7일 동안 유효하며 여러 번 열 수 있습니다. 관리자에게는 MCPEmails 계정이 필요하지 않습니다.',
        '관리자가 승인하면 **Microsoft로 연결**을 다시 클릭하세요. 본인 계정으로 로그인하면 메일함이 연결됩니다.',
      ],
    },
    {
      id: 'self-admin',
      h: '본인이 관리자인 경우',
      items: [
        '같은 대화 상자에서 **제가 관리자입니다. 지금 승인**을 클릭하세요. 현재 탭에서 Microsoft 승인 페이지가 열리며, 승인한 뒤 대시보드로 돌아와 메일함을 연결하면 됩니다.',
        '해당 페이지에서는 다음 섹션에 나열된 역할 중 하나를 가진 계정으로 로그인하세요. 역할이 없는 사용자 계정은 소규모 테넌트에서도 승인할 수 없습니다.',
      ],
    },
    {
      id: 'admin',
      h: 'IT 관리자인 경우',
      items: [
        '링크를 열면 MCPEmails에 대한 Microsoft의 관리자 동의 페이지(`login.microsoftonline.com/organizations/v2.0/adminconsent`)가 열립니다. Microsoft 페이지에서 Microsoft 회사 계정으로 로그인합니다. MCPEmails는 비밀번호를 볼 수 없습니다.',
        `승인하려면 위임된 권한에 대해 테넌트 전체 동의를 부여할 수 있는 역할이 필요합니다. [Microsoft 문서](${MS_GRANT})에는 Privileged Role Administrator, Cloud Application Administrator, Application Administrator, AI Administrator가 나열되어 있으며, Global Administrator도 승인할 수 있습니다.`,
        '권한을 검토하고 수락하세요. 승인은 한 번으로 조직 전체에 적용됩니다. 각 사용자는 연결할 때 여전히 본인 계정으로 로그인하며, 그 계정으로 이미 열 수 있는 것에만 접근합니다.',
        '그다음 Microsoft가 승인을 확인했는지 알려 주는 MCPEmails 페이지로 이동합니다. 추가로 할 일은 없습니다.',
        '링크 자체는 아무 권한도 부여하지 않습니다. Microsoft의 절차를 시작할 뿐이며, Microsoft 페이지에서 수락하기 전까지 테넌트에는 아무 변화가 없습니다.',
        `관리 센터를 선호하시나요? MCPEmails가 이미 **Entra ID**, **Enterprise apps**, **All applications** 아래에 표시된다면, 열어서 **Permissions**를 선택하고 **Grant admin consent**를 클릭하세요. 이 경로는 [Microsoft 가이드](${MS_GRANT})에 설명되어 있습니다.`,
      ],
    },
    {
      id: 'permissions',
      h: '관리자가 승인하는 권한',
      items: [
        '`Mail.ReadWrite`(위임됨): 로그인한 사용자의 메일함에서 메일을 읽고 변경합니다. AI가 검색, 읽기, 초안 작성, 이동, 플래그 지정, 폴더 관리, 삭제를 할 수 있게 됩니다.',
        '`Mail.Send`(위임됨): 로그인한 사용자로서 메일을 보냅니다. `Mail.ReadWrite`에는 발송이 포함되지 않으므로 별도의 권한입니다.',
        '`offline_access`: 사용자가 연결을 해제하거나 접근 권한이 제거될 때까지 다시 로그인하지 않아도 연결이 유지되게 합니다.',
        '각 사용자가 로그인할 때 MCPEmails는 이름과 주소를 읽기 위해 `openid`, `profile`, `email`도 요청합니다. 동의 정책은 이러한 기본 로그인 정보를 제한하지 않으므로 관리자 승인에는 포함되지 않습니다.',
        '모든 권한은 위임된 권한입니다. MCPEmails는 애플리케이션 권한을 요청하지 않으므로, 로그인한 사람을 대신해서만 동작하고 그 사람이 이미 열 수 있는 것에만 접근합니다. 본인의 사서함과, Exchange에서 권한을 부여받은 공유 사서함이 해당합니다.',
        '공유 또는 위임된 사서함에는 위임된 권한 두 개, `Mail.ReadWrite.Shared`와 `Mail.Send.Shared`가 더 필요합니다. 일반 사서함용으로 받은 승인은 이 권한을 포함하지 않습니다. 사용자가 연결 창에서 **공유 또는 위임된 사서함**에 체크하면 새 승인 링크를 받습니다. 읽으려면 Exchange의 모든 권한(Full Access)이, 보내려면 Send As 또는 Send on Behalf 권한이 필요합니다.',
        '메일은 요청할 때마다 Microsoft에서 실시간으로 가져오며 저장하지 않습니다. 로그인할 때마다 발급되는 토큰은 저장 시 암호화되고, 데이터는 스톡홀름에 저장됩니다. [보안](/security) 페이지를 참고하세요.',
      ],
    },
    {
      id: 'control',
      h: '나중에 접근 권한 제한 또는 제거',
      items: [
        `일부 사용자만 연결할 수 있게 하려면 **Enterprise apps**에서 MCPEmails의 **Assignment required**(할당 필요)를 켜고, 로그인할 수 있는 사용자나 그룹을 할당하세요. 단계는 [Microsoft 가이드](${MS_ASSIGN})에 나와 있습니다.`,
        '조직 전체에서 제거하려면 **Enterprise apps**에서 MCPEmails를 삭제하거나 사용 중지하세요.',
        '각 사용자는 MCPEmails 대시보드에서 메일함을 삭제해 언제든지 자신의 메일함 연결을 해제할 수 있습니다.',
      ],
    },
    {
      id: 'problems',
      h: '그래도 연결되지 않는 경우',
      items: [
        '**"승인이 완료되지 않았습니다".** Microsoft가 승인을 확인하지 않아 Outlook이 계속 차단된 상태입니다. 관리자가 위에 나열된 역할 중 하나를 가진 계정으로 로그인한 상태에서 링크를 다시 엽니다.',
        '**"승인되지 않았습니다".** Microsoft 화면에서 승인이 취소되었으며 변경된 것은 없습니다. 준비되면 링크를 다시 여세요.',
        '**"만료된 링크입니다" 또는 "유효하지 않은 링크입니다".** 링크는 7일 동안 유효하며 전체를 빠짐없이 복사해야 합니다. 대시보드에서 새 링크를 받으세요.',
        '**"처음부터 다시 시작하세요".** 승인에 10분 넘게 걸렸거나 다른 브라우저에서 완료되었습니다. 링크를 다시 열고 같은 브라우저에서 끝까지 진행하세요.',
        '**Outlook 메일함 없음.** Exchange 라이선스가 없는 관리자 계정처럼 Exchange Online 메일함이 없는 계정은 연결할 대상이 없으므로 MCPEmails가 거부합니다. 메일이 다른 곳에서 호스팅된다면 IMAP으로 연결하세요.',
        '**승인 페이지 대신 요청 양식이 표시됨.** 조직에서 Microsoft의 관리자 동의 워크플로를 켜 두었다면, 연결을 시도하는 사용자에게 승인 요청 양식이 표시될 수 있습니다. 관리자는 그 요청을 승인하거나 MCPEmails 링크를 바로 열면 됩니다.',
      ],
    },
  ],
  evidence: {
    h: '직접 확인하기',
    intro: 'MCPEmails는 오픈 소스입니다. 다음 파일에서 이 페이지에 설명된 링크를 만들고, 승인을 시작하고, 권한을 나열합니다.',
    labels: {
      link: '서명된 7일짜리 승인 링크와 결과 상태',
      route: '링크가 여는 공개 경로와 관리자에게 요청하는 권한',
      oauth: '각 사용자가 로그인할 때 허용하는 권한과 "Need admin approval" 응답을 인식하는 방법',
    },
  },
  cta: {
    title: 'Microsoft 365 메일함 연결',
    sub: '메일함 1개는 계속 무료입니다.',
    button: '시작하기',
    providers: 'Microsoft 365 설정',
  },
};

export default ko;
