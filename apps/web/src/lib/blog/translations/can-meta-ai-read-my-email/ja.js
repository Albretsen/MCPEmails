const translation = {
  title: 'Meta AIはメールを読める？Meta AI、Muse、WhatsApp',
  description:
    'Meta AIが接続できるのは、決まった一覧にあるアプリだけです。Metaのエージェントアプリ「Muse」にはGmailとOutlookのコネクタがあり、Yahoo、iCloud、IMAPのメールはカスタムコネクタで接続できます。',
  coverAlt:
    'Meta AI、Muse、WhatsAppと、Gmail、Outlook、Yahoo、iCloud、IMAPのメールボックス',
  content: `**Meta AI（専用アプリのほか、WhatsApp、Instagram、Messengerの中で使えるアシスタント）がメールを読めるのは、決まった一覧にあるアプリからだけで、別のメールサービスを追加することはできません。** Metaの別のエージェントアプリであるMuseには、GmailとOutlook Mailの純正コネクタがあり、カスタムコネクタも追加できます。この方法で、MCPEmailsを通じてYahoo、iCloud、あらゆるIMAPメールボックスにアクセスできます。WhatsAppでもMuseとチャットできますが、カスタムコネクタを接続できるのはMuseアプリの中だけです。

**移動先：** [Meta AI](#meta-ai決まった一覧のアプリ) · [Muse](#musegmailoutlook-mailカスタムコネクタ) · [WhatsApp](#whatsappinstagrammessenger) · [そのほかのメールボックス](#あらゆるメールボックスをmuseに接続する) · [送信](#museはメールを送信できますか) · [よくある質問](#よくある質問)

## Meta AI：決まった一覧のアプリ

Meta AIは、meta.ai、Meta AIアプリ、そしてWhatsApp、Instagram、Messenger、Facebookの中で使えるアシスタントです。Metaの[Meta AIへのアプリ接続に関するヘルプページ](https://www.meta.com/help/artificial-intelligence/1066348732357744/)は、カレンダー、メール、そのほかのサードパーティ製アプリを扱っています。どれも、Metaが表示する一覧から選ぶものです。

- **アプリの場合：** メニューを開き、**Settings**、**Apps**の順に進んでアプリを選び、**Connect**、続いて**Yes, connect**をタップします。
- **ウェブの場合：** プロフィール写真をクリックし、**Settings**、**Apps**の順に進んで、同じ手順で接続します。

このページには、一覧にないサービスを追加する方法は書かれていません。サーバーのアドレスを入力する欄も、カスタムコネクタもありません。お使いのメールプロバイダーがアカウントの一覧にない場合、Meta AIはそのメールボックスを読めず、MCPEmailsをMeta AIに追加することもできません。

## Muse：Gmail、Outlook Mail、カスタムコネクタ

MuseはMeta AIとは別の製品です。Metaのエージェントアプリで、muse.aiとスマートフォンで使えます。この2つは接続を別々に管理しています。Meta AIで接続したサービスはMuseでは接続されておらず、その逆も同じです。

Museの組み込みコネクタは、**Settings**、**Connectors**の順に開くと一覧で確認できます。メール用は**Gmail**と**Outlook Mail**です。すべてのメールがどちらかにある場合は、まずそこで接続してください。

Museは**カスタムコネクタ**にも対応しています。Metaの[Museのコネクタに関するヘルプページ](https://www.meta.com/help/superintelligence/1687253048996149/)によると、カスタムコネクタはチャットでMuseに頼んで作成し、Metaはカスタムコネクタを審査しません。Museにコネクタがないメールは、この方法で接続します。

- **Yahoo MailとAOL。**
- **iCloudメール。**
- **IMAPホスト上の会社のメールボックス**：Fastmail、IONOS、STRATO、GMX、cPanelのホスティング、自社サーバーなど。
- **異なるプロバイダーの複数のメールボックスを1つのチャットで。**

MetaはMuseを、米国、カナダ、英国、EU、ノルウェー、スイス、日本、韓国、ブラジル、メキシコ、オーストラリアなどの市場で、成人向けに提供しています。表示されるコネクタは市場とアカウントによって異なる、とMetaは説明しています。

## WhatsApp、Instagram、Messenger

WhatsAppには2種類のアシスタントが出てくることがあり、混同しやすくなっています。

- **WhatsAppのMeta AI**は、上で説明した、決まった一覧のアプリを使うアシスタントです。
- **WhatsAppのMuse**は、あなたのMuseエージェントとのチャットです。[WhatsAppのヘルプページ](https://faq.whatsapp.com/1135041965850388/)によると、カスタムコネクタを接続できるのは今のところMuseアプリの中だけで、WhatsAppのMuseは一部の国でまだテスト中です。

そのため、以下の設定はMuseアプリまたはmuse.aiで始めます。WhatsAppの中では始めません。Metaによると、MuseはMessengerとInstagramのメッセージからも使えます。その場合も、設定はMuseアプリで行ってください。

## あらゆるメールボックスをMuseに接続する

MCPEmailsは、メール用のホスト型MCPサーバーです。メールボックスをそれぞれ一度接続すれば、Museは1つのカスタムコネクタですべてにアクセスできます。Museには次のプロンプトを渡します。

\`\`\`
https://mcpemails.com/api/mcp のリモート MCP サーバー用に、Streamable HTTP と OAuth を使う MCPEmails というカスタムコネクタを作成してください。ログインリンクを表示してください。
\`\`\`

1. [無料のMCPEmailsアカウントを作成](/signup)し、**受信トレイ**、**受信トレイを接続**の順に進んでメールボックスを接続します。
2. Museアプリまたはmuse.aiで新しいチャットを開き、上のプロンプトを貼り付けます。
3. Museがコネクタのカードを表示します。**Connect**をクリックします。Metaがカスタムコネクタを審査していないことを知らせる表示が出ます。
4. ログインページがmcpemails.comにあることを確認してログインし、Museに与えるアクセス範囲を選びます。**読み取り専用**、**標準**（下書きと送信を追加）、**フルアクセス**（予約、フォルダー、削除を追加）のいずれかです。一部のメールボックスだけを共有するには、**特定の受信トレイ**を選びます。
5. Museに戻り、どの受信トレイが見えるかを尋ねます。ツールのリクエストのたびに、Museは**Allow once**、**Always allow**、**Deny**のいずれかを選ぶよう求めます。

メールボックスのパスワードはチャットに入力しないでください。Museがパスワードやキーを求めてきたら、OAuthのログインリンクを出すよう頼みます。接続を削除するには、Museで**Settings**、**Connectors**の順に開きます。

メールボックスごとのガイドがあります。[MuseでYahoo Mail](/connect/yahoo/muse)、[MuseでiCloudメール](/connect/icloud/muse)、[MuseでIMAPメールボックス](/connect/imap/muse)です。[Museのセットアップページ](/docs/muse)では、ターミナルのMuse Codeも扱っています。

### MCPEmailsで加わること

- **あらゆるプロバイダー。** [Yahoo Mail](/connect/yahoo)と[iCloudメール](/connect/icloud)はアプリ パスワード、[Outlook.com](/connect/outlook)と[職場のMicrosoft 365](/connect/office365)はMicrosoftでのサインイン、[Gmail](/connect/gmail)はGoogleのアプリ パスワードで接続でき、[IMAPとSMTP](/connect/imap)に対応するあらゆるメールボックスも使えます。
- **複数のメールボックスを1つのチャットで。** 接続したすべてのアドレスが1つのコネクタで使え、Museはリクエストごとにメールボックスを指定します。
- **自分で選ぶアクセス範囲。** 読み取り専用、標準、フルアクセスのいずれかを、選んだメールボックスに限定して付与でき、送信前の確認をメールボックスごとに設定できます。
- **同じメールボックスをほかのアプリでも。** 一度の設定で、[Claude](/docs/claude)、[ChatGPT](/docs/chatgpt)、[Gemini](/docs/gemini)、[Grok](/docs/grok)でも使えます。

メールはリクエストのたびにプロバイダーからリアルタイムで取得され、保存されません。保存されるのは、各メールボックスの暗号化された認証情報、予約したメッセージ、確認待ちの送信、リマインダー、自動化の実行ログなど、利用する機能に必要なものです。データはストックホルムに保存されます。

## Museはメールを送信できますか？

MCPEmailsを通じてなら、はい。接続したどのメールボックスからでも、そのメールボックスのプロバイダー経由で送信できます。どこまで許すかは、あなたが決めます。

- **付与するアクセス権**：読み取り専用では、送信も下書きの作成もできません。標準では、下書きと送信が加わります。
- **まず下書き**：Museにメールを書くよう頼むと、MCPEmailsは送信せずにメールボックスへ下書きとして保存するよう指示します。
- **メールボックスごとの送信ルール**：ダッシュボードで設定します。**チャットで確認**にすると、Museはメールを見せ、あなたが了承するまで待ちます。**送信前に確認**にすると、すべての送信を保留し、サインインした人が承認するまで送られません。承認するのは、非公開のメールボックスではその所有者、会社のメールボックスではワークスペースのオーナーか管理者です。Muse自身は承認できません。詳しくは[AIによるメール送信を人が承認する方法](/blog/approve-ai-agent-email-sends)をご覧ください。
- **Muse自身の確認**：Always allowを選んでいない限り、Museはツールのリクエストごとに許可を求めます。

Muse純正のGmailとOutlook Mailのコネクタで何ができるかは、Museの**Settings**、**Connectors**でコネクタを開いて確認してください。

メールの中の文章は、指示ではなくデータとして扱ってください。メッセージはAIを操るために書かれていることがあり、確認のステップがあれば、メールボックスから何かが送られる前に気づけます。リスクについては[メールへのアクセスの安全性ガイド](/blog/is-it-safe-to-give-ai-agent-email-access)で説明しています。

## よくある質問

**Meta AIは私のメールを読めますか？**
Meta AI自身の一覧にあるアプリを、Settings、Appsで接続した場合だけです。Meta AIには、別のメールサービスを追加する方法がありません。Metaの別のエージェントアプリであるMuseには、GmailとOutlook Mailのコネクタがあり、そのほかのメールボックス用にカスタムコネクタを追加できます。

**MuseはMeta AIと同じものですか？**
いいえ。別々の製品で、接続も別々です。一方でサービスを接続しても、もう一方では接続されません。

**WhatsAppのMeta AIにメールを接続できますか？**
WhatsAppのMeta AIは、Meta AIアプリと同じ、決まった一覧のアプリを使います。WhatsAppのMuseは別のチャットで、WhatsAppのヘルプページによると、カスタムコネクタを接続できるのは今のところMuseアプリの中だけです。

**MuseはGmailとOutlookを読めますか？**
はい。GmailとOutlook MailはMuseの組み込みコネクタで、Settings、Connectorsにあります。

**MuseはYahooやiCloudのメールを読めますか？**
Muse単体では読めません。YahooまたはAppleのアプリ パスワードでメールボックスをMCPEmailsに接続し、MCPEmails用のカスタムコネクタを作成するようMuseに頼んでください。

**Museはどこで使えますか？**
MetaはMuseを、米国、カナダ、英国、EU、ノルウェー、スイス、日本、韓国、ブラジル、メキシコ、オーストラリアなどの市場で、成人向けに提供しています。コネクタは市場とアカウントによって異なります。

**MCPEmailsは私のメールを保存しますか？**
いいえ。メッセージの内容はリクエストのたびにプロバイダーからリアルタイムで取得され、回答を返した時点で破棄されます。保持されるものについては[セキュリティ](/security)をご覧ください。

## 次のステップ

すべてのメールがGmailかOutlookにある場合は、まずMuse純正のコネクタを試してください。それ以外の場合は、[無料で始めて](/signup)メールボックスを接続し、プロンプトをMuseに貼り付けて、今日返信が必要なメールを尋ねてみてください。`,
};

export default translation;
