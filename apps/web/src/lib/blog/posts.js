/**
 * Blog post registry.
 *
 * Posts are authored inline as Markdown (rendered server-side — see
 * ./markdown.js). To add a post, append an entry to POSTS. There is exactly
 * one test post for now.
 *
 * Dates are ISO-8601 strings so they serialise cleanly into JSON-LD and the
 * <time> elements.
 */

/**
 * Author records, keyed by id, reused across posts and for E-E-A-T author
 * markup. `role` and `bio` are per-locale maps (resolved by getAuthor), because
 * the byline and the author card render on every translated post: /de, /pt and
 * /ja showed them in English under a translated article.
 */
export const AUTHORS = {
  asgeir: {
    id: 'asgeir',
    name: 'Asgeir Albretsen',
    role: {
      en: 'Founder & Engineer, MCPEmails',
      nb: 'Gründer og utvikler, MCPEmails',
      es: 'Fundador e ingeniero, MCPEmails',
      fr: 'Fondateur et ingénieur, MCPEmails',
      de: 'Gründer und Entwickler, MCPEmails',
      pt: 'Fundador e engenheiro, MCPEmails',
      ja: 'MCPEmails 創業者・エンジニア',
      it: 'Fondatore e ingegnere, MCPEmails',
      ko: 'MCPEmails 창업자 겸 엔지니어',
      zh: 'MCPEmails 创始人兼工程师',
    },
    avatar: '/blog/author-asgeir.svg',
    bio: {
      en: 'Asgeir builds MCPEmails, the bridge that lets AI agents read, search and send real email over the Model Context Protocol. He writes about agents, email infrastructure and developer experience.',
      nb: 'Asgeir bygger MCPEmails, broen som lar AI-agenter lese, søke i og sende ekte e-post over Model Context Protocol. Han skriver om agenter, e-postinfrastruktur og utvikleropplevelse.',
      es: 'Asgeir desarrolla MCPEmails, el puente que permite a los agentes de IA leer, buscar y enviar correo real a través del Model Context Protocol. Escribe sobre agentes, infraestructura de correo y experiencia de desarrollo.',
      fr: "Asgeir développe MCPEmails, la passerelle qui permet aux agents IA de lire, rechercher et envoyer de vrais e-mails via le Model Context Protocol. Il écrit sur les agents, l'infrastructure e-mail et l'expérience développeur.",
      de: 'Asgeir entwickelt MCPEmails, die Brücke, über die KI-Agenten echte E-Mails per Model Context Protocol lesen, durchsuchen und senden. Er schreibt über Agenten, E-Mail-Infrastruktur und Developer Experience.',
      pt: 'Asgeir desenvolve o MCPEmails, a ponte que permite a agentes de IA ler, pesquisar e enviar e-mails de verdade pelo Model Context Protocol. Ele escreve sobre agentes, infraestrutura de e-mail e experiência do desenvolvedor.',
      ja: 'Asgeirは、AIエージェントがModel Context Protocolを通じて実際のメールを読み、検索し、送信できるようにする橋渡し役、MCPEmailsを開発しています。エージェント、メールインフラ、開発者体験について執筆しています。',
      it: "Asgeir sviluppa MCPEmails, il ponte che permette agli agenti AI di leggere, cercare e inviare email vere tramite il Model Context Protocol. Scrive di agenti, infrastruttura email ed esperienza degli sviluppatori.",
      ko: 'Asgeir는 AI 에이전트가 Model Context Protocol을 통해 실제 이메일을 읽고, 검색하고, 보낼 수 있게 해 주는 MCPEmails를 만들고 있습니다. 에이전트, 이메일 인프라, 개발자 경험에 대해 글을 씁니다.',
      zh: 'Asgeir 开发 MCPEmails，一座让 AI 智能体通过 Model Context Protocol 读取、搜索和发送真实邮件的桥梁。他撰写关于智能体、邮件基础设施和开发者体验的文章。',
    },
    url: 'https://mcpemails.com/blog',
    // No `twitter` handle: @mcpemails does not exist on X, so the
    // author-card link is intentionally omitted rather than pointing at a
    // 404 profile. Add it back once a real account exists.
  },
};

// New cluster posts, each authored in its own module under ./posts/.
import pillarEmailAccess from './posts/how-to-give-your-ai-agent-email-access';
import whatIsMcpEmailServer from './posts/what-is-an-mcp-email-server';
import connectUnder2Minutes from './posts/connect-email-to-ai-agent-under-2-minutes';
import connectGmailToClaude from './posts/connect-gmail-to-claude';
import connectClaudeToEmail from './posts/connect-claude-to-email';
import emailSignaturesForClaude from './posts/email-signatures-for-claude';
import inboxZeroWithAi from './posts/inbox-zero-with-ai-claude';
import connectOutlook365 from './posts/connect-outlook-microsoft-365-ai-agent-mcp';
import emailForCursorCline from './posts/email-for-ai-agents-cursor-cline-vscode';
import connectIcloudFastmailImap from './posts/connect-icloud-fastmail-imap-to-claude';
import isItSafe from './posts/is-it-safe-to-give-ai-agent-email-access';
import whyNeverStored from './posts/why-email-never-stored-matters';
import oauthVsApiKeys from './posts/oauth-vs-api-keys-ai-email-access';
import hostedVsSelfHosted from './posts/hosted-vs-self-hosted-gmail-mcp-server';
import bestWaysClaudeInbox from './posts/best-ways-to-let-claude-manage-your-inbox';
import sevenThingsInbox from './posts/7-things-ai-agent-can-do-with-inbox-access';
import triageSummarize from './posts/ai-agent-triage-summarize-inbox';
import autoResponder from './posts/build-email-auto-responder-mcp-agent';
import approveAiAgentEmailSends from './posts/approve-ai-agent-email-sends';
import extractEmailAttachmentsForAi from './posts/extract-email-attachments-for-ai';
import aiAgentEmailWorkflowsAndPrompts from './posts/ai-agent-email-workflows-and-prompts';
import preventDuplicateAiAgentEmailSends from './posts/prevent-duplicate-ai-agent-email-sends';
import gmailLabelsVsImapFoldersAiAgents from './posts/gmail-labels-vs-imap-folders-ai-agents';
import claudeImapConnector from './posts/claude-imap-connector';
import connectChatgptToEmail from './posts/connect-chatgpt-to-email';
import manageMultipleEmailAccounts from './posts/manage-multiple-email-accounts-with-ai';
import automatedEmailTriageRules from './posts/automated-email-triage-rules';
import connectBusinessCustomDomain from './posts/connect-business-email-custom-domain-to-ai-agent';
import multipleMicrosoft365 from './posts/multiple-microsoft-365-accounts-in-claude';
import sharedInbox from './posts/shared-inbox-chatgpt-claude';
import aiEmailForAgencies from './posts/ai-email-for-agencies-and-client-work';
import multipleAccountsClaudeChatgpt from './posts/multiple-email-accounts-in-claude-and-chatgpt';
import canClaudeReadMyEmail from './posts/can-claude-read-my-email';
import claudeCustomConnectorsExplained from './posts/claude-custom-connectors-explained';
import whatIsAnAppPassword from './posts/what-is-an-app-password';
import scheduleEmailWithClaudeAndChatgpt from './posts/schedule-email-with-claude-and-chatgpt';
import connectClaudeOutlookComHotmail from './posts/connect-claude-to-outlook-com-hotmail';
import connectClaudeToAppleMail from './posts/connect-claude-to-apple-mail';
import chatgptIcloudMailPlugin from './posts/chatgpt-icloud-mail-plugin';
import connectYahooMailToChatgptAndClaude from './posts/connect-yahoo-mail-to-chatgpt-and-claude';
import connectChatgptOutlookComHotmail from './posts/connect-chatgpt-to-outlook-com-hotmail';
import dailyEmailBriefing from './posts/daily-email-briefing-with-claude-and-chatgpt';
import multipleAccountsClaudeCowork from './posts/multiple-email-accounts-in-claude-cowork';
import connectAnyEmailToClaudeAndChatgpt from './posts/connect-any-email-to-claude-and-chatgpt';
import canGeminiReadMyEmail from './posts/can-gemini-read-my-email';
import canChatgptReadMyEmail from './posts/can-chatgpt-read-my-email';
import canGrokReadMyEmail from './posts/can-grok-read-my-email';
import canMetaAiReadMyEmail from './posts/can-meta-ai-read-my-email';
import canPerplexityReadMyEmail from './posts/can-perplexity-read-my-email';
import canCopilotReadGmail from './posts/can-copilot-read-gmail';
import addCustomMcpServerToGeminiApp from './posts/add-custom-mcp-server-to-gemini-app';
import connectMultipleEmailAccountsToGrok from './posts/connect-multiple-email-accounts-to-grok';

import connectMultipleEmailAccountsToGemini from './posts/connect-multiple-email-accounts-to-gemini';
import canGeminiSendEmails from './posts/can-gemini-send-emails';
import geminiBusinessEmailCustomDomain from './posts/gemini-business-email-custom-domain';
import geminiCustomAppsMissing from './posts/gemini-custom-apps-missing';
import geminiEmailConnectorsCompared from './posts/gemini-email-connectors-compared';

// Sidecar translations: { [slug]: { [locale]: { title, description, coverAlt, content } } }.
import TRANSLATIONS from './translations';
// Posts with no English version (`onlyLocales`).
import { LOCALE_ONLY_POSTS, postSourceLocale } from './locale-only-posts.mjs';
import { withoutGaps } from '../connect/display-name.mjs';

/** Posts authored as standalone modules (newest cluster). */
const MODULE_POSTS = [
  pillarEmailAccess,
  whatIsMcpEmailServer,
  connectUnder2Minutes,
  connectGmailToClaude,
  connectClaudeToEmail,
  emailSignaturesForClaude,
  inboxZeroWithAi,
  connectOutlook365,
  emailForCursorCline,
  connectIcloudFastmailImap,
  isItSafe,
  whyNeverStored,
  oauthVsApiKeys,
  hostedVsSelfHosted,
  bestWaysClaudeInbox,
  sevenThingsInbox,
  triageSummarize,
  autoResponder,
  approveAiAgentEmailSends,
  extractEmailAttachmentsForAi,
  aiAgentEmailWorkflowsAndPrompts,
  preventDuplicateAiAgentEmailSends,
  gmailLabelsVsImapFoldersAiAgents,
  claudeImapConnector,
  connectChatgptToEmail,
  manageMultipleEmailAccounts,
  automatedEmailTriageRules,
  connectBusinessCustomDomain,
  multipleMicrosoft365,
  sharedInbox,
  aiEmailForAgencies,
  multipleAccountsClaudeChatgpt,
  canClaudeReadMyEmail,
  claudeCustomConnectorsExplained,
  whatIsAnAppPassword,
  scheduleEmailWithClaudeAndChatgpt,
  connectClaudeOutlookComHotmail,
  connectClaudeToAppleMail,
  chatgptIcloudMailPlugin,
  connectYahooMailToChatgptAndClaude,
  connectChatgptOutlookComHotmail,
  dailyEmailBriefing,
  multipleAccountsClaudeCowork,
  connectAnyEmailToClaudeAndChatgpt,
  canGeminiReadMyEmail,
  canChatgptReadMyEmail,
  canGrokReadMyEmail,
  canMetaAiReadMyEmail,
  canPerplexityReadMyEmail,
  canCopilotReadGmail,
  addCustomMcpServerToGeminiApp,
  connectMultipleEmailAccountsToGrok,
  connectMultipleEmailAccountsToGemini,
  canGeminiSendEmails,
  geminiBusinessEmailCustomDomain,
  geminiCustomAppsMissing,
  geminiEmailConnectorsCompared,
];

/** @type {Array<import('./types').Post>} */
export const POSTS = [
  {
    slug: 'give-your-ai-agent-an-inbox',
    title: 'Give Your AI Agent an Inbox: Email over MCP',
    description:
      'Why connecting email to your AI agent is harder than it looks, and how the Model Context Protocol makes Gmail, Outlook and IMAP one secure endpoint.',
    cover: '/blog/cover-agent-inbox.svg',
    coverAlt: 'Give your AI agent an inbox — MCPEmails',
    authorId: 'asgeir',
    publishedAt: '2026-06-01T09:00:00.000Z',
    updatedAt: '2026-06-01T09:00:00.000Z',
    tags: ['MCP', 'AI agents', 'Email', 'Tutorial'],
    featured: true,
    content: `Most "AI email" demos stop at a screenshot. The agent drafts a reply, everyone claps, and nobody asks the awkward question: **how does the model actually reach a real inbox** — securely, across providers, without you pasting an app password into a prompt?

This post walks through why that last mile is deceptively hard, and how the [Model Context Protocol](https://modelcontextprotocol.io) (MCP) turns Gmail, Outlook, Fastmail, and generic IMAP into a single endpoint your agent can call like any other tool.

## The problem with "just give it my email"

Email looks like a solved problem. It is not — at least not for an autonomous agent. Three things get in the way:

1. **Auth is provider-specific.** Gmail wants an app password and 2-Step Verification. Outlook wants Microsoft identity. Fastmail wants its own sign-in or an app password. Each has its own token lifecycle and failure modes.
2. **Credentials are radioactive.** You do not want a mailbox password sitting in a chat transcript, a log line, or a vector store. Ever.
3. **The "shape" of email is messy.** MIME, threading, HTML vs. plain text, attachments, folders that are really labels. An agent needs a clean, predictable interface — not raw RFC 5322.

The naive fix — handing the model an IMAP library and your password — fails all three at once.

## What MCP actually changes

MCP is a standard way to expose **tools** and **resources** to a language model. Instead of teaching every agent how to speak IMAP, you run one server that presents email as a small, well-typed set of tools:

\`\`\`json
{
  "tools": [
    "inbox_list",
    "email_read",
    "email_compose",
    "email_organize"
  ]
}
\`\`\`

The agent never sees a password. It sees verbs. That single shift is what makes email safe to automate.

> The best agent integrations are boring on purpose: a stable verb, a predictable response, and no secrets in the prompt.

### Discovery before action

A well-behaved email tool is **stateless from the agent's point of view**. The agent shouldn't hardcode a mailbox UUID. Instead it calls \`inbox_list\` first, discovers what's available, and then acts:

- \`inbox_list\` → returns connected accounts and their capabilities
- \`email_read\` (action \`list\`) → paginated, newest-first, per inbox
- \`email_read\` (action \`read\`) → the parsed body, sender, and metadata for one message
- \`email_compose\` (action \`send\`) → compose and dispatch, with the provider chosen for you

This discovery-first pattern is the difference between a demo and something you'd trust on a Tuesday afternoon.

## A concrete walk-through

Say you want Claude to triage your morning inbox. With email exposed over MCP, the conversation looks like this:

1. The agent calls \`inbox_list\` and finds your work Gmail.
2. It calls \`email_read\` with action \`list\` for the last 24 hours.
3. For anything that looks urgent, it calls \`email_read\` with action \`read\` to get the full body.
4. It drafts replies and calls \`email_compose\` with action \`reply\` — or just summarises and waits for your go-ahead.

No passwords crossed the wire. No provider-specific code lived in your prompt. The agent reasoned over verbs and got real work done.

## Security is the feature

The reason this works is that the boring parts are handled where they belong — on the server, not in the model:

- **OAuth tokens are encrypted at rest** and never returned to the client.
- **Scopes are minimal**: read and send, nothing more.
- **The agent authenticates to the server**, the server authenticates to the provider. Two hops, one secret store.

If you remember one thing from this post, make it this: *the model should hold capabilities, never credentials.*

## Where to go from here

Connecting an inbox should take minutes, not an afternoon of OAuth debugging. If you want to try the discovery-first flow above, the [quick-start guide](/docs#quickstart) gets you from zero to a live endpoint, and the [provider matrix](/docs/providers) shows exactly which features light up for Gmail, Outlook, Fastmail, and friends.

Give your agent verbs, not passwords — and let it get to work.`,
  },
  ...MODULE_POSTS,
  ...LOCALE_ONLY_POSTS,
];

/**
 * Display order for the blog index — most relevant and useful to MCPEmails
 * first. High-intent, on-product, conversion-driving content (core setup →
 * the pillar → the top buyer objection → the bottom-funnel comparison) leads;
 * top-of-funnel definitions and use-case inspiration trail. Edit this list to
 * reorder; any post not listed falls to the end (newest publishedAt first).
 */
const RELEVANCE_ORDER = [
  // The three posts search actually sends people to lead (GSC, 28 days to
  // 2026-10-17: 79, 42 and 20 clicks, together 58% of blog clicks), and the
  // first one turns signups into payers better than any provider page (5 of
  // 42 in 90 days). Before 2026-10-20 they sat 10th to 12th, behind posts with
  // no clicks. blog-order.test.mjs pins the first three.
  'connect-claude-to-email',
  'claude-imap-connector',
  // `openai-mcp` is the best-converting MCP client we have (16% of those
  // workspaces pay, against 8% for claude-code).
  'connect-chatgpt-to-email',
  'multiple-email-accounts-in-claude-and-chatgpt',
  'shared-inbox-chatgpt-claude',
  // Added 2026-11-11: the roundup for "connect my Yahoo / IMAP / custom domain
  // / several mailboxes to Claude or ChatGPT", the questions answer engines
  // were answering with other vendors' names.
  'connect-any-email-to-claude-and-chatgpt',
  'multiple-email-accounts-in-claude-cowork',
  'can-claude-read-my-email',
  // Added 2026-12-07: the Gemini twin of the post above, English only.
  'can-gemini-read-my-email',
  // Added 2026-12-07: the same question for ChatGPT and Grok.
  'can-chatgpt-read-my-email',
  'can-grok-read-my-email',
  // Added 2026-12-26: the same question for Meta AI and Muse, Perplexity and
  // Copilot, the Gemini app how-to, and several mailboxes in Grok.
  'can-meta-ai-read-my-email',
  'can-perplexity-read-my-email',
  'can-copilot-read-gmail',
  'add-custom-mcp-server-to-gemini-app',
  'connect-multiple-email-accounts-to-grok',
  'connect-email-to-ai-agent-under-2-minutes',
  'connect-claude-to-apple-mail',
  'claude-custom-connectors-explained',
  // Multi-mailbox is the buyer profile: every paying workspace to date runs two
  // or more inboxes, and inbox COUNT is the value metric the plans are priced
  // on, so this is the highest-intent page on the blog.
  'manage-multiple-email-accounts-with-ai',
  // Business-domain signups convert at 7.2% against 2.4% for consumer domains,
  // and a custom-domain mailbox is the thing that identifies them, so this sits
  // directly behind the multi-mailbox page.
  'connect-business-email-custom-domain-to-ai-agent',
  'what-is-an-app-password',
  // Agencies are the multi-mailbox buyer at its most extreme: a workspace per
  // client, and the only segment that needs Team.
  'ai-email-for-agencies-and-client-work',
  // Led the index until 2026-10-20 with no search clicks and no signups.
  'approve-ai-agent-email-sends',
  'ai-agent-email-workflows-and-prompts',
  'extract-email-attachments-for-ai',
  'prevent-duplicate-ai-agent-email-sends',
  'gmail-labels-vs-imap-folders-ai-agents',
  // Retention content for the heaviest free users: the two largest free
  // workspaces run 70 and 57 standing triage rules between them.
  'automated-email-triage-rules',
  'schedule-email-with-claude-and-chatgpt',
  'daily-email-briefing-with-claude-and-chatgpt',
  'connect-gmail-to-claude',
  'connect-claude-to-outlook-com-hotmail',
  // Added 2026-10-29: provider-in-ChatGPT queries the built-in plugins miss
  // (iCloud beyond the new plugin, Yahoo, personal Outlook.com).
  'connect-chatgpt-to-outlook-com-hotmail',
  'connect-yahoo-mail-to-chatgpt-and-claude',
  'chatgpt-icloud-mail-plugin',
  'email-signatures-for-claude',
  'inbox-zero-with-ai-claude',
  'how-to-give-your-ai-agent-email-access',
  'is-it-safe-to-give-ai-agent-email-access',
  'hosted-vs-self-hosted-gmail-mcp-server',
  'give-your-ai-agent-an-inbox',
  'connect-icloud-fastmail-imap-to-claude',
  'connect-outlook-microsoft-365-ai-agent-mcp',
  'why-email-never-stored-matters',
  'oauth-vs-api-keys-ai-email-access',
  'email-for-ai-agents-cursor-cline-vscode',
  'best-ways-to-let-claude-manage-your-inbox',
  'what-is-an-mcp-email-server',
  'ai-agent-triage-summarize-inbox',
  '7-things-ai-agent-can-do-with-inbox-access',
  'build-email-auto-responder-mcp-agent',
];

/** All posts, sorted by relevance to MCPEmails (see RELEVANCE_ORDER). */
export function getAllPosts() {
  const rank = (slug) => {
    const i = RELEVANCE_ORDER.indexOf(slug);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...POSTS].sort((a, b) => {
    const ra = rank(a.slug);
    const rb = rank(b.slug);
    if (ra !== rb) return ra - rb;
    // Tie-break (unranked posts): newest first.
    return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  });
}

/**
 * The posts to list in `locale`, in index order: the ones written for that
 * language only come first, then every post with an English version (shown in
 * English where it has no translation). A post written for another language
 * only is left out.
 */
export function getPostsFor(locale) {
  const all = getAllPosts();
  const own = all.filter((p) => p.onlyLocales?.includes(locale));
  return [...own, ...all.filter((p) => !p.onlyLocales)];
}

/**
 * The posts "Related guides" may link in `locale`. Chinese pages link Chinese
 * posts only: an English title about an app that is not offered in mainland
 * China is a dead end there. Elsewhere an English post is a fair fallback.
 */
export function getRelatedCandidates(locale) {
  const posts = getPostsFor(locale);
  return locale === 'zh' ? posts.filter((p) => getPostLocales(p).includes(locale)) : posts;
}

/** A single post by slug, or undefined. */
export function getPost(slug) {
  return POSTS.find((p) => p.slug === slug);
}

/**
 * A post's author with `role` and `bio` resolved to strings for `locale`
 * (English when the locale has none). Without a locale the English record.
 */
export function getAuthor(post, locale = 'en') {
  const author = AUTHORS[post.authorId];
  if (!author) return author;
  return {
    ...author,
    role: resolveLocalized(author.role, locale),
    bio: resolveLocalized(author.bio, locale),
  };
}

// ---------------------------------------------------------------------------
// Localization
//
// Translations come from two interchangeable sources, merged transparently:
//
//   1. Sidecar files — src/lib/blog/translations/<slug>/<locale>.js, each
//      exporting { title, description, coverAlt, content }. This is the primary
//      mechanism: one file per (post, locale), so translations are added one at
//      a time without touching the English source or any other translation.
//   2. Inline per-field maps — a post field written as { en: '…', es: '…' }
//      instead of a plain string. Useful for a quick one-off.
//
// English (the default locale) is always available. A post counts as
// "translated" into a locale when that locale appears in either source. The
// page layer canonicalises untranslated locales to the English URL and omits
// them from hreflang (see app/[locale]/blog/[slug]/page.js), so search engines
// never index a fake-localized duplicate. Tags stay canonical (English) keys.
//
// The exception is locale-only-posts.mjs: posts written for one language, with
// no English version. They exist in their `onlyLocales` and nowhere else, and
// every other locale is sent to the first of those.
// ---------------------------------------------------------------------------

const LOCALIZABLE_FIELDS = ['title', 'description', 'coverAlt', 'cover', 'content'];

/** Resolve a possibly-localized field (string or { locale: value } map) for `locale`. */
export function resolveLocalized(field, locale) {
  if (field == null || typeof field === 'string') return field;
  return field[locale] ?? field.en ?? Object.values(field)[0];
}

/**
 * Locales a post exists in: English plus every translation (sidecars + inline
 * maps), or exactly `onlyLocales`. The language it is written in comes first.
 */
export function getPostLocales(post) {
  if (post.onlyLocales) return [...post.onlyLocales];
  const locales = new Set(['en']);
  for (const f of LOCALIZABLE_FIELDS) {
    const v = post[f];
    if (v && typeof v === 'object') for (const l of Object.keys(v)) locales.add(l);
  }
  const sidecar = TRANSLATIONS[post.slug];
  if (sidecar) for (const l of Object.keys(sidecar)) locales.add(l);
  return [...locales];
}

/** Resolve one field for `locale`: sidecar override wins, else inline map / string. */
function pickField(post, sidecar, field, locale) {
  if ((locale !== 'en' || post.onlyLocales) && sidecar && sidecar[field] != null) return sidecar[field];
  return resolveLocalized(post[field], locale);
}

/**
 * A post with every localizable field resolved to a string for `locale`, plus
 * `locales` (everything it's translated into) and `translated` (whether the
 * requested locale is a real translation rather than an English fallback).
 */
export function getLocalizedPost(slug, locale) {
  const post = getPost(slug);
  if (!post) return undefined;
  const translations = TRANSLATIONS[post.slug] || {};
  // A post with no English version falls back to the language it is written in.
  const written = translations[locale] ?? (post.onlyLocales ? translations[postSourceLocale(post)] : undefined);
  const sidecar = withoutGaps(written, locale);
  const locales = getPostLocales(post);
  return {
    ...post,
    title: pickField(post, sidecar, 'title', locale),
    description: pickField(post, sidecar, 'description', locale),
    coverAlt: pickField(post, sidecar, 'coverAlt', locale),
    cover: pickField(post, sidecar, 'cover', locale),
    content: pickField(post, sidecar, 'content', locale),
    locales,
    translated: locales.includes(locale),
  };
}
