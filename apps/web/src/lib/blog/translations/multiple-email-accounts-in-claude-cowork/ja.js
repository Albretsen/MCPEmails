const translation = {
  title: 'Claude Coworkで複数のメールアカウントを使う方法（個人用Outlookにも対応）',
  description:
    'Claude Coworkは、Claudeのコネクタを通じてGmailとMicrosoftのメールにアクセスできます。職場と個人のすべての受信トレイを、1つのCoworkタスクで扱う方法を説明します。',
  coverAlt: 'GmailやOutlook.comを含む職場と個人のメールアカウントを、1つのClaude Coworkタスクに接続した様子',
  content: `**Claude CoworkはClaudeのチャットと同じコネクタを使うため、メールに関する制限も同じです。GmailコネクタではGoogleアカウントを、Microsoft 365コネクタではMicrosoftアカウントを1つ使え、個人用のOutlook.comアカウントを受け付けるのはFree、Pro、Max、Ultraの各プランに限られます。** 2026年12月16日から、Gmailコネクタは複数のGoogleアカウントを保持できます。Anthropicが個人向けのFree、Pro、Maxプランを対象に挙げているベータ機能で、変更履歴はCoworkに触れていません。TeamやEnterpriseプランでの個人用のOutlook.comやHotmailのアドレス、YahooやiCloud、IMAPホスト上の会社のメールボックス、添付ファイル付きの送信には、カスタムコネクタが必要です。MCPEmailsのようなMCPサーバーを使えば、カスタムコネクタ1つで、接続したすべてのメールボックスをそれぞれの名前でCoworkタスクから使えます。

**目次：** [組み込みコネクタ](#coworkの組み込みメールコネクタで使えるもの) · [複数の受信トレイ](#1つのcoworkタスクで複数の受信トレイを使う) · [設定](#設定方法) · [権限](#送信は自分の管理下に置く) · [よくある質問](#よくある質問)

## Coworkの組み込みメールコネクタで使えるもの

Anthropicの[Coworkガイド](https://support.claude.com/en/articles/13345190-get-started-with-cowork)では、コネクタはチャットと同じ**カスタマイズ → コネクタ**ページで管理します。現在、ClaudeアプリではチャットとCoworkが同じ画面にまとめられています。Claudeアカウントで接続しているものが、そのままCoworkタスクで使えるものです。

- **Gmail。** ClaudeのGmailコネクタは、メールの閲覧、検索、下書き作成、送信ができます。2026年12月16日から複数のGoogleアカウントを保持できます。**カスタマイズ**でGmailを開き、**Add another account**（別のアカウントを追加）を選びます。[Anthropicの変更履歴](https://claude.com/changelog/connect-multiple-google-accounts)は、これを個人向けのFree、Pro、Maxプランのベータ機能として挙げており、対象はclaude.ai、デスクトップアプリ、モバイルアプリです。CoworkやTeam、Enterpriseプランには触れていないため、Coworkタスクから両方のアカウントが見えるかを確かめてから使ってください。
- **Microsoft 365。** [Microsoft 365コネクタ](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365)が受け付けるのは、職場や学校のアカウント（最初にグローバル管理者の同意が必要で、読み取り専用の状態から始まります）か、Free、Pro、Max、Ultraの各プランでは@outlook.comや@hotmail.comのような個人用Microsoftアカウント（管理者は不要）です。TeamとEnterpriseのプランには個人用の選択肢が表示されず、書き込みツールは添付ファイルを拒否します。
- **それ以外のすべて。** Yahoo、iCloud、Fastmail、Zoho、IONOS、自社のメールサーバーには、Claudeの組み込みコネクタがありません。

つまり、GmailにYahoo、iCloud、会社のIMAPメールボックスを加える、あるいはTeamプランで職場のメールボックスに個人用のOutlook.comを加える、といったよくある組み合わせは、組み込みコネクタだけではCoworkで扱えません。

## 1つのCoworkタスクで複数の受信トレイを使う

[カスタムコネクタ](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)はリモートのMCPサーバーで、AnthropicはClaude、Cowork、Claude Desktopで使えるとしています。ClaudeはAnthropicのクラウドからカスタムコネクタに接続するため、Coworkには1つ制約があります。\`claude_desktop_config.json\`で設定したローカルのMCPサーバーは、Coworkでは使えません。サーバーはインターネットからアクセスできる必要があります。

MCPEmailsはホスト型のMCPサーバーなので、この条件はすでに満たしています。各メールボックスを一度MCPEmailsに接続し、ClaudeにURLを1つ追加すれば、すべてのメールボックスをCoworkタスクで使えます。

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **プロバイダーは自由に組み合わせ可能。** Googleのアプリ パスワードで接続する[GmailとGoogle Workspace](/connect/gmail)、Microsoftでのログインで接続する[個人用のOutlook.com、Hotmail、Live](/connect/outlook)と[職場のMicrosoft 365](/connect/office365)、[iCloud](/connect/icloud)、[Yahoo](/connect/yahoo)、[Fastmail](/connect/fastmail)、[Zoho](/connect/zoho)、そして[IMAPとSMTP](/connect/imap)に対応したあらゆるメールボックス。
- **メールボックスごとに名前で識別。** タスクは\`inbox_list\`を呼び出して、接続済みのすべてのアドレスを表示名とともに確認します。そのため「info@と自分のOutlookを確認して」と頼むのに追加の設定は要りません。
- **正しいアドレスから返信。** 各メールボックスは、それぞれのプロバイダーから、それぞれの送信者名と署名で送信します。
- **保存しない。** タスクが読むメールはリクエストのたびにプロバイダーからその場で取得し、当社のサーバーには保存しません。

個人用のOutlook.comアドレスはMicrosoftでのログインで接続でき、管理者は不要です。職場のMicrosoft 365アカウントでは、IT管理者が組織としてMCPEmailsを一度承認する必要がある場合があります。何を承認するのかと、IT管理者に渡すリンクは[Microsoft 365の管理者の同意](/docs/microsoft-365-admin-consent)で説明しています。

## 設定方法

1. **メールボックスを接続します。** [MCPEmailsの無料アカウントを作成](/signup)し、**受信トレイ**を開いて**受信トレイを接続**を、メールボックスごとに1回ずつ行います。それぞれに「個人のOutlook」「Acme営業」のようなわかりやすい表示名を付けてください。Claudeはこの名前を読んでメールボックスを区別します。
2. **Claudeにコネクタを追加します。** **カスタマイズ → コネクタ**を開き、**+ 追加**をクリックして**カスタムコネクタを追加**を選びます。名前をMCPEmailsとし、\`https://mcpemails.com/api/mcp\`を入力して**続行**をクリックし、検出されたログイン設定はそのままにして**追加**をクリックします。TeamプランとEnterpriseプランではOwnerが追加し、メンバーは**接続**をクリックします。
3. **ログインしてアクセス権を選びます。** 読むだけのタスクなら**読み取り専用**、下書きと送信を加えるなら**標準**、予約送信、フォルダー、削除まで加えるなら**フルアクセス**を選びます。
4. **Coworkで有効にします。** タスクで**+**メニューを開き、コネクタの中のMCPEmailsをオンにします。

各画面は[Claudeの設定ガイド](/blog/connect-claude-to-email)で、カスタムコネクタにできることとできないことは[Claudeのカスタムコネクタとは](/blog/claude-custom-connectors-explained)で確認できます。

Cowork自体は、ClaudeのPro、Max、Team、Enterpriseプランで使えます。MCPEmailsのFreeプランで接続できるメールボックスは1つです。複数のメールボックスには有料プランが必要で、[料金ページ](/pricing)に一覧があります。

## 送信は自分の管理下に置く

Coworkタスクは多くの手順を自分で進めるため、確認なしで何をしてよいかを最初に決めておきます。

- **Claudeで。** AnthropicのCoworkガイドによると、コネクタのツールごとに**常に許可**、**承認が必要**、**ブロック**を設定できます。MCPEmailsの送信ツールを**承認が必要**にすれば、Claudeは送信のたびに止まって確認します。TeamプランとEnterpriseプランでは、組織の設定で書き込みツールに承認が必須になっている場合もあります。
- **MCPEmailsで。** 各メールボックスには**送信ルール**があります。**チャットで確認**では、Claudeがメールを表示してあなたの承諾を待ちます。**送信前に確認**では、サインインした人が承認するまで各送信が保留されます。この承認はClaudeが代わりに行うことはできません。非公開のメールボックスはその所有者が、会社のメールボックスはワークスペースのオーナーまたは管理者が承認します。詳しくは[AIによるメール送信を人が承認する方法](/blog/approve-ai-agent-email-sends)をご覧ください。
- **まず下書きに。** メールの作成を頼むと、MCPEmailsはそのメールボックスに下書きとして保存するようClaudeに指示します。送信される前に、内容を読んで編集できます。

メールは他人が書いたもので、中にはAIを操ろうとして書かれたものもあります。メールを読み、送信もできるタスクでは、これらの確認のどれかをオンにしておいてください。

## 複数の受信トレイ向けのプロンプト

> MCPEmailsを使って、職場の受信トレイと個人のOutlookを確認し、この2日間に届いたメールのうち自分が返信すべきものをすべて一覧にしてください。1つのリストにまとめ、各行にどの受信トレイかを付けてください。送信や移動は一切しないでください。

> MCPEmailsを使って、来週のフライトの予約確認メールを探してください。接続しているすべての受信トレイを検索し、どの受信トレイにあるか教えてください。

> MCPEmailsを使って、最新の問い合わせへの返信をsales@から下書きし、下書きとして保存してください。送信はしないでください。

同じ要約を頼まずに毎朝受け取りたい場合は、1つ目のプロンプトをスケジュールに設定します。Claudeのスケジュールタスクは[ClaudeとChatGPTで毎日のメール要約を自動化する方法](/blog/daily-email-briefing-with-claude-and-chatgpt)で説明しています。ClaudeのチャットとChatGPTでの同じ設定は、[ClaudeとChatGPTに複数のGmailアカウントを接続する方法](/blog/multiple-email-accounts-in-claude-and-chatgpt)で説明しています。

## よくある質問

**Claude Coworkで2つのGmailアカウントを使えますか？**
2026年12月16日から、Claudeの組み込みGmailコネクタは複数のGoogleアカウントを保持できます。Anthropicが個人向けのFree、Pro、Maxプランを対象に挙げているベータ機能です。CoworkはClaudeアカウントのコネクタを使いますが、Anthropicの変更履歴はCoworkに触れていません。タスクから両方のアカウントが見えない場合は、両方をGoogleのアプリ パスワードでMCPEmailsに接続し、MCPEmailsをカスタムコネクタとして追加すれば、Coworkタスクから両方を使えます。

**Coworkで個人用のOutlook.comやHotmailのメールを読めますか？**
Free、Pro、Max、Ultraなら、ClaudeのMicrosoft 365コネクタで読めます（添付ファイルは不可）。TeamやEnterpriseのプランの場合、または添付ファイルやほかのメールボックスも一緒に使いたい場合は、アドレスをMicrosoftでのログインでMCPEmailsに接続し、MCPEmailsをClaudeに追加してください。手順は[ClaudeをHotmail・Outlook.comに接続する方法](/blog/connect-claude-to-outlook-com-hotmail)にあります。

**カスタムコネクタはCoworkで使えますか？**
はい。Anthropicは、カスタムコネクタをClaude、Cowork、Claude Desktopで使えるとしています。ただし、インターネットからアクセスできるリモートサーバーである必要があります。デスクトップの設定ファイルで指定したローカルサーバーは、Coworkでは使えません。

**メールボックスごとにコネクタが必要ですか？**
いいえ。MCPEmailsのコネクタ1つで、ワークスペース内のすべてのメールボックスを扱えます。同じURLが、Claudeのチャット、Cowork、ChatGPT、その他のMCPクライアントで使えます。

**ClaudeはCoworkからメールを送信できますか？**
はい。標準またはフルアクセスで接続したメールボックスなら、どれからでも送信できます。各コネクタの送信の扱いは[Claudeはメールを読める？送信もできる？](/blog/can-claude-read-my-email#claudeでメールを送信できる)で比較しています。

## 次のステップ

[無料で始める](/signup)から登録し、いちばんよく確認するメールボックスを接続して、MCPEmailsをClaudeに追加し、今日返信が必要なものをCoworkタスクに聞いてみてください。複数の答えではなく1つの答えにまとめたくなったら、ほかの受信トレイも追加しましょう。`,
};

export default translation;
