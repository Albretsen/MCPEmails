# One app, one voice

Every text, card and control in the app follows this page. A new text that doesn't fit it is wrong, or this page is. Change one of them, never both ways at once. The English text is the key in `apps/mobile/src/i18n`. All ten languages follow the same choices: one word for one thing, the same one everywhere. `tests/localization.test.ts` knows the words that were there before and stops them.

## Words

| Say | For | Not |
| --- | --- | --- |
| request | An email an assistant wants to send, waiting for a decision | approval, approval request, held email, held draft, item |
| waiting | A request nobody has decided yet | pending, held, needs approval |
| draft | An email saved in Drafts that nobody has sent. Never a request | saved email |
| Approve, Reject | The two answers to a request, on every screen, one or many | Deny, Decline, Accept, Allow |
| Approved, Rejected | What happened | Denied, Email approved, Decision saved |
| Approve & send, Approve schedule | The main button inside a request | Send |
| Undo | Takes back the last thing done | Cancel, Revert |
| Discard | Moves a draft to Trash | Delete, Remove |
| email, emails | Every email | mail, message, e-mail. “Your mail app” is fine |
| Saved | Every time something was saved | Changes saved, Updated, Done |
| inbox | A connected email account | mailbox, account, address |
| assistant | Claude, ChatGPT or another connected AI | AI, agent, client, bot |
| automation | Something that runs by itself on new emails | rule, triage |
| Always allowed | What goes out without a request | no-approval rule |
| notifications | What the phone shows | alerts, push |
| Sending…, Sent, Not sent, Send canceled | An email on its way, and how it ended | Email sent, Delivered, Failed |
| Disconnected | An inbox that needs somebody to sign in again | Connection lost, Not connected |
| No longer connected | An assistant that was used and has no access now | Disconnected |
| Expires in 3 h, Expired | How long a request waits. Always `expiry()` in `src/i18n/dates.ts` | Times out, Valid until |
| Turn on, Turn off | What a button or a question does to a setting | Enable, Disable, Activate |
| On, Off | How a setting or an automation is now, never with its noun | Active, Enabled, Running |
| phone | What the app runs on. “Device” only where a computer is meant too | device |
| choose | One of several things. “Select” only starts choosing many | pick |
| hold | A finger that rests on something | touch and hold, long press |
| workspace owner or admin | Who can do what this person can’t | administrator, manager |
| Try again | After something didn't work | Retry, Reload |

## Sentences

- Sentence case. No exclamation marks, no "please", no "successfully", no em dashes.
- A button starts with a verb and says what happens: **Discard draft**, not **OK**.
- What didn't work starts with "Couldn’t" and then says what to do: "Couldn’t send. Check your connection and try again."
- Say what a person sees or can do, never how it works. Nothing about storage, sync, sessions, servers or being offline.
- Dates and times come from `src/i18n/dates.ts`: "Today, 14:30", and "today, 14:30" inside a sentence. Never seconds, never a raw zone name such as `Europe/Oslo`.
- An empty field has no row. "Cc None" says nothing.

## In every language

The words for the things above. A sentence bends them as its grammar wants, and never takes another one.

| English | nb | es | fr | zh | de | pt | ja | it | ko |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| request | forespørsel | solicitud | demande | 请求 | Anfrage | solicitação | 依頼 | richiesta | 요청 |
| approve | godkjenne | aprobar | approuver | 批准, 审批 | freigeben | aprovar | 承認 | approvare | 승인 |
| reject | avvise | rechazar | refuser | 拒绝 | ablehnen | rejeitar | 却下 | rifiutare | 거부 |
| waiting for approval | venter på godkjenning | esperando aprobación | en attente d’approbation | 等待审批 | wartet auf Freigabe | aguardando aprovação | 承認待ち | in attesa di approvazione | 승인 대기 중 |
| review | se gjennom | revisar | vérifier | 审核 | prüfen | revisar | 確認 | verificare | 검토 |
| draft | utkast | borrador | brouillon | 草稿 | Entwurf | rascunho | 下書き | bozza | 초안 |
| undo | angre | deshacer | annuler | 撤销 | rückgängig | desfazer | 元に戻す | annulla | 실행 취소 |
| discard | forkaste | descartar | supprimer | 舍弃 | verwerfen | descartar | 破棄 | eliminare | 삭제 |
| email | e-post | correo | e-mail | 邮件 | E-Mail | e-mail | メール | email | 이메일 |
| inbox | innboks | buzón | boîte mail | 邮箱 | Postfach | caixa de entrada | 受信トレイ | casella | 메일함 |
| reconnect | koble til på nytt | reconectar | reconnecter | 重新连接 | neu verbinden | reconectar | 再接続 | ricollegare | 다시 연결 |
| assistant | assistent | asistente | assistant | 助手 | Assistent | assistente | アシスタント | assistente | 어시스턴트 |
| automation | automatisering | automatización | automatisation | 自动化 | Automatisierung | automação | 自動化 | automazione | 자동화 |
| always allowed | alltid tillatt | siempre permitido | toujours autorisé | 始终允许 | immer erlaubt | sempre permitido | 常に許可 | sempre consentiti | 항상 허용 |
| notifications | varsler | notificaciones | notifications | 通知 | Benachrichtigungen | notificações | 通知 | notifiche | 알림 |
| workspace | arbeidsområde | espacio de trabajo | espace de travail | 工作区 | Workspace | espaço de trabalho | ワークスペース | workspace | 워크스페이스 |
| phone | telefon | móvil | téléphone | 手机 | Handy | celular | スマホ | telefono | 휴대폰 |
| settings | innstillinger | ajustes | réglages | 设置 | Einstellungen | configurações | 設定 | impostazioni | 설정 |
| sign in | logge inn | iniciar sesión | se connecter | 登录 | anmelden | entrar | ログイン | accedere | 로그인 |
| Try again | Prøv igjen | Reintentar | Réessayer | 重试 | Erneut versuchen | Tentar de novo | もう一度試す | Riprova | 다시 시도 |

- **To the person**: du, tú, vous, 你, du, você, tu, and the polite form in Japanese and Korean. What somebody asks an assistant is written the way people talk to one.
- **Quotes**: “ ” in English, Portuguese and Chinese, « » in Norwegian, Spanish and Italian, « » with a space that doesn't break in French, „ “ in German, 「 」 in Japanese, ‘ ’ around a name in Korean. The apostrophe is ’.
- **Names keep their own words**: what another app calls its buttons (“Always allow”, Plugins → Installed), Any Mailbox by MCPEmails, and the settings of the phone.
- The tab **Attention** is named after what it is for: Oppfølging, Pendientes, À traiter, 待办, Offen, Pendências, 要対応, Da gestire, 확인 필요. **Automations** is shorter in the tab bar (`src/navigation/tabs.ts`).

## A new text

1. Look for one that says the same. Two texts that differ by a word are one text.
2. Write it in all ten languages in the catalog it belongs to. English is the key.
3. A text no screen shows is removed, and the test names it.
4. What the phone shows outside the app is written by scripts from the same texts: `scripts/ios-strings.cjs` when the iPhone project is wired, `scripts/android-strings.cjs` by hand ([notifications](notifications.md#the-words-of-a-notification)).
5. Words that come from the server stay as they are there, because released versions show them. This app has its own for them (`feedState.ts`, `timeline.ts`, `notices.ts`).

## Where the app speaks

| Where | For |
| --- | --- |
| A card at the bottom | What you just did, with Undo while it can be taken back. The thumb is already there |
| A card at the top | News that arrives by itself: a new request |
| A sheet from the bottom | A question. Only when Undo can't help: signing out, something already sent, an email that may have gone out before or that changed while it was open |
| In the page | What belongs to one thing on it: a field that isn't right, a request that expired. Also a page that has nothing to show yet and couldn't load |

Nobody waits for the app. The screen moves on at once and the server is told afterwards. When that doesn't work, what was done comes back with a card that says so.

What the app looks up by itself is never talked about, also when it can't. Only somebody who did something, or pulled down to refresh, hears that it didn't work: one card, and a newer one about the same thing takes its place. A control is grey only when this person can't use it or there is nothing to do yet, never because of the [connection](storage.md#without-a-connection).

## Shapes and touch

- One kind of button (`Action` in `src/ui/Air.tsx`, and `buttonShape` for one that needs more), one switch (`src/ui/Switch.tsx`), one sheet (`src/ui/Question.tsx`), one email row (`src/ui/MailRow.tsx`), [one header](attention.md#the-top-of-a-page) (`src/ui/Header.tsx`).
- A button keeps its size while it works. What can't be used now is `dimmed`.
- The main button is blue, at the right or on top. Reject and Discard are red on a soft red, at its left or below it. Solid red is only in a question, for the answer that removes or rejects something.
- An icon means one thing: a check is approved, an x rejected, a paper plane sent, a clock scheduled, a calendar with a minus canceled, an hourglass expired, a bin discarded. What happened has the sign of the button that led there.
- A row that opens a page ends with a chevron, one that opens the browser with `Leaves`.
- In every list, swiping right does what the app suggests and swiping left gets rid of it. Holding opens a menu with everything the swipes do and more, the red one last.
- Vibration has one meaning per kind. See `src/ui/haptics.ts`.
- What leaves the screen moves away. Nothing just disappears, except when the phone asks for less motion.

## Every text size, both ways up

The phone's largest setting makes text 3.6 times as large. Nothing is cut off and no word is broken. The measures are in `src/ui/scale.ts` and `src/ui/bars.ts`, with tests.

- **Text** grows without a limit. A title, a button or a line of a row stops growing before one of its words would break, and at 60 points. Use `Words` for those (`src/ui/Words.tsx`).
- **The title of a page** gets 1.6 times as large at most, or it would push the page out of sight, and the line above it twice, so it stays the smaller one (`titleGrows` and `aboveTitle` in `src/settings/Rows.tsx`).
- **A sentence of the app** that can take more than one line is a `Sentence`. It never leaves a short word alone on the last one.
- **An address** goes on below after its “@” or a dot.
- **An icon** grows with the text beside it, up to 1.6 times. `src/ui/Symbol.tsx` does that by itself.
- **Side by side** becomes one below the other from 1.55 times on, or as soon as the words don't fit.
- **What lies over a page**, a card or the selection bar, gets twice as large at most, or it would hide the page.
- **What can't grow**, such as the title in a bar, is shown large on iPhone while a finger rests on it (`holdToRead`).
- **On its side** a phone is about 400 points high. Titles are small from the start and bars are as low as the phone's own. Buttons at the bottom move to the end of the page while somebody types.
- **A line** is never wider than 672 points. Every page of an account has the same column, in the middle and clear of the notch (`margin`).
- **Turning the phone** keeps the place on the page, an open sheet and everything that was typed. A page with a long text uses `PageScroll`.
