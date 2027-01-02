/**
 * Public changelog entries.
 *
 * WHY A DATA MODULE. This is the same shape the site already uses for its
 * other dated collection (src/lib/blog/posts.js) and its per-provider copy
 * (src/lib/connect/content): content lives in a plain module under src/lib,
 * imported by the one page that needs it, never in `messages/`. Anything in
 * `messages/` is handed to NextIntlClientProvider and serialised into the HTML
 * of every marketing page, so a changelog that grows every week would be paid
 * for on the home page forever. Adding an entry is a one-object edit here.
 *
 * WHAT BELONGS HERE. Only work that actually shipped, described in the terms a
 * customer experiences it in. Never a roadmap item, never a placeholder, never
 * an internal change (admin dashboards, tooling, docs, refactors). Dates are
 * the date the work landed on main, ISO-8601, so they serialise straight into
 * <time> and JSON-LD.
 *
 * WHAT DOES NOT. Pricing, plans, billing and usage allowances are out, by a
 * decision taken on 2026-09-17: what a plan costs, what it includes, what an
 * allowance is and when it resets is the pricing page's job, and this page
 * carrying its own dated history of it only gives a reader two places to read
 * a number and one of them to get wrong. Fourteen such entries were removed
 * that day. A fix whose subject is something else may still name a plan if it
 * cannot be said otherwise, but the plan is never the news. If you are adding
 * an entry because a price, a tier or a limit moved, it does not go here.
 *
 * HOW LONG. One or two sentences: what changed for the customer, and the old
 * symptom if it was a fix. The mechanism, the root cause and the list of
 * everything that did not change stay in the commit message. A launch may run
 * longer; a bug fix may not.
 *
 * Entries are written in English and served in every locale. They are terse
 * release notes about a fast-moving product; a stale machine translation of a
 * line about SMTP AUTH is worse than the English line. The page chrome around
 * them is localized (see ./copy.mjs).
 *
 * Order does not matter: the page sorts by date, newest first.
 */

/** Entry kinds. `kind` decides the badge; the label per locale is in copy.mjs. */
export const KINDS = ['added', 'improved', 'fixed', 'changed'];

/** @type {{ date: string, kind: 'added'|'improved'|'fixed'|'changed', title: string, body: string }[]} */
export const ENTRIES = [
  {
    date: '2027-01-02',
    kind: 'fixed',
    title: 'Copilot Global setup in VS Code',
    body: 'The VS Code configuration you copy from the dashboard now includes the tool list that was missing from the Copilot Global setup.',
  },
  {
    date: '2027-01-01',
    kind: 'added',
    title: 'Google Calendar and Google Contacts',
    body: 'Check availability in Google Calendar or review a proposal to create, edit, move or cancel an event without guests. After approval, ask your assistant to apply the change. You can also connect Google Contacts separately to look up saved names and email addresses with read-only access.',
  },
  {
    date: '2026-12-29',
    kind: 'improved',
    title: 'One QR code for iPhone and Android',
    body: 'Scan the code on your computer to open MCPEmails in the right store for your phone. If your browser hides your device type, you can choose either store.',
  },
  {
    date: '2026-12-29',
    kind: 'added',
    title: 'Phone approval tips in the dashboard',
    body: 'Your review settings now show how to get approval alerts on your phone. After you save an automation, you can also see how to check runs and pause rules from the app.',
  },
  {
    date: '2026-12-28',
    kind: 'fixed',
    title: 'Pasting mailbox authorization codes',
    body: 'Spaces copied with a QQ Mail, Foxmail, NetEase, Sina or 139 Mail authorization code could prevent a connection. You can now paste the code as displayed, and signup explains when to use it.',
  },
  {
    date: '2026-12-27',
    kind: 'fixed',
    title: 'Sign-in discovery for more MCP clients',
    body: 'Some clients stopped before opening the sign-in page because they looked for OAuth settings under the MCP endpoint. They can now find the same settings there and at the site root.',
  },
  {
    date: '2026-12-27',
    kind: 'added',
    title: 'Sign the standard Data Processing Agreement online',
    body: 'Sign in with a verified email, review the agreement and sign for your organization. Albretsen AS countersigns automatically. Download the PDF immediately or return to the signing page for another copy.',
  },
  {
    date: '2026-12-27',
    kind: 'added',
    title: 'A downloadable security questionnaire in ten languages',
    body: 'Search 25 questions in the Trust Center or download a dated PDF for your records. You can check where we process mail, what we retain and how to restrict what your AI assistant can do.',
  },
  {
    date: '2026-12-27',
    kind: 'changed',
    title: 'Approval emails now link to the dashboard',
    body: 'Sign in to review a message and decide whether to send it. Earlier notifications could include a message preview or forwarding addresses. New notices keep those details in the dashboard.',
  },
  {
    date: '2026-12-27',
    kind: 'improved',
    title: 'App password help for Gmail and Yahoo in ChatGPT setup',
    body: 'Some people connecting Any Mailbox in ChatGPT now see where to paste their Gmail or Yahoo app password. The Yahoo guide shows how to generate it before you open account settings.',
  },
  {
    date: '2026-12-27',
    kind: 'improved',
    title: 'Inbox reviews and shortcuts in one place',
    body: 'In clients such as Claude Code, use inbox_memory to check your progress and inbox_memory_update to manage reviews and saved shortcuts. ChatGPT and Codex still show each action separately.',
  },
  {
    date: '2026-12-27',
    kind: 'improved',
    title: 'Shorter tool descriptions for TRAE',
    body: 'MCPEmails now sends TRAE shorter descriptions so more mail tools fit alongside the other tools you use. If a tool is missing, you can free up space by deselecting unused tools in the agent settings.',
  },
  {
    date: '2026-12-27',
    kind: 'improved',
    title: 'Connect an inbox with your email address',
    body: "Enter your address and MCPEmails looks up the mail servers for you. If you stop halfway, you can resume in the same browser. Zoho addresses outside the US now use their regional servers.",
  },
  {
    date: '2026-12-27',
    kind: 'improved',
    title: 'Permissions, prompts and dates follow your language',
    body:
      'The approval page for your AI assistant now lists the permissions in your language, and the ready-made prompts on the Workflows page, the signature editor, the dates in the dashboard and the page-not-found screen follow it too. Before, much of this stayed in English whichever language you had chosen.',
  },
  {
    date: '2026-12-27',
    kind: 'improved',
    title: 'More AI apps to choose from in setup and the dashboard',
    body:
      'When you connect an AI app in setup or in the dashboard, you can now also pick Gemini, Grok, Perplexity, Kimi, WorkBuddy, Doubao, DeepSeek, QwenWork, Qwen, Qwen Code, TRAE and Cherry Studio. You get a button that opens the app with the MCPEmails details filled in, or, where the app has no such button, the server address, configuration or command to copy.',
  },
  {
    date: '2026-12-27',
    kind: 'added',
    title: 'Setup guides for GitHub Copilot, Microsoft Copilot and Grok Bot',
    body:
      'GitHub Copilot, GitHub Copilot CLI and Grok Bot now have their own setup guides, with buttons that open the GitHub Copilot app, VS Code, Visual Studio or Grok Bot with the MCPEmails details filled in. The Microsoft Copilot guide shows which Copilot products can use your mailbox.',
  },
  {
    date: '2026-12-27',
    kind: 'improved',
    title: '"Add to Muse" opens Muse with the message already typed',
    body:
      'The "Add to Muse" button in the Muse setup guides now opens Muse with the message that adds MCPEmails already typed in, so you check it and send it; before, you copied the message, opened Muse and pasted it. The Muse guide is now also in Italian and Korean.',
  },
  {
    date: '2026-12-27',
    kind: 'fixed',
    title: 'Saved drafts are shown in the chat where there is no draft card',
    body:
      'In assistants that do not show the editable draft card, such as Muse, Kimi and Perplexity, the assistant now shows you the recipients, the subject and the full text of a draft it saves, in the chat. Before, it could point you to a card that was not there, so you did not see what had been saved.',
  },
  {
    date: '2026-12-27',
    kind: 'fixed',
    title: 'Signing out closes the dashboard in every tab',
    body: 'After you sign out, the Back button and any other open dashboard tab now take you to the sign-in page. Before, they could still show the dashboard, although you were signed out and nothing in it worked.',
  },
  {
    date: '2026-12-27',
    kind: 'fixed',
    title: 'Busy NetEase business mailboxes stay connected',
    body:
      'When NetEase business mail turns away sign-ins because many requests arrive at once, MCPEmails now waits and tries again. Before, those requests failed and the inbox could be shown as needing to be reconnected although its password was right.',
  },
  {
    date: '2026-12-27',
    kind: 'fixed',
    title: 'Yahoo Mail addresses from Taiwan, Hong Kong and more of Asia are recognised',
    body:
      "The email settings lookup now recognises Yahoo Mail addresses from Taiwan, Hong Kong, Singapore and other countries in Asia, shows Yahoo's servers and says that Yahoo needs an app password. Before, it found no settings for an address such as name@yahoo.com.tw.",
  },
  {
    date: '2026-12-26',
    kind: 'fixed',
    title: 'Perplexity Enterprise and the GitHub Copilot app can connect',
    body:
      'The enterprise version of Perplexity and the GitHub Copilot app now get the approval page when they connect and return to the app afterwards, and the page shows WorkBuddy, TRAE and Grok Bot under their own names. Before, Perplexity Enterprise and the Copilot app were refused with an error about the address, and Grok Bot, for example, appeared as "Cursor".',
  },
  {
    date: '2026-12-26',
    kind: 'added',
    title: 'Setup guides and connect buttons for more AI assistants',
    body:
      'Kimi, WorkBuddy, Doubao, DeepSeek Harness, QwenWork, Qwen, Qwen Code, TRAE and Cherry Studio now have their own setup guides. For Kimi, TRAE and Gemini a button opens the app with the MCPEmails details filled in, and for the others you copy the server address, configuration or command from the same place.',
  },
  {
    date: '2026-12-26',
    kind: 'fixed',
    title: 'Searching QQ Mail in Chinese finds the right emails',
    body:
      'Searching a QQ Mail inbox for Chinese words now returns the emails that contain them. Before, QQ Mail could misread the search and answer with other emails instead.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'The dashboard opens faster',
    body:
      'The dashboard and its panels now load their data side by side, so every page opens sooner. Before, each lookup waited for the one before it.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'Chinese mailboxes get the right servers and steps',
    body:
      "When you connect QQ, NetEase (163 and 126), Sina, 139 and other Chinese mailboxes, or company mail on Tencent, Alibaba, NetEase or Feishu, setup now fills in the servers and says whether to paste an authorization code or your password. Before, some of these addresses got an empty form, and companies on NetEase business mail could get the servers of its free mail service.",
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: "Sign-up, sign-in and approval pages open in your browser's language",
    body:
      "The sign-up, sign-in and assistant approval pages and the first setup screens now open in your browser's language from the first moment, and the home, terms and privacy links on the sign-up page follow it too. Before, a browser set to Chinese, German or Japanese, for example, showed the English page first and switched after a moment.",
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'The email form comes first for visitors in mainland China',
    body:
      "For visitors in mainland China, the sign-up and sign-in pages now show the email form first, because Google's sign-in page does not open on an ordinary connection there. Google and GitHub sign-in are still on the page, with Google last.",
  },
  {
    date: '2026-12-26',
    kind: 'fixed',
    title: 'Desktop AI apps can connect again after their first sign-in',
    body:
      'Desktop AI apps that use a different local address each time they sign in can now connect again after their first sign-in. Before, the approval page could refuse them with an error about the address.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'Setup finds the mail servers for your own domain',
    body:
      'When you connect a mailbox on your own domain, such as you@yourcompany.com, setup now looks for its mail servers itself in more cases, shows the ones it found and lets you change them before you connect. Before, many of these domains got an empty form, and you had to ask your web host for the server names and type them in.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'The dashboard, payment page and emails in Simplified Chinese',
    body:
      'The site, dashboard, setup and payment page are now in Simplified Chinese, and so are account emails such as receipts and team invites. Before, parts of the dashboard showed English text and these emails came in English.',
  },
  {
    date: '2026-12-26',
    kind: 'fixed',
    title: 'Setup fills the whole screen on phones',
    body:
      'On phones, the setup window now fills the screen from top to bottom. Before, further down the steps, the page behind it showed through and text ran together.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'The right password steps before you connect',
    body:
      'If you type your normal password where a provider such as Gmail or iCloud only takes an app password, setup now says so and links to the page where you create one, before anything is sent to your mail provider. Providers such as Naver, QQ Mail, Mail.ru and AT&T now show their own steps instead of general advice.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'The approval page says when no mailbox is connected',
    body:
      'When you add MCPEmails to ChatGPT, Claude or another assistant without connecting a mailbox, the approval page now says that no mailbox is connected and has a button to connect one.',
  },
  {
    date: '2026-12-26',
    kind: 'fixed',
    title: '"Email me this link" and "Email me the steps" send the email',
    body:
      'In setup, the "Email me this link" button on phones and the "Email me the steps" button in the 10-minute help now send the email to your own address. Before, both showed an error and sent nothing.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'More time to finish Microsoft sign-in and assistant approval',
    body:
      'The Microsoft sign-in and the approval page for your AI assistant now stay valid for an hour, so you can step away to create an app password, find an admin or get a code from your phone. Before, coming back after about ten minutes ended in an error.',
  },
  {
    date: '2026-12-26',
    kind: 'fixed',
    title: 'Sign-in for Nate and Sina mailboxes',
    body:
      'MCPEmails now signs in to Nate and Sina mailboxes the way their mail servers expect. Before, every attempt to connect one was reported as a rejected password.',
  },
  {
    date: '2026-12-26',
    kind: 'changed',
    title: 'Mailbox connections now run from Frankfurt',
    body:
      'The servers that connect to your mailbox now run in Frankfurt, Germany, and the sign-in that happens when you connect a mailbox runs in Stockholm, Sweden, where your stored data already is. The privacy policy and the data processing agreement are updated to say this.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'A direct link when no calendar is connected',
    body:
      'When your assistant asks for your calendar and none is connected, it now gets a link straight to the page where you connect one. Sign in, pick your provider and choose which assistant gets access.',
  },
  {
    date: '2026-12-26',
    kind: 'fixed',
    title: 'Sign-in for 139.com (China Mobile) mailboxes',
    body:
      'MCPEmails now signs in to 139.com (China Mobile) mailboxes the way their mail server expects. Before, every attempt to connect one was reported as a rejected password.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: "Zoho IMAP message links to Zoho's instructions",
    body:
      'When Zoho reports that IMAP access is off, the message on your dashboard now has a "How to turn on IMAP at Zoho" button that opens Zoho\'s own steps in a new tab.',
  },
  {
    date: '2026-12-26',
    kind: 'improved',
    title: 'Clearer app password steps for GMX and WEB.DE',
    body:
      'When you connect a GMX or WEB.DE mailbox, the setup steps now say what to do if your normal password is refused, and link to how to create an app password. Before, they mentioned app passwords only for accounts with two-factor authentication.',
  },
  {
    date: '2026-12-25',
    kind: 'fixed',
    title: 'Moving mail to Trash follows the Delete emails permission',
    body:
      'A connection now needs the Delete emails permission to move mail to Trash or to delete a folder that still holds mail, and your AI can ask you for it. Before, the Manage folders & labels permission was enough.',
  },
  {
    date: '2026-12-25',
    kind: 'added',
    title: 'Automations and bulk approvals in the MCPEmails app',
    body:
      "In the MCPEmails app for iPhone and Android you can now turn automations on or off and see what they did, and select several approval requests to approve or reject together. A held forward also shows the original message's sender, date and first lines, and you can get a reminder before a request expires.",
  },
  {
    date: '2026-12-25',
    kind: 'fixed',
    title: 'Reply drafts with nothing written yet can be updated',
    body:
      'Your AI can now update a reply draft that has nothing written above the quoted message yet, and you can save one from the draft card in your chat. Before, either could keep running and never finish.',
  },
  {
    date: '2026-12-25',
    kind: 'fixed',
    title: 'Replies keep the original message, your signature and your line breaks in order',
    body:
      'Replies and reply drafts now include the original message once, below your signature, and keep the links in your signature and the line breaks in your text. Before, depending on the mailbox and on how your AI wrote the reply, the original could be missing or appear twice, the signature could end up below it or lose its links, and line breaks could disappear on Outlook.',
  },
  {
    date: '2026-12-24',
    kind: 'improved',
    title: 'Quiet hours also cover approval notifications on your phone',
    body:
      "Quiet hours you set for an inbox, in the web mail client's notification settings or in the mobile app, now also silence approval notifications on your phone. Previously, they applied only to the web mail client's notifications.",
  },
  {
    date: '2026-12-24',
    kind: 'fixed',
    title: 'Complete previews of short messages on IMAP inboxes',
    body:
      'On IMAP inboxes, previews of short messages in email lists and search results are now complete. Before, a preview could be missing its last one or two letters, though the message itself was always whole.',
  },
  {
    date: '2026-12-24',
    kind: 'fixed',
    title: 'Clearer answers when a mail server refuses a sign-in',
    body:
      'When a mail server turns down a sign-in with a reason of its own, such as wrong server details or a required app password, your assistant is now told sooner that the sign-in was refused. Before, it could be told the mailbox had too many connections.',
  },
  {
    date: '2026-12-24',
    kind: 'fixed',
    title: 'Automations stay on when a mail provider briefly refuses connections',
    body:
      'When a mail provider temporarily refuses connections, because of a fault or a connection limit on its side, automations on that inbox now stay on and continue by themselves once the provider accepts connections again. Before, five such refusals in a row switched the automation off and you had to turn it on again.',
  },
  {
    date: '2026-12-24',
    kind: 'fixed',
    title: 'Automations on Yahoo and AOL inboxes start closer to their due time',
    body:
      'Automations on Yahoo and AOL inboxes now start close to the time they are due, including when many are due at once. Before, at busy times they could start late, in the worst case by most of an hour.',
  },
  {
    date: '2026-12-24',
    kind: 'fixed',
    title: 'Deleting a draft you already sent leaves the sent email alone on Outlook',
    body:
      'On Outlook inboxes, when your assistant is asked to delete a draft you have already sent, the sent email now stays in Sent Items, and reading such a draft no longer shows it as unsent. Before, Outlook kept the same id after sending, so deleting the draft could remove the sent copy.',
  },
  {
    date: '2026-12-23',
    kind: 'fixed',
    title: 'Sending works with AI clients that fill in every default option',
    body:
      'Sending a new email or a saved draft, creating a draft upload link, marking a reminder done or cancelled, and turning an automation on, off or deleting it now work with AI clients that fill in every default option. Before, MCPEmails refused these calls from such a client, and nothing was sent by a refused call.',
  },
  {
    date: '2026-12-23',
    kind: 'improved',
    title: 'See exactly what a no-approval rule covers before you confirm',
    body:
      "When you turn on or re-confirm a no-approval rule on the Automations page, the dialog now shows each chosen automation's inbox, conditions, addresses and note. The rule saves only if the automation still matches what you were shown, and if it changed in the meantime you are asked to check it again.",
  },
  {
    date: '2026-12-22',
    kind: 'fixed',
    title: 'Search values are matched as plain text on Gmail and Outlook',
    body:
      'On inboxes connected through Google or Microsoft sign-in, a search or automation filter value such as "-invoice" or "in:inbox" (on Gmail also "invoice OR offer") is now matched as the text you typed. Previously, the provider could read it as a search command, so "-invoice" matched mail without that word.',
  },
  {
    date: '2026-12-22',
    kind: 'fixed',
    title: 'Automations keep to their schedule',
    body:
      'Automations now start close to the time they are due and keep the interval you set, so a daily automation stays at its time of day. Previously, runs could start late at busy times and each delay carried into the next run, so an hourly automation slowly drifted later.',
  },
  {
    date: '2026-12-22',
    kind: 'added',
    title: "MCPEmails app for iPhone and Android",
    body:
      "The free MCPEmails app is now on the App Store and Google Play. Use it to review, edit, approve or reject emails your AI assistant wants to send, turn on optional notifications, and connect inboxes and assistants from your phone.",
  },
  {
    date: '2026-12-22',
    kind: 'improved',
    title: 'A clean start when you first use Google or GitHub',
    body: "The first time you sign in with Google or GitHub to an account you created with a password, MCPEmails now removes the old password, API keys and AI app connections, so only you have access. Your inboxes and settings stay, and we email you what changed.",
  },
  {
    date: '2026-12-22',
    kind: 'added',
    title: 'An email when an automation switches itself off',
    body:
      'When an automation switches itself off after repeated failed runs, the workspace owner now gets an email that names the automation and the reason, with a link to the automations page. One email covers every automation that stopped, and you get at most one a day.',
  },
  {
    date: '2026-12-22',
    kind: 'fixed',
    title: 'Replies and forwards mark the original message',
    body:
      'On IMAP inboxes, replying to or forwarding a message through MCPEmails now marks the original as replied or forwarded, so the arrow shows in Roundcube, Thunderbird and other mail apps. Before, the original stayed unmarked, which made it hard to see in a shared mailbox what had already been answered.',
  },
  {
    date: '2026-12-22',
    kind: 'improved',
    title: 'Approvals show the complete message',
    body:
      'When a reply, a forward or a scheduled email waits for approval, the approval page now shows it with your signature in the text and every added file listed by name, so what you approve is what gets sent. Previously, the signature and files picked from the mailbox were added at sending time.',
  },
  {
    date: '2026-12-22',
    kind: 'improved',
    title: 'Clearer setup for Yahoo and AOL mailboxes',
    body: 'Setup now asks whether your account offers app passwords before showing the password field. If it does not, you can ask for one email if Yahoo sign-in opens, or connect a different inbox.',
  },
  {
    date: '2026-12-22',
    kind: 'fixed',
    title: 'Searches on slow mail servers keep what they found',
    body:
      'When a search on an IMAP mailbox reaches its time limit, your assistant now gets any messages found so far and a note of which folders or messages were not covered, so it can continue from there. Previously, the search returned only an error, even when some folders had already been searched.',
  },
  {
    date: '2026-12-22',
    kind: 'fixed',
    title: 'Your assistant sees which mailboxes it can use',
    body:
      'When your assistant asks for a mailbox that is not connected, MCPEmails now replies with the mailboxes it can use, or a link to connect one if there are none, and never switches to another mailbox on its own. Previously the reply only said no inbox matched, and assistants often guessed again or stopped.',
  },
  {
    date: '2026-12-22',
    kind: 'improved',
    title: 'Clearer answers when a send is refused or its outcome is unknown',
    body:
      'When a mail server refuses a send because of its sending limit, your assistant is now told that this attempt was not sent and to wait for the limit to clear, where before it was told the outcome was unknown. When the outcome really is unknown, it is told that a missing copy in Sent does not prove the email was not delivered, and to confirm with the recipient or the provider before sending again.',
  },
  {
    date: '2026-12-21',
    kind: 'added',
    title: 'Check your calendar and look up saved contacts in chat',
    body: 'Connect Outlook or a compatible CalDAV or CardDAV account to find a free time or look up an email address. You choose which calendars and address books to share, and can share busy times without event details.',
  },
  {
    date: '2026-12-20',
    kind: 'fixed',
    title: 'Clearer sending errors for Aruba PEC',
    body:
      'When Aruba PEC blocks the sending IP, MCPEmails now confirms that the message was refused and explains how to send it through webmail.',
  },
  {
    date: '2026-12-20',
    kind: 'fixed',
    title: 'Login and sign-up accept details filled in by your browser',
    body:
      'The login and sign-up forms on mcpemails.com now accept the email and password your browser or password manager fills in, even when it fills them before the page has finished loading. Before, the form could treat visibly filled fields as empty.',
  },
  {
    date: '2026-12-17',
    kind: 'fixed',
    title: 'Review delayed scheduled emails',
    body: 'Scheduled messages that reach too many recipients or are a day overdue now go to Approvals for review. Previously, a scheduled message could wait indefinitely and then go out long after its intended time.',
  },
  {
    date: '2026-12-17',
    kind: 'fixed',
    title: 'Choose whether to show the review card in chat',
    body: 'For each inbox, you can choose to review before sending, confirm in chat when available, or send automatically. Previously, the message preview and approval controls could appear in chat even when you chose to review only in the dashboard.',
  },
  {
    date: '2026-12-17',
    kind: 'fixed',
    title: 'Reading mail on Spectrum (Charter) mailboxes',
    body:
      "MCPEmails now falls back to a connection method that Spectrum's incoming mail server accepts. Before, that server could drop the secure connection, so mail could not be read.",
  },
  {
    date: '2026-12-16',
    kind: 'fixed',
    title: 'Reply drafts on IMAP mailboxes using STARTTLS',
    body:
      'You can now save a reply as an unsent draft linked to the original message. Previously, these mailboxes could save standalone drafts but ran into an InvalidContentType error when creating a reply.',
  },
  {
    date: '2026-12-16',
    kind: 'fixed',
    title: 'NetEase follow-ups and large inbox previews',
    body: 'Follow-ups now check older replies that could be missed in busy NetEase inboxes. Automation previews scan large inboxes faster and tell you when a search is incomplete.',
  },
  {
    date: '2026-12-16',
    kind: 'fixed',
    title: 'NetEase automation searches',
    body: 'Automation previews and scheduled rules can now find messages that appeared in a regular NetEase search but were missing from the automation results.',
  },
  {
    date: '2026-12-15',
    kind: 'improved',
    title: 'Clearer messages when a secure connection to an IMAP server fails',
    body:
      'When connecting an IMAP mailbox fails because the mail server uses a weak encryption key, or because the server name does not match its certificate, the message now says which it is and what to ask your provider for. Before, it only said that the secure connection failed.',
  },
  {
    date: '2026-12-14',
    kind: 'fixed',
    title: 'A reconnect link for Outlook inboxes',
    body:
      'When Outlook access expired, asking for a specific inbox could make it appear to be missing. Your assistant now gets a link to reconnect it and can tell you if the account has no Exchange mailbox.',
  },
  {
    date: '2026-12-14',
    kind: 'added',
    title: 'Read a conversation across folders',
    body:
      'Start with one email and ask your assistant for the conversation. It gathers related messages across folders, lists them oldest first and tells you if it found only part of the thread.',
  },
  {
    date: '2026-12-14',
    kind: 'added',
    title: 'Connect a mailbox.org inbox',
    body:
      'Choose mailbox.org when adding an inbox and MCPEmails fills in the incoming and outgoing server settings for you.',
  },
  {
    date: '2026-12-14',
    kind: 'improved',
    title: 'Connect a drive from a save request',
    body:
      'If you ask to save a file to Google Drive or OneDrive before connecting it, your assistant can now give you a setup link. Return to the chat to confirm the save.',
  },
  {
    date: '2026-12-14',
    kind: 'added',
    title: 'Review invoices for the month',
    body:
      'Search collected invoices, check for missing recurring bills and export a CSV. MCPEmails can also read scanned invoices and flag totals that need a second look.',
  },
  {
    date: '2026-12-14',
    kind: 'added',
    title: 'Connect a shared or delegated Microsoft 365 mailbox',
    body:
      'Sign in with your own Microsoft 365 account to read, search and organize a shared inbox. Draft and reply from that address with Send As or Send on Behalf, subject to your Exchange permissions and send approvals.',
  },
  {
    date: '2026-12-14',
    kind: 'added',
    title: 'Collect invoices and receipts across inboxes',
    body:
      'Choose which inboxes to scan and review matching documents in one place. Send them to your accounting inbox, Google Drive or OneDrive, with automatic delivery available for confident matches.',
  },
  {
    date: '2026-12-13',
    kind: 'added',
    title: 'Pick up your inbox review where you left off',
    body:
      'My inbox in the dashboard shows where you finished your last review and which conversations are waiting for replies. You can also save attachment searches and instructions to reuse in your AI app.',
  },
  {
    date: '2026-12-13',
    kind: 'added',
    title: 'Connect from Meta Muse and Muse Code',
    body:
      'The setup guides now include a prompt for Meta Muse and a terminal command for Muse Code.',
  },
  {
    date: '2026-12-13',
    kind: 'improved',
    title: 'Switch inboxes after a sign-in error',
    body:
      'If your mail provider rejects your credentials, choose Connect a different inbox in the dashboard to start again with another address.',
  },
  {
    date: '2026-12-13',
    kind: 'fixed',
    title: 'Interrupted scheduled emails get another attempt',
    body:
      'A scheduled email could fail if sending stopped before your provider received it. MCPEmails now retries within six hours of the scheduled time when it can confirm the message never reached your provider.',
  },
  {
    date: '2026-12-13',
    kind: 'added',
    title: 'Sign in with Fastmail',
    body:
      "Fastmail inboxes can now connect with Sign in with Fastmail: you approve access on Fastmail's own page, and no app password is needed. Connecting with an app password still works.",
  },
  {
    date: '2026-12-11',
    kind: 'fixed',
    title: 'Aruba sends can retry through the relay',
    body:
      'When Aruba temporarily blocked the sending server, mail could fail even with a valid sender address. MCPEmails now retries through the relay when your connection settings allow it.',
  },
  {
    date: '2026-12-07',
    kind: 'added',
    title: 'Setup guides for seven more AI clients',
    body:
      'New setup guides walk you through adding MCPEmails in Kiro, Goose, Open WebUI, LM Studio, Hermes Agent, Microsoft Copilot Studio and Kakao PlayMCP. Each one is at mcpemails.com/docs with the steps for that client.',
  },
  {
    date: '2026-12-09',
    kind: 'fixed',
    title: 'Mailboxes on servers without PLAIN sign-in now connect',
    body:
      'MCPEmails now signs in with the standard IMAP LOGIN command on mail servers that do not offer the PLAIN sign-in method, such as Coremail servers used by many universities in China. Before, connecting one of these mailboxes ended in a timeout even though the server was reachable.',
  },
  {
    date: '2026-12-08',
    kind: 'added',
    title: 'Choose how MCPEmails connects to your mail server',
    body:
      "Each mailbox connected with a password now has a Connection route setting: send every connection through one fixed address your mail host can allow, or keep the mailbox on direct connections only. The new connection addresses page lists that address, and an error now says when your mail host refused the address we connected from.",
  },
  {
    date: '2026-12-08',
    kind: 'added',
    title: 'See how MCPEmails handles your data on one page',
    body:
      'The new Trust center, linked in the footer, sums up how MCPEmails handles your mail and data: mail is read live and not stored, data stays in one region (Stockholm), credentials are encrypted, and personal mailboxes stay private from owners and admins. It also covers the audit log with CSV export, how access ends when someone leaves, the deletion schedule and the open source code, with links to the DPA, the subprocessor list, the Security page and vulnerability reporting.',
  },
  {
    date: '2026-12-08',
    kind: 'added',
    title: 'Check whether a send went out',
    body:
      "Every email sent through MCPEmails now gets a send ID. The audit log on the Security page shows the send ID and Message-ID under each send and lets you search by either, and your assistant or script can ask whether a send went out, by its idempotency key or send ID, without sending it twice.",
  },
  {
    date: '2026-12-08',
    kind: 'improved',
    title: 'A shorter Connect an inbox dialog and a quicker reconnect',
    body:
      "Each provider in the Connect an inbox dialog now shows one short line, with app password and Outlook admin consent steps under More help. Reconnecting an inbox opens a short view that names the inbox, says when the saved password stopped working, and asks only for the new password.",
  },
  {
    date: '2026-12-08',
    kind: 'improved',
    title: "Deleted accounts are fully erased, with an email when it's done",
    body:
      'When you delete your account, MCPEmails now emails you again once erasure is complete. The Security page explains what gets deleted and when.',
  },
  {
    date: '2026-12-07',
    kind: 'fixed',
    title: 'Other deleted messages stay put on servers without single-message delete',
    body:
      "On mail servers that can only clear a whole folder at once, moving, archiving or editing a draft now stops with a clear message when other messages in that folder are already marked for deletion. Before, those messages could be removed for good along with yours.",
  },
  {
    date: '2026-12-07',
    kind: 'improved',
    title: 'Download links for large attachments in more apps',
    body:
      "When an app other than ChatGPT or Claude downloads an attachment of 1 MB or more, the result now also carries a one-hour download link next to the same file data as before, and VS Code receives attachments as real files. Scripts that share an API key with Claude Code or ChatGPT get the file as data, as they expect.",
  },
  {
    date: '2026-12-07',
    kind: 'fixed',
    title: 'Reading an email with all its attachments works in ChatGPT and Claude',
    body:
      "When ChatGPT or Claude reads an email together with all its attachments, each file now arrives as a real file, and files too large for the chat come with a download link. Before, the files came as long text, and a file of about 2 MB could end the ChatGPT chat.",
  },
  {
    date: '2026-12-07',
    kind: 'fixed',
    title: 'Connecting from Gemini, Meta AI, Manus, Kimi and Mistral shows the right app',
    body:
      "The sign-in screen now identifies Google as verified when you connect from Gemini, where it previously showed a red warning. Meta AI, Manus, Kimi and Mistral also appear as verified.",
  },
  {
    date: '2026-12-07',
    kind: 'added',
    title: 'Save attachments to Google Drive or OneDrive',
    body:
      "In ChatGPT, Claude, Cursor and other MCP apps, your assistant can now save an attachment, or a whole email as a .eml file, straight into your Google Drive or OneDrive and get back a link. Connect a drive once under Settings; MCPEmails copies the file itself, so it arrives unchanged.",
  },
  {
    date: '2026-12-07',
    kind: 'added',
    title: 'Send files you share in ChatGPT, and keep inline images in drafts',
    body:
      "A file you share in ChatGPT can now go straight onto an email you send, reply to or forward, without saving a draft first. Drafts with pictures in the body can now be edited and keep their images, and your assistant can fetch an inline image from any email.",
  },
  {
    date: '2026-12-07',
    kind: 'fixed',
    title: 'Attachments arrive in ChatGPT and Claude as real files',
    body:
      "A PDF or other file you download from an email in ChatGPT or Claude now arrives as a file the assistant can open, save or pass on, byte for byte, and a very large file comes with a download link instead. Before, the assistant only saw the file as text it had to copy, which could damage it or end the chat.",
  },
  {
    date: '2026-12-07',
    kind: 'improved',
    title: 'Your assistant can read almost any attachment',
    body:
      "Reading an attachment now works for PDFs in any language, Word, Excel, PowerPoint, OpenDocument, RTF, EPUB, attached emails, calendar invites, contacts and ZIP archives. In Claude, images and scanned PDFs come back as pictures it can look at.",
  },
  {
    date: '2026-12-07',
    kind: 'fixed',
    title: 'Downloading several attachments at once works',
    body:
      "Assistants that fetch several attachments at the same time, like ChatGPT, now get them: downloads wait their turn for a moment instead of failing with a message about large downloads already in progress.",
  },
  {
    date: '2026-12-04',
    kind: 'added',
    title: 'Automations can forward to addresses you trust without waiting',
    body:
      "An owner or admin can list exact addresses on the Automations page that an automation may forward to without approval. Every other forward still waits, and a personal mailbox is only covered by a rule its owner made.",
  },
  {
    date: '2026-12-04',
    kind: 'improved',
    title: 'Clearer approvals for automation forwards',
    body:
      "Approvals now show which automation prepared a forward, how long it has left, the original message, and whether it was sent. A forward that failed can be forwarded again, and you can approve everything an automation is waiting on at once.",
  },
  {
    date: '2026-12-04',
    kind: 'added',
    title: 'Emails when forwards are waiting for approval',
    body:
      "You now get an email when an automation has forwards waiting for your approval, and a reminder before they expire. The dashboard shows how many are waiting.",
  },
  {
    date: '2026-12-04',
    kind: 'improved',
    title: 'Sender warnings on forwards',
    body:
      "Approvals warn you when the sender of a mail an automation wants to forward fails DKIM or DMARC checks.",
  },
  {
    date: '2026-12-04',
    kind: 'added',
    title: 'A welcome checklist for people you invite',
    body:
      "Someone who joins your workspace now sees a short checklist on their Overview: the mailboxes shared with them, connecting their own, and making a first call from their AI app.",
  },
  {
    date: '2026-12-04',
    kind: 'improved',
    title: 'Invites show when the email did not arrive',
    body:
      "A pending invite now says when its email was not delivered and why, and gives you the invite link to copy and send yourself.",
  },
  {
    date: '2026-12-04',
    kind: 'added',
    title: 'Sign in with Google or GitHub on an existing account',
    body:
      "Settings now lists your sign-in methods, so you can link Google or GitHub to the account you already have, or set a password on an account you created with Google. The dashboard also tells you when a mailbox you connect is already connected in another MCPEmails account.",
  },
  {
    date: '2026-12-03',
    kind: 'fixed',
    title: 'Choosing specific inboxes when you connect an AI app',
    body:
      "When you chose Specific inboxes on the permission screen, your mailboxes started unticked and Allow stayed greyed out until you ticked one. Your working mailboxes are now ticked from the start.",
  },
  {
    date: '2026-12-03',
    kind: 'fixed',
    title: 'Reading text from PDF attachments is faster and finds more text',
    body:
      "Extracting text from a large PDF attachment could stall and make other requests in the same moment fail. It now finishes quickly, and it reads the text in compressed PDFs and in lines with special characters, which it used to skip.",
  },
  {
    date: '2026-12-03',
    kind: 'improved',
    title: 'A clearer place for each inbox\'s settings',
    body:
      "Inbox details now open in a side panel with tabs for Sending, Review, Access and Advanced, so every setting is editable straight away and nothing waits to load. It works the same on phones.",
  },
  {
    date: '2026-12-03',
    kind: 'added',
    title: 'Sign in with Zoho',
    body:
      "Zoho Mail accounts can now connect with Sign in with Zoho instead of an app password, in every Zoho region. Reading, sending and replies in the same thread all work, on Zoho Mail plans that include IMAP.",
  },
  {
    date: '2026-12-03',
    kind: 'improved',
    title: 'Easier to find your way around Settings',
    body:
      "Settings now has a section list on the left that jumps to Profile, Language, Billing, Workspace and more, and the whole page scrolls as one. A new API key is shown in full with a Copy button, and copying it is all it takes to finish.",
  },
  {
    date: '2026-12-02',
    kind: 'added',
    title: 'MCPEmails in Korean',
    body:
      'The site, dashboard, help center and checkout are now available in Korean at mcpemails.com/ko, with setup guides for Naver Mail and Daum Mail and a help article on switching on IMAP, 2-step verification and app passwords.',
  },
  {
    date: '2026-12-02',
    kind: 'added',
    title: 'Setup guides for 17 more mail providers',
    body:
      "New connection guides cover BT, Sky, Virgin Media, TalkTalk, Spectrum, Bouygues, Movistar, Fastweb, XS4ALL, UKR.NET, Kakao Mail, Tencent Exmail and the hosts 123 Reg, Fasthosts, ALL-INKL.COM, home.pl and nazwa.pl. The help center has a new section on which password each provider wants and what to switch on first.",
  },
  {
    date: '2026-12-02',
    kind: 'improved',
    title: 'Clearer setup help for more email providers',
    body:
      "The connect form now shows what to switch on and which password works before you type it, for Gmail, Yahoo, iCloud, GMX, WEB.DE, T-Online, QQ, Naver and many more. It also fills in server settings for over 25 more providers, and a Microsoft 365 address is sent straight to Sign in with Microsoft.",
  },
  {
    date: '2026-12-01',
    kind: 'added',
    title: 'A heads-up before two people answer the same email',
    body:
      "In a shared company mailbox, MCPEmails now warns you when a teammate has already replied to the conversation you are answering, and shows who replied and when. You can still send if both replies are needed.",
  },
  {
    date: '2026-12-01',
    kind: 'added',
    title: 'Workspace AI instructions and a company signature',
    body:
      "Owners and admins can now write instructions every AI follows on company mailboxes, such as tone, sign-off and standard answers. A company signature fills in each sender's name, job title and phone, which everyone sets in their profile.",
  },
  {
    date: '2026-12-01',
    kind: 'added',
    title: 'Choose who can read or send from each company mailbox',
    body:
      "Owners and admins can now share a company mailbox with everyone or with chosen people, each as Can read or Can send, from the Members page. Personal mailboxes stay private to the person who connected them, owners and admins included.",
  },
  {
    date: '2026-12-01',
    kind: 'added',
    title: 'Approve held sends from email or Slack',
    body:
      "When a send waits for approval, the people who can decide it now get an email with the message and Approve and Reject buttons, and a workspace can post held sends to a Slack channel. The decision is still made signed in to MCPEmails.",
  },
  {
    date: '2026-12-01',
    kind: 'improved',
    title: 'Help articles for team mailboxes',
    body:
      "New help articles explain what owners, admins and members can do, personal and company mailboxes, Can read and Can send, setting up a support team on one mailbox, and approving held sends from email or Slack.",
  },
  {
    date: '2026-12-01',
    kind: 'fixed',
    title: 'Connecting an AI app works after time on the approval screen',
    body:
      "The screen where you allow ChatGPT, Claude or another app to use your mailboxes now stays valid for an hour, and Try again reloads it. Before, allowing access more than 10 minutes after the screen opened failed every time.",
  },
  {
    date: '2026-12-01',
    kind: 'added',
    title: 'See who can reach each mailbox, and hand over a workspace',
    body:
      "The Members page now shows which company mailboxes each person can read or send from, and who can use each mailbox. When someone leaves a team, their personal mailboxes go with them to their own workspace, and an owner can make another member the owner.",
  },
  {
    date: '2026-12-01',
    kind: 'fixed',
    title: 'Scheduled replies stay in the original thread',
    body:
      "A reply scheduled for later now lands in the same conversation as the message it answers, on Gmail and IMAP mailboxes. Before, a scheduled reply arrived as a new thread in the recipient's inbox.",
  },
  {
    date: '2026-12-01',
    kind: 'fixed',
    title: 'IONOS Hosted Exchange mailboxes read reliably',
    body:
      "Mailboxes on IONOS Hosted Exchange now list, search and send every time. Before, mailboxes on IONOS's US servers failed every read with 'unexpected end of file', and EU and UK mailboxes failed some of the time.",
  },
  /* ── November 2026 ──────────────────────────────────────────── */
  {
    date: '2026-11-30',
    kind: 'improved',
    title: 'Private or company-wide, per mailbox',
    body:
      "On Business each mailbox now shows whether it is private or company-wide, and the person who connected it can change that in the mailbox's details. New mailboxes start private, so teammates only see the ones you share.",
  },
  {
    date: '2026-11-30',
    kind: 'improved',
    title: 'A cleaner language picker',
    body:
      'The language picker in the site footer is now a compact menu, and Settings uses a single dropdown. Before, the list of nine languages overflowed and Chinese and Japanese names wrapped one character per line.',
  },
  {
    date: '2026-11-30',
    kind: 'added',
    title: 'MCPEmails in Italian',
    body:
      'The site, dashboard and checkout are now available in Italian at mcpemails.com/it, with setup guides for Aruba, PEC, Libero, TIM and Tiscali.',
  },
  {
    date: '2026-11-30',
    kind: 'improved',
    title: 'Account emails in your language',
    body:
      'Receipts, team invites, referral notes and other account emails now arrive in the language you signed up in: German, French, Spanish, Portuguese, Japanese or Norwegian, with English for everyone else.',
  },
  {
    date: '2026-11-30',
    kind: 'added',
    title: 'Setup guides for Japanese mail providers',
    body:
      'New step-by-step guides for docomo, au, SoftBank, So-net, plala, eo, J:COM, Xserver, Sakura and Lolipop mail. The connect form also fills in the server settings for addresses on Japanese ISP subdomains, such as So-net and @nifty.',
  },
  {
    date: '2026-11-30',
    kind: 'improved',
    title: 'Mailplug mailboxes: the connect form points to app passwords',
    body:
      "If Mailplug rejects your password, the connect form now links to the Mailplug app password guide. Previously it only said the password was not accepted.",
  },
  {
    date: '2026-11-29',
    kind: 'fixed',
    title: 'Mailbox passwords with characters like \u00a3 or accented letters keep working',
    body:
      "IMAP mailboxes whose password has characters such as \u00a3 or accented letters now stay connected. Before, connecting succeeded, then reading mail and Check connection reported the password as rejected.",
  },
  {
    date: '2026-11-26',
    kind: 'added',
    title: 'Reply in a thread whose original lives in another mailbox',
    body:
      "Sending a new email can now take in_reply_to and references, the Message-ID and reference chain of the email you are answering, so the send joins that thread even when the original is not in a connected inbox. Works on Gmail and IMAP inboxes.",
  },
  {
    date: '2026-11-26',
    kind: 'fixed',
    title: 'Show matches works again when you set up an automation',
    body:
      "Show matches in the new automation dialog lists the emails your filter finds in the mailbox. Since November 24 it answered 'unauthorized' instead, whichever API key you picked.",
  },
  {
    date: '2026-11-25',
    kind: 'fixed',
    title: 'Changing the access of a ChatGPT connection now saves',
    body:
      "Edit access on a ChatGPT connection in the API keys page now saves the inboxes and permissions you pick. Before, saving showed the error 'Unknown scope: openid' and nothing changed.",
  },
  {
    date: '2026-11-24',
    kind: 'fixed',
    title: 'Mail servers that ask for your sign-in in two steps now connect',
    body:
      'You can now connect to servers such as SurgeMail that ask for your username and password in two steps. Previously the connection timed out.',
  },
  {
    date: '2026-11-23',
    kind: 'fixed',
    title: 'Approved emails keep your chosen sender address',
    body:
      "When review before sending is on, an email your AI writes from one of your other sender addresses now goes out from that address once you approve it, and the review card and page show it. Before, it was sent from the mailbox's main address.",
  },
  {
    date: '2026-11-19',
    kind: 'added',
    title: 'Upload links for large or local files',
    body:
      "When the draft card is not available, or a file is larger than the card takes, your AI can now give you a link to upload the file in your browser. It goes straight onto your email without being copied into the chat.",
  },
  {
    date: '2026-11-19',
    kind: 'improved',
    title: 'Mail servers on shared hosting connect on their own',
    body:
      "When your mail server's security certificate carries your host's server name instead of your own domain, MCPEmails now finds that name and connects with it. Before, the connection failed with a security error on every attempt.",
  },
  {
    date: '2026-11-19',
    kind: 'fixed',
    title: 'The dashboard works while your browser translates it',
    body:
      'The dashboard now keeps working when Chrome or Edge translates the page. Before, a failed inbox connection on a translated page could show an error page.',
  },
  {
    date: '2026-11-19',
    kind: 'improved',
    title: 'Add files to a draft straight from the draft card',
    body:
      "When you want a file on a draft, your AI can now ask for it in the draft card, where it shows as a button that opens your file picker. The file goes straight onto the draft, so your AI no longer has to copy it into the chat first.",
  },
  {
    date: '2026-11-17',
    kind: 'fixed',
    title: 'Next step after your first inbox',
    body:
      'After you connect your first inbox, the dashboard now shows how to connect your AI app. Before, that step was sometimes replaced by an offer to add another inbox.',
  },
  {
    date: '2026-11-16',
    kind: 'added',
    title: 'MCPEmails in the ChatGPT plugin directory',
    body:
      'MCPEmails is now in the ChatGPT plugin directory as Any Mailbox, so ChatGPT and Codex users can add it from Plugins without setting up a custom connector.',
  },
  {
    date: '2026-11-14',
    kind: 'added',
    title: 'Choose how long held sends wait for approval',
    body:
      "On the Approvals page, an owner or admin can now give held sends 1, 3, 7 or 14 days to be approved, and each pending send shows when it expires.",
  },
  {
    date: '2026-11-12',
    kind: 'fixed',
    title: 'Clear answer when your mail provider flags a message as spam',
    body:
      "When your mail provider refuses a message as spam, your AI is now told it was not sent and to reword it rather than send it again, and the sent card says so. Before, it could read the refusal as an unclear delivery and retry the same message.",
  },
  {
    date: '2026-11-11',
    kind: 'added',
    title: 'Private and company-wide mailboxes for teams',
    body:
      "In a team workspace each person's mailboxes are now private to them and their AI, and an owner or admin can make a mailbox company-wide for everyone. Admins can export a per-person audit log as CSV and hold sends to recipients outside the company's domains for approval.",
  },
  {
    date: '2026-11-11',
    kind: 'added',
    title: 'Setup guides for eight more web hosts, and five reviewed ISP guides',
    body:
      "New connect guides for mailboxes on your own domain at cyber_Folks, TransIP, Combell, Hostpoint, Websupport, REG.RU, 20i StackMail and Arsys, each checked against the host's own help pages. When you connect a mailbox from one of these hosts, MCPEmails fills in the server settings and points you at the host's own help page if the sign-in is refused. The Optimum, Rogers, SFR, StartMail and Spark Xtra guides are now published too, after a review against each provider's current help.",
  },
  {
    date: '2026-11-11',
    kind: 'fixed',
    title: 'Accepting a workspace invite opens that workspace',
    body:
      "After accepting an invite you now land in the workspace you were invited to, so the mailboxes you connect go there. Before, someone new to MCPEmails could land in their own new workspace instead and connect their mailbox there.",
  },
  {
    date: '2026-11-10',
    kind: 'added',
    title: 'Setup guides for Italian, Czech and Polish mail providers',
    body:
      "New connect guides for Aruba, Aruba PEC, Legalmail and Poste PEC, Libero and Virgilio, TIM, Tiscali, Centrum, Atlas and Volný, and Gazeta.pl, with updated Onet, WP and Interia guides. When you connect a mailbox from one of these providers, MCPEmails now fills in the server settings and shows the provider's own steps if the sign-in is refused.",
  },
  {
    date: '2026-11-10',
    kind: 'added',
    title: 'More guides and articles in German, Brazilian Portuguese and Japanese',
    body:
      "New German connect guides for Proton, Infomaniak, mail.com, AOL, Hostinger, GoDaddy, Titan, mailcow, Plesk and Open-Xchange, and the GMX, WEB.DE, T-Online, iCloud, STRATO and IONOS guides are rewritten with a troubleshooting section. Brazilian Portuguese and Japanese get guides for cPanel, Plesk, Zimbra, Synology and other mail servers and hosting panels, and eleven more blog articles are available in each of the three languages.",
  },
  {
    date: '2026-11-10',
    kind: 'fixed',
    title: 'German, Portuguese and Japanese pages fully in their language',
    body:
      "The connect page categories, blog tags, author line and sign-in tab title showed English on the German, Brazilian Portuguese and Japanese versions of the site. They now appear in the language of the page, and the ChatGPT setup steps in those languages use the menu labels ChatGPT itself shows.",
  },
  {
    date: '2026-11-09',
    kind: 'fixed',
    title: 'Clearer message when a mail server refuses a password',
    body:
      "When an IMAP or Fastmail server refuses an inbox's password, your AI assistant now says so. Before, it said an OAuth token had expired, even for mailboxes that sign in with a password.",
  },
  {
    date: '2026-11-07',
    kind: 'improved',
    title: 'See which account you are signed in to',
    body:
      "Signing in with Google now asks which Google account to use, and the dashboard shows your email under your name. Before, two accounts with the same name looked identical.",
  },
  {
    date: '2026-11-07',
    kind: 'fixed',
    title: 'T-Online inboxes connect',
    body:
      "T-Online and Telekom mailboxes now connect over IMAP. Before, every attempt ended with a message saying the password was rejected, even when the password for email programs was correct.",
  },
  {
    date: '2026-11-05',
    kind: 'fixed',
    title: 'Choose your Microsoft account when connecting Outlook',
    body:
      "Connecting Outlook now asks which Microsoft account to use. Before, a retry signed you straight back in with the account you picked last time, so choosing the wrong one first left you stuck.",
  },
  {
    date: '2026-11-05',
    kind: 'fixed',
    title: 'Search and inbox listing on more IMAP servers',
    body:
      "Searching or listing an IMAP inbox could fail partway, or take far longer than usual, when the mail server sent whole messages where only a short preview was asked for. Those inboxes now list and search at their usual speed.",
  },
  {
    date: '2026-11-04',
    kind: 'added',
    title: 'Setup guides for Yahoo! JAPAN, Locaweb, Vodafone and more',
    body:
      "New step-by-step connect guides for Yahoo! JAPAN, OCN, BIGLOBE and @nifty in Japanese, Locaweb and KingHost in Brazilian Portuguese, and Vodafone and A1 in German. The HostGator guide now covers HostGator Brasil.",
  },
  {
    date: '2026-11-04',
    kind: 'improved',
    title: 'Server settings fill in for more mailbox providers',
    body:
      "When you connect a mailbox from Locaweb, KingHost, UOL, BOL, Terra, Yahoo! JAPAN, docomo, OCN, BIGLOBE, @nifty, STRATO, freenet, Vodafone, A1, Bluewin and other providers in Brazil, Japan, Germany, Austria and Switzerland, MCPEmails now fills in the server settings and shows the provider's own steps if the sign-in is refused.",
  },
  {
    date: '2026-11-04',
    kind: 'added',
    title: 'MCPEmails in Brazilian Portuguese and Japanese',
    body:
      "The website, dashboard, setup guides for every AI client and the pages for mailbox providers such as UOL, BOL and Terra are now in Brazilian Portuguese at /pt and in Japanese at /ja.",
  },
  {
    date: '2026-11-02',
    kind: 'fixed',
    title: 'Send and Delete work in the ChatGPT draft card',
    body:
      "The Send and Delete draft buttons in the draft card now work in ChatGPT. Before, the card said the connection had dropped and the draft stayed in Drafts.",
  },
  {
    date: '2026-11-01',
    kind: 'fixed',
    title: 'Searching all inboxes works with one inbox',
    body:
      "When you have one inbox connected, asking your assistant to list or search all inboxes now works on the first try. Previously the app had to ask again.",
  },
  {
    date: '2026-10-31',
    kind: 'fixed',
    title: 'Replies follow the Reply-To address',
    body:
      "Replies and reply drafts now go to a message's Reply-To address when it has one, on every provider. Before, a reply to a contact form or help desk message could be addressed to the From address, which was often your own mailbox.",
  },
  {
    date: '2026-10-30',
    kind: 'fixed',
    title: 'Inboxes page shows when a password was refused',
    body:
      "When your mail server refuses an inbox's password, the Inboxes page now marks it Needs reconnect with a Reconnect button, where before it could still read Connected. The support form lists each mailbox by its address and says whether it is connected.",
  },
  {
    date: '2026-10-30',
    kind: 'added',
    title: 'Help articles and support in the dashboard',
    body:
      "You can now search help articles and write to support from Help & support in the dashboard and at mcpemails.com/help. When an inbox fails to connect, the error offers a Contact support link that opens the form with the provider and error already filled in.",
  },
  {
    date: '2026-10-30',
    kind: 'improved',
    title: 'Account deletion confirmation and Google access',
    body:
      "Deleting your account now sends a confirmation email that lists what was removed and the date the remaining records are erased, and ends MCPEmails' access to your Gmail inboxes in your Google account, as disconnecting a single inbox already did. Disconnecting an inbox also cancels the scheduled emails still queued for it.",
  },
  {
    date: '2026-10-29',
    kind: 'added',
    title: 'One-click install on the client setup guides',
    body:
      "The setup guides for Claude, Claude Cowork, Cursor and VS Code now open the app with MCPEmails already filled in, and the Claude Code, Codex and Gemini CLI guides have the install command ready to copy.",
  },
  {
    date: '2026-10-28',
    kind: 'fixed',
    title: 'Home page examples in your language',
    body:
      "The example prompts and the dashboard preview on the home page showed English text on the German, French, Spanish, Norwegian and Chinese versions of the site. They now appear in the language of the page.",
  },
  {
    date: '2026-10-27',
    kind: 'fixed',
    title: 'Folder searches explain a busy mail server',
    body:
      "When a search across named folders hit a mail server that was limiting connections, such as Yahoo, your AI app got a generic internal error. It now gets an error that says what the mail provider refused, so it can tell you or try again later.",
  },
  {
    date: '2026-10-27',
    kind: 'improved',
    title: 'Signing up from Claude or ChatGPT says where you came from',
    body:
      "When you connect MCPEmails from Claude or ChatGPT and create your account on the way, the sign-up page now names the app you are connecting and keeps you in that flow. The dashboard's recent activity also shows all inboxes for calls that cover every inbox, instead of an unknown inbox.",
  },
  {
    date: '2026-10-27',
    kind: 'added',
    title: 'Undo a bulk move or delete from the chat',
    body:
      "After your AI moves or deletes a batch of emails, Claude now shows a card with what changed, a few of the messages, and an Undo button that puts them back where they were. Undo works for 24 hours on mailboxes connected with IMAP.",
  },
  {
    date: '2026-10-27',
    kind: 'improved',
    title: 'Review settings show their card in the chat right away',
    body:
      "Turning on approvals, bulk review or the draft card now shows the card in a chat that is already open, without reconnecting MCPEmails in your AI app.",
  },
  {
    date: '2026-10-27',
    kind: 'added',
    title: 'Have your AI ask before it sends',
    body:
      "A new review setting for each mailbox, Ask in the chat first, makes your AI show you the email in the conversation and wait for your yes before it sends. Open a mailbox on the Inboxes page and pick it under Review before sending.",
  },
  {
    date: '2026-10-27',
    kind: 'improved',
    title: 'See what your AI sent, right in the chat',
    body:
      "After your AI sends, replies to or forwards an email, Claude and ChatGPT now show a receipt with the sending address, recipients, subject, the start of the message and its attachments, and whether a copy is in your Sent folder. When an email could not be sent, the card says so in one sentence, with the reason.",
  },
  {
    date: '2026-10-27',
    kind: 'added',
    title: 'See an automation rule before you turn it on',
    body:
      "When your AI creates, changes or previews an automation rule in Claude, a card now shows the rule in one plain sentence, the messages it would act on right now, and an On/Off switch. If a rule matches nothing yet, the card says so.",
  },
  {
    date: '2026-10-27',
    kind: 'added',
    title: 'Edit drafts right in the chat',
    body:
      "Drafts your AI writes now open in an editable card in Claude and ChatGPT, where you can change the recipients, subject and text, save, or send with a few seconds to undo. You can turn the card off for one mailbox or for the whole workspace in your dashboard.",
  },
  {
    date: '2026-10-27',
    kind: 'improved',
    title: 'Approving an email your AI prepared is quicker',
    body:
      "The approval page now shows the email the way your mail client would, with the technical details folded away, and the email goes out the moment you approve it instead of up to a minute later. Signing in from an approval link now says why you are being asked to.",
  },
  {
    date: '2026-10-27',
    kind: 'fixed',
    title: 'The approval card shows up even when you turn approvals on mid-chat',
    body:
      "Claude and ChatGPT now show the approval card even in chats you started before turning on approvals. Previously those chats only showed a text link.",
  },
  {
    date: '2026-10-26',
    kind: 'fixed',
    title: 'Your AI only offers mailboxes that work',
    body:
      "When your AI asks which mailbox to use, a mailbox that needs reconnecting is now marked as such, with its reconnect link, instead of being offered as a choice. Before, picking one led to a failed draft or send.",
  },
  {
    date: '2026-10-26',
    kind: 'improved',
    title: 'Smoother start when you add MCPEmails from Claude or ChatGPT',
    body:
      'Adding MCPEmails from your AI app now opens account creation, with Google first, and Claude starts with read, draft and send access so your first draft needs no second approval. If no mailbox is connected yet, the AI names your likely provider and gives you a link that opens straight on connecting it, then sends you back to the chat.',
  },
  {
    // Date must be the day this lands on main.
    date: '2026-10-26',
    kind: 'fixed',
    title: 'Current setup steps for ChatGPT, Claude and other AI apps',
    body:
      'The setup guides for Claude and ChatGPT now point to the current menus after both apps moved their connection settings. We also updated the steps for Devin Desktop, Gemini CLI and VS Code.',
  },
  {
    date: '2026-10-26',
    kind: 'fixed',
    title: 'Sent drafts leave Drafts, and Gmail keeps one Sent copy',
    body:
      "Gmail accounts connected with an app password now keep one copy in Sent, dated when you sent the draft. Previously you could see two sent copies and the original draft in Drafts.",
  },
  {
    date: '2026-10-26',
    kind: 'improved',
    title: 'One-click setup for Claude, Cursor and VS Code',
    body:
      'The setup guide in your dashboard now has an Add to Claude, Add to Cursor or Install in VS Code button that opens the app with MCPEmails already filled in. Gemini CLI gets a single command to copy.',
  },
  {
    date: '2026-10-26',
    kind: 'improved',
    title: 'Server settings filled in for more custom domains',
    body:
      'When you connect a mailbox on your own domain hosted at Strato, one.com or Rackspace, the IMAP and SMTP servers are now filled in for you. Before, those fields stayed empty for these hosts.',
  },
  {
    date: '2026-10-25',
    kind: 'improved',
    title: 'Automations can file mail into Junk or Spam',
    body:
      'An automation can now move the mail it matches into your Junk or Spam folder. Before, a rule whose destination was named Junk or Spam was refused when you saved it.',
  },
  {
    date: '2026-10-24',
    kind: 'added',
    title: 'Follow-ups, snooze and a morning brief that work while the chat is closed',
    body:
      'Your AI app can now ask MCPEmails to remind you when nobody replies to mail you sent, and to snooze a message out of your inbox until a time you choose. A daily morning brief with new mail, VIP senders, follow-ups that are due and snoozed mail coming back is placed straight in your inbox at the hour you set, under Settings. All of it runs on our servers, so nothing waits for a chat to be open.',
  },
  {
    date: '2026-10-24',
    kind: 'added',
    title: 'Search every inbox at once, and give your AI instructions per inbox',
    body:
      'Your AI app can now search or list all your connected inboxes in one call instead of one inbox at a time. You can also write standing instructions for each inbox, such as how to sign or which mail never to answer, under Advanced in the inbox settings, and every AI app you connect sees them when it lists your inboxes and when it drafts or sends.',
  },
  {
    // Date must be the day this lands on main.
    date: '2026-10-24',
    kind: 'added',
    title: 'Webhooks for new mail',
    body:
      'Add a webhook under API keys in the dashboard and MCPEmails sends a signed POST to your URL when new mail arrives in an inbox, with message IDs your agent can open with email_read. Each webhook has a test button and a delivery log.',
  },
  {
    date: '2026-10-24',
    kind: 'improved',
    title: 'Ready-made first prompts once your inbox is connected',
    body:
      'After you connect an inbox, the dashboard overview now suggests three things to ask your AI app, each with a copy button, and reminds you how to switch MCPEmails on inside a Claude or ChatGPT chat. The step turns to "It works" by itself when your app makes its first call.',
  },
  {
    date: '2026-10-24',
    kind: 'improved',
    title: 'A failed inbox connection tells you exactly what to do',
    body:
      'When an inbox does not connect, the form now shows the steps for your provider, such as creating a Yahoo, AOL, Gmail or iCloud app password or turning on IMAP, with a link to the right settings page and a Test again button that keeps what you typed. After your first inbox connects, it takes you straight to connecting your AI app.',
  },
  {
    date: '2026-10-24',
    kind: 'added',
    title: 'A first week checklist on your dashboard',
    body:
      'For two weeks after you subscribe, the dashboard Overview shows a short checklist with starter prompts you can copy, and ticks each step off as your assistant uses MCPEmails. If your inbox keeps failing, it takes you straight to Reconnect.',
  },
  {
    date: '2026-10-24',
    kind: 'fixed',
    title: 'Searching one folder searches that folder',
    body:
      'When your AI app searches a single named folder, the search now looks in that folder only. Before, a search that named the folder this way looked in the inbox instead.',
  },
  {
    date: '2026-10-24',
    kind: 'improved',
    title: 'Pick the date your cancellation takes effect',
    body:
      'On the cancel contracts page you can now choose the date your cancellation takes effect and send it with one button. The footer link "Withdraw from contract here" opens the same form with withdrawal selected.',
  },
  {
    date: '2026-10-23',
    kind: 'improved',
    title: 'mcpemails.com opens your dashboard when you are signed in',
    body:
      'Opening mcpemails.com while signed in now takes you straight to your dashboard. Click the logo in the dashboard to visit the homepage.',
  },
  {
    date: '2026-10-21',
    kind: 'added',
    title: 'Change an inbox\'s connection type from its settings',
    body:
      'You can now switch an IMAP inbox between send and receive, receive only and send only from the inbox\'s Advanced settings, without entering your password again. The inbox keeps its ID and the AI apps already connected to it.',
  },
  {
    date: '2026-10-21',
    kind: 'added',
    title: 'Choose the folders MCPEmails uses',
    body:
      'For IMAP inboxes you can now pick which folder MCPEmails uses for Sent, Drafts, Trash, Spam and Archive, under Advanced in the inbox\'s settings. Automatic detection stays the default.',
  },
  {
    date: '2026-10-20',
    kind: 'fixed',
    title: 'Drafts to international addresses send again',
    body:
      'On IMAP inboxes, a draft written in another mail app to an address with a non-Latin domain such as münchen.de or пример.рф, or with a quoted name before the @, now sends. Before, sending it stopped with an invalid recipient error.',
  },
  {
    date: '2026-10-20',
    kind: 'added',
    title: 'Free IMAP and SMTP settings lookup',
    body:
      'Type an email address or domain at mcpemails.com/tools/email-settings-lookup to see its incoming and outgoing server, port and security setting. For a company domain it reads the MX records to show which provider runs the mailbox.',
  },
  {
    date: '2026-10-20',
    kind: 'fixed',
    title: 'Approved scheduled sends go out on time',
    body:
      'On an inbox that holds sends for approval, a scheduled email you approve now goes out at the time it was scheduled for. Before, the approved message could end in an error at that time instead of being sent.',
  },
  {
    date: '2026-10-20',
    kind: 'fixed',
    title: 'Sent, Trash and Spam in your language',
    body:
      'On mail servers whose folders use localized names, such as "Éléments envoyés", "Gesendete Objekte" or "Отправленные", Sent copies are now saved and Trash, Spam, Drafts and Archive are recognised. Before, a copy of mail sent from these mailboxes was not saved to Sent.',
  },
  {
    date: '2026-10-20',
    kind: 'added',
    title: 'MCPEmails in German',
    body:
      'The website, sign-up, dashboard, setup guides for every AI client and the pages for German, Austrian and Swiss mailbox providers such as GMX, WEB.DE and T-Online are now in German. Checkout opens in German for German visitors too.',
  },
  {
    date: '2026-10-20',
    kind: 'improved',
    title: 'Tool calls start sooner',
    body:
      'The account and usage checks that run before every tool call now take one trip to the database instead of up to four, so a typical call starts about 0.4 seconds sooner. Connecting and listing tools got the same treatment.',
  },
  {
    date: '2026-10-20',
    kind: 'improved',
    title: 'Smaller tool results',
    body:
      'Tool results and tool descriptions are sent more compactly, so they take up less of your assistant\'s context. The information in them is the same.',
  },
  {
    date: '2026-10-20',
    kind: 'improved',
    title: 'Automations keep to their schedule at busy times',
    body:
      'Recurring automations are now picked up by several workers at once, so rules run close to their scheduled time even when many are due together.',
  },
  {
    date: '2026-10-20',
    kind: 'changed',
    title: 'MCPEmails is run by Albretsen AS',
    body:
      'From 1 November 2026 the service is provided by Albretsen AS (org. no. 938 702 373), a Norwegian limited company owned by the same founder at the same address. The terms, privacy policy and email footers name the new company.',
  },
  {
    date: '2026-10-19',
    kind: 'fixed',
    title: 'Archiving a Gmail conversation opened from Sent',
    body:
      'On Gmail connected over IMAP, archiving or moving a conversation you reached from Sent or another folder now takes it out of the Inbox. Before, those messages could stay in the Inbox.',
  },
  {
    date: '2026-10-19',
    kind: 'fixed',
    title: 'Previews for newsletters that open with styling',
    body:
      'HTML emails that start with a long block of styling used to show an empty preview in lists and search results on IMAP inboxes. They now show the first lines of the message.',
  },
  {
    date: '2026-10-19',
    kind: 'improved',
    title: 'Reply drafts keep their quote and a single signature',
    body:
      'Updating a reply draft keeps the quoted original message when the new text leaves it out, without doubling it when the assistant includes it, and a draft that already ends with your signature is no longer signed twice.',
  },
  {
    date: '2026-10-16',
    kind: 'improved',
    title: 'Read-only keys are enforced by your mail server too',
    body:
      'A read-only key now opens IMAP folders in the mail server\'s own read-only mode, so the server itself refuses any change to flags, folders or messages. The read-only access page in the docs explains what each key can do.',
  },
  {
    date: '2026-10-16',
    kind: 'improved',
    title: 'Security hardening across the workspace',
    body:
      'Viewers stay read-only everywhere, leaving a workspace revokes its connected apps, approvers see the Bcc list and full draft they are approving, and the sign-in consent screen shows where it will send you and labels unverified apps.',
  },
  {
    date: '2026-10-15',
    kind: 'improved',
    title: 'Faster IMAP searches across several folders',
    body:
      'Searching many folders at once on an IMAP inbox is quicker, and a search that runs out of time now returns the folders it finished with a note naming the ones it skipped.',
  },
  {
    date: '2026-10-15',
    kind: 'improved',
    title: 'Clearer guidance when a tool call is refused',
    body:
      'When an assistant sends an argument a tool does not take, the error now names the tool or field to use instead, so it can correct itself on the next call.',
  },
  {
    date: '2026-10-15',
    kind: 'fixed',
    title: 'Large attachments up to 10 MB',
    body:
      'Files between about 3 MB and the 10 MB limit can now be attached to drafts and sent emails. A file over the limit gets a clear message.',
  },
  {
    date: '2026-10-20',
    kind: 'fixed',
    title: 'IONOS mailboxes outside the US get their own server settings',
    body:
      'Adding an address on your own domain hosted by IONOS in Germany or the UK filled in the US server imap.ionos.com, and France, Spain and Italy got no settings at all. The connect form now fills in the server for your region, such as imap.ionos.de, and the IONOS setup page lists each region\'s server names.',
  },
  {
    date: '2026-10-20',
    kind: 'fixed',
    title: 'Language menu always opens a real page',
    body:
      'On a page that is not available in every language, the language menu in the footer used to lead to a missing page. It now opens that language\'s home page instead.',
  },
  {
    date: '2026-10-20',
    kind: 'improved',
    title: 'Sign up in the language you were reading',
    body:
      'Signing up or signing in from a French, Spanish, Norwegian or Chinese page now opens the form and your dashboard in that language, including after signing in with Google or GitHub. You can still change the language in Settings.',
  },
  {
    date: '2026-10-18',
    kind: 'added',
    title: 'Send As for IMAP inboxes',
    body:
      'iCloud, Yahoo and other IMAP inboxes can now send from another address that delivers to the same mailbox, such as an iCloud alias. Add it in the inbox settings and enter the code we email to it, then your assistant can use it as the From address.',
  },
  {
    date: '2026-10-15',
    kind: 'added',
    title: 'Attachments on drafts',
    body:
      'Drafts can now carry files: new ones you give your assistant (including files shared in ChatGPT), or attachments copied from an email already in the inbox. Editing a draft keeps the files it already has, where an edit on Gmail or IMAP used to drop them.',
  },
  {
    date: '2026-10-15',
    kind: 'fixed',
    title: 'Mail hosts that turn away cloud servers now connect',
    body:
      'A few mail providers refuse connections from cloud servers, so connecting or sending from them timed out or was refused even with the right password. MCPEmails now retries those connections through a separate route and remembers which providers need it.',
  },
  {
    date: '2026-10-15',
    kind: 'fixed',
    title: 'Self-hosted servers find their inboxes',
    body:
      'A self-hosted install answered "No inbox matches" on every tool except inbox_list, and could not read stored IMAP credentials. The bundled database schema is back in step with the server, and existing installs upgrade in place with make migrate, keeping their inboxes and keys.',
  },
  {
    date: '2026-10-13',
    kind: 'added',
    title: 'Signature images embedded in the message',
    body:
      'A new option in the signature editor embeds your signature\'s images in each message, so logos show in Thunderbird, Outlook and other clients that block remote images. Works on Gmail and IMAP inboxes; it is off unless you turn it on.',
  },
  {
    date: '2026-10-13',
    kind: 'fixed',
    title: 'Inline cards in Claude keep working after an update',
    body:
      'After we shipped a new version, Claude could show "can\'t reach MCPEmails" where a card belonged until the connector was refreshed. Cards now load from the current version whatever Claude has cached.',
  },
  {
    date: '2026-10-13',
    kind: 'fixed',
    title: 'Clearer error for a mistaken mail server',
    body:
      'Browser autofill no longer fills the IMAP or SMTP server fields, and entering mcpemails.com as a mail server now says so directly instead of reporting that your provider never answered.',
  },
  {
    date: '2026-10-13',
    kind: 'added',
    title: 'Receive-only and send-only inboxes',
    body:
      'A mailbox with only an IMAP server or only an SMTP server can now connect: pick the connection type under Advanced settings in the IMAP/SMTP form. A tool that needs the other half says what still works on that inbox.',
  },
  {
    date: '2026-10-13',
    kind: 'changed',
    title: 'ChatGPT and Codex list one tool per operation',
    body:
      'OpenAI clients now see a separate tool for each operation, such as creating a draft or renaming a folder, each with its own safety annotations. Every other client keeps the same tool list as before.',
  },
  {
    date: '2026-10-12',
    kind: 'improved',
    title: 'Orange mailboxes connect',
    body:
      'orange.fr inboxes now sign in for both reading and sending, with nothing extra to set up.',
  },
  {
    date: '2026-10-09',
    kind: 'improved',
    title: '163.com and 126.com mailboxes can read mail',
    body:
      'Listing, searching and reading now work on NetEase mailboxes (163.com, 126.com, yeah.net, 188.com) and other Coremail servers.',
  },
  {
    date: '2026-10-09',
    kind: 'improved',
    title: 'Room for long sessions in ChatGPT and Notion',
    body:
      'Clients that reconnect around every tool call can now run long, busy sessions without being slowed down by connection checks.',
  },
  {
    date: '2026-10-08',
    kind: 'fixed',
    title: 'Sent copies land in the real Sent folder on IMAP',
    body:
      'Mail sent from an IMAP inbox is now filed in the folder the server marks as Sent, including Chinese-named folders such as QQ Mail\'s 已发送, which also now resolve as sent, drafts, trash and spam. If no Sent folder accepts the copy, the result says so instead of silently leaving Sent empty.',
  },
  {
    date: '2026-10-03',
    kind: 'improved',
    title: 'Faster mailbox reads on IMAP accounts',
    body:
      'Listing a folder, listing folders with their counts and downloading an attachment each make fewer round trips to the mail server. Results are unchanged.',
  },
  {
    date: '2026-10-02',
    kind: 'improved',
    title: 'Tool calls answer about a second sooner',
    body:
      'Account checks now run together instead of one at a time, and records are written after the answer is sent. Most noticeable on quick calls such as listing inboxes or folders.',
  },
  {
    date: '2026-10-02',
    kind: 'fixed',
    title: 'Reading a draft back works',
    body:
      'draft_read was refused outside workspaces with the in-chat draft editor. It now returns the full draft on Gmail, Outlook and IMAP.',
  },
  {
    date: '2026-10-02',
    kind: 'fixed',
    title: 'Folder aliases work on more mailboxes',
    body:
      'sent, trash, spam, drafts and archive now resolve on IMAP mailboxes that use names like "Sent Items" or "Junk E-mail" or keep them under INBOX, and archive on Gmail over IMAP searches All Mail. A folder the server briefly refuses to open says to try again, and an automation whose destination folder was deleted switches itself off after five failed runs.',
  },

  /* ── September 2026 ────────────────────────────────────────── */
  {
    date: '2026-09-26',
    kind: 'fixed',
    title: 'Creating a folder that already exists works',
    body:
      'Asking for a folder that was already there used to return an error. The request now succeeds.',
  },
  {
    date: '2026-09-26',
    kind: 'added',
    title: 'Outlook and Microsoft 365 inboxes',
    body:
      'Outlook connects with Sign in with Microsoft, over Microsoft Graph, with no app password and no IMAP settings. Personal Outlook.com, Hotmail, Live and MSN accounts connect directly; a work or school account may need an IT admin to approve the app once, and the dashboard gives you a link to send them. Reading, search, sending, drafts, scheduled sends, folders, flags and automations all work, and labels apply as Outlook categories.',
  },
  {
    date: '2026-09-26',
    kind: 'fixed',
    title: 'ChatGPT gets the access its tools need',
    body:
      'ChatGPT now offers Full access when you connect, and you can choose narrower permissions. Previously a read-only connection could leave you unable to send because ChatGPT never prompted for extra access.',
  },
  {
    date: '2026-09-26',
    kind: 'fixed',
    title: 'A moved message comes back with its new id',
    body:
      'On IMAP a message gets a new id when it moves, and move returned the old one. Move and archive now return new_message_id whenever the server reports it.',
  },
  {
    date: '2026-09-25',
    kind: 'fixed',
    title: 'Connecting a mailbox never replaces one you already have',
    body:
      'Connecting an address that was already connected another way quietly converted the existing inbox. That is now refused and the working inbox is left alone.',
  },
  {
    date: '2026-09-23',
    kind: 'improved',
    title: 'Correct ChatGPT setup steps',
    body:
      'Plus and Pro accounts can add a custom connector too, through developer mode on the web, not only Business, Enterprise and Edu. The steps also now say the connector has to be switched on from the + menu in each new chat.',
  },
  {
    date: '2026-09-23',
    kind: 'improved',
    title: 'More IMAP servers can sign in',
    body:
      'Sign-in now uses LOGIN or CRAM-MD5 when the server does not offer PLAIN, so servers such as EarthLink, online.no, 163.com and aliyun.com can connect.',
  },
  {
    date: '2026-09-23',
    kind: 'improved',
    title: 'Tools accept any argument whose meaning is clear',
    body:
      'Requests are no longer refused over shape alone: a single value where a list is expected, numbers or booleans sent as text, common synonyms such as email_id for message_id, and enum values in any case are all accepted. Anything actually ambiguous is still refused.',
  },
  {
    date: '2026-09-23',
    kind: 'added',
    title: 'Cc and bcc on replies, recipients on draft send',
    body:
      'Replies and reply drafts take cc and bcc on every provider. Sending a draft can set its to, cc and bcc without touching the body or attachments.',
  },
  {
    date: '2026-09-23',
    kind: 'improved',
    title: 'The automation editor names criteria your inbox cannot run',
    body:
      'The dashboard refuses to save an automation whose filter the inbox cannot search on, and says which criterion, instead of letting the rule fail later.',
  },
  {
    date: '2026-09-20',
    kind: 'changed',
    title: 'Search says which criteria it could not apply',
    body:
      'A criterion the provider cannot search on, such as attachments on IMAP, used to be dropped silently. Search now names it in the result notes, and search-and-move and search-and-delete refuse instead.',
  },
  {
    date: '2026-09-20',
    kind: 'fixed',
    title: 'Delete and move report a message that is not there',
    body:
      'On IMAP, deleting, moving or copying a message id that no longer existed was reported as done. These actions now answer message not found for each missing id.',
  },
  {
    date: '2026-09-20',
    kind: 'fixed',
    title: 'Readable previews and contact names',
    body:
      'List and search previews no longer show raw MIME or base64 for messages with attachments, and contact_search returns decoded display names.',
  },
  {
    date: '2026-09-20',
    kind: 'fixed',
    title: 'Copy works on Gmail inboxes connected with an app password',
    body:
      'Tool descriptions said copy never works on Gmail, so assistants refused it where it does work. Copy availability now follows the connection, and inbox_list reports it per inbox.',
  },
  {
    date: '2026-09-20',
    kind: 'fixed',
    title: 'Clearer results for inbox filters',
    body:
      'You can now filter inboxes by mail service and see your connected inboxes even when none match. Previously an empty result said you had no connected mailbox.',
  },
  {
    date: '2026-09-17',
    kind: 'fixed',
    title: 'A forward now carries the original exactly',
    body:
      'Forwards relay the original byte for byte, with its HTML, inline images and attachments, instead of flattening it to plain text. Originals up to 25 MB, and as_attachment sends the original as a .eml instead.',
  },
  {
    date: '2026-09-17',
    kind: 'changed',
    title: 'Automation filters are checked before they run',
    body:
      'MCPEmails now checks the search criteria in an automation so a provider-specific query cannot accidentally match the entire mailbox.',
  },
  {
    date: '2026-09-17',
    kind: 'fixed',
    title: 'Nothing unattended acts on a disconnected inbox',
    body:
      'Scheduled sends, held bulk plans and automation runs now require an active inbox, like every other tool call. Work queued before a mailbox was disconnected fails with a reason instead of running.',
  },
  {
    date: '2026-09-17',
    kind: 'improved',
    title: 'A draft update says whether it is still threaded',
    body:
      'Draft results now carry a threaded flag, true when the draft answers a known message.',
  },
  {
    date: '2026-09-17',
    kind: 'changed',
    title: 'Invites are re-checked when they are accepted',
    body:
      'Accepting an invite now re-checks that the workspace still exists and has room. Before, that was checked only when the invite was sent.',
  },
  {
    date: '2026-09-16',
    kind: 'added',
    title: 'Restrict the connector to your own email domain',
    body:
      'A userinfo endpoint and the openid and email scopes let a ChatGPT Business or Enterprise admin limit the connector to accounts on their own domain. These scopes grant no mail permission.',
  },
  {
    date: '2026-09-16',
    kind: 'changed',
    title: 'Tool annotations match what the tools do',
    body:
      'Only tools that can reach someone outside your mailbox are marked open-world, and anything that sends is marked destructive. Reading a message no longer marks it as read; use the flag action of email_organize for that.',
  },
  {
    date: '2026-09-16',
    kind: 'fixed',
    title: 'Automations: one connection per run, and a time budget that holds',
    body:
      'A run now uses one IMAP connection instead of one per matched message. A run that reaches its time limit stops at a message boundary and picks up the rest next time, instead of being cut off part way.',
  },
  {
    date: '2026-09-14',
    kind: 'fixed',
    title: 'A folder called Spam is Spam, not Junk',
    body:
      'An exact folder name or id now wins over an alias, so a mailbox with a real Spam folder is no longer sent to Junk. Deleting uses the mailbox\'s real Trash folder.',
  },
  {
    date: '2026-09-14',
    kind: 'changed',
    title: 'IMAP search covers the Inbox unless you widen it',
    body:
      'IMAP searches now start in the Inbox to avoid timeouts. You can specify additional folders with include_folders.',
  },
  {
    date: '2026-09-12',
    kind: 'fixed',
    title: 'ChatGPT can connect',
    body:
      'Connecting from ChatGPT failed at the consent screen with "Client metadata could not be verified". Its list of authentication methods is now read correctly.',
  },
  {
    date: '2026-09-11',
    kind: 'fixed',
    title: 'Looking up a correspondent with a read-only connection',
    body:
      'contact_search no longer needs a permission of its own; reading mail covers it. It returns only names and addresses from messages the connection can already read.',
  },
  {
    date: '2026-09-09',
    kind: 'changed',
    title: 'Reading and writing are separate tools',
    body:
      'Tools that mixed a listing with writes are split, so a client can allow the reading half once and stop prompting. Clients connected before the split keep working.',
  },
  {
    date: '2026-09-09',
    kind: 'changed',
    title: 'Consent asks for reading first',
    body:
      'The consent screen asks for reading alone, and for the rest when something actually needs it, instead of all nine permissions up front.',
  },
  {
    date: '2026-09-09',
    kind: 'fixed',
    title: 'An approved send goes out as edited, and signed once',
    body:
      'Editing a held message before approving it now updates the formatted version too, which is what most mail clients show. Approved sends no longer carry the signature twice.',
  },
  {
    date: '2026-09-08',
    kind: 'added',
    title: 'Setup guides for 77 email providers',
    body:
      'Each page carries the IMAP and SMTP settings measured against that provider\'s own server, with the date they were last checked.',
  },
  {
    date: '2026-09-08',
    kind: 'improved',
    title: 'Connecting an inbox',
    body:
      'A mailbox at your own domain finds its mail servers automatically. Failures say what actually happened instead of "Connection failed", a slow check shows progress, and choosing a provider no longer pauses for two seconds.',
  },
  {
    date: '2026-09-08',
    kind: 'added',
    title: 'A status page, this changelog, and setup guides per client',
    body:
      '/status is built from the monitor that runs against the product every few minutes. Also new: this changelog, setup instructions for 13 MCP clients, and a dated comparison against the other email MCP servers.',
  },
  {
    date: '2026-09-07',
    kind: 'added',
    title: 'Choose the sender name on each inbox',
    body:
      'Set the name recipients see per inbox, from the inbox settings or the signature tool.',
  },
  {
    date: '2026-09-07',
    kind: 'added',
    title: 'Attach a file straight from another message',
    body:
      'Attach a file to a new email by pointing at the message it came from. The server fetches it, so the file never passes through the conversation.',
  },
  {
    date: '2026-09-07',
    kind: 'added',
    title: 'Forward up to 50 messages in one call',
    body:
      'Forwarding takes a list of messages, with results reported per message.',
  },
  {
    date: '2026-09-07',
    kind: 'fixed',
    title: 'A forward that never left now says so',
    body:
      'A forward that fails before anything is transmitted is reported as not sent and is safe to retry. Attachments that could not be carried are no longer quietly left off.',
  },
  {
    date: '2026-09-01',
    kind: 'added',
    title: 'Connect Gmail with an app password',
    body:
      'Gmail connects with a Google app password, like iCloud, Yahoo, Zoho and Fastmail. Signing in with Google is still offered.',
  },
  {
    date: '2026-09-01',
    kind: 'fixed',
    title: 'Send from an inbox\'s own address on any provider',
    body:
      'Naming a mailbox\'s own address as the sender now works on every provider, not only Gmail.',
  },
  {
    date: '2026-09-01',
    kind: 'fixed',
    title: 'Long subject lines with accents read correctly',
    body:
      'A long non-ASCII subject is reassembled without stray spaces inside words.',
  },
  {
    date: '2026-09-01',
    kind: 'improved',
    title: 'Clearer failures, faster IMAP',
    body:
      'Provider failures give a specific reason, action names are understood whatever their case or separator, and an abandoned IMAP connection no longer holds up the next call.',
  },
  /* ── August 2026 ───────────────────────────────────────────── */
  {
    date: '2026-08-31',
    kind: 'improved',
    title: 'Every tool declares the shape of its result',
    body:
      'All tools publish an output schema, so a client can rely on structured results instead of parsing prose.',
  },
  {
    date: '2026-08-31',
    kind: 'fixed',
    title: 'Sending through hosts that refuse cloud senders',
    body:
      'Mail hosts that reject submissions from cloud providers are now reached over a non-cloud route, encrypted end to end, with a fallback to a direct connection.',
  },
  {
    date: '2026-08-30',
    kind: 'fixed',
    title: 'Moving mail out of Trash restores it',
    body:
      'On Gmail, moving a message out of Trash or Spam now restores it, instead of leaving it on a purge clock.',
  },
  {
    date: '2026-08-30',
    kind: 'fixed',
    title: 'A folder name means the same thing to every tool',
    body:
      'Folders and labels can be addressed by name, id or common alias everywhere. An unrecognised one fails with a message that names the value.',
  },
  {
    date: '2026-08-30',
    kind: 'fixed',
    title: 'Bcc on Gmail',
    body:
      'Bcc recipients are carried on Gmail sends, replies, forwards and drafts.',
  },
  {
    date: '2026-08-30',
    kind: 'added',
    title: 'Provider compatibility reference',
    body:
      'The providers page documents how to connect each provider, its settings and what commonly breaks, with a last-verified date.',
  },
  {
    date: '2026-08-30',
    kind: 'fixed',
    title: 'Inviting a teammate works',
    body:
      'Every invite was refused as though the workspace were full. Fixed, and a viewer can no longer connect, disconnect or reconfigure a mailbox in someone else\'s workspace.',
  },
  {
    date: '2026-08-30',
    kind: 'fixed',
    title: 'Downloading an attachment that is not text',
    body:
      'A PDF or other non-text attachment downloaded fine but reached the assistant as an error. It now arrives with its filename, type and size, and the original message carries a checksum.',
  },
  {
    date: '2026-08-29',
    kind: 'added',
    title: 'Who is behind MCPEmails',
    body:
      'A new About page, and the legal entity, organisation number and registered address in the Terms and Privacy pages.',
  },
  {
    date: '2026-08-29',
    kind: 'improved',
    title: 'Connecting an IMAP mailbox',
    body:
      'The connect form works out the transport from the port, explains failures, and can be completed from the keyboard.',
  },
  {
    date: '2026-08-25',
    kind: 'fixed',
    title: 'Search dates without a timezone',
    body:
      'since and before accept a date and time with no timezone and read it as UTC.',
  },
  {
    date: '2026-08-25',
    kind: 'fixed',
    title: 'Automations keep running on OAuth connections',
    body:
      'A rule created from an OAuth connection stopped running once its access token rotated. Rules now follow the authorisation itself.',
  },
  {
    date: '2026-08-24',
    kind: 'fixed',
    title: 'Sending from Exchange and Microsoft 365 over SMTP',
    body:
      'SMTP authentication now uses the mechanism the server advertises. Before, sending failed and a correct password was reported as wrong.',
  },
  {
    date: '2026-08-20',
    kind: 'added',
    title: 'Labels on every provider',
    body:
      'Applying a label works as a Gmail label, an Outlook category or an IMAP keyword. If a name has to be adjusted for the provider, you are told what was applied.',
  },
  {
    date: '2026-08-20',
    kind: 'improved',
    title: 'Very long emails come back in readable pieces',
    body:
      'A long message body is returned in pieces, each with the total and the point to resume from.',
  },
  {
    date: '2026-08-19',
    kind: 'added',
    title: 'Automations: recurring triage that runs without you',
    body:
      'Schedule a saved search and an action, then review what happened to each matching message. Forwards go to the approval queue and replies are saved as drafts.',
  },
  {
    date: '2026-08-19',
    kind: 'added',
    title: 'Use it from Claude Desktop, Cursor, Cline and Windsurf',
    body:
      'npx -y mcpemails bridges the hosted server to clients that can only launch a local command. No dependencies, Node 18 or newer.',
  },
  {
    date: '2026-08-18',
    kind: 'fixed',
    title: 'Large IMAP messages and attachments',
    body:
      'Reading a very large message or pulling several big attachments no longer risks the connection dropping mid-response.',
  },
  {
    date: '2026-08-13',
    kind: 'fixed',
    title: 'Yandex mailboxes connect',
    body:
      'Yandex refused a login shortcut it does not implement, and that was reported as a wrong password. Fixed.',
  },
  {
    date: '2026-08-10',
    kind: 'added',
    title: 'Approve a held send from its own page',
    body:
      'A send waiting for approval gets a review page with the full message, approve and reject. Clients that support MCP apps show the same card inline.',
  },
  {
    date: '2026-08-10',
    kind: 'added',
    title: 'Setup guide that remembers where you stopped',
    body:
      'The dashboard keeps your setup progress, so a half-finished connection can be resumed.',
  },
  {
    date: '2026-08-03',
    kind: 'added',
    title: 'Approval before an agent sends anything',
    body:
      'Turn on approval for an inbox and every send, reply, forward, draft send and scheduled send is held until a person in the workspace decides.',
  },
  {
    date: '2026-08-03',
    kind: 'added',
    title: 'Read an attachment as text, or take the original message',
    body:
      'Text, CSV, HTML, JSON and text-layer PDF attachments can be returned as readable text, and the original message downloaded as a .eml. Extraction never runs embedded code and never does OCR.',
  },
  {
    date: '2026-08-03',
    kind: 'added',
    title: 'Safe retries for outbound mail',
    body:
      'Send with an idempotency key and a retry within 24 hours cannot produce a second email.',
  },
  {
    date: '2026-08-03',
    kind: 'added',
    title: 'Guided workflows and per-inbox compatibility profiles',
    body:
      'Clients that support MCP prompts can offer routines for triage, reply drafting, organising and scheduled-send review. Each inbox also reports which operations are exact, different or unavailable on its provider.',
  },
  /* ── July 2026 ─────────────────────────────────────────────── */
  {
    date: '2026-07-28',
    kind: 'fixed',
    title: 'Drafts on a mailbox that does not call its folder Drafts',
    body:
      'Drafts failed on mailboxes that name the folder in another language or nest it. The real folder is now found by asking the mailbox.',
  },
  {
    date: '2026-07-28',
    kind: 'fixed',
    title: 'An organize-only key can flag and archive',
    body:
      'Flagging and archiving asked for permission to send. They now ask for the folder permission, like the other organize actions.',
  },
  {
    date: '2026-07-23',
    kind: 'fixed',
    title: 'The signature editor saves again',
    body:
      'Every save from the signature editor failed with an empty error. Fixed, and the Save button no longer gets pushed off screen.',
  },
  {
    date: '2026-07-21',
    kind: 'fixed',
    title: 'IMAP search covers every folder',
    body:
      'A search with no folder filter now looks across every folder on IMAP, not only the Inbox.',
  },
  {
    date: '2026-07-21',
    kind: 'added',
    title: 'HTML source mode in the signature editor',
    body:
      'Paste a signature exported from another mail client, including the table-based layouts most generators produce, and it survives intact.',
  },
  {
    date: '2026-07-09',
    kind: 'added',
    title: 'Self-hosting, under AGPL-3.0',
    body:
      'The server is licensed AGPL-3.0 and ships as a container stack you can run against your own database, the same code as the hosted service.',
  },
  {
    date: '2026-07-08',
    kind: 'added',
    title: 'Rich signature editor',
    body:
      'Formatting, headings, lists, links, colour and hosted logo images, with a live preview of exactly what gets appended to your mail.',
  },
  {
    date: '2026-07-07',
    kind: 'added',
    title: 'Copy a message into another folder',
    body:
      'Messages can be copied into another folder, one at a time or in a batch, on IMAP, Outlook and Fastmail.',
  },
  {
    date: '2026-07-01',
    kind: 'fixed',
    title: 'Sending a draft requires permission to send',
    body:
      'Sending a draft now requires permission to send email. Previously, permission to manage drafts was enough.',
  },
  /* ── June 2026 ─────────────────────────────────────────────── */
  {
    date: '2026-06-24',
    kind: 'added',
    title: 'Security and trust page',
    body:
      'A page setting out what is accessed and what is stored, alongside a security.txt, the list of subprocessors and a vulnerability disclosure safe harbour.',
  },
  {
    date: '2026-06-24',
    kind: 'fixed',
    title: 'Connecting a client while signed out',
    body:
      'Starting a connection from a client such as Cursor or VS Code while signed out failed with "Missing code_challenge". The request now survives the trip through sign-in.',
  },
  {
    date: '2026-06-23',
    kind: 'added',
    title: 'Per-inbox email signatures',
    body:
      'A signature per mailbox, appended by the server to everything it sends, on every provider. A reply mode stops it repeating down a thread.',
  },
  {
    date: '2026-06-23',
    kind: 'added',
    title: 'Setup pages for the app-password providers',
    body:
      'Step-by-step connect pages for Gmail, Fastmail, iCloud, Yahoo, Zoho and Yandex.',
  },
  {
    date: '2026-06-23',
    kind: 'improved',
    title: 'Scheduled sends encrypted at rest',
    body:
      'The contents of a scheduled message are encrypted in the database until it goes out.',
  },
  {
    date: '2026-06-16',
    kind: 'added',
    title: 'Download one attachment at a time',
    body:
      'Fetch a single attachment by position or filename, up to 25 MB, as a file rather than text in the conversation.',
  },
  {
    date: '2026-06-16',
    kind: 'fixed',
    title: 'Reconnecting an inbox opens that inbox\'s own form',
    body:
      'Reconnect sent every mailbox to the Fastmail form with blank fields, where a password manager could fill in a different account. It now opens the right provider\'s form with everything but the password locked.',
  },
  {
    date: '2026-06-04',
    kind: 'changed',
    title: 'Confirmation before deleting mail',
    body:
      'Compatible apps now ask for confirmation before deleting mail. Search results appear newest first.',
  },
  {
    date: '2026-06-01',
    kind: 'fixed',
    title: 'Fastmail mailboxes stop asking to be reconnected',
    body:
      'Fastmail mailboxes connected with an app password previously kept asking you to reconnect. These mailboxes now stay connected over IMAP and SMTP.',
  },
  /* ── May 2026 ──────────────────────────────────────────────── */
  {
    date: '2026-05-29',
    kind: 'added',
    title: 'Connect any mailbox over IMAP',
    body:
      'Enter the IMAP and SMTP details of any server and it connects, with the settings filled in for iCloud, Yahoo, Zoho and Yandex. Mail goes out through your own provider, from your own address.',
  },
  {
    date: '2026-05-29',
    kind: 'added',
    title: 'Five languages',
    body:
      'The marketing site, the docs and the dashboard in English, Norwegian, Spanish, French and Chinese.',
  },
  {
    date: '2026-05-26',
    kind: 'added',
    title: 'Workspaces, with teammates',
    body:
      'Invite teammates by email, with a role that decides what they can change. Inboxes and API keys belong to the workspace rather than to one login.',
  },
  {
    date: '2026-05-26',
    kind: 'added',
    title: 'MCPEmails is live',
    body:
      'Connect a mailbox and work it from an AI assistant: list, read, search, send and reply. Gmail and Fastmail to start, with Claude connecting over OAuth and other clients using an API key.',
  },
];

/** Entries newest first. */
export function getEntries() {
  return [...ENTRIES].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/**
 * Entries grouped into months, newest month first, each month newest first.
 * The key is `YYYY-MM`; the page formats the label for the active locale, so
 * no month name is hardcoded here.
 */
export function getEntriesByMonth() {
  const months = new Map();
  for (const entry of getEntries()) {
    const key = entry.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(entry);
  }
  return [...months.entries()].map(([key, entries]) => ({ key, entries }));
}

/** The date of the most recent entry, for `dateModified` in structured data. */
export function getLatestDate() {
  return getEntries()[0]?.date ?? null;
}
