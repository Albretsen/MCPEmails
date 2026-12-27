'use client';

import { choiceFor, choicesFor, modeFor, resolveMode } from '../../src/lib/approvals/sending-rule.mjs';
import DeleteAccountSection from './DeleteAccountSection';
import Syntax from '../Syntax';
import AirSettings, { DarkModeSwitch } from './AirSettings';
import { useAirDashboard } from '@/components/DashboardDesign';
import RecentActivity from './RecentActivity';
import { CallsTimeline, UsageInsights } from './UsageInsights';

import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { trackProductEvent, scopeProfile } from '@/lib/analytics.mjs';
import { Icon, Badge, Btn, Avatar, ProviderLogo } from '../Primitives';
import { preferredAppLocale, useAppLocale } from '../i18n/AppLocaleProvider';
import { routing } from '@/i18n/routing';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { Link } from '@/i18n/navigation';
import { CLIENT_LOGOS } from './clientLogos';
import { useToast } from './Toast';
import { SignInMethodsSection, SetPasswordSection } from './SignInMethods';
import { loadSignatureEditor, peekSignatureEditor, warmSignatureEditor } from './signature-editor-loader.mjs';
import { normalizeSenderName } from '@/lib/inboxes/sender-name';
import { inboxHealth, lastErrorForDisplay } from '@/lib/inboxes/health';
import { canChangeApiKey, keyScopeCap } from '@/lib/api-keys/key-authority';
import { VIEWER_SCOPES } from '@/lib/api-keys/scopes';
import { canOperateWorkspace } from '@/lib/workspace/roles';
import { startVisiblePoll } from '@/lib/polling/visible-poll';
import { recordActivationEvent } from '@/lib/analytics/record-activation-event';
import { customChatGPTSetup } from '@/lib/clients/custom-setup.mjs';
import { getInstallAction } from '@/lib/clients/install-links.mjs';
import { CHIP_CLIENTS, CHIP_LOCAL_LABELS, chipClientOrder, clientSub, guidePath } from '@/lib/onboarding/clients.mjs';
import { isPhone, offersApiKey } from '@/lib/onboarding/connect-steps.mjs';
import { setupAction } from '@/lib/onboarding/setup-action.mjs';
import {
  FIRST_CALL_POLL_MAX_MS,
  FIRST_CALL_POLL_MS,
  FIRST_CALL_PROMPT_KEYS,
  clientToggleKey,
  guideStep2Mode,
} from '@/lib/onboarding/first-call-prompts.mjs';
import {
  hiddenFromShown,
  inboxDraftEditorControl,
  workspaceDraftEditorControl,
} from '@/lib/drafts/editor-preference';
import { ApprovalsPanel } from './ApprovalsPanel';
import PlanChangeBlock from './PlanChangeBlock';
import { AnnualSwitchCard } from './AnnualSwitch';
import { AutomationsPanel } from './AutomationsPanel';
import { OverviewPrompt } from './OverviewPrompt';
import { InvitePanel, OverviewReferral, BillingReferralCredit, BillingReferralCode, referralTileEligible } from './InvitePanel';
import { InvoiceEmailSection } from './InvoiceEmailSection';
import {
  MemberMailboxApproval,
  CompanyMailboxesCard,
  MailboxAccessDialog,
  MemberReachDialog,
  MyAccessCard,
  OwnershipCard,
  ReachCell,
  RolesGuide,
} from './MemberAccess';
import { companyMailboxes, managesMailbox } from './member-access.mjs';
import { WebhooksPanel } from './WebhooksPanel';
import { InboxMemory } from './InboxMemory';
import { FirstWeekChecklist } from './FirstWeekChecklist';
import { ReviewCard } from './ReviewCard';
import { showReviewCard } from '@/lib/notices/review-card.mjs';
import { HeardAboutCard } from './HeardAboutCard';
import { SsoSettingsSection } from './SsoSettingsSection';
import { RecipientRuleSection } from './RecipientRuleSection';
import { CompanyMailSection } from './CompanyMailSection';
import { AuditExportLink, AuditTeamChanges, personLabel } from './AuditTeamChanges';
import { FolderOverridesEditor } from './FolderOverridesEditor';
import { useShortCopy } from './ShortCopy';
import { InboxSettingsPanel, inboxSettingsLayout, hasSendingSettings } from './InboxSettings';
import { MorningBriefSection } from './MorningBriefSection';
import { CloudStorageSection } from './CloudStorageSection';
import { ResetOnboardingCard } from './OnboardingEntry';
import { InboxInstructionsEditor } from './InboxInstructionsEditor';
import { ConnectionTypeEditor, connectionTypeAvailable } from './ConnectionTypeEditor';
import { supportContactHref } from './ConnectModal';
import { usePricingView } from '@/lib/analytics/use-pricing-view.mjs';
import { PLANS as CATALOGUE } from '@/lib/stripe/plans';
import { trimLeadingQuietDays } from '@/lib/analytics/retention';
import { formatAmountCents, formatPriceCents } from '@/lib/stripe/annual-offer';
import { pricingCompareHref } from '@/lib/billing/upgrade-intent.mjs';
import { inboxCapOffer } from '@/lib/billing/inbox-cap-offer.mjs';
import { founderCapCopy } from '@/lib/billing/founder-cap-copy.mjs';
import FounderPriceNote from './FounderPriceNote';
import { usePriceText } from './price-currency';
import { multiInboxPromptVariant } from '@/lib/onboarding/multi-inbox-prompt.mjs';
import { graceEndNote, showPlanSummary, usageMeterLevel as flowBMeterLevel } from '@/lib/onboarding/flow-b.mjs';
import { PlanSummaryCard } from '../convert/PlanSummaryCard';
import { GraceEndNote, UsageMeterNote } from '../convert/FlowBNotes';
import {
  usageCapCheckoutHref,
  usageCapCompareHref,
  usageCapOffer,
} from '@/lib/billing/usage-cap-offer.mjs';
import {
  allowanceProgress,
  allowanceTileState,
  allowanceTone,
  showUsageCapBanner,
} from '@/lib/usage/allowance-view.mjs';
import { PassBillingPanel, PassOfferLine } from './PersonalPass';
import { CheckoutReassurance } from '../CheckoutReassurance';
import UpgradeIntervalChoice, {
  IntervalToggle,
  SeasonalOfferNote,
  PlanCheckoutLink,
  ProPriceAppNotice,
  SharedIntervalChoice,
  annualOfferForPlan,
  upgradeCtaLabel,
} from './UpgradeIntervalChoice';
import { liveSeasonalOffer, seasonalOfferValues } from '@/lib/billing/seasonal-offer-view.mjs';
import { DashboardFetchError, DataPlaceholder, SkeletonTableRows, StableBlock, useDashboardData, useDashboardLoadedAt, useDashboardMutate } from './data/dashboardData';
import { isKey } from '@/lib/keyboard.mjs';

/* Pages.jsx: Overview, Inboxes, Keys, Usage, Settings, Security. */

// Display names for the inbox Provider column, keyed by the provider/brand
// value (generic IMAP is 'imap'; branded IMAP surfaces its service). Avoids the
// naive CSS capitalize that would render "Imap" / "ICloud".
export const PROVIDER_LABELS = {
  gmail: 'Gmail',
  outlook: 'Outlook',
  fastmail: 'Fastmail',
  imap: 'IMAP',
  icloud: 'iCloud',
  yahoo: 'Yahoo',
  zoho: 'Zoho',
  yandex: 'Yandex',
};

/**
 * Customer-facing plan names, keyed by the internal id stored in
 * `workspaces.plan`. The ids are historical (`solo` predates "Pro", `pro`
 * predates "Team") and a customer must never see one, so every dashboard
 * surface that prints a plan goes through `planDisplayName`.
 *
 * Mirrors `PLANS[...].name` in src/lib/stripe/plans.ts. It is duplicated rather
 * than imported because plans.ts reads Stripe price IDs off `process.env` at
 * module scope, which has no business in a client bundle.
 */
export const PLAN_DISPLAY_NAMES = {
  free: 'Free',
  personal: 'Personal',
  solo: 'Pro',
  pro: 'Business',
};

/** Customer-facing name for a plan id, never the raw id. */
export function planDisplayName(planId) {
  if (!planId) return PLAN_DISPLAY_NAMES.free;
  return (
    PLAN_DISPLAY_NAMES[planId] ??
    planId.charAt(0).toUpperCase() + planId.slice(1)
  );
}

/**
 * The plan ladder, cheapest first.
 *
 * Taken from the key order of PLAN_DISPLAY_NAMES, which mirrors
 * `Object.values(PLANS)` in src/lib/stripe/plans.ts (free, personal, solo,
 * pro). Deriving it here rather than writing a second literal list means a new
 * tier only has to be added in one place in this file, and it can never end up
 * ranked in an order the catalogue disagrees with. Keep both in catalogue
 * order.
 */
export const PLAN_LADDER = Object.keys(PLAN_DISPLAY_NAMES);

/**
 * Position of a plan on the ladder. Returns -1 for anything not in the
 * catalogue (the legacy 'enterprise' rows), which callers must treat as "no
 * self-service upgrade exists", never as the bottom of the ladder.
 */
export function planRank(planId) {
  return PLAN_LADDER.indexOf(planId ?? 'free');
}

// Mirrors the server-side Compatibility Profile contract. The dashboard does
// not run mailbox probes: these are safe connector semantics, not customer
// email data. Branded app-password providers all use the IMAP baseline.
export function compatibilityForInbox(provider) {
  // Every provider is supported; the notes say how it behaves. Neutral tone on
  // purpose: these are facts about the provider, not a warning. Copy lives in
  // inboxes.settings.compat.<key>.1..3 and inboxes.settings.compatSupported.
  const key = provider === 'gmail' ? 'gmail' : provider === 'outlook' ? 'outlook' : 'imap';
  const profile = key === 'gmail' ? 'gmail-v1' : key === 'outlook' ? 'outlook-v1' : 'imap-baseline-v1';
  return { key, tone: 'neutral', profile, noteKeys: ['1', '2', '3'] };
}

export function ApprovalsPage({ taskView, userRole, ruleFilter, onClearRuleFilter }) {
  return <ApprovalsPanel taskView={taskView} userRole={userRole} ruleFilter={ruleFilter} onClearRuleFilter={onClearRuleFilter} />;
}

export function AutomationsPage({ userRole, inboxes, keys, pendingApprovals, onOpenApprovalsForRule }) {
  return <AutomationsPanel userRole={userRole} inboxes={inboxes} keys={keys} pendingApprovals={pendingApprovals} onOpenApprovalsForRule={onOpenApprovalsForRule} />;
}

/** The referral program's Invite page (InvitePanel.jsx). */
export function InvitePage() {
  return <InvitePanel />;
}

// Rich-text tag handlers shared across pages (inline code + bold).
const RICH = {
  code: (chunks) => <code className="t-code-inline">{chunks}</code>,
  b: (chunks) => <strong>{chunks}</strong>,
};

function PageHeader({ title, sub, action }) {
  return (
    <div className="page-header">
      <div className="grow">
        <div className="page-title">{title}</div>
        {sub ? <div className="page-sub">{sub}</div> : null}
      </div>
      {action || null}
    </div>
  );
}

/* ── GettingStartedGuide ──────────────────────────────────────────────────── */

/**
 * Copyable value block. Shows `value` in a dark mono panel with a copy button
 * that flips to a check for 2s on success. Used to make the MCP endpoint URL
 * (and config snippets) trivial to copy. `multiline` allows code blocks to wrap
 * and preserve whitespace.
 */
function CopyField({ value, label, language, multiline = false, onCopy }) {
  const t = useTranslations('dashboard');
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(value).then(() => {
      onCopy?.();
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };
  return (
    <div>
      {label ? (
        <div style={{
          fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600,
          color: 'var(--fg-3)', marginBottom: 6, letterSpacing: '0.01em',
        }}>
          {label}
        </div>
      ) : null}
      <div style={{
        position: 'relative',
        background: '#14233b', borderRadius: 10,
        padding: multiline ? '14px 50px 14px 16px' : '0 50px 0 16px',
        display: 'flex', alignItems: 'center',
        minHeight: multiline ? undefined : 46,
      }}>
        <code className="copy-code" style={{
          fontFamily: 'var(--font-mono)', fontSize: 13,
          color: '#E6EAFB', lineHeight: 1.6,
          wordBreak: multiline ? 'normal' : 'break-all',
          overflowWrap: 'anywhere',
          whiteSpace: multiline ? 'pre-wrap' : 'nowrap',
          overflow: multiline ? 'visible' : 'hidden',
          textOverflow: multiline ? 'clip' : 'ellipsis',
          display: 'block', flex: 1,
        }}>
          <Syntax code={value} language={language} />
        </code>
        <button
          onClick={copy}
          title={copied ? t('copy.copied') : t('copy.copy')}
          aria-label={copied ? t('copy.copied') : t('copy.copyAria')}
          style={{
            position: 'absolute', right: 10, top: multiline ? 12 : '50%',
            transform: multiline ? 'none' : 'translateY(-50%)',
            background: 'transparent', border: 'none', cursor: 'pointer',
            color: copied ? 'var(--mint-500)' : 'rgba(230,234,251,0.55)',
            padding: 6, display: 'flex', alignItems: 'center',
          }}
        >
          <Icon name={copied ? 'check' : 'copy'} size={15} color={copied ? 'var(--mint-500)' : 'rgba(230,234,251,0.55)'} />
        </button>
      </div>
    </div>
  );
}

/**
 * Official brand logo for an MCP client. Renders the client's logo glyph in
 * white on a rounded square tile in the client's brand colour. `logo` is a key
 * into CLIENT_LOGOS (official path data from Simple Icons / Codicons / Lobe).
 */
export function ClientLogo({ color, logo, letter = null, size = 34 }) {
  const g = CLIENT_LOGOS[logo];
  const glyph = Math.round(size * 0.56);
  return (
    <div style={{
      width: size, height: size, borderRadius: 9,
      background: color,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      flexShrink: 0,
    }}>
      {g ? (
        <svg width={glyph} height={glyph} viewBox={g.viewBox} fill="#fff" aria-hidden="true">
          <path d={g.d} fillRule={g.fillRule} />
        </svg>
      ) : letter ? (
        <span aria-hidden="true" style={{ color: '#fff', fontFamily: 'var(--font-sans)', fontSize: glyph, fontWeight: 600, lineHeight: 1 }}>{letter}</span>
      ) : null}
    </div>
  );
}

/**
 * Supported MCP clients, one per chip id (lib/onboarding/clients.mjs, which
 * also decides the order each reader sees them in).
 *
 * Only clients verified to support connecting to a REMOTE MCP server BY URL
 * are listed, each with steps read from the client's current official docs.
 *
 * `oauth: true`  → the client does the OAuth browser flow; no API key needed.
 * `oauth: false` → authenticate with a bearer API key (shows the key CTA).
 * `stepKeys` → imperative setup steps (the live MCP URL is shown above them).
 *            Left out when the install action (setup-action.mjs) says it all.
 * `config` → copyable config snippet built from the live MCP URL (when the
 *            client is configured via a file rather than a UI form).
 * `note`   → optional caveat shown beneath the steps.
 * `guide`  → official documentation URL for connecting a remote MCP server.
 */
const CLIENT_SETUPS = [
  {
    k: 'claude',
    name: 'Claude',
    sub: 'claude.ai · Desktop',
    color: '#D97757',
    logo: 'claude',
    oauth: true,
    guide: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp',
    stepKeys: ['clients.claude.step1', 'clients.claude.step2', 'clients.claude.step3', 'clients.claude.step4'],
  },
  {
    k: 'chatgpt',
    name: 'ChatGPT',
    sub: 'Plugins',
    color: '#000000',
    logo: 'chatgpt',
    oauth: true,
    guide: 'https://help.openai.com/en/articles/20001256',
    stepKeys: ['clients.chatgpt.step1', 'clients.chatgpt.step2', 'clients.chatgpt.step3', 'clients.chatgpt.step4', 'clients.chatgpt.step5'],
    noteKey: 'clients.chatgpt.note',
  },
  {
    k: 'cursor',
    name: 'Cursor',
    sub: 'mcp.json',
    color: '#000000',
    logo: 'cursor',
    oauth: true,
    guide: 'https://cursor.com/docs/mcp',
    stepKeys: ['clients.cursor.step1', 'clients.cursor.step2', 'clients.cursor.step3'],
    config: (url) => getInstallAction('cursor', { mcpUrl: url }).config,
  },
  {
    k: 'vscode',
    name: 'VS Code',
    sub: 'Copilot agent',
    color: '#0078D4',
    logo: 'vscode',
    oauth: true,
    guide: 'https://code.visualstudio.com/docs/copilot/customization/mcp-servers',
    stepKeys: ['clients.vscode.step1', 'clients.vscode.step2', 'clients.vscode.step3'],
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "type": "http",
      "url": "${url}"
    }
  }
}`,
  },
  {
    k: 'muse',
    name: 'Muse',
    sub: 'Meta',
    color: '#1F2937',
    logo: 'muse',
    oauth: true,
    guide: 'https://www.meta.com/help/superintelligence/1687253048996149/',
    stepKeys: ['clients.muse.step1', 'clients.muse.step2', 'clients.muse.step3'],
  },
  {
    k: 'cline',
    name: 'Cline',
    sub: 'Remote Servers',
    color: '#18181B',
    logo: 'cline',
    oauth: false,
    needsKey: true,
    guide: 'https://docs.cline.bot/mcp/configuring-mcp-servers',
    stepKeys: ['clients.cline.step1', 'clients.cline.step2', 'clients.cline.step3', 'clients.cline.step4'],
  },
  {
    k: 'windsurf',
    name: 'Devin Desktop (Windsurf)',
    sub: 'Cascade',
    color: '#0B100F',
    logo: 'windsurf',
    oauth: true,
    guide: 'https://docs.devin.ai/desktop/cascade/mcp',
    stepKeys: ['clients.windsurf.step1', 'clients.windsurf.step2', 'clients.windsurf.step3'],
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "serverUrl": "${url}"
    }
  }
}`,
  },
  {
    k: 'gemini_cli',
    name: 'Gemini CLI',
    sub: 'settings.json',
    color: '#8E75B2',
    logo: 'gemini',
    oauth: true,
    guide: 'https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md',
    stepKeys: ['clients.gemini.step1', 'clients.gemini.step2', 'clients.gemini.step3'],
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "httpUrl": "${url}"
    }
  }
}`,
  },
  {
    k: 'zed',
    name: 'Zed',
    sub: 'Agent Panel',
    color: '#084CCF',
    logo: 'zed',
    oauth: true,
    guide: 'https://zed.dev/docs/ai/mcp',
    stepKeys: ['clients.zed.step1', 'clients.zed.step2', 'clients.zed.step3'],
    config: (url) => `{
  "context_servers": {
    "mcpemails": {
      "url": "${url}"
    }
  }
}`,
  },
  {
    k: 'jetbrains',
    name: 'JetBrains',
    sub: 'AI Assistant',
    color: '#000000',
    logo: 'jetbrains',
    oauth: false,
    needsKey: true,
    guide: 'https://www.jetbrains.com/help/ai-assistant/configure-an-mcp-server.html',
    stepKeys: ['clients.jetbrains.step1', 'clients.jetbrains.step2', 'clients.jetbrains.step3'],
  },
  {
    k: 'raycast',
    name: 'Raycast',
    sub: 'AI',
    color: '#FF6363',
    logo: 'raycast',
    oauth: true,
    guide: 'https://manual.raycast.com/ai/model-context-protocol',
    stepKeys: ['clients.raycast.step1', 'clients.raycast.step2', 'clients.raycast.step3'],
  },
  {
    k: 'warp',
    name: 'Warp',
    sub: 'Agents',
    color: '#01A4FF',
    logo: 'warp',
    oauth: true,
    guide: 'https://docs.warp.dev/agent-platform/capabilities/mcp/',
    stepKeys: ['clients.warp.step1', 'clients.warp.step2', 'clients.warp.step3'],
  },
  {
    k: 'api',
    name: 'API / curl',
    sub: 'Bearer token',
    color: '#073551',
    logo: 'curl',
    oauth: false,
    needsKey: true,
    guide: null,
    stepKeys: ['clients.api.step1', 'clients.api.step2'],
    config: (url) => `curl -X POST ${url} \\
  -H "Authorization: Bearer mcpe_YOUR_KEY_HERE" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  },
  { k: 'gemini', name: 'Gemini', sub: 'Gemini app', color: '#8E75B2', logo: 'gemini', oauth: true, guide: 'https://support.google.com/gemini/answer/17209137' },
  { k: 'grok', name: 'Grok', sub: 'grok.com', color: '#000000', logo: 'grok', oauth: true, guide: 'https://docs.grok.com/grok/connectors' },
  { k: 'perplexity', name: 'Perplexity', sub: 'Connectors', color: '#1FB8CD', logo: 'perplexity', oauth: true, guide: 'https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors' },
  { k: 'claude_code', name: 'Claude Code', sub: 'Terminal', color: '#D97757', logo: 'claude', oauth: true, guide: 'https://code.claude.com/docs/en/mcp' },
  { k: 'codex', name: 'Codex', sub: 'CLI · IDE', color: '#000000', logo: 'openai', oauth: true, guide: 'https://learn.chatgpt.com/docs/extend/mcp?surface=cli' },
  { k: 'cowork', name: 'Claude Cowork', sub: 'Desktop · Web', color: '#D97757', logo: 'claude', oauth: true, guide: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp' },
  { k: 'kimi', name: 'Kimi', sub: 'Web · Kimi Work', color: '#000000', logo: 'kimi', oauth: true, guide: 'https://www.kimi.com/en/help/plugins-and-skills/create' },
  { k: 'workbuddy', name: 'WorkBuddy', sub: 'Tencent', color: '#01C886', logo: 'workbuddy', oauth: true, guide: 'https://www.workbuddy.ai/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector' },
  { k: 'doubao', name: 'Doubao', sub: 'Desktop', color: '#1F2937', logo: null, oauth: true, guide: 'https://www.doubao.com/work/docs/zh-cn/articles/705018132598-plugins' },
  { k: 'deepseek', name: 'DeepSeek', sub: 'DeepSeek Harness', color: '#4D6BFE', logo: 'deepseek', oauth: true, guide: 'https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/client-ui-connectors/README.md' },
  { k: 'qwenwork', name: 'QwenWork', sub: 'Desktop', color: '#615CED', logo: 'qwen', oauth: true, guide: 'https://docs.qwenwork.ai/desktop/connectors' },
  { k: 'qwen', name: 'Qwen', sub: 'Desktop', color: '#615CED', logo: 'qwen', oauth: false, needsKey: true, guide: 'https://p.qianwen.com/connector-guide/custom-mcp' },
  { k: 'qwen_code', name: 'Qwen Code', sub: 'Terminal', color: '#615CED', logo: 'qwen', oauth: true, guide: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/' },
  { k: 'trae', name: 'TRAE', sub: 'IDE', color: '#000000', logo: 'trae', oauth: true, guide: 'https://docs.trae.ai/ide/add-mcp-servers' },
  { k: 'cherry_studio', name: 'Cherry Studio', sub: 'Desktop', color: '#EA5E5D', logo: 'cherrystudio', oauth: true, guide: 'https://cherryai.com/docs/en/advanced-basic/extensions/mcp/' },
  { k: 'copilot', name: 'Microsoft Copilot', sub: 'Microsoft', color: '#0F6CBD', logo: null, oauth: true, guide: 'https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services' },
  { k: 'github_copilot', name: 'GitHub Copilot', sub: 'Copilot app', color: '#1F2937', logo: null, oauth: true, guide: 'https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app' },
  { k: 'copilot_cli', name: 'GitHub Copilot CLI', sub: 'Terminal', color: '#1F2937', logo: null, oauth: true, guide: 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers' },
  { k: 'grok_bot', name: 'Grok Bot', sub: 'Grok', color: '#000000', logo: 'grok', oauth: true, guide: 'https://docs.grok.com/grok-bot/mcp' },
  { k: 'openclaw', name: 'OpenClaw', sub: 'Agents', color: '#E05540', logo: 'openclaw', oauth: true, guide: 'https://docs.openclaw.ai/tools/mcp' },
  { k: 'hermes', name: 'Hermes Agent', sub: 'Nous Research', color: '#1F2937', logo: null, oauth: true, guide: 'https://hermesagent.com/docs/user-guide/features/mcp' },
  { k: 'other', name: 'Other app', sub: 'MCP', color: '#1F2937', logo: null, oauth: true, guide: null },
];

/** CLIENT_SETUPS in the chip's order, for lists that show all of them. */
export const MCP_CLIENTS = [...CLIENT_SETUPS].sort((a, b) => CHIP_CLIENTS.indexOf(onboardingClientOf(a)) - CHIP_CLIENTS.indexOf(onboardingClientOf(b)));

/** The client's name for this reader: some apps go by another name in Chinese, and "Other app" is a phrase. */
export function useClientName() {
  const t = useTranslations('dashboard');
  const locale = useAppLocale()?.locale ?? 'en';
  return (c) => (c.k === 'other' && t.has('clients.otherApp') ? t('clients.otherApp') : CHIP_LOCAL_LABELS[locale]?.[c.k] ?? c.name);
}

const installHint = { fontFamily: 'var(--font-sans)', fontSize: 12.5, lineHeight: 1.5, color: 'var(--fg-2)' };
const subscribeNothing = () => () => {};

/**
 * The install action above a client's manual steps, any kind that
 * lib/onboarding/setup-action.mjs returns: a button, a terminal command, or
 * values to copy with a button that copies the main one and opens the app.
 * Nothing for a client without one. Every click or copy writes an
 * `install_link_clicked` funnel row for the client.
 */
function InstallAction({ client, action }) {
  const t = useTranslations('dashboard');
  const phone = useSyncExternalStore(subscribeNothing, () => isPhone(navigator.userAgent), () => false);
  if (!action || action.kind === 'steps') return null;
  const clientId = onboardingClientOf(client);
  const record = () => {
    recordActivationEvent('install_link_clicked', { client: clientId });
    trackProductEvent('mcp_connection_started', { client: clientId });
  };
  // Started before the new tab takes the focus, which would refuse the copy.
  const open = () => {
    if (action.copyOnOpen) navigator.clipboard?.writeText(action.copyOnOpen).catch(() => {});
    record();
  };
  // Web pages open in a new tab; cursor://, vscode: and the like hand off to the app.
  const newTab = (href) => (href.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {});
  const after = action.after ?? (action.afterKey ? t(`clients.apps.${action.afterKey}`) : null);
  return (
    <div data-install-action={action.client} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {phone && action.phoneNote ? <div style={installHint}>{action.phoneNote}</div> : null}
      {action.kind === 'command' ? <CopyField language="bash" value={action.command} multiline={action.command.includes('\n')} label={action.label} onCopy={record} /> : null}
      {action.facts?.map((f) => (
        <div key={f.labelKey} style={{ ...installHint, color: 'var(--fg-1)' }}>
          <span style={{ color: 'var(--fg-3)' }}>{t(`clients.facts.${f.labelKey}`)}: </span>
          {f.value ?? t(`clients.facts.${f.valueKey}`)}
        </div>
      ))}
      {action.copy?.map((f) => (
        <CopyField key={f.key} label={f.label} value={f.value} language={f.key === 'json' ? 'json' : undefined} multiline={f.key === 'json' || f.key === 'prompt'} onCopy={record} />
      ))}
      {action.href ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <a className="btn btn-primary" href={action.href} onClick={open} {...newTab(action.href)}>
            {action.openLabel ?? action.label}
          </a>
          {action.alt ? (
            <a href={action.alt.href} onClick={record} {...newTab(action.alt.href)} style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)' }}>
              {action.alt.label}
            </a>
          ) : null}
        </div>
      ) : null}
      {after ? <div style={installHint}>{after}</div> : null}
      {action.note ? <div style={{ ...installHint, fontSize: 12, color: 'var(--fg-3)' }}>{action.note}</div> : null}
    </div>
  );
}

/**
 * Per-client connection guide modal. Highlights the live MCP URL (copyable),
 * lists the steps to connect, shows a copyable config snippet when relevant,
 * and links to the client's official guide. For non-OAuth clients it surfaces
 * a shortcut to create an API key.
 */
export function ClientGuideModal({ client, mcpUrl, onClose, onGoToKeys, inbox = null, canCheckConnection = true }) {
  const t = useTranslations('dashboard');
  const locale = useAppLocale()?.locale ?? 'en';
  const custom = customChatGPTSetup(client.k, mcpUrl, locale);
  const clientId = onboardingClientOf(client);
  const name = useClientName()(client);
  const action = custom ?? setupAction(clientId, { locale, mcpUrl });
  const steps = custom?.steps ?? (client.stepKeys ?? []).map((k) => t(k));
  const config = client.config ? client.config(mcpUrl) : null;
  const unsupported = action?.kind === 'unsupported';
  const showUrl = !unsupported && !action?.copy?.some((f) => f.key === 'url');
  const keyFallback = offersApiKey(clientId);
  const guide = guidePath(clientId, locale);
  const [checking, setChecking] = useState(false);
  const [verified, setVerified] = useState(false);

  const testConnection = async () => {
    if (!inbox?.id || checking) return;
    setChecking(true);
    try {
      const response = await fetch(`/api/inboxes/${inbox.id}/check`, { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      setVerified(response.ok && data.ok === true);
    } finally { setChecking(false); }
  };

  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ width: 520 }} role="dialog" aria-modal="true" aria-labelledby="client-guide-title">
        {/* Header */}
        <div className="modal-h">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <ClientLogo color={client.color} logo={client.logo} letter={name[0]} size={38} />
              <div>
                <h2 id="client-guide-title" style={{ margin: 0 }}>{client.k === 'other' ? t('clients.connectOther') : t('clients.connectTitle', { name })}</h2>
                {!unsupported && (
                  <div className="sub" style={{ marginTop: 2 }}>
                    {client.oauth ? t('clients.subOauth') : t('clients.subBearer')}
                  </div>
                )}
              </div>
            </div>
            <button onClick={onClose} aria-label={t('clients.close')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--fg-3)', padding: 4, flexShrink: 0, lineHeight: 1 }}>
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="modal-body">
          <InstallAction client={client} action={action} />

          {showUrl ? <CopyField value={mcpUrl} label={t('clients.mcpServerUrl')} onCopy={() => trackProductEvent('mcp_connection_started', { client: clientId })} /> : null}

          {steps.length > 0 ? <ol style={{ margin: '4px 0 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {steps.map((s, i) => (
              <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span style={{
                  width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
                  background: 'var(--brand-soft)', border: '1px solid rgba(37,71,229,0.2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: 'var(--font-sans)', fontSize: 11, fontWeight: 700, color: 'var(--brand)',
                }}>{i + 1}</span>
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-2)', lineHeight: 1.5, paddingTop: 1 }}>{s}</span>
              </li>
            ))}
          </ol> : null}

          {!custom && client.noteKey ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)', lineHeight: 1.5 }}>
              <Icon name="zap" size={13} color="var(--fg-4)" style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{t(client.noteKey)}</span>
            </div>
          ) : null}

          {config ? <CopyField language={client.k === 'api' ? 'bash' : 'json'} value={config} label={t('clients.configuration')} multiline onCopy={() => trackProductEvent('mcp_connection_started', { client: clientId })} /> : null}

          {guide ? (
            <a data-full-guide href={guide} target="_blank" rel="noopener noreferrer" style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--brand)' }}>
              {t('clients.fullGuide')}
            </a>
          ) : null}

          {client.needsKey || keyFallback ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: 'var(--brand-soft)', border: '1px solid rgba(37,71,229,0.15)', borderRadius: 8 }}>
              <Icon name="key" size={15} color="var(--brand)" />
              <span style={{ flex: 1, fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)', lineHeight: 1.5 }}>
                {keyFallback ? t('clients.keyFallback') : t('clients.needToken')}
              </span>
              <button
                onClick={() => { onGoToKeys?.(); onClose(); }}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: 12.5, fontWeight: 600, color: 'var(--brand)', whiteSpace: 'nowrap' }}
              >
                {t('clients.createKeyLink')}
              </button>
            </div>
          ) : null}
          {/* A viewer cannot run the check (POST /api/inboxes/[id]/check
              answers 403, lib/workspace/roles.ts), so the row is not offered. */}
          {inbox?.id && canCheckConnection ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: 'var(--bg-sunken)', border: '1px solid var(--border-1)', borderRadius: 8 }}>
              <Icon name={verified ? 'check' : 'refresh'} size={15} color={verified ? 'var(--mint-600)' : 'var(--brand)'} />
              <span style={{ flex: 1, fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)' }}>
                {verified ? t('guide.ready') : t('inboxes.checkConnection')}
              </span>
              {!verified ? <Btn variant="ghost" size="sm" disabled={checking} onClick={testConnection}>{t('inboxes.checkConnection')}</Btn> : null}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="modal-foot">
          {client.guide ? (
            <a
              href={custom?.guide ?? client.guide}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 14px', height: 34, marginRight: 'auto', fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500, color: 'var(--fg-2)', textDecoration: 'none' }}
            >
              {t('clients.officialGuide', { name })}
            </a>
          ) : null}
          <Btn variant="primary" onClick={onClose}>{t('clients.done')}</Btn>
        </div>
      </div>
    </div>
  );
}

/** MCP_CLIENTS uses 'api' for the curl tile; onboarding state calls it 'curl'. */
function onboardingClientOf(c) {
  return c.k === 'api' ? 'curl' : c.k;
}

/** The apps this reader is most likely to use, then "More apps" for the rest. */
function ClientTiles({ waiting = false, client, country = null, pickClient }) {
  const t = useTranslations('dashboard');
  const locale = useAppLocale()?.locale ?? 'en';
  const nameOf = useClientName();
  const { primary, more } = chipClientOrder({ locale, country });
  const [opened, setOpened] = useState(false);
  // The chosen app stays in sight when it is one of the rest.
  const showMore = opened || (waiting && more.includes(client));
  const shown = (showMore ? [...primary, ...more] : primary).map((id) => MCP_CLIENTS.find((c) => onboardingClientOf(c) === id));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8 }}>
      {shown.map((c) => {
        const selected = waiting && onboardingClientOf(c) === client;
        return (
          <button
            key={c.k}
            data-client-tile={onboardingClientOf(c)}
            aria-pressed={waiting ? selected : undefined}
            onClick={() => pickClient(c)}
            style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
              background: 'var(--bg-surface)', border: `1px solid ${selected ? 'var(--brand)' : 'var(--border-1)'}`,
              borderRadius: 10, cursor: 'pointer', textAlign: 'left',
              transition: 'border-color var(--dur-1) var(--ease-out)',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--brand)'; }}
            onMouseLeave={e => { if (!selected) e.currentTarget.style.borderColor = 'var(--border-1)'; }}
          >
            <ClientLogo color={c.color} logo={c.logo} letter={nameOf(c)[0]} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nameOf(c)}</div>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11, color: 'var(--fg-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{clientSub(c.sub, locale)}</div>
            </div>
          </button>
        );
      })}
      {!showMore ? (
        <button type="button" className="btn btn-ghost" data-client-more onClick={() => setOpened(true)}>{t('clients.more')}</button>
      ) : null}
    </div>
  );
}

// The Overview card can be hidden by a welcome checklist, a credential, or
// previous activity. An explicit request after connecting must always open.
export function PostConnectGuide({ initialClient, country = null, onClientSelected, onClose, ...guideProps }) {
  const t = useTranslations('dashboard');
  const [client, setClient] = useState(() => MCP_CLIENTS.find(c => onboardingClientOf(c) === initialClient));
  const pickClient = (choice) => {
    const id = onboardingClientOf(choice);
    trackProductEvent('mcp_connection_started', { client: id });
    onClientSelected(id);
    setClient(choice);
  };

  if (client) return <ClientGuideModal client={client} onClose={onClose} {...guideProps} />;
  return (
    <div className="scrim" onClick={onClose} onKeyDown={e => { if (isKey(e, 'Escape')) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="choose-client-title" onClick={e => e.stopPropagation()}>
        <div className="modal-h">
          <h2 id="choose-client-title">{t('guide.chooseClient')}</h2>
        </div>
        <div className="modal-body">
          <ClientTiles country={country} pickClient={pickClient} />
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-secondary" autoFocus onClick={onClose}>{t('clients.close')}</button>
        </div>
      </div>
    </div>
  );
}

/** Small marker for a sub-step of guide step 2: a check when done, a dot otherwise. */
function SubStepDot({ done }) {
  return (
    <div style={{
      width: 18, height: 18, borderRadius: '50%', flexShrink: 0, marginTop: 1,
      background: done ? 'var(--live-soft)' : 'var(--bg-surface)',
      border: `1px solid ${done ? 'rgba(31,203,139,0.28)' : 'var(--border-1)'}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {done ? <Icon name="check" size={10} color="var(--mint-600)" /> : null}
    </div>
  );
}

/**
 * One suggested first prompt with a copy button. Copying records
 * `first_call_prompt_copied` with the client the guide is pointed at.
 */
export function FirstCallPrompt({ text, client }) {
  const t = useTranslations('dashboard');
  const [copied, setCopied] = useState(false);
  const copy = () => {
    recordActivationEvent('first_call_prompt_copied', { client: client ?? 'unknown' });
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };
  return (
    <li data-first-call-prompt style={{
      display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px 8px 12px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-1)', borderRadius: 8,
    }}>
      <span style={{ flex: 1, minWidth: 0, fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-1)', lineHeight: 1.5 }}>{text}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? t('copy.copied') : t('guide.copyPrompt')}
        title={copied ? t('copy.copied') : t('guide.copyPrompt')}
        style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center', flexShrink: 0 }}
      >
        <Icon name={copied ? 'check' : 'copy'} size={14} color={copied ? 'var(--mint-600)' : 'var(--fg-3)'} />
      </button>
    </li>
  );
}

/**
 * Getting-started guide shown on the Overview page until the workspace has
 * connected an inbox AND a client has made its first MCP call. Two steps:
 * connect an inbox, then connect an MCP client.
 *
 * Step 2 has three versions (lib/onboarding/first-call-prompts.mjs,
 * guideStep2Mode):
 *   setup    the MCP URL and a client picker that opens a per-client guide.
 *   waiting  once an inbox exists and no tool call has ever been made:
 *            (a) connect your AI app, done when a credential exists (an API
 *            key row, which OAuth grants create too), and (b) ask it
 *            something, three copyable prompts plus the in-chat switch the
 *            chosen app needs. GET /api/onboarding is polled every 10 s while
 *            the tab is visible, for at most 15 minutes, so the step flips by
 *            itself when the first call lands.
 *   works    the first call landed while the page was open.
 */
export function GettingStartedGuide({
  inboxes, inboxCount, callsThisMonth, mcpUrl, onConnect, onGoToKeys,
  initialClient = null, onClientSelected, canCheckConnection = true,
  apiKeys = [], firstToolUsed = false, country = null,
  pollMs = FIRST_CALL_POLL_MS, pollMaxMs = FIRST_CALL_POLL_MAX_MS,
}) {
  const t = useTranslations('dashboard');
  const [activeClient, setActiveClient] = useState(() => MCP_CLIENTS.find(c => onboardingClientOf(c) === initialClient) ?? null);
  // The second-work-mailbox invitation used to be the last row of this guide.
  // It is not here any more: see MultiInboxInvite, below, for where it went
  // and why. This guide is the two numbered steps and nothing else.

  // The client this workspace said it uses: picked here, or stored on the
  // workspace (onboarding_client, read back by the poll below).
  const [pickedClient, setPickedClient] = useState(initialClient);
  const [pollStopped, setPollStopped] = useState(false);

  // GET /api/onboarding through the dashboard cache ('live': the MCP server
  // writes it). Read only while the waiting state is possible, so a workspace
  // that called before, or has no inbox, never asks. The cached copy means
  // coming back to the Overview shows "It works" at once instead of falling
  // back to "waiting" until the poll answers again. The poll below is the
  // refresh clock (with its own lifetime), so the cache adds no second one.
  // When this dashboard visit started (survives this card remounting, not
  // leaving the dashboard).
  const dashboardLoadedAt = useDashboardLoadedAt();
  const { data: onboarding, mutate: refreshOnboarding } = useDashboardData(
    inboxCount > 0 && !firstToolUsed ? '/api/onboarding' : null,
    { tier: 'live', refreshMs: 0 },
  );
  const savedClient = typeof onboarding?.onboarding_client === 'string' && onboarding.onboarding_client !== 'unknown'
    ? onboarding.onboarding_client
    : null;
  // Only a credential issued after the dashboard loaded is news: one issued
  // earlier and since revoked is already reflected in `apiKeys`. The page's
  // load, not this card's mount, so leaving the Overview and coming back keeps
  // a credential issued in between.
  const issuedAt = Date.parse(onboarding?.onboarding_credential_issued_at ?? '');
  const credentialLive = Number.isFinite(issuedAt) && issuedAt >= dashboardLoadedAt - 60_000;
  // Set by the MCP server on the workspace's first tool call, in the same
  // update as analytics_first_tool_used_at.
  const activatedLive = Boolean(onboarding?.onboarding_technical_activated_at);

  const mode = guideStep2Mode({ inboxCount, firstToolUsed, activatedLive });
  const waiting = mode === 'waiting';
  const client = pickedClient ?? savedClient ?? null;
  const hasCredential = (apiKeys?.length ?? 0) > 0 || credentialLive;

  const step1Done = inboxCount > 0;
  const step2Done = callsThisMonth > 0 || activatedLive;
  const allDone   = step1Done && step2Done;

  useEffect(() => {
    if (!waiting) return undefined;
    const started = Date.now();
    let loop = null;
    const poll = async () => {
      if (Date.now() - started >= pollMaxMs) {
        loop?.stop();
        setPollStopped(true);
        return;
      }
      // Refetch through the cache; the answer re-renders this card.
      await refreshOnboarding();
    };
    // Not immediate: mounting the read above already fetched it.
    loop = startVisiblePoll({ poll, intervalMs: () => pollMs });
    return () => loop.stop();
  }, [waiting, pollMs, pollMaxMs, refreshOnboarding]);

  const shownRecorded = useRef(false);
  useEffect(() => {
    if (!waiting || shownRecorded.current) return;
    shownRecorded.current = true;
    recordActivationEvent('waiting_state_shown', { client: initialClient ?? 'unknown' });
  }, [waiting, initialClient]);

  const pickClient = (c) => {
    const picked = onboardingClientOf(c);
    trackProductEvent('mcp_connection_started', { client: picked });
    onClientSelected?.(picked);
    setPickedClient(picked);
    setActiveClient(c);
  };

  const clientPicker = (
    <>
      <CopyField value={mcpUrl} label={t('guide.mcpServerUrl')} />
      <div>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600, color: 'var(--fg-3)', marginBottom: 8 }}>
          {t('guide.chooseClient')}
        </div>
        <ClientTiles waiting={waiting} client={client} country={country} pickClient={pickClient} />
      </div>
    </>
  );

  const toggleKey = clientToggleKey(client);
  const subTitle = (done) => ({ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: done ? 'var(--fg-3)' : 'var(--fg-1)' });
  const subDesc = { fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)', marginTop: 2, lineHeight: 1.5 };

  let step2Title = t('guide.step2Title');
  let step2Desc = t('guide.step2Desc');
  if (mode === 'waiting') { step2Title = t('guide.waitingTitle'); step2Desc = t('guide.waitingDesc'); }
  if (mode === 'works') { step2Title = t('guide.itWorksTitle'); step2Desc = t('guide.itWorksDesc'); }

  return (
    <div className="card" style={{ marginTop: 16 }} data-guide-step2={mode}>
      <div className="card-h">
        <div>
          <div className="title">{t('guide.title')}</div>
          <div className="sub">
            {allDone
              ? t('guide.subAllDone')
              : t('guide.subSteps')}
          </div>
        </div>
        {allDone && <Badge tone="live" dot="live">{t('guide.ready')}</Badge>}
      </div>

      <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Step 1: connect an inbox */}
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 14, padding: '14px 16px',
          background: step1Done ? 'var(--bg-page)' : 'var(--bg-sunken)',
          borderRadius: 10, border: '1px solid var(--border-1)',
          opacity: step1Done ? 0.65 : 1, transition: 'opacity var(--dur-2) var(--ease-out)',
        }}>
          <StepDot num={1} done={step1Done} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13.5, fontWeight: 600, color: step1Done ? 'var(--fg-3)' : 'var(--fg-1)' }}>
              {t('guide.step1Title')}
            </div>
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)', marginTop: 2, lineHeight: 1.5 }}>
              {t('guide.step1Desc')}
            </div>
          </div>
          {!step1Done ? (
            <div style={{ flexShrink: 0 }}>
              <Btn variant="primary" size="sm" icon="plus" onClick={() => onConnect('guide')}>{t('guide.connectInbox')}</Btn>
            </div>
          ) : null}
        </div>

        {/* Step 2: connect an MCP client, then make the first call */}
        <div style={{
          display: 'flex', flexDirection: 'column', gap: 14, padding: '16px',
          background: 'var(--bg-sunken)', borderRadius: 10, border: '1px solid var(--border-1)',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
            <StepDot num={2} done={step2Done} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div data-guide-step2-title style={{ fontFamily: 'var(--font-sans)', fontSize: 13.5, fontWeight: 600, color: 'var(--fg-1)' }}>
                {step2Title}
              </div>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)', marginTop: 2, lineHeight: 1.5 }}>
                {step2Desc}
              </div>
            </div>
          </div>

          {mode === 'setup' ? clientPicker : null}

          {mode === 'waiting' ? (
            <>
              {/* (a) connect your AI app */}
              <div data-guide-substep="connect" data-done={hasCredential ? 'true' : 'false'} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <SubStepDot done={hasCredential} />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <div style={subTitle(hasCredential)}>{t('guide.connectAppTitle')}</div>
                    <div style={subDesc}>{hasCredential ? t('guide.connectAppDone') : t('guide.connectAppDesc')}</div>
                  </div>
                  {!hasCredential ? clientPicker : null}
                </div>
              </div>

              {/* (b) ask it something */}
              <div data-guide-substep="ask" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <SubStepDot done={false} />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <div style={subTitle(false)}>{t('guide.askTitle')}</div>
                    <div style={subDesc}>{t('guide.askDesc')}</div>
                  </div>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {FIRST_CALL_PROMPT_KEYS.map((k) => (
                      <FirstCallPrompt key={k} text={t(k)} client={client} />
                    ))}
                  </ul>
                  {toggleKey ? (
                    <div data-client-toggle={client} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)', lineHeight: 1.5 }}>
                      <Icon name="zap" size={13} color="var(--brand)" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{t(toggleKey)}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div role="status" data-guide-poll={pollStopped ? 'stopped' : 'live'} style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                {pollStopped ? t('guide.waitingStopped') : t('guide.waitingLive')}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {activeClient ? (
        <ClientGuideModal
          client={activeClient}
          mcpUrl={mcpUrl}
          onClose={() => setActiveClient(null)}
          onGoToKeys={onGoToKeys}
          inbox={inboxes?.[0] ?? null}
          canCheckConnection={canCheckConnection}
        />
      ) : null}
    </div>
  );
}

/**
 * Fire-and-forget beacons for the second-mailbox prompt. Same shape as the
 * paywall beacon (lib/analytics/use-inbox-paywall.mjs): a keepalive POST whose
 * body is one word from a closed list, recorded server side at most once per
 * workspace and action. Errors are swallowed: analytics is never worth a
 * console error in a user's browser.
 */
function sendMultiInboxPromptBeacon(action) {
  try {
    fetch('/api/analytics/multi-inbox-prompt', {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action }),
    }).catch(() => {});
  } catch {
    // No fetch (an old browser, or a test DOM): nothing to record.
  }
}

/**
 * Records `shown` once per mount, and only once the invitation has actually
 * been on screen.
 *
 * It used to fire from a bare mount effect, when the invitation was the last
 * row of the getting-started guide, far below the fold. So "shown" was booked
 * for 43 workspaces, 33 of them within 30 seconds of their first connect (the
 * dashboard routes to the Overview right after one), and none of them clicked:
 * the row measured page loads, not eyes. Now it waits for an
 * IntersectionObserver to report at least half of the element inside the
 * viewport. Where there is no IntersectionObserver the mount is the best
 * signal there is, so it falls back to the old behaviour.
 *
 * The server still keeps one `started` row per workspace, however many mounts
 * and placements report.
 */
function useMultiInboxSeenBeacon(ref) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return undefined;
    const node = ref.current;
    let timer = null;
    const report = () => {
      if (sent.current) return;
      sent.current = true;
      // Deferred past paint, like the paywall beacon.
      timer = setTimeout(() => sendMultiInboxPromptBeacon('shown'), 0);
    };
    if (!node || typeof IntersectionObserver !== 'function') {
      report();
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      report();
    }, { threshold: 0.5 });
    observer.observe(node);
    // The timer is deliberately not cleared here: once the element has been
    // seen, leaving the page a moment later does not make it unseen.
    return () => observer.disconnect();
  }, [ref]);
}

/**
 * The second-work-mailbox invitation. Who sees it and in which of its two
 * variants is decided by lib/onboarding/multi-inbox-prompt (business-shaped
 * workspace, exactly one mailbox); callers render this only for a non-null
 * variant, so a consumer workspace never mounts it.
 *
 * WHERE, AND WHY IT MOVED (2026-10-04). It was the last row of the
 * getting-started guide: under the stat grid, both numbered steps, the URL
 * field and a twelve-tile client grid, and gone for good at the first tool
 * call because the guide is. 43 workspaces were "shown" it and none clicked.
 * Meanwhile the people who did want a second mailbox pressed the header's
 * "Connect inbox" or went to the Inboxes page. So it now sits in those two
 * places and does not depend on the guide:
 *
 *   placement 'overview'  one compact line directly under the Overview header,
 *                         beside the action it is about.
 *   placement 'inboxes'   a row under the mailbox list, where the second
 *                         mailbox would go.
 *
 * Each page renders exactly one, and the guide no longer renders any, so two
 * copies can never share a screen.
 *
 * WHAT IT MUST STAY. Optional and quiet: neutral colours, an "Optional" badge,
 * a small secondary button, no number, never the page's primary action, and it
 * never opens anything by itself. An earlier Overview presented the upgrade as
 * the next step and pulled people to a paywall seconds after their first
 * connect. The 'upgrade' variant says in words that a second mailbox is on a
 * paid plan before the button is pressed, because at the cap the button opens
 * the connect modal on its paywall panel. Rendering this fires no
 * `paywall_reached`: that stage counts the panel, and only the modal shows it.
 *
 * `onConnect` receives the entry point, so the modal's own funnel rows say
 * which of the two placements was pressed.
 */
function MultiInboxInvite({ variant, placement, onConnect }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('convert.multiInbox');
  const ref = useRef(null);
  useMultiInboxSeenBeacon(ref);
  const compact = placement === 'overview';
  // Flow B's consumer variants (multi-inbox-prompt.mjs): their own wording,
  // the same quiet row.
  const consumer = variant === 'consumer_open' || variant === 'consumer_upgrade';
  const upgrade = variant === 'upgrade' || variant === 'consumer_upgrade';
  const title = consumer ? tc('title') : t('guide.multiInboxTitle');
  const desc = consumer
    ? tc(upgrade ? 'descUpgrade' : 'desc')
    : compact
      ? t(upgrade ? 'guide.multiInboxCompactUpgrade' : 'guide.multiInboxCompact')
      : t(upgrade ? 'guide.multiInboxDescUpgrade' : 'guide.multiInboxDesc');
  const airDashboard = useAirDashboard();
  const action = (
    <Btn
      variant="secondary"
      size="sm"
      icon="plus"
      onClick={() => {
        sendMultiInboxPromptBeacon('clicked');
        onConnect(compact ? 'multi_inbox_overview' : 'multi_inbox_inboxes');
      }}
    >
      {t('guide.multiInboxCta')}
    </Btn>
  );
  if (compact && airDashboard) {
    return (
      <OverviewPrompt
        ref={ref}
        data-multi-inbox-prompt={variant}
        data-multi-inbox-placement={placement}
        icon="inbox"
        title={title}
        note={t('guide.multiInboxOptional')}
        description={desc}
      >
        {action}
      </OverviewPrompt>
    );
  }
  return (
    <div
      ref={ref}
      data-multi-inbox-prompt={variant}
      data-multi-inbox-placement={placement}
      style={{
        display: 'flex', alignItems: 'center', flexWrap: 'wrap',
        gap: compact ? 10 : 14,
        padding: compact ? '8px 12px' : '14px 16px',
        marginTop: compact ? 0 : 12,
        marginBottom: compact ? 12 : 0,
        background: 'var(--bg-surface)', borderRadius: 10,
        border: '1px dashed var(--border-2, var(--border-1))',
      }}
    >
      <Icon name="plus" size={compact ? 14 : 16} color="var(--fg-3)" />
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontFamily: 'var(--font-sans)', fontSize: compact ? 13 : 13.5, fontWeight: 600, color: 'var(--fg-1)' }}>
          {title}
          <Badge tone="neutral">{t('guide.multiInboxOptional')}</Badge>
        </div>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: compact ? 12 : 12.5, color: 'var(--fg-3)', marginTop: 2, lineHeight: 1.5 }}>
          {desc}
        </div>
      </div>
      <div style={{ flexShrink: 0 }}>{action}</div>
    </div>
  );
}

/** Step indicator dot: number, or a mint check when done. */
function StepDot({ num, done }) {
  return (
    <div style={{
      width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
      background: done ? 'var(--live-soft)' : 'var(--brand-soft)',
      border: `1px solid ${done ? 'rgba(31,203,139,0.28)' : 'rgba(37,71,229,0.2)'}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 700,
      color: done ? 'var(--mint-600)' : 'var(--brand)',
      transition: 'all var(--dur-2) var(--ease-out)',
    }}>
      {done ? <Icon name="check" size={12} color="var(--mint-600)" /> : num}
    </div>
  );
}

/* ---------------- Overview ---------------- */
export function OverviewPage({ inboxes, apiKeys = [], activity, stats, usageData, planLimits, actionAllowance = null, plan: _plan = 'free', mcpUrl, memberCount = 0, onConnect, onGoToKeys, onGoToMembers, onboardingClient = null, onClientSelected, businessShaped = false, userRole, onReconnect, onGoToInboxes, onGoToAutomations, firstToolUsed = false, referralEnabled = false, referralTileFacts = null, onGoToInvite, flowB = null, onGoToUsage, heardAboutPending = false, isOwner = false, welcome = null, welcomeActive = false, reviewAskPending = false, shellNotices = [], dismissedNotices = [], onDismissNotices, country = null }) {
  const airDashboard = useAirDashboard();
  const t = useTranslations('dashboard');
  // Onboarding Flow B (src/lib/onboarding/flow-b.mjs): `flowB` is null unless
  // this workspace is in the onb_convert arm and on Free. The clock is read
  // once per mount so a render stays pure.
  const [flowBNow] = useState(() => Date.now());
  // Counted off the same live arrays the sidebar counts, never off the server
  // stats snapshot. `stats.inboxCount` was a separate server-side query taken
  // at page load, so the moment a mailbox was connected (or removed) without a
  // full reload the card and the sidebar badge disagreed with each other: the
  // sidebar moved to 6 and the card still said 5. Two counts of the same thing
  // on one screen can only ever be right by coincidence.
  //
  // It also counted a different set. The stats query filtered `status = active`
  // while the plan cap, the Inboxes page and Settings all count every
  // non-deleted inbox, so a mailbox whose credentials had expired was invisible
  // here and still occupied a slot against the cap.
  const inboxCount = inboxes?.length ?? 0;
  // An 'active' row whose password the mail server refused is not active:
  // the mcp-server reports it as reconnect_required (src/lib/inboxes/health.ts).
  const activeInboxCount = (inboxes ?? []).filter((i) => i.status === 'active' && inboxRowHealth(i) === 'ok').length;
  // The overview strip shows at most a fortnight, but it cannot show more days
  // than the plan's analytics window actually contains: on Free that window is
  // 7 days, so slicing a flat 14 would label a 7-bar chart "last 14 days".
  const overviewDays = Math.min(14, planLimits?.historyDays ?? 30);
  const last14 = (usageData?.dailyCounts ?? []).slice(-overviewDays);
  // Same reasoning as the inbox count: the sidebar badge counts `keys`, so the
  // card counts `keys` too. Only the call totals below still come from `stats`,
  // because the client has no live copy of the activity log to count.
  const apiKeysCount = apiKeys?.length ?? 0;
  const callsToday = stats?.callsToday ?? 0;
  const callsThisMonth = stats?.callsThisMonth ?? 0;

  // The monthly tile is an allowance tile for a metered Free workspace and a
  // plain count for everyone else. `actionAllowance` is the row the MCP edge
  // function enforces from (workspace_action_allowance, via /api/usage's
  // shape), so the number here is the number that blocks. A paid plan arrives
  // with cap null: its ceiling is an abuse guard, not a feature, and drawing a
  // bar against a number the customer was never sold only manufactures
  // anxiety. The daily tile stays a report; nothing meters a day.
  const allowanceState = allowanceTileState(actionAllowance);
  const allowance = allowanceProgress(actionAllowance);
  const allowanceToneName = allowanceTone(allowance);

  // Seat cap: null means unlimited (Team or comped).
  const seatCap = planLimits?.maxMembers ?? null;
  const seatPct = seatCap != null && seatCap > 0 ? memberCount / seatCap : 0;
  const seatAtLimit = seatCap != null && memberCount >= seatCap;
  // Warn when only 1 seat remains (or at ≥80% for larger plans).
  const seatNearLimit = !seatAtLimit && seatCap != null && (seatCap <= 5 ? memberCount >= seatCap - 1 : seatPct >= 0.8);

  // Show the getting-started guide until an inbox is connected AND a client has
  // made its first MCP call (callsThisMonth > 0 means a client is wired up).
  // The invite welcome checklist (WelcomeChecklist.jsx) covers the same
  // ground for a new member, so the two are never shown together.
  const showGuide = !welcomeActive && (inboxCount === 0 || callsThisMonth === 0);

  // Whether "Connect inbox" can still connect an inbox. At the cap it cannot:
  // it opens the modal on its upgrade panel instead. This page is where a user
  // lands the moment their FIRST mailbox finishes connecting, and its header
  // CTA was the loudest thing on it, still styled as the obvious next step
  // while the guide below was telling them the next step was to wire up their
  // MCP client. That is how eleven of the thirteen workspaces that hit the cap
  // in the last 48 hours met a $5 upgrade offer a median of 24 seconds after
  // connecting their first inbox, with no tool call made from it yet. The
  // button stays reachable, because a genuinely blocked user clicking it is
  // the highest-intent click in the product, but it stops presenting itself as
  // the thing to do next when it cannot do the thing it names.
  const atInboxLimit =
    planLimits?.maxInboxes != null && inboxCount >= planLimits.maxInboxes;

  // Business-shaped workspace with exactly one mailbox: the optional
  // invitation to add the others (see MultiInboxInvite). Null for everyone
  // else, who get exactly the page they had. It does not depend on
  // `showGuide`, so it is still here after the first tool call.
  // A viewer cannot connect a mailbox (the connect routes refuse it), so a
  // viewer is never invited to.
  const multiInbox = userRole === 'viewer' ? null : multiInboxPromptVariant({ businessShaped, inboxCount, atInboxLimit, convert: flowB ? 'on' : 'off' });

  // Flow B's three quiet surfaces, each null outside the convert arm: the
  // plan summary for the first 3 days after the first call (B2), the one
  // grace-end note (B3a), and the usage meter at 50/80/100% (B3b).
  const planSummaryVisible = userRole !== 'viewer' && showPlanSummary({ flowB, now: flowBNow });
  const graceNote = graceEndNote({ flowB, allowance: actionAllowance, dailyCounts: usageData?.dailyCounts ?? [], now: flowBNow });
  const meterLevel = flowB ? flowBMeterLevel(allowance) : null;

  // The Trustpilot ask (lib/notices/review-card.mjs) gives way to anything
  // about the account or setup, and takes the place of the two optional cards,
  // "How did you hear" and the referral tile. It keeps the slot for the whole
  // visit, so answering it does not bring another card up.
  const reviewHasSlot = showReviewCard({
    due: reviewAskPending,
    blockers: [...shellNotices, multiInbox, graceNote, meterLevel, planSummaryVisible, showGuide],
  });

  const referral = !reviewHasSlot && referralEnabled && (
    <OverviewReferral
      eligible={referralTileEligible({
        plan: _plan,
        successfulSends: referralTileFacts?.successfulSends ?? 0,
        paidSince: referralTileFacts?.paidSince ?? null,
        dailyCounts: usageData?.dailyCounts ?? [],
      })}
      codeEntryClosed={airDashboard && referralTileFacts?.codeEntryClosed === true}
      onOpenInvite={onGoToInvite}
    />
  );

  return (
    <div className="page">
      <PageHeader
        title={t('overview.title')}
        sub={t('overview.sub')}
        action={
          <Btn variant={atInboxLimit ? "secondary" : "primary"} icon="plus" onClick={() => onConnect('header')}>
            {t('overview.connectInbox')}
          </Btn>
        }
      />

      {/* After accepting an invite: "Welcome to <workspace>" (MCPE-7). */}
      {welcome}

      {multiInbox && <MultiInboxInvite variant={multiInbox} placement="overview" onConnect={onConnect} />}

      {graceNote && <GraceEndNote note={graceNote} onGoToUsage={onGoToUsage} />}
      {meterLevel && (
        <UsageMeterNote
          level={meterLevel}
          used={allowance.used}
          cap={allowance.cap}
          resetsAt={actionAllowance.monthly.resets_at}
          periodStart={actionAllowance.monthly.period_start}
          onSeePlans={onGoToUsage}
        />
      )}
      {planSummaryVisible && <PlanSummaryCard flowB={flowB} surface="overview" businessShaped={businessShaped} />}

      {/* First 14 days after the first payment, owner only. Renders nothing
          otherwise; see lib/onboarding/first-week-checklist.ts. */}
      <FirstWeekChecklist
        inboxes={inboxes}
        maxInboxes={planLimits?.maxInboxes ?? null}
        userRole={userRole}
        onReconnect={onReconnect}
        onGoToInboxes={onGoToInboxes}
        onGoToAutomations={onGoToAutomations}
        onConnect={onConnect}
      />
      {/* Once per workspace, owner only, after the first inbox: where they
          heard about us. See lib/onboarding/heard-about.mjs. */}
      {!reviewHasSlot && <HeardAboutCard pending={heardAboutPending} inboxCount={inboxCount} isOwner={isOwner} />}
      {!airDashboard && referral}
      {reviewHasSlot && <ReviewCard dismissed={dismissedNotices} onDismiss={onDismissNotices} />}

      <div className="stat-grid" data-overview-stats={airDashboard || undefined}>
        <div className="stat">
          <div className="label">{t('overview.inboxesConnected')}</div>
          <div className="value">{inboxCount.toLocaleString()}</div>
          <div className="delta">
            {activeInboxCount === inboxCount
              ? (inboxCount === 1 ? t('overview.oneActiveInbox') : t('overview.activeInboxes', { count: inboxCount }))
              /* Some mailbox is connected but not active (expired credentials,
                 a failed check). The headline counts it, because the plan cap
                 counts it, so the delta has to say so rather than quietly
                 reporting a smaller number than the one above it. */
              : t('overview.activeOfConnected', { active: activeInboxCount, count: inboxCount })}
          </div>
        </div>
        <div className="stat">
          <div className="label">{t('overview.apiKeys')}</div>
          <div className="value">{apiKeysCount.toLocaleString()}</div>
          <div className="delta">{apiKeysCount === 1 ? t('overview.oneActiveKey') : t('overview.activeKeys', { count: apiKeysCount })}</div>
        </div>
        <div className="stat">
          <div className="label">{t('overview.callsToday')}</div>
          <div className="value">{callsToday.toLocaleString()}</div>
          <div className="delta">{t('overview.callsUtcDay')}</div>
        </div>
        {allowanceState === 'counting' ? (
          /* Metered Free, past the grace week: used of cap, with the same bar
             the Inboxes page draws for the inbox cap. Amber from 80%, red at
             the cap, when the value also changes colour so the state is
             readable without the bar. */
          <div className="stat">
            <div className="label">{t('overview.actionsThisMonth')}</div>
            <div className="value" style={{ color: allowanceToneColor(allowanceToneName, 'text') }}>
              {allowance.used.toLocaleString()}
            </div>
            <div className="delta">
              {allowance.atLimit
                ? t('overview.actionsCapReached', { date: formatUtcDate(actionAllowance.monthly.resets_at) })
                : t('overview.actionsOfCap', { cap: allowance.cap, date: formatUtcDate(actionAllowance.monthly.resets_at) })}
            </div>
            <ActionAllowanceBar progress={allowance} height={3} style={{ marginTop: 6 }} />
          </div>
        ) : (
          /* Grace week, exempt, or a paid plan: the plain count, with the
             delta saying why nothing is being metered where that is the
             case. The count is every tool call this UTC month, from the
             activity log, exactly the tile that was here before. */
          <div className="stat">
            <div className="label">{t('overview.callsThisMonth')}</div>
            <div className="value">{callsThisMonth.toLocaleString()}</div>
            <div className="delta">
              {allowanceState === 'grace'
                ? t('overview.actionsGrace', { date: formatUtcDate(actionAllowance.grace_ends_at) })
                : allowanceState === 'exempt'
                  ? t('overview.actionsExempt')
                  : t('overview.callsUtcMonth')}
            </div>
          </div>
        )}
        <div
          className="stat"
          style={onGoToMembers ? { cursor: 'pointer' } : undefined}
          onClick={onGoToMembers}
          role={onGoToMembers ? 'button' : undefined}
          tabIndex={onGoToMembers ? 0 : undefined}
          onKeyDown={onGoToMembers ? (e) => { if (isKey(e, 'Enter')) onGoToMembers(); } : undefined}
          title={onGoToMembers ? t('overview.goToMembers') : undefined}
        >
          <div className="label">{t('overview.teamMembers')}</div>
          <div
            className="value"
            style={seatAtLimit ? { color: 'var(--amber-600, #d97706)' } : seatNearLimit ? { color: 'var(--amber-600, #d97706)' } : {}}
          >
            {memberCount.toLocaleString()}
          </div>
          <div className="delta">
            {seatCap != null
              ? (seatCap === 1
                  ? t('overview.ofSeat', { cap: seatCap, remaining: seatCap - memberCount })
                  : t('overview.ofSeats', { cap: seatCap, remaining: seatCap - memberCount }))
              : (memberCount === 1
                  ? t('overview.oneMemberUnlimited')
                  : t('overview.membersUnlimited', { count: memberCount }))}
          </div>
          {/* Mini progress bar for seat usage */}
          {seatCap != null && (
            <div style={{
              marginTop: 6,
              height: 3,
              borderRadius: 2,
              background: 'var(--bg-sunken, #f1f5f9)',
              overflow: 'hidden',
            }}>
              <div style={{
                height: '100%',
                width: `${Math.min(100, seatPct * 100)}%`,
                background: seatAtLimit
                  ? 'var(--amber-500, #f59e0b)'
                  : seatNearLimit
                    ? 'var(--amber-500, #f59e0b)'
                    : 'var(--brand)',
                borderRadius: 2,
                transition: 'width 0.4s',
              }} />
            </div>
          )}
        </div>
      </div>

      {showGuide ? (
        <GettingStartedGuide
          inboxes={inboxes}
          canCheckConnection={userRole !== 'viewer'}
          inboxCount={inboxCount}
          callsThisMonth={callsThisMonth}
          mcpUrl={mcpUrl}
          onConnect={onConnect}
          onGoToKeys={onGoToKeys}
          initialClient={onboardingClient}
          country={country}
          apiKeys={apiKeys}
          firstToolUsed={firstToolUsed}
          onClientSelected={onClientSelected}
        />
      ) : (
        <div className="overview-grid" style={{ marginTop: 16 }}>
          {airDashboard ? (
            <CallsTimeline compact dailyCounts={last14} onGoToUsage={onGoToUsage} />
          ) : (
            <div className="card">
              <div className="card-h">
                <div>
                  <div className="title">{t('overview.callsPerDayTitle')}</div>
                  <div className="sub">{t('overview.callsPerDaySub', { days: overviewDays })}</div>
                </div>
                <div className="grow"></div>
                <Badge tone="brand">{t('overview.pro')}</Badge>
              </div>
              <div className="card-body">
                <UsageBars dailyCounts={last14} />
              </div>
            </div>
          )}

          {airDashboard ? <RecentActivity activity={activity} /> : (
          <div className="card">
            <div className="card-h">
              <div>
                <div className="title">{t('overview.recentActivityTitle')}</div>
                <div className="sub">{t('overview.recentActivitySub')}</div>
              </div>
            </div>
            <div>
              {activity.length === 0 ? (
                <div className="empty" style={{ padding: '32px 20px' }}>
                  <div className="ico"><Icon name="activity" size={20} /></div>
                  <h3 style={{ fontSize: 14 }}>{t('overview.noActivityTitle')}</h3>
                  <p style={{ fontSize: 12.5 }}>{t('overview.noActivityDesc')}</p>
                </div>
              ) : (
                activity.map((a) => (
                  <div className="act-row" key={a.id ?? a.tool + a.time}>
                    <span className={"dot " + (a.ok ? "live" : "red")}></span>
                    <span className="tool">{a.tool}()</span>
                    <span className="meta">· {a.account ?? t('overview.recentActivityAllInboxes')}</span>
                    <span className="time">{a.time}</span>
                  </div>
                ))
              )}
            </div>
          </div>
          )}
        </div>
      )}
      {/* Accounts inside the code-entry window still need a referral read.
          Keep its result below the chart and controls so they never move. */}
      {airDashboard && referral}
    </div>
  );
}

/**
 * The colour a tone from allowanceTone() renders as. 'bar' is the fill of the
 * progress bar (the inbox indicator's amber, plus red at the cap); 'text' is
 * the stat value, which stays the default colour until the bar is amber.
 */
function allowanceToneColor(tone, use = 'bar') {
  if (tone === 'red') return use === 'text' ? 'var(--red-600, #dc2626)' : 'var(--red-500, #ef4444)';
  if (tone === 'amber') return use === 'text' ? 'var(--amber-600, #d97706)' : 'var(--amber-500, #f59e0b)';
  return use === 'text' ? undefined : 'var(--brand)';
}

/**
 * The allowance progress bar, shared by the Overview tile and the Usage page
 * so the two cannot disagree about where amber begins. Mirrors the inbox
 * usage indicator on the Inboxes page: a thin track, a brand fill, amber from
 * 80%, and (new here) red once the cap is reached.
 *
 * Renders nothing without a progress result, which is every non-counting
 * state, so callers need no guard of their own.
 */
function ActionAllowanceBar({ progress, width = '100%', height = 4, style }) {
  if (!progress) return null;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={progress.cap}
      aria-valuenow={Math.min(progress.used, progress.cap)}
      style={{
        width,
        height,
        borderRadius: 2,
        background: 'var(--bg-sunken, #f1f5f9)',
        overflow: 'hidden',
        flexShrink: 0,
        ...style,
      }}
    >
      <div style={{
        height: '100%',
        width: `${progress.pct}%`,
        background: allowanceToneColor(allowanceTone(progress)),
        borderRadius: 2,
        transition: 'width 0.4s',
      }} />
    </div>
  );
}

/**
 * Formats a YYYY-MM-DD date string as "D Mon", e.g. "24 May", "1 Jun".
 * Used for bar chart axis labels and stat card sub-labels.
 */
function formatBarDate(dateStr) {
  if (!dateStr) return '';
  const [, month, day] = dateStr.split('-');
  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${parseInt(day, 10)} ${monthNames[parseInt(month, 10) - 1]}`;
}

/**
 * Compact bar chart used on the Overview page, rendering real daily call counts.
 *
 * Props:
 *   dailyCounts: array of { date: "YYYY-MM-DD", count: number } objects,
 *                oldest first (typically the last 14 days).
 */
function UsageBars({ dailyCounts }) {
  const t = useTranslations('dashboard');
  if (!dailyCounts || dailyCounts.length === 0) {
    return (
      <div style={{
        height: 120,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'var(--font-sans)',
        fontSize: 12.5,
        color: 'var(--fg-3)',
      }}>
        {t('overview.noCallData')}
      </div>
    );
  }

  const total = dailyCounts.length;
  // Guard against a zero max so empty days don't divide by zero.
  const max = Math.max(...dailyCounts.map((d) => d.count), 1);

  // Show a date label on the first bar, then every 3rd bar, plus the last bar.
  const labels = dailyCounts.map((d, i) => {
    if (i === 0 || i % 3 === 2 || i === total - 1) return formatBarDate(d.date);
    return '';
  });

  return (
    <>
      <div className="bars">
        {dailyCounts.map((d, i) => (
          <div key={d.date}
               className={"bar" + (i >= total - 3 ? " hot" : "")}
               style={{ height: (d.count / max * 100) + "%" }}
               title={`${formatBarDate(d.date)} · ${d.count.toLocaleString()} call${d.count !== 1 ? 's' : ''}`}></div>
        ))}
      </div>
      <div className="bars-x">
        {labels.map((l, i) => <span key={i}>{l}</span>)}
      </div>
    </>
  );
}

/**
 * Daily bar chart that renders real call counts from `activity_log`.
 *
 * Props:
 *   dailyCounts: array of { date: "YYYY-MM-DD", count: number } objects,
 *                 oldest first, last = today. At least 30 entries for a real
 *                 workspace (see trimLeadingQuietDays), up to the plan window.
 */
function UsageChart30({ dailyCounts }) {
  const t = useTranslations('dashboard');
  if (!dailyCounts || dailyCounts.length === 0) {
    return (
      <div style={{
        height: 160,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'var(--font-sans)',
        fontSize: 13,
        color: 'var(--fg-3)',
      }}>
        {t('usage.noCallData')}
      </div>
    );
  }

  const max = Math.max(...dailyCounts.map((d) => d.count), 1);
  const total = dailyCounts.length; // 30 to 730 days, depending on plan and history

  // A date label every `step` bars (every 5 up to 40 days, then about eight in
  // all so a long window does not print a hundred dates); always the last.
  const step = Math.max(5, Math.ceil(total / 8));
  const labels = dailyCounts.map((d, i) => {
    if (i === 0 || i % step === step - 1 || i === total - 1) return formatBarDate(d.date);
    return '';
  });

  return (
    <>
      <div className="bars bars-lg">
        {dailyCounts.map((d, i) => (
          <div
            key={d.date}
            className={'bar' + (i >= total - 7 ? ' hot' : '')}
            style={{ height: (d.count / max * 100) + '%' }}
            title={`${formatBarDate(d.date)} · ${d.count.toLocaleString()} call${d.count !== 1 ? 's' : ''}`}
          />
        ))}
      </div>
      <div className="bars-x">
        {labels.map((l, i) => <span key={i}>{l}</span>)}
      </div>
    </>
  );
}

/* ---------------- Inboxes ---------------- */
const WORKFLOW_CARDS = [
  { title: 'Morning inbox triage', prompt: 'Run my morning inbox triage. Group unread messages into needs a reply today, FYI / can wait, and likely noise. Do not change anything.', scope: 'Read only' },
  { title: 'Find and brief', prompt: 'Find the answer in my email: [your question]. Cite the sender, subject, and date that support your answer. Do not change anything.', scope: 'Read only' },
  { title: 'Follow-up radar', prompt: 'Find conversations from the last 14 days where I owe someone a reply or they owe me one. Explain the evidence and rank by urgency. Do not change anything.', scope: 'Read only' },
  { title: 'Decision tracker', prompt: 'Find recent emails containing decisions, commitments, owners, or deadlines. Give me a concise action list with evidence. Do not change anything.', scope: 'Read only' },
  { title: 'Prepare reply drafts', prompt: 'Identify emails that need a reply and propose concise draft responses. Show each proposed recipient and summary before creating a draft. Never send.', scope: 'Requires draft access' },
  { title: 'Clean up safely', prompt: 'Propose a safe organization plan for [receipts/newsletters/etc.]. Show selection criteria and affected count first. Do not change anything until I explicitly confirm.', scope: 'Proposal only' },
  { title: 'Review scheduled sends', prompt: 'Review my pending scheduled sends. Highlight anything stale, ambiguous, or unusually broad. Do not create or cancel anything.', scope: 'Scheduled sends' },
];

export function WorkflowsPage({ mcpUrl, userRole, inboxes = [], onGoToAutomations }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState('');
  const copy = async (title, prompt) => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(title);
      toast({ message: 'Workflow prompt copied.', variant: 'success' });
      setTimeout(() => setCopied(''), 1800);
    } catch { toast({ message: 'Could not copy the prompt.', variant: 'error' }); }
  };
  return (
    <main className="page">
      <PageHeader title="Workflows" sub="Reliable email routines you can run in any MCP client. Prompts never add permissions; your connection’s scopes still control every action." />
      <div className="alert" role="note" style={{ marginBottom: 20, alignItems: 'flex-start' }}>
        <Icon name="zap" size={16} />
        <span><strong>Use them your way.</strong> Copy a routine into your agent today. Clients that support MCP prompts can also discover the starter library directly from <code className="workflow-url">{mcpUrl}</code>.</span>
      </div>
      <InboxMemory inboxes={inboxes} onGoToAutomations={onGoToAutomations} />
      <div className="workflow-grid">
        {WORKFLOW_CARDS.map((card) => (
          <article key={card.title} className="card workflow-card">
            <div className="workflow-card-head">
              <h2>{card.title}</h2>
              <Badge tone={card.scope === 'Read only' ? 'neutral' : 'brand'}>{card.scope}</Badge>
            </div>
            <p className="workflow-prompt">{card.prompt}</p>
            <div className="workflow-card-foot">
              <Btn size="sm" variant="secondary" onClick={() => copy(card.title, card.prompt)} icon={copied === card.title ? 'check' : 'copy'}>{copied === card.title ? 'Copied' : 'Copy prompt'}</Btn>
            </div>
          </article>
        ))}
      </div>
      <BulkRunsPanel userRole={userRole} />
    </main>
  );
}

/**
 * The one inbox state whose cure is re-entering credentials.
 *
 * 'error' is a connection that failed: a bad app password, an IMAP host that
 * stopped answering, an OAuth refresh that came back invalid_grant. Those rows
 * get Reconnect instead of the "check connection" button, which can only ever
 * confirm what the badge already said.
 *
 * There is deliberately NO branch for 'revoked' here, and no "Expired" badge
 * anywhere in this file any more. 'revoked' cannot reach this list: all three
 * writers of it (inboxes/[id], workspaces/[id], user/delete-account) set
 * deleted_at in the same update, and every query behind this page filters
 * `.is('deleted_at', null)`. Checked against production on 2026-09-08: 40 rows
 * carry status 'revoked' and every one of them is soft-deleted, against 356
 * live inboxes. The failures that actually mean "this credential stopped
 * working", including the Gmail token refresh, write 'error'. A revoked row
 * that somehow arrived would fall through to the neutral badge that prints the
 * raw status, which is honest about not knowing rather than inventing a state
 * name for it.
 *
 * onReconnect (App.jsx's onReconnectInbox) branches on the inbox's transport,
 * not on its status: an IMAP row re-opens the connect form it was created
 * with, an OAuth row goes to /auth/gmail or /auth/outlook.
 */
function needsReconnect(ib) {
  return ib.status === 'error' || inboxRowHealth(ib) === 'reconnect_required';
}

/**
 * The mcp-server's rule (src/lib/inboxes/health.ts) on a dashboard inbox
 * object. Catches the case `status` alone misses: an 'active' row whose
 * password the mail server refused, which AI clients are told needs
 * reconnecting and which used to show a green "Connected" here.
 */
function inboxRowHealth(ib) {
  return inboxHealth({ provider: ib.provider, status: ib.status, last_error: ib.lastError });
}

/** 'active' on the row, but the server refused its password. */
export function loginRefused(ib) {
  return ib.status === 'active' && inboxRowHealth(ib) === 'reconnect_required';
}

// `businessShaped` is computed ONCE in App.jsx (isBusinessShapedWorkspace) and
// handed here and to the ConnectModal as the same boolean, so the cap notice
// and the modal's panel cannot classify one workspace two ways. It only changes
// anything at the Free cap, where inboxCapOffer widens Personal alone to
// Personal and Pro.
/**
 * "Reconnect not working?" on the Inboxes error banner. It opens the contact
 * form on the connect topic, naming the provider when every errored inbox
 * shares one.
 */
export function reconnectSupportHref(erroredInboxes) {
  const providers = [...new Set(erroredInboxes.map(ib => ib.provider).filter(Boolean))];
  return supportContactHref(providers.length === 1 ? providers[0] : null, null);
}

function MailboxActions({ label, checking, actions }) {
  const trigger = useRef(null);
  const menu = useRef(null);
  const [start, setStart] = useState(null);
  const close = () => {
    setStart(null);
    trigger.current.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!start) return;
    const popup = menu.current;
    const button = trigger.current;
    // The table clips its corners. Use the browser top layer where available.
    if (popup.showPopover) {
      popup.popover = "manual";
      popup.showPopover();
    }
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const below = anchor.bottom + 6;
      const above = anchor.top - popup.offsetHeight - 6;
      const top = below + popup.offsetHeight <= window.innerHeight - 8 ? below : above;
      popup.style.top = Math.max(8, top) + 'px';
      popup.style.left = Math.max(8, anchor.right - popup.offsetWidth) + 'px';
    };
    const dismiss = event => {
      if (!popup.contains(event.target) && !button.contains(event.target)) setStart(null);
    };
    place();
    const items = popup.querySelectorAll('button');
    items[start === 'last' ? items.length - 1 : 0].focus({ preventScroll: true });
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      popup.hidePopover?.();
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [start]);

  const navigate = event => {
    if (event.key === 'Tab') return close();
    if (isKey(event, 'Escape')) {
      event.stopPropagation();
      return close();
    }
    const items = [...menu.current.querySelectorAll('button')];
    const current = items.indexOf(event.target);
    const next = { ArrowDown: current + 1, ArrowUp: current - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next == null) return;
    event.preventDefault();
    items[(next + items.length) % items.length].focus();
  };

  return (
    <>
      <button type="button" ref={trigger} className="btn btn-ghost btn-sm mailbox-more"
        aria-haspopup="menu" aria-expanded={Boolean(start)} aria-label={label} title={label}
        aria-busy={checking}
        onClick={() => setStart(start ? null : 'first')}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          setStart(event.key === 'ArrowUp' ? 'last' : 'first');
        }}>
        {checking ? <span className="btn-spinner" /> : (
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
            <circle cx="3" cy="10" r="2"/><circle cx="10" cy="10" r="2"/><circle cx="17" cy="10" r="2"/>
          </svg>
        )}
      </button>
      {start && (
        <div ref={menu} className="mailbox-menu" role="menu" aria-label={label} onKeyDown={navigate}>
          {actions.filter(Boolean).map(action => (
            <button key={action.label} type="button" role="menuitem" tabIndex={-1}
              className={action.destructive ? 'mailbox-remove' : undefined}
              aria-disabled={action.disabled} title={action.title}
              onClick={() => {
                if (action.disabled) return;
                close();
                action.run();
              }}>
              <Icon name={action.icon} /> {action.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function InboxesPage({ repairId = null, taskView = false, inboxes, planLimits, stripePrices = null, businessShaped = false, onConnect, onRemove, onSwapParked, onReconnect, onCheck, onSaveSignature, onSaveSenderName, onSaveDraftEditorHidden, onConnectionChanged, draftEditorRolledOut = false, draftEditorWorkspaceHidden = false, chatConfirmRolledOut = false, proFeatures = null, userRole, onGoToKeys, onContactSupport = null, hiddenInboxes = [], currentUserId = null, myInboxAccess = {}, showVisibilityControl = false, multiMember = false, onVisibilityChanged = null }) {
  const airDashboard = useAirDashboard();
  // The analytics window this plan buys. Every per-inbox call count on this
  // page is scoped to it server-side, so the label has to quote the same
  // number or the column silently means something different per plan.
  const historyDays = planLimits?.historyDays ?? 30;
  const t = useTranslations('dashboard');
  const { locale: appLocale } = useAppLocale();
  const inCurrency = usePriceText();
  // The cap notice's interval copy and its annual buy label live beside the
  // modal's, in dashboardChrome, so the two surfaces cannot word the same
  // choice differently. They are read inside UpgradeIntervalChoice,
  // SharedIntervalChoice and PlanCheckoutLink, which both surfaces share.
  // Count errored inboxes to conditionally show a page-level warning banner.
  // Same rule as the Reconnect button: 'error' rows and refused passwords.
  const erroredInboxes = inboxes.filter(ib => needsReconnect(ib) && !ib.parked);
  const erroredCount = erroredInboxes.length;
  // Parked inboxes (src/lib/billing/parking.ts) are listed, greyed, but do not
  // hold a slot under the cap: the same count the server's checkInboxLimit uses.
  // Other people's private inboxes (owner/admin only, metadata): listed under
  // the table with Disconnect as their only action. Removed locally the moment
  // a disconnect succeeds; the server refresh then drops them for good.
  const [removedHiddenIds, setRemovedHiddenIds] = useState([]);
  const hiddenList = (hiddenInboxes ?? []).filter(ib => !removedHiddenIds.includes(ib.id));
  // They still hold a slot under the cap, so they count here too.
  const activeCount = inboxes.filter(ib => !ib.parked).length + hiddenList.filter(ib => !ib.parked).length;

  // Determine if the workspace is at its inbox cap.
  const maxInboxes = planLimits?.maxInboxes ?? null; // null = unlimited
  const atInboxLimit = maxInboxes !== null && activeCount >= maxInboxes;
  // MONTHLY by default, and the notice buys monthly for anyone who does not
  // touch the choice: exactly what this CTA did before the choice existed.
  // Hoisted to the component body rather than kept inside the notice, because
  // the notice is rendered from a conditional IIFE and hooks cannot live there.
  const [capInterval, setCapInterval] = useState('month');
  // inbox object pending disconnect confirmation, or null
  const [confirmInbox, setConfirmInbox] = useState(null);
  // true while the DELETE API call is in flight
  const [disconnecting, setDisconnecting] = useState(false);
  // id of the inbox whose connection check is currently in flight, or null
  const [checkingId, setCheckingId] = useState(null);
  // inbox whose detail modal is open, or null
  const [detailInbox, setDetailInbox] = useState(() =>
    taskView && repairId ? inboxes.find(box => box.id === repairId && !box.parked) ?? null : null
  );
  const [initialTab, setInitialTab] = useState(null);

  // Route only to a visible row. The repair hint never authorizes a write
  // or starts provider OAuth without a second deliberate tap.
  useEffect(() => {
    if (!taskView) return;
    const url = new URL(window.location.href);
    const target = url.searchParams.get('repair');
    if (!target) return;
    url.searchParams.delete('repair');
    window.history.replaceState(window.history.state, '', url.href);
  }, [taskView]);

  // Keep the open detail modal in sync with refreshed inbox data (e.g. after a
  // connection check updates status) instead of showing a stale snapshot.
  const detailInboxLive = detailInbox
    ? (inboxes.find(ib => ib.id === detailInbox.id) ?? detailInbox)
    : null;
  // The settings side panel (InboxSettings.jsx). 'modal' only when the
  // rollback switch NEXT_PUBLIC_INBOX_SETTINGS_LEGACY=1 is set.
  const detailLayout = inboxSettingsLayout();
  const [chooseSendingInbox, setChooseSendingInbox] = useState(false);
  const sendingChoices = useRef(null);
  // A Settings link can identify the task without putting an address in the URL.
  const onlyInbox = inboxes.length === 1 ? inboxes[0] : null;
  useEffect(() => {
    if (!airDashboard) return;
    const openSending = () => {
      if (window.location.hash !== '#sending') return;
      if (onlyInbox) setDetailInbox(onlyInbox);
      else setChooseSendingInbox(true);
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    };
    openSending();
    window.addEventListener('hashchange', openSending);
    return () => window.removeEventListener('hashchange', openSending);
  }, [airDashboard, onlyInbox]);
  useEffect(() => {
    if (chooseSendingInbox) sendingChoices.current?.focus();
  }, [chooseSendingInbox]);
  const openDetail = (ib) => setDetailInbox(ib);
  const closeDetail = () => { setDetailInbox(null); setInitialTab(null); };


  // Viewers are read-only: checking, reconnecting and disconnecting an inbox
  // are operator actions the server refuses them (403 from /check and DELETE
  // /api/inboxes/[id], insufficient_role from the connect routes and OAuth
  // callbacks; lib/workspace/roles.ts). The buttons are shown disabled with
  // the reason instead of failing on click.
  const canManage = userRole !== 'viewer';
  // Disconnect, reconnect and settings are per mailbox (managesMailbox):
  // owner and admin on a company mailbox, the person who connected it on a
  // personal one. A member with "Can send" uses a company mailbox, but does
  // not run it. Checking the connection stays open to every operator.
  const canManageIb = (ib) => managesMailbox(ib, userRole, currentUserId);
  const manageNoteFor = (ib) => (canManageIb(ib)
    ? undefined
    : !canManage
      ? viewerNote
      : ib?.visibility === 'private'
        ? t('inboxes.personalOwnerOnlyNote')
        : t('inboxes.companyAdminOnlyNote'));
  // Swapping which inbox is parked changes what the workspace can reach, so
  // it is owner/admin only, as the server's /api/inboxes/swap-parked checks.
  const canSwap = Boolean(onSwapParked) && (userRole === 'owner' || userRole === 'admin');
  // parked inbox whose "Make active" dialog is open, or null
  const [swapInbox, setSwapInbox] = useState(null);
  const viewerNote = t('inboxes.viewerActionsNote');
  // Who can use each mailbox, at a glance (Business or a shared workspace;
  // a one-person workspace has nobody to hide a mailbox from).
  // A company mailbox you can only read (and draft in) says so (MCPE-3).
  const visibilityBadge = (ib) => (showVisibilityControl || multiMember) && (ib.visibility === 'private' || ib.visibility === 'company') ? (
    <span style={{ marginLeft: 8, verticalAlign: 'middle' }} data-visibility={ib.visibility}>
      <Badge tone="neutral">{ib.visibility === 'private' ? t('inboxes.visibility.private') : t('inboxes.visibility.company')}</Badge>
      {ib.visibility === 'company' && myInboxAccess?.[ib.id] === 'read' ? (
        <> <span data-access="read"><Badge tone="neutral">{t('inboxes.visibility.readOnly')}</Badge></span></>
      ) : null}
    </span>
  ) : null;
  const checkTitle = canManage ? t('inboxes.checkConnection') : viewerNote;

  const handleCheck = async (inbox) => {
    if (checkingId || !canManage) return;
    setCheckingId(inbox.id);
    try {
      await onCheck(inbox);
    } finally {
      setCheckingId(null);
    }
  };

  const handleDisconnectRequest = (inbox) => {
    if (!canManage || (!inbox.hiddenFromViewer && !canManageIb(inbox))) return;
    setConfirmInbox(inbox);
  };

  const handleDisconnectCancel = () => {
    if (!disconnecting) setConfirmInbox(null);
  };

  const handleDisconnectConfirm = async () => {
    if (!confirmInbox || disconnecting) return;
    setDisconnecting(true);
    try {
      await onRemove(confirmInbox.id);
      // onRemove resolves on success; App.jsx handles state update and toast.
      if (confirmInbox.hiddenFromViewer) setRemovedHiddenIds(ids => [...ids, confirmInbox.id]);
      setConfirmInbox(null);
    } catch {
      // onRemove rejects on API error; App.jsx already showed an error toast.
      // Leave the dialog open so the user sees the inbox is still connected.
    } finally {
      setDisconnecting(false);
    }
  };

  // At the cap this button does not connect anything: it opens the modal on its
  // upgrade panel. It stays, because a blocked user asking to add a mailbox is
  // the highest-intent click in the product and the panel converts well when
  // the intent is real. But it stops being the page's primary action, because
  // the cap notice above now carries the same offer with its price on it, and
  // two competing primary buttons where one of them silently means "buy" is
  // how a connect button becomes a bait-and-switch.
  const connectAction = taskView && atInboxLimit ? null : taskView && canManage ? (
    <div style={{ display: 'grid', gap: 8 }}>
      <Link className="btn btn-primary" href="/onboarding/mobile/inbox" prefetch={false}>
        <Icon name="plus" size={16} />{t('inboxes.connectInbox')}
      </Link>
      <Btn variant="secondary" onClick={() => onConnect('inboxes_page')}>{t('inboxes.advancedConnect')}</Btn>
    </div>
  ) : (
    <Btn variant={atInboxLimit ? "secondary" : "primary"} icon="plus" onClick={() => onConnect('inboxes_page')}>
      {t('inboxes.connectInbox')}
    </Btn>
  );
  // Same rule and same component as the Overview: a business-shaped workspace
  // with exactly one mailbox is invited, under the list, to add the others.
  // Counted off the live `inboxes` array, like the cap above.
  // Never for a viewer, who cannot connect one.
  const multiInbox = canManage ? multiInboxPromptVariant({ businessShaped, inboxCount: activeCount, atInboxLimit }) : null;

  // The same props the legacy modal takes.
  const detailProps = detailInboxLive ? {
    inbox: detailInboxLive,
    checking: checkingId === detailInboxLive.id,
    onClose: closeDetail,
    onReconnect: (ib) => { closeDetail(); onReconnect(ib); },
    onCheck: (ib) => handleCheck(ib),
    onDisconnect: (ib) => { closeDetail(); handleDisconnectRequest(ib); },
    onSaveSignature,
    onSaveSenderName,
    onSaveDraftEditorHidden,
    onConnectionChanged,
    draftEditorRolledOut,
    chatConfirmRolledOut,
    draftEditorWorkspaceHidden,
    proFeatures,
    canManageInbox: canManageIb(detailInboxLive),
    canCheck: canManage,
    manageNote: canManage ? manageNoteFor(detailInboxLive) : null,
    canManageReview: userRole !== 'viewer' && userRole !== 'member',
    historyDays,
    visibilityEditable: (showVisibilityControl || multiMember)
      && userRole !== 'viewer' && Boolean(currentUserId) && detailInboxLive.ownerUserId === currentUserId
      && (detailInboxLive.visibility !== 'company' || userRole === 'owner' || userRole === 'admin'),
    onVisibilityChanged,
  } : null;
  return (
    <div className={airDashboard ? "page air-mailboxes" : "page"}>
      <PageHeader
        title={t('inboxes.title')}
        sub={
          maxInboxes !== null
            ? (maxInboxes === 1
                ? t('inboxes.subWithCountSingular', { count: activeCount, max: maxInboxes })
                : t('inboxes.subWithCount', { count: activeCount, max: maxInboxes }))
            : t('inboxes.sub')
        }
        action={connectAction}
      />

      {/* The offer, kept on the page instead of only inside the modal.
          ─────────────────────────────────────────────────────────────────────
          WHY THIS EXISTS. The inbox cap already had a good upgrade panel: it
          names the price and links straight at Stripe. But it lived only
          inside the connect modal, so it was destroyed by the Escape key and
          could only ever be seen by someone in the act of being refused. The
          48-hour record of the cap shows what that costs. Eleven of the
          thirteen workspaces that hit it were shown the price a median of 24
          seconds after connecting their FIRST mailbox, before a single tool
          call had been made from it; five of the thirteen never made one at
          all. Nobody buys a second mailbox before the first one has done
          anything. The one workspace that did buy had seen the panel once at
          that useless moment, ignored it, gone away and actually used the
          product, and bought seven seconds into a SECOND exposure that landed
          after the value did.

          So the panel is not what is broken; its timing is, and a modal cannot
          fix its own timing because it only ever appears when the user asks to
          be refused. This notice is the offer with the timing taken off it: it
          sits on the page the user comes back to after using the product, and
          it is still there on the visit where wanting a second mailbox has
          become a real thought rather than a reflex.

          It stands where the "1 of 1 used" progress bar deliberately stops
          rendering, which until now left the moment of being AT the cap as the
          one moment the page said nothing about the cap at all.

          NO PAYWALL BEACON HERE, ON PURPOSE. `paywall_reached` is not deduped
          server-side; only a per-modal-open guard on the client holds it down.
          Firing it from a passive notice would book a row on every render of
          this page and inflate the exact denominator that made this problem
          visible. A notice sitting on a page is also not the event that stage
          means: nobody asked for anything and nothing was refused. What this
          surface does is fully readable in `checkout_started` either way. */}
      {!taskView && atInboxLimit && maxInboxes !== null && (() => {
        // Same rule as the modal's panel, from the same module, so the two
        // surfaces can never quote different plans for the same block.
        //
        // For a business-shaped workspace at the Free cap that is TWO plans
        // (Pro, recommended and filled, then Personal, outlined), and this
        // notice puts a buy button on each, in the rule's order, under one
        // interval choice. Everything below maps
        // over `offer.offers`, which has exactly one entry in every other
        // case, so the single-plan notice is the same code with one button.
        const offer = inboxCapOffer(maxInboxes, { businessShaped, seatPricing: Boolean(stripePrices?.pro?.perPerson) });
        // Founder keys for Business while the founder price is open.
        const capCopy = founderCapCopy(offer, stripePrices);
        // Null when annual cannot be sold for this plan, in which case the
        // notice keeps the monthly-only shape it has always had.
        const annual = annualOfferForPlan(stripePrices, offer.plan);
        const annualByPlan = Object.fromEntries(
          offer.offers.map(o => [o.plan, annualOfferForPlan(stripePrices, o.plan)])
        );
        return (
          <div className={airDashboard ? "mailbox-offer" : undefined} style={airDashboard ? undefined : {
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            padding: '14px 16px',
            marginBottom: 12,
            background: 'var(--brand-soft)',
            border: '1px solid rgba(37,71,229,0.18)',
            borderRadius: 10,
          }}>
            {!airDashboard && <Icon name="zap" size={16} color="var(--brand)" />}
            <div className={airDashboard ? "mailbox-copy" : undefined} style={{ flex: '1 1 260px', minWidth: 0 }}>
              <div role={airDashboard ? "heading" : undefined} aria-level={airDashboard ? 2 : undefined} style={airDashboard ? undefined : {
                fontFamily: 'var(--font-sans)',
                fontSize: 13.5,
                fontWeight: 600,
                color: 'var(--fg-1)',
                marginBottom: 2,
              }}>
                {t('inboxes.capTitle')}
              </div>
              <div style={airDashboard ? undefined : {
                fontFamily: 'var(--font-sans)',
                fontSize: 12.5,
                color: 'var(--fg-3)',
                lineHeight: 1.5,
              }}>
                {inCurrency(t(capCopy.noticeBodyKey))}
              </div>
              <ProPriceAppNotice plans={offer.offers.map(o => o.plan)} style={{ marginTop: 6 }} />
              <FounderPriceNote founder={capCopy.founder} size="sm" />
              {/* The same choice, in the same words, as the modal's panel.
                  Renders nothing when the plan has no yearly price. */}
              {!offer.dual && annual && (
                <div style={{ marginTop: 10 }}>
                  <UpgradeIntervalChoice
                    offer={annual}
                    value={capInterval}
                    onChange={setCapInterval}
                    size="sm"
                  />
                </div>
              )}
              {/* Two plans, one interval choice over both buy buttons. It is
                  price-free (two plans have two prices) and renders nothing
                  unless BOTH can be bought yearly; each button then quotes its
                  own annual total. Still Monthly until somebody picks. */}
              {offer.dual && (
                <div style={{ marginTop: 10, display: 'flex' }}>
                  <SharedIntervalChoice
                    annualOffers={offer.offers.map(o => annualByPlan[o.plan])}
                    value={capInterval}
                    onChange={setCapInterval}
                    size="sm"
                  />
                </div>
              )}
              {/* Black Week: the buttons carry no amount on annual, so each
                  plan's first-year and renewal price is stated here. */}
              {offer.dual && capInterval === 'year' && offer.offers.some(o => annualByPlan[o.plan]?.firstYear) && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {offer.offers.filter(o => annualByPlan[o.plan]?.firstYear).map(o => (
                    <div key={o.plan}>
                      <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600, color: 'var(--fg-2)', marginBottom: 2 }}>
                        {planDisplayName(o.plan)}
                      </div>
                      <SeasonalOfferNote offer={annualByPlan[o.plan]?.firstYear} size="sm" />
                    </div>
                  ))}
                </div>
              )}
            </div>
            {/* Wraps: with two buy buttons this row is about 480px of nowrap
                labels, and the notice is narrower than that on a phone. */}
            <div
              data-cap-offer={offer.dual ? 'dual' : 'single'}
              style={airDashboard ? undefined : { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: offer.dual ? 8 : 4 }}
            >
              {/* Locale-aware Link, unlike the checkout CTA below: /pricing is
                  an ordinary page with no side effects, so prefetching it is
                  free, and a Norwegian user belongs on /nb/pricing.

                  It carries the offer, too. /pricing preselects ANNUAL by
                  design, so a bare '/pricing' would answer the "$5 a month"
                  this notice just quoted with a Personal card reading "$4 a
                  month, billed $48/year". The plan and the interval below are
                  exactly what is on screen here, including the interval the
                  user picked in the control above, so the page they land on
                  opens on the same offer they were reading. */}
              <Link
                href={pricingCompareHref(offer.plan, capInterval === 'year')}
                className={airDashboard ? "mailbox-compare" : undefined}
                style={airDashboard ? undefined : {
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: 32,
                  padding: '0 10px',
                  color: 'var(--fg-2)',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 12.5,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {t('inboxes.capCompare')}
                {airDashboard && <Icon name="chevron" size={14} />}
              </Link>
              {/* Must stay a plain <a> to an API path: a next/link prefetch
                  would open Stripe Checkout sessions for people who never
                  clicked. Same contract as the modal's CTA, and the same
                  component, which keeps that contract in one place. One button
                  per offered plan, in the rule's order. */}
              {offer.offers.map(o => (
                <PlanCheckoutLink
                  key={o.plan}
                  block={airDashboard}
                  plan={o.plan}
                  planName={planDisplayName(o.plan)}
                  monthlyLabel={
                    capCopy.founder && o.plan === 'pro'
                      ? t(capCopy.noticeCtaKey, { price: formatAmountCents(capCopy.founder.monthlyCents) })
                      : t(o.noticeCtaKey)
                  }
                  annualOffer={annualByPlan[o.plan]}
                  interval={capInterval}
                  variant={offer.dual && !o.recommended ? 'secondary' : 'primary'}
                  size="sm"
                />
              ))}
            </div>
            {/* Only at the Free cap, where the button opens a new
                subscription. Above it the click is usually an in-place plan
                change, which the 14-day refund does not cover. */}
            {(maxInboxes ?? 1) <= 1 && (
              <CheckoutReassurance locale={appLocale} align="right" style={{ flexBasis: '100%' }} />
            )}
          </div>
        );
      })()}

      {/* Plan usage indicator: shown when not at limit but limit exists */}
      {(!atInboxLimit || taskView) && maxInboxes !== null && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          color: 'var(--fg-3)',
        }}>
          <div style={{
            width: 80,
            height: 4,
            background: 'var(--bg-sunken)',
            borderRadius: 2,
            overflow: 'hidden',
          }}>
            <div style={{
              height: '100%',
              width: `${Math.min(100, (activeCount / maxInboxes) * 100)}%`,
              background: activeCount / maxInboxes >= 0.8 ? 'var(--amber-500, #f59e0b)' : 'var(--brand)',
              borderRadius: 2,
              transition: 'width 0.3s',
            }} />
          </div>
          <span>{maxInboxes === 1 ? t('inboxes.usedSingular', { count: activeCount, max: maxInboxes }) : t('inboxes.usedPlural', { count: activeCount, max: maxInboxes })}</span>
        </div>
      )}

      {/* Banner shown when one or more inboxes need reconnection */}
      {erroredCount > 0 && (
        <div className={airDashboard ? "mailbox-warning" : undefined} style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "12px 16px",
          marginBottom: 12,
          background: "var(--red-100)",
          border: "1px solid rgba(229,72,77,0.25)",
          borderRadius: 10,
          fontFamily: "var(--font-sans)",
          fontSize: 13.5,
          color: "var(--red-700)",
        }}>
          <Icon name={airDashboard ? "alert-triangle" : "zap"} size={15} color="var(--red-700)" />
          <span>
            {erroredCount === 1
              ? t('inboxes.errorBannerOne')
              : t('inboxes.errorBannerMany', { count: erroredCount })}
          </span>
          <a
            href={reconnectSupportHref(erroredInboxes)}
            onClick={(e) => {
              // The help center opens in place (App switches sections); a
              // modified click is left to the browser.
              if (!onContactSupport || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onContactSupport(e.currentTarget.getAttribute('href'));
            }}
            style={{ marginLeft: 'auto', color: 'var(--red-700)', textDecoration: 'underline', whiteSpace: 'nowrap' }}
          >
            {t('inboxes.errorBannerSupport')}
          </a>
        </div>
      )}

      {chooseSendingInbox && inboxes.length > 0 && (
        <h2 ref={sendingChoices} tabIndex={-1} className="mailbox-choose">{t('inboxes.settings.chooseInbox')}</h2>
      )}
      <div className="card">
        {inboxes.length > 0 ? (
          <>
          <div className={airDashboard ? "mailbox-list" : "tbl-wrap inbox-table-wrap"}>
          <table className="tbl">
            <thead>
              <tr>
                <th>{t(airDashboard ? 'inboxes.colInbox' : 'inboxes.colLabel')}</th>
                {!airDashboard && <th>{t('inboxes.colAddress')}</th>}
                <th>{t('inboxes.colProvider')}</th>
                <th>{t('inboxes.colStatus')}</th>
                <th>{t('inboxes.colCalls', { days: historyDays })}</th>
                <th className="right">{airDashboard ? t('inboxes.colActions') : ""}</th>
              </tr>
            </thead>
            <tbody>
              {inboxes.map(ib => (
                <tr
                  key={ib.id}
                  onClick={() => openDetail(ib)}
                  // The modal this opens holds the signature editor, which is
                  // fetched on demand. Pointing at or tabbing to the row is
                  // the earliest sign it is wanted, so start the fetch here
                  // and the click finds it loaded.
                  onMouseEnter={warmSignatureEditor}
                  onFocus={warmSignatureEditor}
                  style={{ cursor: 'pointer' }}
                  {...(!airDashboard && {
                    tabIndex: 0,
                    role: 'button',
                    'aria-label': t('inboxes.detail.openAria', { label: ib.label }),
                    onKeyDown: e => { if (isKey(e, 'Enter') || e.key === ' ') { e.preventDefault(); openDetail(ib); } },
                  })}
                  className={ib.parked ? 'inbox-row-parked' : undefined}
                >
                  <td>
                    <strong style={{ fontWeight: 600 }}>{ib.label}</strong>
                    {visibilityBadge(ib)}
                    {airDashboard && <span className="mailbox-address">{ib.address}</span>}
                  </td>
                  {!airDashboard && <td className="mono">{ib.address}</td>}
                  <td>
                    <span style={{ display:"inline-flex", alignItems:"center", gap:8 }}>
                      <ProviderLogo kind={ib.provider} size={18} />
                      <span style={{ color:"var(--fg-2)" }}>{PROVIDER_LABELS[ib.provider] ?? ib.provider}</span>
                    </span>
                  </td>
                  <td>
                    {ib.parked ? (
                      <div>
                        <Badge tone="neutral">{t('inboxes.statusParked')}</Badge>
                        <div style={{ marginTop: 4, fontSize: 11, color: "var(--fg-3)", maxWidth: 220, lineHeight: 1.4 }}>
                          {t('inboxes.parkedNote')}
                        </div>
                      </div>
                    ) : null}
                    {airDashboard && !ib.parked && !['active', 'pending', 'error'].includes(ib.status) && <Badge tone="neutral">{ib.status}</Badge>}
                    {!ib.parked && ib.status === "active" && !loginRefused(ib) ? <Badge tone="live" dot="live">{t('inboxes.statusConnected')}</Badge> : null}
                    {!ib.parked && ib.status === "pending" ? <Badge tone="neutral">{t('inboxes.statusPending')}</Badge>               : null}
                    {!ib.parked && (ib.status === "error" || loginRefused(ib)) ? (
                      <div>
                        <Badge tone="red" dot="red">{loginRefused(ib) ? t('inboxes.statusNeedsReconnect') : t('inboxes.statusError')}</Badge>
                        {ib.lastError ? (
                          <div style={{
                            marginTop: 4,
                            fontSize: 11,
                            color: "var(--red-700)",
                            maxWidth: 220,
                            lineHeight: 1.4,
                            fontFamily: "var(--font-sans)",
                          }}>
                            {lastErrorForDisplay(ib.lastError)}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                  <td className="mono">
                    {airDashboard && <span className="mailbox-count-label">{t('inboxes.colCalls', { days: historyDays })} </span>}
                    {ib.calls.toLocaleString()}
                  </td>
                  <td className="right" onClick={e => e.stopPropagation()}>
                    {airDashboard ? (
                      <div className="mailbox-actions">
                        <Btn variant="secondary" size="sm" className="mailbox-details" onClick={() => openDetail(ib)}
                          aria-label={t('inboxes.detail.openAria', { label: ib.label })}>
                          {t('inboxes.viewDetails')} <Icon name="chevron" size={14} />
                        </Btn>
                        <MailboxActions label={t('inboxes.colActions') + ' — ' + ib.address}
                          checking={checkingId === ib.id}
                          actions={[
                            detailLayout === 'panel' && hasSendingSettings(ib, onSaveSignature) && {
                              label: t(ib.sendingRuleV2 ? 'approvals.mode.rule' : 'approvals.mode.label'), icon: 'shield',
                              run: () => { setInitialTab('review'); openDetail(ib); },
                            },
                            ib.parked && canSwap && {
                              label: t('inboxes.makeActive'), icon: 'check', run: () => setSwapInbox(ib),
                            },
                            needsReconnect(ib) ? {
                              label: t('inboxes.reconnect'), icon: 'refresh', disabled: !canManageIb(ib),
                              title: manageNoteFor(ib), run: () => onReconnect(ib),
                            } : {
                              label: t('inboxes.checkConnection'), icon: 'refresh', disabled: !canManage || Boolean(checkingId),
                              title: checkTitle, run: () => handleCheck(ib),
                            },
                            canManageIb(ib) && {
                              label: t('inboxes.detail.disconnect'), icon: 'trash', destructive: true,
                              title: t('inboxes.disconnectInbox'), run: () => handleDisconnectRequest(ib),
                            },
                          ]}
                        />
                      </div>
                    ) : <>
                      {ib.parked && canSwap ? (
                        <Btn variant="secondary" size="sm" onClick={() => setSwapInbox(ib)}>
                          {t('inboxes.makeActive')}
                        </Btn>
                      ) : null}
                      {needsReconnect(ib) ? (
                        <Btn
                          variant="secondary"
                          size="sm"
                          icon="refresh"
                          disabled={!canManageIb(ib)}
                          title={manageNoteFor(ib)}
                          onClick={() => onReconnect(ib)}
                        >
                          {t('inboxes.reconnect')}
                        </Btn>
                      ) : (
                        <Btn
                          variant="ghost"
                          size="sm"
                          icon="refresh"
                          className={checkingId === ib.id ? "is-checking" : ""}
                          disabled={!canManage || checkingId === ib.id}
                          aria-label={t('inboxes.checkConnection')}
                          title={checkTitle}
                          onClick={() => handleCheck(ib)}
                        />
                      )}
                      {canManageIb(ib) ? (
                        <Btn
                          variant="ghost"
                          size="sm"
                          icon="trash"
                          aria-label={t('inboxes.disconnectInbox')}
                          onClick={() => handleDisconnectRequest(ib)}
                        />
                      ) : null}
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {!airDashboard && <div className="inbox-list-mobile">
            {inboxes.map(ib => {
              const refused = loginRefused(ib);
              const isError = ib.status === 'error' || refused;
              const canReconnect = needsReconnect(ib);
              const status = ib.parked ? <Badge tone="neutral">{t('inboxes.statusParked')}</Badge>
                : refused ? <Badge tone="red" dot="red">{t('inboxes.statusNeedsReconnect')}</Badge>
                : ib.status === 'active' ? <Badge tone="live" dot="live">{t('inboxes.statusConnected')}</Badge>
                : ib.status === 'pending' ? <Badge tone="neutral">{t('inboxes.statusPending')}</Badge>
                : isError ? <Badge tone="red" dot="red">{t('inboxes.statusError')}</Badge>
                : <Badge tone="neutral">{ib.status}</Badge>;
              return (
                <article
                  className={ib.parked ? 'inbox-mobile-card inbox-row-parked' : 'inbox-mobile-card'}
                  key={ib.id}
                  onClick={() => openDetail(ib)}
                  onMouseEnter={warmSignatureEditor}
                  onFocus={warmSignatureEditor}
                  tabIndex={0}
                  role="button"
                  aria-label={t('inboxes.detail.openAria', { label: ib.label })}
                  onKeyDown={e => { if (isKey(e, 'Enter') || e.key === ' ') { e.preventDefault(); openDetail(ib); } }}
                >
                  <div className="inbox-mobile-card-top">
                    <div className="inbox-mobile-identity">
                      <strong>{ib.label}{visibilityBadge(ib)}</strong>
                      <span className="mono">{ib.address}</span>
                    </div>
                    {status}
                  </div>
                  <div className="inbox-mobile-meta">
                    <span><ProviderLogo kind={ib.provider} size={16} /> {PROVIDER_LABELS[ib.provider] ?? ib.provider}</span>
                    <span>{ib.calls.toLocaleString()} calls</span>
                  </div>
                  {ib.parked ? <p className="inbox-mobile-parked">{t('inboxes.parkedNote')}</p> : null}
                  {!ib.parked && isError && ib.lastError ? <p className="inbox-mobile-error">{lastErrorForDisplay(ib.lastError)}</p> : null}
                  <div className="inbox-mobile-actions" onClick={e => e.stopPropagation()}>
                    <Btn variant="secondary" size="sm" onClick={() => openDetail(ib)}>View details</Btn>
                    {ib.parked && canSwap ? (
                      <Btn variant="secondary" size="sm" onClick={() => setSwapInbox(ib)}>{t('inboxes.makeActive')}</Btn>
                    ) : null}
                    {canReconnect ? (
                      <Btn variant="secondary" size="sm" icon="refresh" disabled={!canManageIb(ib)} title={manageNoteFor(ib)} onClick={() => onReconnect(ib)}>{t('inboxes.reconnect')}</Btn>
                    ) : (
                      <Btn variant="ghost" size="sm" icon="refresh" className={checkingId === ib.id ? 'is-checking' : ''} disabled={!canManage || checkingId === ib.id} title={checkTitle} onClick={() => handleCheck(ib)}>{t('inboxes.checkConnection')}</Btn>
                    )}
                    {canManageIb(ib) ? (
                      <Btn variant="ghost" size="sm" icon="trash" aria-label={t('inboxes.disconnectInbox')} onClick={() => handleDisconnectRequest(ib)}>{t('inboxes.detail.disconnect')}</Btn>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>}
          </>
        ) : (
          <div className="empty">
            <div className="ico"><Icon name="inbox" size={20} /></div>
            <h3>{t('inboxes.emptyTitle')}</h3>
            <p>{t('inboxes.emptyDesc')}</p>
            {!taskView && <div style={{ marginTop: 8 }}>
              <Btn variant="primary" icon="plus" onClick={() => onConnect('inboxes_page')}>{t('inboxes.connectInbox')}</Btn>
            </div>}
            {/* Closing the connect modal landed the user here, where the only
                control reopened the modal they had just backed out of. Anyone
                who left because they needed to go and generate an app password,
                or wanted to see what they were setting up first, had no way
                forward and nothing else to look at. The two things they most
                likely wanted next are their MCP URL and the client setup
                guides, so both are reachable from here. */}
            {!taskView && <div style={{
              marginTop: 20,
              paddingTop: 16,
              borderTop: '1px solid var(--border-1)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
            }}>
              <span style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)' }}>
                {t('inboxes.emptyAltLead')}
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                {onGoToKeys && (
                  <Btn variant="secondary" size="sm" icon="key" onClick={onGoToKeys}>
                    {t('inboxes.emptyViewKeys')}
                  </Btn>
                )}
                <a
                  href="/docs"
                  className="btn btn-secondary btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  {t('inboxes.emptyReadDocs')}
                </a>
              </div>
            </div>}
          </div>
        )}
      </div>

      {hiddenList.length > 0 && (
        <HiddenInboxesSection
          inboxes={hiddenList}
          canManage={canManage}
          onDisconnect={(ib) => handleDisconnectRequest({ ...ib, hiddenFromViewer: true })}
          t={t}
        />
      )}

      {!taskView && multiInbox && <MultiInboxInvite variant={multiInbox} placement="inboxes" onConnect={onConnect} />}

      {/* Inbox settings: the side panel, or the legacy modal on rollback */}
      {detailInboxLive && detailLayout === 'panel' && (
        <InboxSettingsPanel {...detailProps} initialTab={initialTab} />
      )}
      {detailInboxLive && detailLayout === 'modal' && (
        <InboxDetailModal
          inbox={detailInboxLive}
          checking={checkingId === detailInboxLive.id}
          onClose={() => setDetailInbox(null)}
          onReconnect={(ib) => { setDetailInbox(null); onReconnect(ib); }}
          onCheck={(ib) => handleCheck(ib)}
          onDisconnect={(ib) => { setDetailInbox(null); handleDisconnectRequest(ib); }}
          onSaveSignature={onSaveSignature}
          onSaveSenderName={onSaveSenderName}
          onSaveDraftEditorHidden={onSaveDraftEditorHidden}
          onConnectionChanged={onConnectionChanged}
          draftEditorRolledOut={draftEditorRolledOut}
          chatConfirmRolledOut={chatConfirmRolledOut}
          draftEditorWorkspaceHidden={draftEditorWorkspaceHidden}
          proFeatures={proFeatures}
          canManageInbox={canManageIb(detailInboxLive)}
          canCheck={canManage}
          manageNote={canManage ? manageNoteFor(detailInboxLive) : null}
          // The review gate is owner/admin-only (lib/workspace/roles.ts).
          canManageReview={userRole !== 'viewer' && userRole !== 'member'}
          historyDays={historyDays}
          visibilityEditable={
            // Business, or any workspace with more than one member (a
            // downgraded team can still change it).
            (showVisibilityControl || multiMember)
            && userRole !== 'viewer' && Boolean(currentUserId) && detailInboxLive.ownerUserId === currentUserId
            // Only owner and admins turn a company mailbox back into a
            // personal one (MCPE-4); the person who connected it can always
            // hand a personal one to the company.
            && (detailInboxLive.visibility !== 'company' || userRole === 'owner' || userRole === 'admin')
          }
          onVisibilityChanged={onVisibilityChanged}
        />
      )}

      {/* Disconnect confirmation dialog */}
      {swapInbox && (
        <SwapParkedDialog
          inbox={swapInbox}
          activeInboxes={inboxes.filter(ib => !ib.parked)}
          maxInboxes={maxInboxes}
          onSwap={onSwapParked}
          onClose={() => setSwapInbox(null)}
        />
      )}
      {confirmInbox && (
        <DisconnectDialog
          inbox={confirmInbox}
          disconnecting={disconnecting}
          onConfirm={handleDisconnectConfirm}
          onCancel={handleDisconnectCancel}
        />
      )}
    </div>
  );
}

/**
 * "Make active" on a parked inbox (src/lib/billing/parking.ts). At the plan's
 * cap the customer picks the active inbox that is parked in its place; with a
 * free slot there is nothing to pick. One swap a day per workspace, enforced
 * by /api/inboxes/swap-parked; a refusal is one line here.
 */
function SwapParkedDialog({ inbox, activeInboxes, maxInboxes, onSwap, onClose }) {
  const t = useTranslations('dashboard');
  const needsPick = maxInboxes !== null && activeInboxes.length >= maxInboxes;
  const [pick, setPick] = useState(needsPick && activeInboxes[0] ? activeInboxes[0].id : '');
  const [swapping, setSwapping] = useState(false);
  const [error, setError] = useState(null);

  const handleConfirm = async () => {
    if (swapping) return;
    if (needsPick && !pick) return;
    setSwapping(true);
    setError(null);
    const result = await onSwap(inbox.id, needsPick ? pick : null);
    setSwapping(false);
    if (result?.ok) {
      onClose();
      return;
    }
    if (result?.error === 'swap_limit' && result.nextSwapAt) {
      setError(t('inboxes.swapDialog.errorLimit', { time: new Date(result.nextSwapAt).toLocaleString() }));
    } else {
      setError(t('inboxes.swapDialog.errorFailed'));
    }
  };

  return (
    <div className="scrim" onClick={swapping ? undefined : onClose}>
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ width: 420 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="swap-dialog-title"
      >
        <div className="modal-h">
          <h2 id="swap-dialog-title" style={{ margin: 0 }}>
            {t('inboxes.swapDialog.title', { label: inbox.label })}
          </h2>
          <div className="sub" style={{ marginTop: 4 }}>
            {needsPick ? t('inboxes.swapDialog.pickLead') : t('inboxes.swapDialog.freeSlot')}
          </div>
        </div>
        <div className="modal-body">
          {needsPick ? (
            <label style={{ display: 'block', marginBottom: 16 }}>
              <span style={{ display: 'block', fontSize: 12.5, color: 'var(--fg-2)', marginBottom: 6 }}>
                {t('inboxes.swapDialog.pickLabel')}
              </span>
              <select
                className="input"
                value={pick}
                onChange={e => setPick(e.target.value)}
                disabled={swapping}
                data-testid="swap-pick"
              >
                {activeInboxes.map(ib => (
                  <option key={ib.id} value={ib.id}>{ib.label} ({ib.address})</option>
                ))}
              </select>
            </label>
          ) : null}
          <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--fg-3)' }}>{t('inboxes.swapDialog.onceADay')}</p>
          {error ? (
            <p role="alert" data-testid="swap-error" style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--red-700)' }}>{error}</p>
          ) : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Btn variant="secondary" onClick={onClose} disabled={swapping}>
              {t('inboxes.swapDialog.cancel')}
            </Btn>
            <Btn variant="primary" onClick={handleConfirm} disabled={swapping || (needsPick && !pick)}>
              {swapping ? t('inboxes.swapDialog.swapping') : t('inboxes.swapDialog.confirm')}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

function DisconnectDialog({ inbox, disconnecting, onConfirm, onCancel }) {
  const t = useTranslations('dashboard');
  return (
    <div className="scrim" onClick={onCancel}>
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ width: 420 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="disconnect-dialog-title"
      >
        {/* Header */}
        <div className="modal-h">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h2 id="disconnect-dialog-title" style={{ margin: 0 }}>
                {t('inboxes.disconnectDialog.title')}
              </h2>
              <div className="sub" style={{ marginTop: 4 }}>
                {t('inboxes.disconnectDialog.sub')}
              </div>
            </div>
            <button
              onClick={onCancel}
              disabled={disconnecting}
              aria-label={t('inboxes.disconnectDialog.cancel')}
              style={{
                background: "transparent",
                border: "none",
                cursor: disconnecting ? "not-allowed" : "pointer",
                color: "var(--fg-3)",
                padding: 4,
                flexShrink: 0,
                lineHeight: 1,
                opacity: disconnecting ? 0.4 : 1,
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="modal-body">
          {/* Inbox identity summary */}
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "12px 14px",
            background: "var(--bg-sunken)",
            borderRadius: 10,
            marginBottom: 20,
          }}>
            <ProviderLogo kind={inbox.provider} size={22} />
            <div>
              <div style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, fontWeight: 600, color: "var(--fg-1)" }}>
                {inbox.label}
              </div>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--fg-3)", marginTop: 1 }}>
                {inbox.address}
              </div>
            </div>
          </div>

          <p style={{
            margin: "0 0 20px",
            fontFamily: "var(--font-sans)",
            fontSize: 13.5,
            color: "var(--fg-2)",
            lineHeight: 1.55,
          }}>
            {t('inboxes.disconnectDialog.body')}
          </p>

          {/* Actions */}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Btn variant="secondary" onClick={onCancel} disabled={disconnecting}>
              {t('inboxes.disconnectDialog.cancel')}
            </Btn>
            <Btn variant="danger" icon="trash" onClick={onConfirm} disabled={disconnecting}>
              {disconnecting ? t('inboxes.disconnectDialog.disconnecting') : t('inboxes.disconnectDialog.disconnect')}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * InboxDetailModal: a per-inbox diagnostic view.
 *
 * Surfaces the information needed to diagnose a broken connection without
 * digging through the audit log — authentication method, connection status,
 * when it was connected, the last successful MCP call, and the most recent
 * error — plus the actions to fix it (reconnect / check / disconnect).
 */
/**
 * Per-inbox signature editor (Phase 3). Edits the plain-text signature, the
 * enabled toggle, and the reply-mode selector. Saving any field stamps the
 * signature as a manual edit server-side (signature_source = 'manual'), which
 * pins it against the Gmail auto-import.
 *
 * The textarea seeds from signatureText; when only a Gmail-imported HTML value
 * exists (signatureHtml set, signatureText null) we surface an "imported from
 * Gmail" hint and seed the textarea from a light strip of that HTML so the user
 * starts from the imported content. We persist plain text only — the send path
 * derives the HTML half — so saving clears the stored HTML.
 */
function htmlToPlainSeed(html) {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    // Table cells count as block boundaries: signature layouts are usually
    // tables, and plain text has no columns.
    .replace(/<\/(p|div|tr|td|th|li|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Live preview of the signature, rendered exactly as it will appear in an
 * outgoing email. `html` is already sanitized (it comes from the editor's
 * getHTML() / sanitizeSignatureHtml output), so it is safe for
 * dangerouslySetInnerHTML — we never render raw editor markup. When the editor
 * content exceeds the sanitizer's 100KB cap, `tooBig` is set and we show a
 * graceful fallback instead of the body.
 *
 * The "in a reply" affordance shows the signature above a faux quoted line so
 * the user sees placement. Below it, a note reminds the user that some clients
 * (e.g. Gmail) image-block hosted images by default.
 */
function SignaturePreview({ html, tooBig, state = 'ready', t }) {
  const short = useShortCopy();
  return (
    <div className="sig-preview" aria-live="polite">
      <div className="sig-preview-label">{t('inboxes.detail.signature.previewTitle')}</div>
      <div className="sig-preview-surface">
        {state === 'loading' ? (
          /* The sanitiser is still being fetched, so there is no HTML that is
             safe to render yet. Two shimmer lines, not an empty body: empty
             is what an inbox with no signature looks like. */
          <div aria-busy="true" aria-label="Loading preview…">
            <span className="sk sk-h14" style={{ width: '55%' }} />
            <span className="sk sk-h14" style={{ width: '35%', marginTop: 8 }} />
          </div>
        ) : state === 'unavailable' ? (
          <div className="sig-preview-empty">
            Preview unavailable until the editor has loaded.
          </div>
        ) : tooBig ? (
          <div className="sig-preview-empty">
            {t('inboxes.detail.signature.previewTooLarge')}
          </div>
        ) : (
          <>
            <div
              className="sig-preview-body"
              // Safe: `html` is sanitizer output (getHTML()/sanitizeSignatureHtml).
              dangerouslySetInnerHTML={{ __html: html || '' }}
            />
            <div className="sig-preview-quote" aria-hidden>
              {t('inboxes.detail.signature.previewReplyQuote')}
            </div>
          </>
        )}
      </div>
      {!short && (
        <div className="sig-preview-note">
          {t('inboxes.detail.signature.imageNote')}
        </div>
      )}
    </div>
  );
}

/**
 * What stands where the signature editor will be while its code is fetched.
 *
 * It is the editor's own frame, inert: the same two mode tabs, the same row of
 * toolbar buttons, an empty writing area of the editor's minimum height, all
 * built from the editor's own CSS classes. That is deliberate. The editor's
 * height is not a constant (the toolbar wraps to a second row at the modal's
 * width, and to a third on a phone), so a box of a fixed height cannot reserve
 * the right space; the same elements under the same rules can. When the real
 * editor mounts it lands on the same pixels and nothing below it moves, for
 * any signature that fits the writing area's minimum height. A longer one
 * still grows the area, as it always has: its height cannot be known before
 * the sanitiser that is being waited for has run.
 *
 * A stored signature with a table opens in HTML source mode (the editor's
 * rule, mirrored here on the raw value only to pick a frame: nothing from the
 * stored HTML is rendered), so that case gets the source frame instead.
 *
 * Nothing in here is reachable: it is aria-hidden and every control is
 * disabled. signature-editor-inbox-switch.test.mjs holds it to the real
 * editor's tabs and toolbar, so the two cannot drift apart unnoticed.
 */
function SignatureEditorPlaceholder({ sourceMode, t }) {
  const inert = { type: 'button', disabled: true, tabIndex: -1 };
  return (
    <div className="sig-editor sig-editor--loading is-disabled" aria-hidden>
      <div className="sig-mode-tabs">
        <button {...inert} className={'sig-mode-tab' + (sourceMode ? '' : ' is-active')}>
          {t('inboxes.detail.signature.modeRich')}
        </button>
        <button {...inert} className={'sig-mode-tab' + (sourceMode ? ' is-active' : '')}>
          {t('inboxes.detail.signature.modeHtml')}
        </button>
      </div>
      {sourceMode ? (
        <div className="sig-html-source">
          {/* The box of .sig-html-textarea, written out rather than given that
              class, so nothing that looks for the real source textarea (the
              tests do, by that class) can mistake this for it. */}
          <textarea
            disabled
            readOnly
            tabIndex={-1}
            value=""
            style={{
              width: '100%', minHeight: 160, maxHeight: 320, padding: '10px 12px', border: 'none',
              resize: 'none', background: 'transparent', fontFamily: 'var(--font-mono, monospace)',
              fontSize: 12.5, lineHeight: 1.5, outline: 'none',
            }}
          />
          <div className="sig-editor-hint">
            {t('inboxes.detail.signature.htmlSourceTableHint')}
          </div>
        </div>
      ) : (
        <>
          <div className="sig-toolbar">
            <button {...inert} className="sig-tb-btn"><span style={{ fontWeight: 700 }}>B</span></button>
            <button {...inert} className="sig-tb-btn"><span style={{ fontStyle: 'italic' }}>I</span></button>
            <button {...inert} className="sig-tb-btn"><span style={{ textDecoration: 'underline' }}>U</span></button>
            <span className="sig-tb-sep" />
            <button {...inert} className="sig-tb-btn">H</button>
            <button {...inert} className="sig-tb-btn">&bull;</button>
            <button {...inert} className="sig-tb-btn">1.</button>
            <span className="sig-tb-sep" />
            <button {...inert} className="sig-tb-btn">&#8676;</button>
            <button {...inert} className="sig-tb-btn">&#8677;&#8676;</button>
            <button {...inert} className="sig-tb-btn">&#8677;</button>
            <span className="sig-tb-sep" />
            <button {...inert} className="sig-tb-btn">&#128279;</button>
            <label className="sig-tb-btn sig-tb-color">
              <span style={{ color: '#0b1020', fontWeight: 700 }}>A</span>
              <input type="color" value="#0b1020" disabled readOnly tabIndex={-1} />
            </label>
            <span className="sig-tb-sep" />
            <button {...inert} className="sig-tb-btn">🖼</button>
          </div>
          <div className="sig-content">
            {/* The writing area's own minimum: .sig-content .ProseMirror. */}
            <div style={{ minHeight: 120, boxSizing: 'border-box', padding: '10px 12px' }} />
          </div>
        </>
      )}
    </div>
  );
}

/** Order matters: this is the order the options are offered in. */
const REVIEW_MODES = ['off', 'chat', 'inline', 'dashboard'];

/** The modes that hold a send for a signed-in approver. 'chat' does not. */
export const HOLDING_REVIEW_MODES = ['inline', 'dashboard'];

/**
 * Resolves an inbox's review mode.
 *
 * `send_review_mode` is the new three-way column. Until every row has one,
 * fall back to the legacy `send_approval_required` boolean, which maps onto
 * the `dashboard` mode (its behaviour today: no card, decide in the dashboard).
 */
export function resolveReviewMode(inbox) {
  return resolveMode(inbox?.sendReviewMode, inbox?.sendApprovalRequired);
}

/**
 * "Review before sending" selector: off, chat, inline, dashboard.
 *
 * COPY RULE: do not write anything that claims the assistant "cannot" call a
 * tool. `_meta.ui.visibility` is a host UI hint, not an authorisation boundary
 * (docs/mcp-apps/contract.md §6) — a prompt-injected agent can reach anything
 * the review card can reach. The claim that IS true, and the only one made
 * here, is that nothing is delivered until a signed-in owner or admin approves
 * it in the browser, which holds in both `inline` and `dashboard`.
 */
/**
 * Shown while the fan-out brake holds one message from this inbox
 * (mcp-server/outbound-brakes.ts). Without it a held send looks like the
 * review setting failed. The limit itself is deliberately not named.
 */
export function FanoutHoldNotice({ until, provider = false }) {
  const t = useTranslations('dashboard');
  if (!until) return null;
  const end = new Date(until);
  // The page loads only holds that are still active.
  if (isNaN(end.getTime())) return null;
  const time = end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return (
    <div
      role="status"
      style={{
        fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)',
        background: 'var(--bg-sunken)', border: '1px solid var(--border-1)', borderRadius: 8, padding: '8px 10px', marginBottom: 10,
      }}
    >
      {t(provider ? 'approvals.mode.providerPause' : 'approvals.mode.fanoutHold', { time })}
    </div>
  );
}

export function ReviewModeSelector({ grouped = false, stored, value, onChange, disabled, lockedNote = null, chatRolledOut = false, showLabel = true }) {
  const short = useShortCopy();
  const t = useTranslations('dashboard');
  if (grouped) {
    const choice = choiceFor(value);
    const copy = key => t('approvals.mode.' + key);
    return (
      <div className="review-mode">
        {showLabel && <strong>{copy('rule')}</strong>}
        <div className="review-mode" role="radiogroup" aria-label={copy('rule')}>
          {choicesFor(stored, chatRolledOut).map(id => (
            <label key={id} className={`review-mode-option${choice === id ? ' is-active' : ''}`}>
              <input type="radio" name="send-review-mode" value={id} checked={choice === id}
                disabled={disabled}
                onChange={() => onChange(modeFor(id, stored === 'inline'))} />
              <span>
                <strong>{copy('rule_' + id)}</strong>
                <span>{copy(id === 'chat' && !chatRolledOut ? 'inactive' : 'ruleHint_' + id)}</span>
              </span>
            </label>
          ))}
        </div>
        {choice === 'dashboard' && <label className="review-mode-option">
          <input type="checkbox" checked={value === 'inline'} disabled={disabled}
            onChange={event => onChange(modeFor(choice, event.target.checked))} />
          <span>{copy('card')}</span>
        </label>}
        {lockedNote && <p className="review-mode-note">{lockedNote}</p>}
        <p className="review-mode-note">{copy('guarantee')}</p>
      </div>
    );
  }
  // 'chat' follows workspaces.chat_send_confirm_enabled, on for every workspace
  // since 2026-10-27 and kept as a kill switch.
  // Still shown when it is the stored value, so the radio never lies.
  const modes = REVIEW_MODES.filter(mode => mode !== 'chat' || chatRolledOut || value === 'chat');
  return (
    <div className="review-mode" role="radiogroup" aria-label={t('approvals.mode.label')}>
      {showLabel && (
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>
          {t('approvals.mode.label')}
        </div>
      )}
      {modes.map(mode => (
        <label key={mode} className={`review-mode-option${value === mode ? ' is-active' : ''}`}>
          <input
            type="radio"
            name="send-review-mode"
            value={mode}
            checked={value === mode}
            onChange={() => onChange(mode)}
            disabled={disabled}
          />
          <span>
            <strong>{t(`approvals.mode.${mode}`)}</strong>
            <span>{short ? t(`inboxes.settings.short.mode.${mode}`) : t(`approvals.mode.${mode}Hint`)}</span>
          </span>
        </label>
      ))}
      {lockedNote ? <p className="review-mode-note">{lockedNote}</p> : null}
      <p className="review-mode-note">{short ? t('inboxes.settings.short.guarantee') : t('approvals.mode.guarantee')}</p>
    </div>
  );
}

/* Sender display name editor. Kept independent of SignatureEditor on purpose:
   the name is one column (`inboxes.display_name`) with its own save, so a user
   can fix "bot" -> "Acme Support" without resubmitting the signature form. The
   MCP edge function puts the saved name in the From header on every send,
   for every provider; the preview below shows that header as recipients see
   it. Normalisation (control chars and angle brackets stripped, whitespace
   collapsed, 100-char cap) is shared with the PATCH route so the preview and
   the stored value never disagree. */
export function SenderNameEditor({ inbox, onSave, t, readOnly = false, draft = null }) {
  const short = useShortCopy();
  const [localValue, setValue] = useState(inbox.displayName ?? '');
  const value = draft ? draft.value : localValue;
  const [saving, setSaving] = useState(false);

  // Re-seed when a different inbox opens, and after a save (the server echoes
  // the normalised form, e.g. collapsed whitespace, which should win).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setValue(inbox.displayName ?? '');
  }, [inbox.id, inbox.displayName]);

  const normalized = normalizeSenderName(value);
  const nextName = normalized.ok ? normalized.value : null;
  const dirty = normalized.ok && nextName !== (inbox.displayName ?? null);
  const address = String(inbox.address ?? '');
  const localPart = address.split('@')[0];
  const inputId = `sender-name-${inbox.id}`;

  const handleSave = async () => {
    if (saving || !dirty || readOnly) return;
    setSaving(true);
    try {
      await onSave(inbox.id, nextName);
    } catch {
      // App.jsx already showed an error toast; keep the input as-is for retry.
    } finally {
      setSaving(false);
    }
  };

  const label = { fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)' };

  return (
    <div style={{ marginBottom: 16 }}>
      <label
        htmlFor={inputId}
        style={{ display: 'block', margin: '0 0 2px', fontFamily: 'var(--font-sans)', fontSize: 13.5, fontWeight: 600, color: 'var(--fg-1)' }}
      >
        {t('inboxes.detail.senderName.title')}
      </label>
      {!short && (
        <div style={{ ...label, marginBottom: 8, color: 'var(--fg-2)' }}>
          {t('inboxes.detail.senderName.help')}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input
          id={inputId}
          className="input"
          type="text"
          maxLength={100}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('inboxes.detail.senderName.placeholder')}
          value={value}
          onChange={e => (draft ? draft.setValue : setValue)(e.target.value)}
          onKeyDown={e => {
            if (isKey(e, 'Enter')) {
              e.preventDefault();
              if (draft) draft.submit();
              else handleSave();
            }
          }}
          disabled={saving || readOnly}
          style={{ flex: 1, minWidth: 0, height: 32, padding: '0 10px' }}
        />
        {!draft && <Btn
          variant="primary"
          size="sm"
          disabled={!dirty || saving || readOnly}
          onClick={handleSave}
        >
          {saving ? t('inboxes.detail.senderName.saving') : t('inboxes.detail.senderName.save')}
        </Btn>}
      </div>

      {/* Live From-line preview: exactly what a mail client renders. */}
      <div
        aria-live="polite"
        style={{ ...label, marginTop: 6, fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--fg-2)', overflowWrap: 'anywhere' }}
      >
        <span style={{ color: 'var(--fg-3)' }}>{t('inboxes.detail.senderName.previewLabel')} </span>
        {nextName ? `${nextName} <${address}>` : address}
      </div>
      {!normalized.ok && (
        <div style={{ ...label, marginTop: 4, color: 'var(--red-500)' }} role="alert">
          {t('inboxes.detail.senderName.tooLong')}
        </div>
      )}
      {!short && normalized.ok && !nextName && (
        <div style={{ ...label, marginTop: 4 }}>
          {t('inboxes.detail.senderName.emptyHint', { localPart })}
        </div>
      )}
    </div>
  );
}

/**
 * Send As addresses for an IMAP inbox: another From address that delivers to
 * this mailbox (an iCloud alias, say). Adding one emails a code to that
 * address; it can be used only once the code is entered here. The rules and
 * limits live in lib/inboxes/send-as.ts; this only drives
 * /api/inboxes/[id]/send-as. `readOnly`: a viewer sees the list, nothing else.
 */
const SEND_AS_ERRORS = new Set([
  'invalid_address', 'own_address', 'connected_inbox', 'already_verified', 'too_many_aliases',
  'rate_limited', 'cooldown', 'code_expired', 'too_many_attempts', 'wrong_code', 'invalid_code',
  'mail_failed', 'unsupported_provider',
]);

export function SendAsEditor({ inbox, t, readOnly = false, onTrack = null }) {
  const short = useShortCopy();
  const [address, setAddress] = useState('');
  const [codes, setCodes] = useState({});
  const [busy, setBusy] = useState(null);
  const [actionError, setError] = useState(null);
  const endpoint = `/api/inboxes/${encodeURIComponent(inbox.id)}/send-as`;

  // The list, through the dashboard cache ('settled': only this person adds,
  // verifies or removes an address). Reopening the inbox shows it at once.
  const { data, error: loadError, mutate } = useDashboardData(endpoint);
  // null until the first copy; a failed first load shows an empty list and
  // the generic error, as before.
  const aliases = data !== undefined
    ? (Array.isArray(data?.aliases) ? data.aliases : [])
    : (loadError ? [] : null);
  const error = actionError ?? (loadError ? 'generic' : null);

  // An error from an action is about the inbox it happened on.
  const [errorEndpoint, setErrorEndpoint] = useState(endpoint);
  if (errorEndpoint !== endpoint) {
    setErrorEndpoint(endpoint);
    setError(null);
  }

  const setAliases = (update) => mutate(current => {
    const list = Array.isArray(current?.aliases) ? current.aliases : [];
    return { ...(current ?? {}), aliases: update(list) };
  }, { revalidate: false });

  // A failed load, counted for the inbox settings release (panel only).
  useEffect(() => {
    if (loadError) onTrack?.('load_failed', 'send_as');
    // onTrack is a module-level function (or null); it never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadError]);

  const call = async (key, init, url = endpoint) => {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(url, init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(SEND_AS_ERRORS.has(body.error) ? body.error : 'generic');
        onTrack?.('setting_saved', 'send_as', 'failure');
        return null;
      }
      onTrack?.('setting_saved', 'send_as', 'success');
      return body;
    } catch {
      setError('generic');
      onTrack?.('setting_saved', 'send_as', 'failure');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const upsert = alias => setAliases(current => (
    current.some(a => a.id === alias.id)
      ? current.map(a => (a.id === alias.id ? alias : a))
      : [...current, alias]
  ));

  const post = payload => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });

  const handleAdd = async () => {
    if (readOnly || busy || !address.trim()) return;
    const body = await call('add', post({ action: 'add', email_address: address.trim() }));
    if (body?.alias) { upsert(body.alias); setAddress(''); }
  };
  const handleVerify = async alias => {
    const body = await call(`verify:${alias.id}`, post({ action: 'verify', alias_id: alias.id, code: codes[alias.id] ?? '' }));
    if (body?.alias) { upsert(body.alias); setCodes(c => ({ ...c, [alias.id]: '' })); }
  };
  const handleResend = async alias => {
    const body = await call(`resend:${alias.id}`, post({ action: 'resend', alias_id: alias.id }));
    if (body?.alias) upsert(body.alias);
  };
  const handleRemove = async alias => {
    const body = await call(`remove:${alias.id}`, { method: 'DELETE' }, `${endpoint}?alias_id=${encodeURIComponent(alias.id)}`);
    if (body) setAliases(list => list.filter(a => a.id !== alias.id));
  };

  const label = { fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)' };
  const inputId = `send-as-${inbox.id}`;

  return (
    <div style={{ marginBottom: 16 }} data-send-as>
      <label htmlFor={inputId} style={{ display: 'block', margin: '0 0 2px', fontFamily: 'var(--font-sans)', fontSize: 13.5, fontWeight: 600, color: 'var(--fg-1)' }}>
        {t('inboxes.detail.sendAs.title')}
      </label>
      <div style={{ ...label, marginBottom: 8 }}>{short ? t('inboxes.settings.short.sendAs') : t('inboxes.detail.sendAs.help')}</div>

      {aliases === null ? (
        <div style={label}>{t('inboxes.detail.sendAs.loading')}</div>
      ) : aliases.map(alias => (
        <div key={alias.id} data-alias={alias.email_address} style={{ padding: '6px 0', borderBottom: '1px solid var(--border-1)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0, fontFamily: 'var(--font-mono)', fontSize: 12.5, color: 'var(--fg-1)', overflowWrap: 'anywhere' }}>{alias.email_address}</span>
            {alias.verified
              ? <Badge tone="live">{t('inboxes.detail.sendAs.verified')}</Badge>
              : <Badge tone="neutral">{t(alias.code_pending ? 'inboxes.detail.sendAs.pending' : 'inboxes.detail.sendAs.unverified')}</Badge>}
            <Btn variant="ghost" size="sm" disabled={readOnly || !!busy} onClick={() => handleRemove(alias)}>
              {t('inboxes.detail.sendAs.remove')}
            </Btn>
          </div>
          {!alias.verified && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <input
                className="input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={9}
                aria-label={t('inboxes.detail.sendAs.codeLabel', { address: alias.email_address })}
                placeholder={t('inboxes.detail.sendAs.codePlaceholder')}
                value={codes[alias.id] ?? ''}
                onChange={e => setCodes(c => ({ ...c, [alias.id]: e.target.value }))}
                onKeyDown={e => { if (isKey(e, 'Enter')) { e.preventDefault(); handleVerify(alias); } }}
                disabled={readOnly || !!busy}
                style={{ width: 120, height: 30, padding: '0 10px' }}
              />
              <Btn variant="primary" size="sm" disabled={readOnly || !!busy || !(codes[alias.id] ?? '').trim()} onClick={() => handleVerify(alias)}>
                {t('inboxes.detail.sendAs.verify')}
              </Btn>
              <Btn variant="ghost" size="sm" disabled={readOnly || !!busy} onClick={() => handleResend(alias)}>
                {t('inboxes.detail.sendAs.resend')}
              </Btn>
            </div>
          )}
        </div>
      ))}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
        <input
          id={inputId}
          className="input"
          type="email"
          autoComplete="off"
          spellCheck={false}
          maxLength={254}
          placeholder={t('inboxes.detail.sendAs.placeholder')}
          value={address}
          onChange={e => setAddress(e.target.value)}
          onKeyDown={e => { if (isKey(e, 'Enter')) { e.preventDefault(); handleAdd(); } }}
          disabled={readOnly || !!busy || aliases === null}
          style={{ flex: 1, minWidth: 0, height: 32, padding: '0 10px' }}
        />
        <Btn variant="secondary" size="sm" disabled={readOnly || !!busy || !address.trim() || aliases === null} onClick={handleAdd}>
          {busy === 'add' ? t('inboxes.detail.sendAs.adding') : t('inboxes.detail.sendAs.add')}
        </Btn>
      </div>
      {error && (
        <div role="alert" style={{ ...label, marginTop: 6, color: 'var(--red-500)' }}>
          {t(`inboxes.detail.sendAs.errors.${error}`)}
        </div>
      )}
    </div>
  );
}

/**
 * `readOnly`: a viewer. Every control is disabled and nothing is saved (the
 * PATCH and image routes refuse a viewer). `canManageReview`: owner/admin. The
 * review gate is theirs alone, so for a member the selector is disabled with
 * the reason, and the save only sends the review fields when they changed.
 */
export function SignatureEditor({ inbox, onSave, t, readOnly = false, canManageReview = true, chatConfirmRolledOut = false, includeReview = true, saveSenderName = null, children }) {
  const short = useShortCopy();
  const wasImported = inbox.signatureSource === 'gmail_import';
  // Only the Air panel combines the two editors. A name-only edit must
  // never pin a Gmail import or wait for the rich editor to download.
  const [senderName, setSenderName] = useState(inbox.displayName ?? '');
  const [signatureEdited, setSignatureEdited] = useState(false);
  const normalizedName = normalizeSenderName(senderName);
  const nameDirty = saveSenderName && normalizedName.ok && normalizedName.value !== (inbox.displayName ?? null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSenderName(inbox.displayName ?? '');
  }, [inbox.id, inbox.displayName]);

  const [enabled, setEnabled] = useState(inbox.signatureEnabled ?? true);
  const [replyMode, setReplyMode] = useState(inbox.signatureReplyMode ?? 'first_only');
  const [embedImages, setEmbedImages] = useState(inbox.signatureEmbedImages ?? false);
  const [reviewMode, setReviewMode] = useState(() => resolveReviewMode(inbox));
  const [saving, setSaving] = useState(false);
  const [sizeError, setSizeError] = useState('');
  // Live preview: sanitized HTML rendered exactly as it will appear in mail.
  // `previewTooBig` flips when getHTML()/sanitize throws the >100KB cap so we
  // show a graceful message instead of crashing the panel.
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewTooBig, setPreviewTooBig] = useState(false);
  const editorRef = useRef(null);

  // The rich editor and the sanitiser are fetched on demand (see
  // signature-editor-loader.mjs). `editorModule` is null until they are here.
  // It starts non-null when they loaded earlier in this page's life (a row was
  // hovered, or the modal was opened before), and then everything below runs
  // exactly as it did when they were bundled: editor on the first render.
  const [editorModule, setEditorModule] = useState(() => peekSignatureEditor());
  const [editorLoadFailed, setEditorLoadFailed] = useState(false);
  const [editorLoadAttempt, setEditorLoadAttempt] = useState(0);
  // True between a Save click that came before the editor was ready and the
  // editor becoming ready. Shown as "Saving…", like the request that follows.
  const [awaitingEditor, setAwaitingEditor] = useState(false);
  // Shown by the Save button when a save could not be made because the editor
  // never loaded. Separate from `sizeError` so one never clears the other.
  const [saveBlocked, setSaveBlocked] = useState(false);
  const RichEditor = editorModule ? editorModule.SignatureRichEditor : null;

  // A SAVE WAITING FOR THE EDITOR BELONGS TO ONE INBOX.
  //
  // This form is not remounted when the modal moves to another inbox (only the
  // editor inside it is, by its `key`), the modal has no focus trap, and the
  // inbox rows behind it stay keyboard-reachable. So between a Save click and
  // the editor arriving, the inbox under this form can change. The first
  // version of the wait resumed with whatever editor was on screen and sent it
  // to the inbox the click was made for: inbox B's signature PATCHed onto
  // inbox A. Hence, and all three are needed:
  //
  //   1. each waiter records the inbox it was started for, and only that
  //      inbox's editor becoming ready resolves it;
  //   2. every waiter is CANCELLED, sending nothing, the moment the inbox
  //      changes or the form unmounts (the cleanup of the effect below);
  //   3. after the wait, the save re-checks that the form is still mounted
  //      and still on that inbox before it reads a single thing.
  //
  // A cancelled save is dropped, not re-pointed: nobody asked to save the
  // inbox that is on screen now.
  const editorWaiters = useRef([]); // { inboxId, resolve, reject }
  const mounted = useRef(false);
  const shownInboxId = useRef(inbox.id);
  const WAIT_CANCELLED = 'cancelled';
  const WAIT_LOAD_FAILED = 'load-failed';

  // A cancelled save is not resurrected, but it is not silent either. When the
  // editor was bundled, Save sent at the click; someone who clicked Save and
  // then moved on must be told it did not happen. The dashboard's toast is
  // used, with the string it already shows when a signature save fails on the
  // network: it lives outside the modal, so it is still there after the switch
  // or the close that caused it, and error toasts stay until dismissed.
  const { toast } = useToast();
  const trChrome = useTranslations('dashboardChrome');

  useEffect(() => {
    mounted.current = true;
    shownInboxId.current = inbox.id;
    return () => {
      // Runs when the inbox changes and when the form unmounts (modal closed,
      // page left). On unmount `mounted` goes false first, so the saves
      // released here touch no state of this form.
      mounted.current = false;
      const dropped = editorWaiters.current.splice(0);
      for (const waiter of dropped) {
        waiter.reject(WAIT_CANCELLED);
        toast({ message: trChrome('app.signatureSaveFailed'), variant: 'error' });
      }
    };
  }, [inbox.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (editorModule) return undefined;
    let cancelled = false;
    loadSignatureEditor().then(
      (mod) => { if (!cancelled) setEditorModule(mod); },
      () => {
        if (cancelled) return;
        setEditorLoadFailed(true);
        // A save that was waiting cannot proceed: release it, and it reports
        // that nothing was saved.
        for (const waiter of editorWaiters.current.splice(0)) waiter.reject(WAIT_LOAD_FAILED);
      },
    );
    return () => { cancelled = true; };
  }, [editorModule, editorLoadAttempt]);

  /** `readyInboxId`'s editor handle now returns real content. */
  const handleEditorReady = (readyInboxId) => {
    const waiting = editorWaiters.current;
    editorWaiters.current = waiting.filter((w) => w.inboxId !== readyInboxId);
    for (const waiter of waiting) if (waiter.inboxId === readyInboxId) waiter.resolve();
  };

  const retryEditorLoad = () => {
    setSaveBlocked(false);
    setEditorLoadFailed(false);
    setEditorLoadAttempt(n => n + 1);
  };

  // Pull the current editor HTML through the sanitizer and sync preview state.
  // Called on the editor's onChange (every keystroke / image insert) and once
  // after the editor mounts, so the preview always reflects the live content.
  const syncPreview = (sourceHtml) => {
    if (!editorRef.current) return;
    // Present whenever the editor is: they load as one pair.
    const { sanitizeSignatureHtml } = peekSignatureEditor();
    try {
      // HTML-source edits update React state before the imperative editor ref
      // sees the new value. Use the raw value supplied by that mode so its
      // preview stays live, while applying the same sanitizer as every other
      // editor path.
      const html = typeof sourceHtml === 'string'
        ? sanitizeSignatureHtml(sourceHtml)
        : editorRef.current.getHTML(); // already sanitized; may throw >100KB
      setPreviewTooBig(false);
      setPreviewHtml(html);
    } catch {
      setPreviewTooBig(true);
      setPreviewHtml('');
    }
  };

  // Re-seed toggle/reply-mode when switching to a different inbox's modal. The
  // rich editor itself is remounted (via its `key`) so it reloads that inbox's
  // stored signature; we only reset the surrounding controls here. Seed the
  // preview from the stored HTML (sanitized) so it shows the current signature
  // before the first edit — TipTap's onChange only fires on subsequent updates,
  // not the initial content load.
  useEffect(() => {
    // Re-seeds the signature controls when a different inbox is opened.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnabled(inbox.signatureEnabled ?? true);
    setReplyMode(inbox.signatureReplyMode ?? 'first_only');
    setEmbedImages(inbox.signatureEmbedImages ?? false);
    setReviewMode(resolveReviewMode(inbox));
    setSignatureEdited(false);
    setSizeError('');
    // A "not saved" notice is about the inbox it happened on.
    setSaveBlocked(false);
  }, [inbox.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The preview half of the re-seed. It was one effect with the block above;
  // it is separate only because it needs the sanitiser, which may arrive after
  // the first render. Keyed on the module as well as the inbox, so it runs once
  // the editor is here WITHOUT re-running the block above and undoing a toggle
  // the person changed while it loaded. When the module is already loaded the
  // two run back to back in the same commit, as the single effect did.
  useEffect(() => {
    if (!editorModule) return undefined;
    const { sanitizeSignatureHtml } = editorModule;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewTooBig(false);
    try {
      const seed = (inbox.signatureHtml && inbox.signatureHtml.trim())
        ? sanitizeSignatureHtml(inbox.signatureHtml)
        : '';
      setPreviewHtml(seed);
    } catch {
      setPreviewTooBig(true);
      setPreviewHtml('');
    }
    // TipTap initializes asynchronously and its onChange doesn't fire on the
    // initial content load, so once the editor is ready pull its real HTML
    // (covers text-seeded signatures where no stored HTML exists).
    const timer = setTimeout(syncPreview, 0);
    return () => clearTimeout(timer);
  }, [inbox.id, editorModule]); // eslint-disable-line react-hooks/exhaustive-deps

  const signatureDirty = signatureEdited || enabled !== (inbox.signatureEnabled ?? true)
    || replyMode !== (inbox.signatureReplyMode ?? 'first_only')
    || embedImages !== (inbox.signatureEmbedImages ?? false);
  const noChanges = saveSenderName && (!normalizedName.ok || (!nameDirty && !signatureDirty));
  const handleSave = async () => {
    if (saving || awaitingEditor || readOnly || noChanges) return;
    if (nameDirty && !signatureDirty) {
      setSaving(true);
      try {
        await saveSenderName(inbox.id, normalizedName.value);
      } catch {
        // The app reports the failure. Keep the draft available for retry.
      } finally {
        setSaving(false);
      }
      return;
    }
    setSizeError('');
    setSaveBlocked(false);

    // Everything this save sends is fixed HERE, at the click, for THIS inbox.
    const savingInboxId = inbox.id;

    // Save clicked before the editor is ready to be read. Reading it now would
    // get '' and '' and overwrite the stored signature with nothing, so wait.
    // Not reachable when the editor was bundled; it is while it loads. A save
    // always sends what the editor produces, exactly as before, so there is
    // no saving the toggles alone while the editor is missing.
    if (!(editorRef.current && editorRef.current.isReady())) {
      // The earlier load failed: Save is not a no-op, it tries the load again
      // and saves if the editor arrives this time.
      if (editorLoadFailed) retryEditorLoad();
      setAwaitingEditor(true);
      let outcome = 'ready';
      try {
        await new Promise((resolve, reject) => {
          editorWaiters.current.push({ inboxId: savingInboxId, resolve, reject });
        });
      } catch (reason) {
        outcome = reason;
      }
      // Unmounted while waiting (modal closed, page left): touch nothing.
      if (!mounted.current) return;
      setAwaitingEditor(false);
      if (outcome === WAIT_LOAD_FAILED) {
        // Never silent: say that nothing was saved, next to the button.
        if (shownInboxId.current === savingInboxId) setSaveBlocked(true);
        return;
      }
      if (outcome !== 'ready') return; // Cancelled: the inbox changed.
      // Belt and braces after the await: the form must still be showing the
      // inbox this save was started for, with that inbox's editor ready.
      if (shownInboxId.current !== savingInboxId) return;
      if (!(editorRef.current && editorRef.current.isReady())) return;
    }

    let html = '';
    let text = '';
    try {
      // getHTML() returns already-sanitized HTML and re-throws the >100KB cap.
      html = editorRef.current ? editorRef.current.getHTML() : '';
      text = editorRef.current ? editorRef.current.getText() : '';
    } catch {
      setSizeError(t('inboxes.detail.signature.tooLarge'));
      return;
    }

    setSaving(true);
    try {
      await onSave(savingInboxId, {
        ...(nameDirty ? { display_name: normalizedName.value ?? '' } : {}),
        signature_html: html,
        signature_text: text,
        signature_enabled: enabled,
        signature_reply_mode: replyMode,
        // Sent only when the box was actually changed, so a save that did
        // not touch it writes nothing. (Outlook never shows the box: its mail
        // goes through Microsoft Graph, which has no embedded path yet.)
        ...(canEmbedImages && embedImages !== (inbox.signatureEmbedImages ?? false)
          ? { signature_embed_images: embedImages }
          : {}),
        // Sent only when the selection changed: the review gate is
        // owner/admin-only, and a member saving a signature must not be
        // refused for restating it. Both columns go together:
        // `send_review_mode` is the setting, `send_approval_required` the
        // boolean the edge function holds sends on ('chat' holds nothing).
        // The API keeps them consistent.
        // With includeReview off the review choice lives in its own section
        // with its own save, and this form must never restate it: its
        // reviewMode state is seeded once per inbox and would revert a newer
        // choice saved there.
        ...(includeReview && reviewMode !== resolveReviewMode(inbox)
          ? { send_review_mode: reviewMode, send_approval_required: HOLDING_REVIEW_MODES.includes(reviewMode) }
          : {}),
      });
      if (saveSenderName) setSignatureEdited(false);
    } catch {
      // App.jsx already showed an error toast; keep the form as-is for retry.
    } finally {
      setSaving(false);
    }
  };

  const label = { fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)' };

  // Controls lock while a save is in flight, and equally while a save is
  // waiting for the editor to finish loading: the save sends the values as
  // they were when Save was clicked. The EDITOR's own `disabled` stays on
  // `saving` alone, so an editor that mounts during that wait is not created
  // read-only.
  const busy = saving || awaitingEditor;
  // Every control below is also off for a viewer.
  const locked = busy || readOnly;
  const canEmbedImages = inbox.provider !== 'outlook';

  return (
    <div style={{ marginBottom: 16 }}>
      {saveSenderName && (
        <SenderNameEditor inbox={inbox} t={t} readOnly={locked}
          draft={{ value: senderName, setValue: setSenderName, submit: handleSave }} />
      )}
      {children}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontFamily: 'var(--font-sans)', fontSize: 13.5, fontWeight: 600, color: 'var(--fg-1)' }}>
          {t('inboxes.detail.signature.title')}
        </h3>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', ...label }}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={() => setEnabled(v => !v)}
            disabled={locked}
            style={{ accentColor: 'var(--brand)' }}
          />
          {t('inboxes.detail.signature.enabled')}
        </label>
      </div>

      {includeReview && <><FanoutHoldNotice provider until={inbox.providerPauseUntil} /><FanoutHoldNotice until={inbox.fanoutHoldUntil} /></>}

      {includeReview && (
        <ReviewModeSelector
          grouped={inbox.sendingRuleV2}
          stored={resolveReviewMode(inbox)}
          value={reviewMode}
          onChange={setReviewMode}
          chatRolledOut={chatConfirmRolledOut}
          disabled={locked || !canManageReview}
          lockedNote={!readOnly && !canManageReview ? t('approvals.mode.ownerAdminOnly') : null}
        />
      )}

      {wasImported && (
        <div style={{ ...label, marginBottom: 8, color: 'var(--fg-2)' }}>
          {short ? t('inboxes.settings.short.imported') : t('inboxes.detail.signature.importedHint')}
        </div>
      )}

      <div style={{ opacity: enabled ? 1 : 0.6, pointerEvents: enabled ? 'auto' : 'none' }}>
        {RichEditor ? (
          <RichEditor
            key={inbox.id}
            ref={editorRef}
            inboxId={inbox.id}
            initialHtml={inbox.signatureHtml || ''}
            initialText={
              inbox.signatureText ?? (wasImported ? htmlToPlainSeed(inbox.signatureHtml) : '')
            }
            disabled={saving || !enabled || readOnly}
            onChange={saveSenderName ? (html) => { setSignatureEdited(true); syncPreview(html); } : syncPreview}
            onReady={() => handleEditorReady(inbox.id)}
          />
        ) : editorLoadFailed ? (
          /* The editor's code could not be fetched (offline, or a deploy
             replaced the chunk). Same box and the same error strip the editor
             uses for its own errors, so the form keeps its shape and says what
             happened instead of showing an empty frame. */
          <div className="sig-editor sig-editor--loading">
            <div className="sig-editor-error" role="alert" style={{ borderTop: 'none' }}>
              The signature editor could not be loaded. Check your connection and{' '}
              <button
                type="button"
                onClick={retryEditorLoad}
                // pointerEvents: this box sits inside the wrapper that goes
                // `pointer-events: none` when the signature is disabled, and
                // the property is inherited. Without its own value the one
                // control that can bring the editor back could not be clicked
                // on a disabled signature. Only this button opts back in; the
                // wrapper, and the editor once it loads, stay inert.
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', font: 'inherit', textDecoration: 'underline', pointerEvents: 'auto' }}
              >
                try again
              </button>.
            </div>
          </div>
        ) : (
          /* The editor's own frame, inert, so the form below it does not move
             when the editor arrives. */
          <SignatureEditorPlaceholder
            sourceMode={/<table[\s>]/i.test(inbox.signatureHtml || '')}
            t={t}
          />
        )}

        <SignaturePreview
          html={previewHtml}
          tooBig={previewTooBig}
          // Until the sanitiser is here there is nothing safe to show, and an
          // empty preview would read as "this inbox has no signature".
          state={editorModule ? 'ready' : editorLoadFailed ? 'unavailable' : 'loading'}
          t={t}
        />
      </div>

      {sizeError && (
        <div style={{ ...label, marginTop: 8, color: 'var(--red-500)' }} role="alert">
          {sizeError}
        </div>
      )}

      {saveBlocked && (
        /* A save was asked for and could not be made. Said in the same place
           and style as the "too large" refusal above, because it is the same
           kind of event: Save was clicked and nothing was sent. */
        <div style={{ ...label, marginTop: 8, color: 'var(--red-500)' }} role="alert">
          Not saved. The signature editor could not be loaded, so nothing was sent. Check your connection and save again.
        </div>
      )}

      {canEmbedImages && (
        <div style={{ marginTop: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', ...label }}>
            <input
              type="checkbox"
              checked={embedImages}
              onChange={() => setEmbedImages(v => !v)}
              disabled={locked}
              style={{ accentColor: 'var(--brand)' }}
            />
            {t('inboxes.detail.signature.embedImages')}
          </label>
          <div style={{ ...label, marginTop: 4, color: 'var(--fg-3)' }}>
            {short ? t('inboxes.settings.short.embedImages') : t('inboxes.detail.signature.embedImagesHint')}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
        <span style={label}>{t('inboxes.detail.signature.replyModeLabel')}</span>
        {/* This is the one select in the dashboard that sets its own padding
            inline, and an inline style beats the padding-right that
            select.input reserves for the dropdown caret. Reserve it here too,
            or the caret sits on top of the last letter of the option label. */}
        <select
          className="input"
          value={replyMode}
          onChange={e => setReplyMode(e.target.value)}
          disabled={locked}
          style={{ height: 32, padding: '0 28px 0 8px', flex: '0 0 auto', width: 'auto' }}
        >
          <option value="always">{t('inboxes.detail.signature.replyModeAlways')}</option>
          <option value="first_only">{t('inboxes.detail.signature.replyModeFirstOnly')}</option>
          <option value="never">{t('inboxes.detail.signature.replyModeNever')}</option>
        </select>
        {!saveSenderName && (
          <>
            <div style={{ flex: 1 }} />
            <Btn variant="primary" size="sm" disabled={locked} onClick={handleSave}>
              {busy ? t('inboxes.detail.signature.saving') : t('inboxes.detail.signature.save')}
            </Btn>
          </>
        )}
      </div>
      {saveSenderName && !readOnly && (
        <div className="mailbox-save">
          <span role="status">{!noChanges && !busy && t('inboxes.settings.unsaved')}</span>
          <Btn disabled={locked || noChanges} busy={busy} onClick={handleSave}>
            {busy ? t('inboxes.settings.saving') : t('settings.profile.saveChanges')}
          </Btn>
        </div>
      )}
    </div>
  );
}

/* A label/value line in the inbox detail modal. Declared at module scope, not
   inside InboxDetailModal, so it keeps its identity between renders. */
/**
 * The per-inbox draft editor control, inside the inbox detail modal.
 *
 * Deliberately NOT inside the "Signature & sending" panel: that panel is about
 * what leaves the mailbox, this is about how a prepared draft is DISPLAYED back
 * in the conversation. Nothing here changes what the assistant may do with
 * drafts in this inbox.
 *
 * Three states, all resolved by `inboxDraftEditorControl`:
 *   - the workspace is not rolled out  -> nothing renders, no inert toggle
 *   - the workspace has hidden the card -> the checkbox reads the inbox's own
 *     stored value but is disabled, with the override said out loud, because a
 *     workspace "off" beats an inbox "on"
 *   - otherwise                         -> an editable checkbox
 */
export function DraftEditorInboxPreference({
  inbox, rolledOut, workspaceHidden, canManage, onSave, t, lockedNote = null, bare = false,
}) {
  const short = useShortCopy();
  const [saving, setSaving] = useState(false);
  const control = inboxDraftEditorControl({
    rolledOut,
    workspaceHidden,
    inboxHidden: inbox.draftEditorHidden === true,
    canManage,
  });

  if (!control.visible || !onSave) return null;

  const handleToggle = async (nextShown) => {
    if (saving || !control.editable) return;
    setSaving(true);
    try {
      await onSave(inbox.id, hiddenFromShown(nextShown));
    } catch {
      // App.jsx already rolled the optimistic state back and showed a toast.
    } finally {
      setSaving(false);
    }
  };

  const label = { fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)' };
  const checkboxId = `draft-editor-${inbox.id}`;

  return (
    <div
      data-draft-editor-pref
      style={bare ? undefined : {
        padding: '12px',
        marginBottom: 16,
        border: '1px solid var(--border-1)',
        borderRadius: 8,
        background: 'var(--bg-sunken)',
      }}
    >
      <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)', marginBottom: 4 }}>
        {t('inboxes.detail.draftEditor.title')}
      </div>
      <div style={{ ...label, marginBottom: 9, color: 'var(--fg-2)', lineHeight: 1.5 }}>
        {short ? t('inboxes.settings.short.draftCard') : t('inboxes.detail.draftEditor.help')}
      </div>
      <label
        htmlFor={checkboxId}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          ...label,
          color: control.editable ? 'var(--fg-1)' : 'var(--fg-3)',
          cursor: control.editable ? 'pointer' : 'default',
        }}
      >
        <input
          id={checkboxId}
          type="checkbox"
          checked={control.shown}
          onChange={e => handleToggle(e.target.checked)}
          disabled={!control.editable || saving}
          style={{ accentColor: 'var(--brand)' }}
        />
        {t('inboxes.detail.draftEditor.show')}
      </label>
      {control.lockedBy === 'workspace_hidden' && (
        <div style={{ ...label, marginTop: 7, color: 'var(--fg-2)', lineHeight: 1.5 }}>
          {t('inboxes.detail.draftEditor.workspaceOff')}
        </div>
      )}
      {/* A per-mailbox reason (lockedNote) is already stated once above the
          modal's buttons, so it is not repeated here. */}
      {control.lockedBy === 'role' && !lockedNote && (
        <div style={{ ...label, marginTop: 7, color: 'var(--fg-2)', lineHeight: 1.5 }}>
          {t('inboxes.detail.draftEditor.viewerNote')}
        </div>
      )}
    </div>
  );
}

/**
 * Private / Company-wide for an inbox the viewer connected (the Business
 * privacy model, migration 20261111190000). Only the inbox's owner sees it;
 * PATCH /api/inboxes/[id]/visibility refuses everyone else as well.
 */
export function InboxVisibilityControl({ inbox, onChanged, t, variant = 'select', onTrack = null }) {
  const short = useShortCopy();
  const [value, setValue] = useState(inbox.visibility);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mutateDashboardData = useDashboardMutate();

  const change = async (next) => {
    if (next === value || saving) return;
    const previous = value;
    setValue(next);
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/inboxes/${inbox.id}/visibility`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || (data.visibility !== 'private' && data.visibility !== 'company')) throw new Error('save');
      setValue(data.visibility);
      // The cached GET of this route carries the visibility too.
      mutateDashboardData(`/api/inboxes/${inbox.id}/visibility`, current => (current ? { ...current, visibility: data.visibility } : current), { revalidate: false });
      onTrack?.('setting_saved', 'visibility', 'success');
      onChanged?.(inbox.id, data.visibility);
    } catch {
      onTrack?.('setting_saved', 'visibility', 'failure');
      setValue(previous);
      setError(t('inboxes.visibility.saveError'));
    } finally {
      setSaving(false);
    }
  };

  // The inbox settings page and panel: the same two choices as radio cards,
  // each with its consequence, since the hint is the part people need.
  if (variant === 'radios') {
    return (
      <div className="inbox-choice-list" role="radiogroup" aria-label={t('inboxes.visibility.label')}>
        {['private', 'company'].map(option => (
          <label key={option} className={`review-mode-option${value === option ? ' is-active' : ''}`}>
            <input
              type="radio"
              name={`inbox-visibility-${inbox.id}`}
              value={option}
              checked={value === option}
              disabled={saving}
              onChange={() => change(option)}
            />
            <span>
              <strong>{t(`inboxes.visibility.${option}`)}</strong>
              <span>{short && option === 'company' ? t('inboxes.settings.short.company') : t(`inboxes.visibility.${option}Hint`)}</span>
            </span>
          </label>
        ))}
        {error ? <p className="inbox-save-status is-error" role="alert">{error}</p> : null}
        {value === 'private' && <WorkspaceInstructionsOptIn inbox={inbox} t={t} onTrack={onTrack} />}
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 4, justifyItems: 'end' }}>
      <select
        aria-label={t('inboxes.visibility.label')}
        value={value}
        disabled={saving}
        onChange={e => change(e.target.value)}
        style={{
          padding: '4px 8px',
          border: '1px solid var(--border-1)',
          borderRadius: 8,
          fontSize: 12.5,
          fontFamily: 'var(--font-sans)',
          background: 'var(--bg-input, var(--bg-card))',
          color: 'var(--fg-1)',
        }}
      >
        <option value="private">{t('inboxes.visibility.private')}</option>
        <option value="company">{t('inboxes.visibility.company')}</option>
      </select>
      <span style={{ fontSize: 11.5, color: error ? 'var(--red-700)' : 'var(--fg-3)' }} role={error ? 'alert' : undefined}>
        {error || (value === 'company' ? t('inboxes.visibility.companyHint') : t('inboxes.visibility.privateHint'))}
      </span>
      {value === 'private' && <WorkspaceInstructionsOptIn inbox={inbox} t={t} />}
    </div>
  );
}

/**
 * A private mailbox follows the workspace AI instructions only when its owner
 * says so (MCPE-13). Company-wide mailboxes always do, so the box shows for a
 * private one only. Read from GET /api/inboxes/[id]/visibility; hidden until
 * that answers, and when the setting does not exist yet.
 */
export function WorkspaceInstructionsOptIn({ inbox, t, onTrack = null }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  // Through the dashboard cache ('settled': only the owner changes it).
  const { data, isLoading, mutate } = useDashboardData(`/api/inboxes/${inbox.id}/visibility`);
  const checked = typeof data?.workspace_instructions_opt_in === 'boolean' ? data.workspace_instructions_opt_in : null;
  const setChecked = (value) => mutate(current => ({ ...(current ?? {}), workspace_instructions_opt_in: value }), { revalidate: false });

  // One line tall while the first copy loads, so the hint above does not jump.
  if (checked === null) return isLoading ? <DataPlaceholder height={16} /> : null;

  const toggle = async (next) => {
    if (saving) return;
    setSaving(true);
    setError(false);
    setChecked(next);
    try {
      const res = await fetch(`/api/inboxes/${inbox.id}/visibility`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspace_instructions_opt_in: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || typeof body.workspace_instructions_opt_in !== 'boolean') throw new Error('save');
      setChecked(body.workspace_instructions_opt_in);
      onTrack?.('setting_saved', 'workspace_instructions', 'success');
    } catch {
      onTrack?.('setting_saved', 'workspace_instructions', 'failure');
      setChecked(!next);
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: error ? 'var(--red-700)' : 'var(--fg-2)' }} data-workspace-instructions-opt-in>
      <input type="checkbox" checked={checked} disabled={saving} onChange={e => toggle(e.target.checked)} />
      {error ? t('inboxes.visibility.saveError') : t('inboxes.visibility.workspaceInstructionsOptIn')}
    </label>
  );
}

/**
 * Company mailboxes shared with chosen people the owner or admin is not one
 * of: address, who connected it and status from workspace_inbox_directory,
 * and Disconnect as the only action here (they can add themselves on the
 * Members page). Never anyone's personal mailbox (MCPE-4).
 */
export function HiddenInboxesSection({ inboxes, canManage, onDisconnect, t }) {
  return (
    <div className="approvals-decided">
      <div className="approvals-decided-title">{t('inboxes.visibility.othersTitle')}</div>
      <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--fg-3)' }}>{t('inboxes.visibility.othersNote')}</p>
      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="tbl">
          <tbody>
            {inboxes.map(ib => (
              <tr key={ib.id}>
                <td className="mono">{ib.address}</td>
                <td style={{ color: 'var(--fg-3)' }}>
                  {ib.ownerName ? t('inboxes.visibility.ownedBy', { name: ib.ownerName }) : null}
                </td>
                <td>
                  <Badge tone="neutral">{t('inboxes.visibility.company')}</Badge>
                  {ib.parked ? <> <Badge tone="neutral">{t('inboxes.statusParked')}</Badge></> : null}
                  {!ib.parked && ib.status === 'error' ? <> <Badge tone="red" dot="red">{t('inboxes.statusError')}</Badge></> : null}
                </td>
                <td className="right">
                  <Btn
                    variant="ghost"
                    size="sm"
                    icon="trash"
                    aria-label={t('inboxes.disconnectInbox')}
                    disabled={!canManage}
                    onClick={() => onDisconnect(ib)}
                  >
                    {""}
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const InboxDetailRow = ({ label, children }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--border-1)' }}>
    <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-3)', flexShrink: 0 }}>{label}</span>
    <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13.5, color: 'var(--fg-1)', textAlign: 'right' }}>{children}</span>
  </div>
);

/**
 * Folder choice applies to an inbox that reads over IMAP with a password, on
 * implicit TLS (the dashboard's IMAP client does not speak STARTTLS). Gmail
 * and Outlook API inboxes file Sent themselves, and a send-only inbox has no
 * folders. The route checks the same on the stored row.
 */
export function folderChoiceAvailable(inbox) {
  return !!inbox.hasImap
    && (inbox.connectionMode === 'both' || inbox.connectionMode === 'imap')
    && inbox.imapSecurity !== 'starttls'
    && inbox.status !== 'pending';
}

/**
 * "Instructions for your AI" (Pro feature inbox_instructions) shows only when
 * the feature is VISIBLE for the workspace (internal rollout or the launch
 * switch, lib/plans/pro-features.ts), for any connected inbox. Before launch a
 * customer gets nothing new here, not even a request.
 */
export function inboxInstructionsAvailable(inbox, proFeatures) {
  return proFeatures?.visible === true && inbox.status !== 'pending';
}

/** Whether the inbox detail has anything to show under Advanced. */
export function inboxAdvancedAvailable(inbox, proFeatures = null) {
  return folderChoiceAvailable(inbox) || connectionTypeAvailable(inbox) || inboxInstructionsAvailable(inbox, proFeatures);
}

/**
 * The collapsed "Advanced" section of the inbox detail: connection type for a
 * generic IMAP/SMTP inbox, then folder choice. Its contents mount only while
 * it is open, so opening an inbox never dials its mail server.
 */
export function InboxAdvancedSection({ inbox, t, onConnectionChanged, proFeatures = null }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="inbox-sending-details inbox-advanced-details" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary><span>{t('inboxes.detail.advanced')}</span></summary>
      {open && connectionTypeAvailable(inbox) && <ConnectionTypeEditor inbox={inbox} t={t} onChanged={onConnectionChanged} />}
      {open && folderChoiceAvailable(inbox) && <FolderOverridesEditor inbox={inbox} t={t} />}
      {open && inboxInstructionsAvailable(inbox, proFeatures) && (
        <InboxInstructionsEditor inbox={inbox} t={t} allowed={proFeatures?.allowed === true} />
      )}
    </details>
  );
}

function InboxDetailModal({ inbox, checking, onClose, onReconnect, onCheck, onDisconnect, onSaveSignature, onSaveSenderName, onSaveDraftEditorHidden, onConnectionChanged, draftEditorRolledOut = false, draftEditorWorkspaceHidden = false, chatConfirmRolledOut = false, proFeatures = null, canManageInbox = true, canCheck = true, manageNote = null, canManageReview = true, historyDays = 30, visibilityEditable = false, onVisibilityChanged = null }) {
  const t = useTranslations('dashboard');
  if (!inbox) return null;

  // OAuth providers authenticate with a token; IMAP/Fastmail use an app
  // password (surfaced by hasImap). This is what "OAuth token status" maps to.
  const usesOauth = !inbox.hasImap || !!inbox.imapOAuth;
  const compatibility = compatibilityForInbox(inbox.provider);

  const refused = loginRefused(inbox);
  const statusLabel =
    inbox.parked               ? t('inboxes.statusParked')    :
    refused                    ? t('inboxes.statusNeedsReconnect') :
    inbox.status === 'active'  ? t('inboxes.statusConnected') :
    inbox.status === 'pending' ? t('inboxes.statusPending')   :
    inbox.status === 'error'   ? t('inboxes.statusError')     :
    inbox.status;

  const statusBadge =
    inbox.parked               ? <Badge tone="neutral">{statusLabel}</Badge> :
    refused                    ? <Badge tone="red"     dot="red">{statusLabel}</Badge> :
    inbox.status === 'active'  ? <Badge tone="live"    dot="live">{statusLabel}</Badge> :
    inbox.status === 'pending' ? <Badge tone="neutral">{statusLabel}</Badge> :
    inbox.status === 'error'   ? <Badge tone="red"     dot="red">{statusLabel}</Badge> :
    <Badge tone="neutral">{statusLabel}</Badge>;

  return (
    <div className="scrim" onClick={onClose}>
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ width: 480 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="inbox-detail-title"
      >
        <div className="modal-h">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <ProviderLogo kind={inbox.provider} size={24} />
              <div style={{ minWidth: 0 }}>
                <h2 id="inbox-detail-title" style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{inbox.label}</h2>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--fg-3)', marginTop: 2 }}>{inbox.address}</div>
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label={t('inboxes.detail.close')}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--fg-3)', padding: 4, flexShrink: 0, lineHeight: 1 }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body inbox-detail-body">
          <div className="inbox-detail-summary">
            <InboxDetailRow label={t('inboxes.detail.connectionStatus')}>{statusBadge}</InboxDetailRow>
            <InboxDetailRow label={t('inboxes.colProvider')}>{PROVIDER_LABELS[inbox.provider] ?? inbox.provider}</InboxDetailRow>
            <InboxDetailRow label={t('inboxes.detail.authMethod')}>
              {usesOauth ? t('inboxes.detail.authOauth') : t('inboxes.detail.authAppPassword')}
            </InboxDetailRow>
            {/* Only a partial connection gets the row: "send and receive" is
                what every other inbox does, and saying so on each would be
                noise. A send-only or receive-only inbox is the case a user
                needs told, because half the tools will refuse it. */}
            {(inbox.connectionMode === 'smtp' || inbox.connectionMode === 'imap') && (
              <InboxDetailRow label={t('inboxes.detail.accessMode')}>
                {inbox.connectionMode === 'smtp' ? t('inboxes.detail.accessSendOnly') : t('inboxes.detail.accessReceiveOnly')}
              </InboxDetailRow>
            )}
            <InboxDetailRow label={t('inboxes.detail.connectedOn')}>{formatDate(inbox.createdAt)}</InboxDetailRow>
            {visibilityEditable && (inbox.visibility === 'private' || inbox.visibility === 'company') && (
              <InboxDetailRow label={t('inboxes.visibility.label')}>
                <InboxVisibilityControl inbox={inbox} onChanged={onVisibilityChanged} t={t} />
              </InboxDetailRow>
            )}
            <InboxDetailRow label={t('inboxes.detail.lastCall')}>
              {inbox.lastCallAt ? formatLastUsed(inbox.lastCallAt, t) : t('inboxes.detail.lastCallNone', { days: historyDays })}
            </InboxDetailRow>
          </div>

          {/* Surface the most recent error prominently so a broken connection
              is self-explanatory. */}
          {(inbox.status === 'error' || refused) && inbox.lastError && (
            <div style={{
              padding: '10px 12px',
              marginBottom: 16,
              background: 'var(--red-100)',
              border: '1px solid rgba(229,72,77,0.25)',
              borderRadius: 8,
              fontFamily: 'var(--font-sans)',
              fontSize: 12.5,
              color: 'var(--red-700)',
              lineHeight: 1.5,
            }}>
              {lastErrorForDisplay(inbox.lastError)}
            </div>
          )}

          <div style={{
            padding: '12px',
            marginBottom: 16,
            border: '1px solid var(--border-1)',
            borderRadius: 8,
            background: 'var(--bg-sunken)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 7 }}>
              <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>
                Compatibility profile
              </span>
              <Badge tone={compatibility.tone}>{t('inboxes.settings.compatSupported')}</Badge>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, color: 'var(--fg-3)', marginBottom: 7 }}>
              {compatibility.profile} · connector semantics
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)', lineHeight: 1.55 }}>
              {compatibility.noteKeys.map(n => <li key={n}>{t(`inboxes.settings.compat.${compatibility.key}.${n}`)}</li>)}
            </ul>
          </div>

          <DraftEditorInboxPreference
            inbox={inbox}
            rolledOut={draftEditorRolledOut}
            workspaceHidden={draftEditorWorkspaceHidden}
            canManage={canManageInbox}
            lockedNote={manageNote}
            onSave={onSaveDraftEditorHidden}
            t={t}
          />

          {onSaveSignature && inbox.status !== 'pending' && (
            <details className="inbox-sending-details">
              <summary>
                <span>Signature &amp; sending</span>
                <span>{t(inbox.sendingRuleV2 ? `approvals.mode.rule_${choiceFor(resolveReviewMode(inbox))}` : `approvals.mode.${resolveReviewMode(inbox)}`)}</span>
              </summary>
              <p>Set the sender name and signature, and choose where a prepared send waits for a human decision.</p>
              {!canManageInbox ? (
                <p className="review-mode-note" role="note">{manageNote || t('inboxes.viewerActionsNote')}</p>
              ) : null}
              {onSaveSenderName && <SenderNameEditor inbox={inbox} onSave={onSaveSenderName} t={t} readOnly={!canManageInbox} />}
              {/* IMAP inboxes that can send. Gmail's own Send As list comes
                  from Google; Outlook has none yet. */}
              {inbox.hasImap && inbox.connectionMode !== 'imap' && <SendAsEditor inbox={inbox} t={t} readOnly={!canManageInbox} />}
              <SignatureEditor inbox={inbox} onSave={onSaveSignature} t={t} readOnly={!canManageInbox} canManageReview={canManageInbox && canManageReview} chatConfirmRolledOut={chatConfirmRolledOut} />
            </details>
          )}

          {canManageInbox && inboxAdvancedAvailable(inbox, proFeatures) && <InboxAdvancedSection inbox={inbox} t={t} onConnectionChanged={onConnectionChanged} proFeatures={proFeatures} />}

          {!canManageInbox ? (
            <p data-testid="inbox-manage-note" style={{ margin: 0, fontSize: 12, color: 'var(--fg-3)', textAlign: 'right' }}>
              {manageNote || t('inboxes.viewerActionsNote')}
            </p>
          ) : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {canManageInbox ? (
              <Btn
                variant="ghost"
                icon="trash"
                onClick={() => onDisconnect(inbox)}
              >
                {t('inboxes.detail.disconnect')}
              </Btn>
            ) : null}
            <Btn
              variant="secondary"
              icon="refresh"
              disabled={checking || !canCheck}
              title={canCheck ? undefined : t('inboxes.viewerActionsNote')}
              onClick={() => onCheck(inbox)}
            >
              {t('inboxes.checkConnection')}
            </Btn>
            <Btn
              variant="primary"
              icon="refresh"
              disabled={!canManageInbox}
              title={canManageInbox ? undefined : (manageNote || t('inboxes.viewerActionsNote'))}
              onClick={() => onReconnect(inbox)}
            >
              {t('inboxes.reconnect')}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── API Keys helpers ─────────────────────────────────────────────────────── */

/**
 * Formats a UTC ISO timestamp as a short absolute date, e.g. "24 May 2026".
 * Returns "–" for null/undefined values (e.g. last_used_at before first use).
 */
export function formatDate(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '–';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The same short absolute date as formatDate, but read in UTC.
 *
 * Every boundary of the action allowance is a UTC instant: the counting window
 * ends at UTC month start, and the grace period ends three days after the
 * workspace row was created. formatDate renders in the viewer's own zone, which
 * anywhere west of Greenwich turns a reset at 2026-10-01T00:00:00Z into
 * "30 Sep", a day before it is true, on the one surface whose whole job is to
 * say when the customer gets their actions back. Only allowance dates use this;
 * every other date in this file is an event that happened at a local moment.
 */
function formatUtcDate(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '–';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Formats last_used_at as a relative time when recent, falling back to
 * absolute date for older entries. Returns "Never" when null.
 */
export function formatLastUsed(iso, t) {
  if (!iso) return t('apiKeys.never');
  const diffMs = Date.now() - new Date(iso).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return t('apiKeys.justNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t('apiKeys.minutesAgo', { n: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t('apiKeys.hoursAgo', { n: diffHr });
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return t('apiKeys.yesterday');
  if (diffDay < 30) return t('apiKeys.daysAgo', { n: diffDay });
  return formatDate(iso);
}

/**
 * How long a connection has actually sat idle, in whole days.
 *
 * Measured from the LATER of last use and creation, because a key made two
 * minutes ago has never been used and that is not the same thing as abandoned.
 * Mirrors the activity rule the server sweep uses (see
 * supabase/migrations/20260909180000_auto_revoke_dormant_oauth_grants.sql).
 */
function idleDays(key) {
  const stamps = [key?.lastUsedAt, key?.createdAt]
    .map((iso) => (iso ? new Date(iso).getTime() : NaN))
    .filter((ms) => Number.isFinite(ms));
  if (stamps.length === 0) return null;
  return Math.floor((Date.now() - Math.max(...stamps)) / 86400000);
}

/**
 * Flagged well before the server revokes it, at 30 days against the sweep's 90.
 *
 * A connector removed inside Claude never tells us, so a dormant row is the
 * only visible trace of a connection the user believes they already ended.
 * Showing it a month in gives them the chance to revoke it themselves, which is
 * both faster and the thing they meant to do.
 */
const DORMANT_AFTER_DAYS = 30;

/**
 * Builds the masked key string shown in the dashboard.
 *
 * We store only the first 8 hex characters of the key suffix (key_prefix).
 * The full 64-character suffix is never stored after creation. The raw key
 * is shown once at creation time and then discarded.
 *
 * Display format:  mcpe_<key_prefix>••••••••••••••••••••••••••
 */
function maskedKey(keyPrefix) {
  return `mcpe_${keyPrefix}${'•'.repeat(24)}`;
}

/* ── CreateKeyModal ───────────────────────────────────────────────────────── */

// Scope vocabulary must match what the MCP server enforces (each tool gates on
// a requiredScope) and the grantable lists in api-keys/route.ts + the OAuth
// authorize flow. search:email is vestigial (read:email already covers search)
// but kept for parity and backward compatibility.
// Preserve the order of first appearance and the order within each group.
// Recent connections from the same assistant stay adjacent on smaller screens.
function groupConnections(keys) {
  const groups = new Map();
  for (const key of keys) {
    const name = key.name?.startsWith('OAuth: ') ? key.name : key.id;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(key);
  }
  return [...groups.values()].flat();
}

function describeScope(scope, t) {
  const option = SCOPE_OPTIONS.find(entry => entry.value === scope);
  return option ? t(option.descKey) : scope === 'openid' || scope === 'email' ? t('apiKeys.identityAccess') : null;
}

const SCOPE_OPTIONS = [
  { value: 'read:email',      label: 'read:email',      descKey: 'apiKeys.scopes.readDesc' },
  { value: 'search:email',    label: 'search:email',    descKey: 'apiKeys.scopes.searchDesc' },
  { value: 'send:email',      label: 'send:email',      descKey: 'apiKeys.scopes.sendDesc' },
  { value: 'manage:folders',  label: 'manage:folders',  descKey: 'apiKeys.scopes.foldersDesc' },
  { value: 'delete:email',    label: 'delete:email',    descKey: 'apiKeys.scopes.deleteDesc' },
  { value: 'manage:drafts',   label: 'manage:drafts',   descKey: 'apiKeys.scopes.draftsDesc' },
  { value: 'manage:contacts', label: 'manage:contacts', descKey: 'apiKeys.scopes.contactsDesc' },
  { value: 'schedule:email',  label: 'schedule:email',  descKey: 'apiKeys.scopes.scheduleDesc' },
  { value: 'manage:automations', label: 'manage:automations', descKey: 'apiKeys.scopes.automationsDesc' },
];

/**
 * Modal for creating a new API key.
 * Collects a name and one or more scopes, then calls onCreate(name, scopes).
 * While the request is in flight, inputs are disabled and the button shows a
 * spinner label. Errors surface inline below the form.
 */
function CreateKeyModal({ onCreate, onCancel, existingNames = [] }) {
  const t = useTranslations('dashboard');
  const [name, setName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Inline duplicate-name warning (case-insensitive). The server enforces this
  // with a 409; surfacing it as the user types avoids a wasted round-trip and
  // keeps key names distinguishable in the audit log.
  const trimmedName = name.trim();
  const isDuplicate =
    trimmedName.length > 0 &&
    existingNames.some(n => (n ?? '').trim().toLowerCase() === trimmedName.toLowerCase());

  const toggleScope = (value) => {
    setSelectedScopes(prev =>
      prev.includes(value) ? prev.filter(s => s !== value) : [...prev, value]
    );
  };

  const allScopesSelected = selectedScopes.length === SCOPE_OPTIONS.length;
  const toggleAllScopes = () => {
    setSelectedScopes(allScopesSelected ? [] : SCOPE_OPTIONS.map(o => o.value));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError(t('apiKeys.createModal.errNameRequired'));
      return;
    }
    if (trimmed.length > 128) {
      setError(t('apiKeys.createModal.errNameTooLong'));
      return;
    }
    if (selectedScopes.length === 0) {
      setError(t('apiKeys.createModal.errScopeRequired'));
      return;
    }
    if (isDuplicate) {
      setError(t('apiKeys.createModal.errNameDuplicate'));
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onCreate(trimmed, selectedScopes);
      // onCreate resolves with key data; parent (KeysPage) handles the reveal modal.
    } catch (err) {
      setError(err?.message ?? t('apiKeys.createModal.errCreateFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="scrim" onClick={submitting ? undefined : onCancel}>
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ width: 480 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-key-dialog-title"
      >
        {/* Header */}
        <div className="modal-h">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 id="create-key-dialog-title" style={{ margin: 0 }}>{t('apiKeys.createModal.title')}</h2>
              <div className="sub" style={{ marginTop: 4 }}>
                {t('apiKeys.createModal.sub')}
              </div>
            </div>
            <button
              onClick={onCancel}
              disabled={submitting}
              aria-label={t('apiKeys.createModal.cancel')}
              style={{
                background: 'transparent', border: 'none',
                cursor: submitting ? 'not-allowed' : 'pointer',
                color: 'var(--fg-3)', padding: 4, flexShrink: 0,
                lineHeight: 1, opacity: submitting ? 0.4 : 1,
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {/* Name field */}
            <div className="field" style={{ marginBottom: 20 }}>
              <label htmlFor="key-name" style={{
                display: 'block', fontFamily: 'var(--font-sans)', fontSize: 13,
                fontWeight: 500, color: 'var(--fg-2)', marginBottom: 6,
              }}>
                {t('apiKeys.createModal.keyName')}
              </label>
              <input
                id="key-name"
                className="input"
                type="text"
                placeholder={t('apiKeys.createModal.keyNamePlaceholder')}
                value={name}
                onChange={e => setName(e.target.value)}
                disabled={submitting}
                maxLength={128}
                autoFocus
                aria-invalid={isDuplicate || undefined}
                style={{
                  width: '100%', boxSizing: 'border-box',
                  borderColor: isDuplicate ? 'var(--red-500)' : undefined,
                }}
              />
              {isDuplicate && (
                <div style={{
                  marginTop: 6, fontFamily: 'var(--font-sans)', fontSize: 12,
                  color: 'var(--red-500)',
                }}>
                  {t('apiKeys.createModal.errNameDuplicate')}
                </div>
              )}
            </div>

            {/* Scopes */}
            <div style={{ marginBottom: 20 }}>
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 12, marginBottom: 8,
              }}>
                <div style={{
                  fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500,
                  color: 'var(--fg-2)',
                }}>
                  {t('apiKeys.createModal.permissions')}
                </div>
                <button
                  type="button"
                  onClick={() => !submitting && toggleAllScopes()}
                  disabled={submitting}
                  style={{
                    background: 'transparent', border: 'none', padding: 0,
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 500,
                    color: 'var(--brand)', opacity: submitting ? 0.5 : 1,
                  }}
                >
                  {allScopesSelected
                    ? t('apiKeys.createModal.clearAll')
                    : t('apiKeys.createModal.selectAll')}
                </button>
              </div>
              <div className="key-permissions" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {SCOPE_OPTIONS.map(opt => {
                  const checked = selectedScopes.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      style={{
                        display: 'flex', alignItems: 'flex-start', gap: 10,
                        padding: '10px 12px',
                        border: `1px solid ${checked ? 'var(--border-focus)' : 'var(--border-1)'}`,
                        borderRadius: 8,
                        background: checked ? 'var(--brand-soft)' : 'var(--bg-surface)',
                        cursor: submitting ? 'not-allowed' : 'pointer',
                        transition: 'border-color 120ms, background 120ms',
                        opacity: submitting ? 0.7 : 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => !submitting && toggleScope(opt.value)}
                        disabled={submitting}
                        style={{ marginTop: 1, accentColor: 'var(--brand)', flexShrink: 0 }}
                      />
                      <div>
                        <code style={{
                          fontFamily: 'var(--font-mono)', fontSize: 12.5,
                          color: checked ? 'var(--cobalt-700)' : 'var(--fg-1)',
                          fontWeight: 500,
                        }}>
                          {opt.label}
                        </code>
                        <div style={{
                          fontFamily: 'var(--font-sans)', fontSize: 12,
                          color: 'var(--fg-3)', marginTop: 1,
                        }}>
                          {t(opt.descKey)}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Error message */}
            {error && (
              <div style={{
                marginBottom: 16, padding: '10px 12px',
                background: 'var(--red-100)', border: '1px solid rgba(229,72,77,0.25)',
                borderRadius: 8, fontFamily: 'var(--font-sans)', fontSize: 13,
                color: 'var(--red-700)',
              }}>
                {error}
              </div>
            )}

            {/* Actions */}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Btn variant="secondary" onClick={onCancel} disabled={submitting}>
                {t('apiKeys.createModal.cancel')}
              </Btn>
              <Btn variant="primary" icon="key" type="submit" disabled={submitting || isDuplicate}>
                {submitting ? t('apiKeys.createModal.creating') : t('apiKeys.createModal.createKey')}
              </Btn>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── EditConnectionModal ──────────────────────────────────────────────────── */

/**
 * Modal for editing an existing connection's granted access — its scopes and
 * which inboxes it can reach — without the user reconnecting their MCP client.
 *
 * Inbox access has two modes:
 *   - "All inboxes": stored as inboxIds = null. Any inbox connected later is
 *     automatically reachable, so the user never has to re-grant.
 *   - "Specific inboxes": an explicit allowlist; at least one must be selected.
 *
 * On save it calls onSave(apiKey.id, { scopes, inboxIds }). onSave throws on
 * failure so the error can be shown inline; on success the modal closes.
 */
function EditConnectionModal({ apiKey, inboxes, onSave, onClose, scopeCap = 'none' }) {
  const t = useTranslations('dashboard');
  // A scope the key's holder may not be given is shown but cannot be ticked
  // (it can always be unticked). 'viewer': only the read-only allow-list.
  // 'no_widen': nothing beyond it that the key does not already have.
  const heldScopes = apiKey.scopes ?? [];
  const scopeLocked = (value) => scopeCap !== 'none'
    && !VIEWER_SCOPES.has(value)
    && (scopeCap === 'viewer' || !heldScopes.includes(value));
  const [selectedScopes, setSelectedScopes] = useState(apiKey.scopes ?? []);
  // inboxIds === null means "all inboxes". Otherwise it's an explicit allowlist.
  const [allInboxes, setAllInboxes] = useState(apiKey.inboxIds == null);
  const [selectedInboxIds, setSelectedInboxIds] = useState(
    () => (Array.isArray(apiKey.inboxIds) ? apiKey.inboxIds : []),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Close on Escape (parity with the ⌘K palette). The backdrop click already
  // dismisses; this adds keyboard parity. Blocked while a save is in flight.
  useEffect(() => {
    const onKey = (e) => { if (isKey(e, 'Escape') && !submitting) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [submitting, onClose]);

  const toggleScope = (value) => {
    setSelectedScopes(prev =>
      prev.includes(value) ? prev.filter(s => s !== value) : [...prev, value]
    );
  };

  const toggleInbox = (id) => {
    setSelectedInboxIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (selectedScopes.length === 0) {
      setError(t('apiKeys.editModal.errScopeRequired'));
      return;
    }
    if (!allInboxes && selectedInboxIds.length === 0) {
      setError(t('apiKeys.editModal.errInboxRequired'));
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSave(apiKey.id, {
        scopes: selectedScopes,
        inboxIds: allInboxes ? null : selectedInboxIds,
      });
      onClose();
    } catch (err) {
      setError(err?.message ?? t('apiKeys.editModal.errSaveFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="scrim" onClick={submitting ? undefined : onClose}>
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ width: 520 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-connection-dialog-title" data-access-editor
      >
        {/* Header */}
        <div className="modal-h">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 id="edit-connection-dialog-title" style={{ margin: 0 }}>{t('apiKeys.editModal.title')}</h2>
              <div className="sub" style={{ marginTop: 4 }}>
                {t('apiKeys.editModal.sub', { name: apiKey.name })}
              </div>
            </div>
            <button
              onClick={onClose}
              disabled={submitting}
              aria-label={t('apiKeys.editModal.cancel')}
              style={{
                background: 'transparent', border: 'none',
                cursor: submitting ? 'not-allowed' : 'pointer',
                color: 'var(--fg-3)', padding: 4, flexShrink: 0,
                lineHeight: 1, opacity: submitting ? 0.4 : 1,
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {/* Scopes */}
            <div style={{ marginBottom: 20 }}>
              <div style={{
                fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500,
                color: 'var(--fg-2)', marginBottom: 8,
              }}>
                {t('apiKeys.editModal.permissions')}
              </div>
              {scopeCap !== 'none' && (
                <div data-testid="scope-cap-note" style={{
                  fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)',
                  marginBottom: 8, lineHeight: 1.5,
                }}>
                  {t(scopeCap === 'viewer' ? 'apiKeys.editModal.viewerCapNote' : 'apiKeys.editModal.noWidenNote')}
                </div>
              )}
              <div className="key-permissions" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {SCOPE_OPTIONS.map(opt => {
                  const checked = selectedScopes.includes(opt.value);
                  const locked = !checked && scopeLocked(opt.value);
                  return (
                    <label
                      key={opt.value}
                      style={{
                        display: 'flex', alignItems: 'flex-start', gap: 10,
                        padding: '10px 12px',
                        border: `1px solid ${checked ? 'var(--border-focus)' : 'var(--border-1)'}`,
                        borderRadius: 8,
                        background: checked ? 'var(--brand-soft)' : 'var(--bg-surface)',
                        cursor: submitting || locked ? 'not-allowed' : 'pointer',
                        transition: 'border-color 120ms, background 120ms',
                        opacity: submitting ? 0.7 : locked ? 0.5 : 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => !submitting && !locked && toggleScope(opt.value)}
                        disabled={submitting || locked}
                        style={{ marginTop: 1, accentColor: 'var(--brand)', flexShrink: 0 }}
                      />
                      <div>
                        <code style={{
                          fontFamily: 'var(--font-mono)', fontSize: 12.5,
                          color: checked ? 'var(--cobalt-700)' : 'var(--fg-1)',
                          fontWeight: 500,
                        }}>
                          {opt.label}
                        </code>
                        <div style={{
                          fontFamily: 'var(--font-sans)', fontSize: 12,
                          color: 'var(--fg-3)', marginTop: 1,
                        }}>
                          {t(opt.descKey)}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Inbox access */}
            <div style={{ marginBottom: 20 }}>
              <div style={{
                fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500,
                color: 'var(--fg-2)', marginBottom: 8,
              }}>
                {t('apiKeys.editModal.inboxAccess')}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {/* All inboxes */}
                <label
                  style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10,
                    padding: '10px 12px',
                    border: `1px solid ${allInboxes ? 'var(--border-focus)' : 'var(--border-1)'}`,
                    borderRadius: 8,
                    background: allInboxes ? 'var(--brand-soft)' : 'var(--bg-surface)',
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    opacity: submitting ? 0.7 : 1,
                  }}
                >
                  <input
                    type="radio"
                    name="inbox-access-mode"
                    checked={allInboxes}
                    onChange={() => !submitting && setAllInboxes(true)}
                    disabled={submitting}
                    style={{ marginTop: 1, accentColor: 'var(--brand)', flexShrink: 0 }}
                  />
                  <div>
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>
                      {t('apiKeys.editModal.allInboxes')}
                    </div>
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)', marginTop: 1 }}>
                      {t('apiKeys.editModal.allInboxesDesc')}
                    </div>
                  </div>
                </label>

                {/* Specific inboxes */}
                <label
                  style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10,
                    padding: '10px 12px',
                    border: `1px solid ${!allInboxes ? 'var(--border-focus)' : 'var(--border-1)'}`,
                    borderRadius: 8,
                    background: !allInboxes ? 'var(--brand-soft)' : 'var(--bg-surface)',
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    opacity: submitting ? 0.7 : 1,
                  }}
                >
                  <input
                    type="radio"
                    name="inbox-access-mode"
                    checked={!allInboxes}
                    onChange={() => !submitting && setAllInboxes(false)}
                    disabled={submitting}
                    style={{ marginTop: 1, accentColor: 'var(--brand)', flexShrink: 0 }}
                  />
                  <div>
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>
                      {t('apiKeys.editModal.specificInboxes')}
                    </div>
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)', marginTop: 1 }}>
                      {t('apiKeys.editModal.specificInboxesDesc')}
                    </div>
                  </div>
                </label>
              </div>

              {/* Inbox checkboxes, shown only in "specific" mode */}
              {!allInboxes && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {inboxes.length === 0 ? (
                    <div style={{
                      padding: '10px 12px', borderRadius: 8,
                      background: 'var(--bg-sunken)', border: '1px solid var(--border-1)',
                      fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)',
                    }}>
                      {t('apiKeys.editModal.noInboxes')}
                    </div>
                  ) : (
                    inboxes.map(ib => {
                      const checked = selectedInboxIds.includes(ib.id);
                      return (
                        <label
                          key={ib.id}
                          style={{
                            display: 'flex', alignItems: 'center', gap: 10,
                            padding: '9px 12px',
                            border: `1px solid ${checked ? 'var(--brand)' : 'var(--border-1)'}`,
                            background: checked ? 'var(--brand-soft)' : 'var(--bg-surface)',
                            borderRadius: 8,
                            cursor: submitting ? 'not-allowed' : 'pointer',
                            opacity: submitting ? 0.7 : 1,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => !submitting && toggleInbox(ib.id)}
                            disabled={submitting}
                            style={{ accentColor: 'var(--brand)', flexShrink: 0 }}
                          />
                          <ProviderLogo kind={ib.provider} size={18} />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{
                              fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600,
                              color: 'var(--fg-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }}>
                              {ib.label}
                            </div>
                            <div style={{
                              fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--fg-3)',
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }}>
                              {ib.address}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Error message */}
            {error && (
              <div style={{
                marginBottom: 16, padding: '10px 12px',
                background: 'var(--red-100)', border: '1px solid rgba(229,72,77,0.25)',
                borderRadius: 8, fontFamily: 'var(--font-sans)', fontSize: 13,
                color: 'var(--red-700)',
              }}>
                {error}
              </div>
            )}

            <div className="access-save">
              <div role="status" className="access-summary">
                {t('apiKeys.createModal.permissions')} · {selectedScopes.length}
                {' · '}{allInboxes ? t('apiKeys.accessAll') : t('apiKeys.accessCount', { count: selectedInboxIds.length })}
                {SCOPE_OPTIONS.filter(({ value }) => selectedScopes.includes(value) !== (apiKey.scopes ?? []).includes(value))
                  .map(({ value }) => <span key={value}>{selectedScopes.includes(value) ? '+ ' : '− '}{value}</span>)}
              </div>
              <Btn variant="secondary" onClick={onClose} disabled={submitting}>
                {t('apiKeys.editModal.cancel')}
              </Btn>
              <Btn variant="primary" icon="check" type="submit" disabled={submitting}>
                {submitting ? t('apiKeys.editModal.saving') : t('apiKeys.editModal.save')}
              </Btn>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── KeyRevealModal ───────────────────────────────────────────────────────── */

/**
 * One-time key reveal modal.
 *
 * Shows the full raw key exactly once. The modal cannot be dismissed via the
 * backdrop or the × button until the user explicitly checks the acknowledge
 * checkbox. This enforces the one-time-reveal contract: if the user closes
 * without copying, the key cannot be retrieved.
 *
 * Props:
 *   rawKey   the full plaintext key string (mcpe_<64 hex chars>)
 *   keyName  human-readable name for context
 *   onDone   called when the user clicks "Done" after acknowledging
 */
function KeyRevealModal({ rawKey, keyName, mcpUrl, scopes, onDone }) {
  const t = useTranslations('dashboard');
  const [copied, setCopied] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  // Activation funnel: an API key was just created and shown. This is the
  // step immediately before "connect it in Claude", so it pinpoints where
  // users drop between having a key and connecting an inbox.
  useEffect(() => {
    trackProductEvent('api_key_revealed', { scope_profile: scopeProfile(scopes) });
  }, [scopes]);

  // Copying the key (or the config that contains it) is the acknowledgement:
  // it ticks the box, so the usual path is copy, then Done.
  const handleCopy = () => {
    navigator.clipboard?.writeText(rawKey).catch(() => {});
    setCopied(true);
    setAcknowledged(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const label = {
    fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600,
    color: 'var(--fg-3)', marginBottom: 6, letterSpacing: '0.01em',
  };

  return (
    <div className="scrim">
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ width: 560 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reveal-key-dialog-title"
      >
        <div className="modal-h">
          <h2 id="reveal-key-dialog-title">{t('apiKeys.revealModal.title')}</h2>
          <div className="sub">
            <span style={{ fontWeight: 600, color: 'var(--fg-1)' }}>{keyName}</span>
            {' '}{t('apiKeys.revealModal.createdJustNow')}
          </div>
        </div>

        <div className="modal-body" style={{ gap: 18 }}>
          {/* The key itself: shown in full, the copy button is the main action. */}
          <div>
            <div style={label}>{t('apiKeys.revealModal.keyLabel')}</div>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 8px 8px 14px',
              background: 'var(--bg-sunken)', border: '1px solid var(--border-1)', borderRadius: 10,
            }}>
              <code data-testid="reveal-key-value" style={{
                flex: 1, minWidth: 0,
                fontFamily: 'var(--font-mono)', fontSize: 13, lineHeight: 1.5,
                color: 'var(--fg-1)', wordBreak: 'break-all',
              }}>
                {rawKey}
              </code>
              <Btn variant={copied ? 'secondary' : 'primary'} size="sm" icon={copied ? 'check' : 'copy'} onClick={handleCopy}>
                {copied ? t('copy.copied') : t('copy.copy')}
              </Btn>
            </div>
            <div style={{ marginTop: 6, fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)', lineHeight: 1.5 }}>
              {t('apiKeys.revealModal.sub')}
            </div>
          </div>

          {/* Keep credentials in the Authorization header, never in a URL. */}
          {mcpUrl ? (
            <CopyField
              value={JSON.stringify({
                url: mcpUrl,
                headers: { Authorization: `Bearer ${rawKey}` },
              }, null, 2)}
              language="json"
              label={t('apiKeys.revealModal.urlLabel')}
              multiline
              onCopy={() => setAcknowledged(true)}
            />
          ) : null}

          {mcpUrl && (
            <div>
              <div style={label}>{t('apiKeys.revealModal.nextTitle')}</div>
              <ol style={{
                margin: '0 0 8px', paddingLeft: 18,
                fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-2)', lineHeight: 1.6,
              }}>
                <li>{t('apiKeys.revealModal.nextStep1')}</li>
                <li>
                  {t('apiKeys.revealModal.nextStep2')}
                  <CopyField value={mcpUrl} label={t('clients.mcpServerUrl')} />
                </li>
                <li>
                  {t('apiKeys.revealModal.nextStep3')}{' '}
                  <span style={{ fontStyle: 'italic', color: 'var(--fg-1)' }}>&ldquo;{t(FIRST_CALL_PROMPT_KEYS[0])}&rdquo;</span>
                </li>
              </ol>
              <a
                href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontFamily: 'var(--font-sans)', fontSize: 12.5, fontWeight: 600,
                  color: 'var(--brand)', textDecoration: 'none',
                }}
              >
                {t('apiKeys.revealModal.nextGuide')}
                <Icon name="chevron" size={12} color="var(--brand)" />
              </a>
            </div>
          )}
        </div>

        <div className="modal-foot" style={{ alignItems: 'center', gap: 16 }}>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginRight: 'auto', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={e => setAcknowledged(e.target.checked)}
              style={{ marginTop: 3, accentColor: 'var(--brand)', flexShrink: 0 }}
            />
            <span style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)', lineHeight: 1.5 }}>
              {t('apiKeys.revealModal.acknowledge')}
            </span>
          </label>
          <Btn variant="primary" onClick={onDone} disabled={!acknowledged}>
            {t('apiKeys.revealModal.done')}
          </Btn>
        </div>
      </div>
    </div>
  );
}

/* ── RevokeDialog ─────────────────────────────────────────────────────────── */

function RevokeDialog({ apiKey, revoking, onConfirm, onCancel }) {
  const t = useTranslations('dashboard');
  return (
    <div className="scrim" onClick={onCancel}>
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ width: 420 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="revoke-dialog-title"
      >
        <div className="modal-h">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h2 id="revoke-dialog-title" style={{ margin: 0 }}>{t('apiKeys.revokeDialog.title')}</h2>
              <div className="sub" style={{ marginTop: 4 }}>
                {t('apiKeys.revokeDialog.sub')}
              </div>
            </div>
            <button
              onClick={onCancel}
              disabled={revoking}
              aria-label={t('apiKeys.revokeDialog.cancel')}
              style={{
                background: "transparent", border: "none",
                cursor: revoking ? "not-allowed" : "pointer",
                color: "var(--fg-3)", padding: 4, flexShrink: 0,
                lineHeight: 1, opacity: revoking ? 0.4 : 1,
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {/* Key identity summary */}
          <div style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "12px 14px", background: "var(--bg-sunken)",
            borderRadius: 10, marginBottom: 20,
          }}>
            <Icon name="key" size={20} color="var(--fg-3)" />
            <div>
              <div style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, fontWeight: 600, color: "var(--fg-1)" }}>
                {apiKey.name}
              </div>
              <code style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--fg-3)" }}>
                {maskedKey(apiKey.keyPrefix)}
              </code>
            </div>
          </div>

          <p style={{ margin: "0 0 20px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--fg-2)", lineHeight: 1.55 }}>
            {t('apiKeys.revokeDialog.body')}
          </p>

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Btn variant="secondary" onClick={onCancel} disabled={revoking}>{t('apiKeys.revokeDialog.cancel')}</Btn>
            <Btn variant="danger" icon="trash" onClick={onConfirm} disabled={revoking}>
              {revoking ? t('apiKeys.revokeDialog.revoking') : t('apiKeys.revokeDialog.revokeKey')}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- API Keys ---------------- */
export function KeysPage({ taskView = false, keys, workspaceId = null, inboxes = [], mcpUrl, onCreate, onKeyCreated, onRevoke, onUpdate, userRole, currentUserId, members = [] }) {
  const airDashboard = useAirDashboard();
  const t = useTranslations('dashboard');
  // Edit and Revoke are offered only on keys this person may change: any key
  // for an owner/admin, otherwise only their own. Same rule the two routes
  // enforce (lib/api-keys/key-authority.ts), so nobody is shown a button that
  // can only answer 403. When the role is not known (older callers), keep the
  // buttons and let the server decide, as before.
  const mayChange = (k) => (userRole == null
    ? true
    : canChangeApiKey({ callerRole: userRole, callerId: currentUserId ?? '', keyCreatorId: k.createdBy }));
  // The scope cap follows the key's HOLDER: a viewer's key stays read-only
  // whoever edits it. A creator who is not in the member list (left, or not
  // loaded) may keep but not widen.
  const capFor = (k) => {
    if (k.createdBy && k.createdBy === currentUserId && userRole) return keyScopeCap(userRole);
    const holder = members.find(m => m.userId === k.createdBy);
    return keyScopeCap(holder?.role ?? null);
  };
  const [copiedId, setCopiedId] = useState(null);
  // The key object pending revoke confirmation, or null.
  const [confirmKey, setConfirmKey] = useState(null);
  // The key object currently being edited (scopes + inbox access), or null.
  const [editKey, setEditKey] = useState(null);
  // True while the revoke API call is in flight.
  const [revoking, setRevoking] = useState(false);
  // True when the create-key modal is open.
  const [createOpen, setCreateOpen] = useState(false);
  // True while the API key creation call is in flight.
  const [creating, setCreating] = useState(false);
  // The newly-created key data (including rawKey) to display in the reveal modal.
  const [revealData, setRevealData] = useState(null);

  const copyPrefix = (k) => {
    navigator.clipboard?.writeText(`mcpe_${k.keyPrefix}`);
    setCopiedId(k.id);
    setTimeout(() => setCopiedId(null), 1400);
  };

  const handleRevokeRequest = (k) => setConfirmKey(k);
  const handleRevokeCancel  = () => { if (!revoking) setConfirmKey(null); };

  const handleRevokeConfirm = async () => {
    if (!confirmKey || revoking) return;
    setRevoking(true);
    try {
      await onRevoke(confirmKey.id);
      setConfirmKey(null);
    } catch {
      // onRevoke already showed an error toast; leave dialog open.
    } finally {
      setRevoking(false);
    }
  };

  /**
   * Called by CreateKeyModal on submit. Delegates to the App-level `onCreate`
   * handler which makes the API call. On success, closes the create modal and
   * opens the reveal modal with the one-time raw key.
   */
  const handleCreate = async (name, scopes) => {
    setCreating(true);
    try {
      const data = await onCreate(name, scopes);
      // data includes: id, name, keyPrefix, scopes, createdAt, lastUsedAt, expiresAt, rawKey
      setCreateOpen(false);
      setRevealData(data);
    } finally {
      setCreating(false);
    }
  };

  /**
   * Called when the user clicks "Done" in the reveal modal (after acknowledging).
   * Adds the new key row to the parent's state and closes the reveal modal.
   */
  const handleRevealDone = () => {
    if (!revealData) return;
    const { rawKey: _, ...keyRow } = revealData; // strip rawKey before adding to state
    onKeyCreated(keyRow);
    setRevealData(null);
  };

  return (
    <div className={airDashboard ? "page air-keys" : "page"} data-key-task={taskView || undefined}>
      <PageHeader
        title={t('apiKeys.title')}
        sub={t('apiKeys.sub')}
        action={airDashboard && !keys.length ? null : <Btn variant="primary" icon={creating ? 'refresh' : 'plus'} onClick={() => setCreateOpen(true)} disabled={creating}>{creating ? t('apiKeys.creating') : t('apiKeys.newKey')}</Btn>}
      />

      <div className="card">
        {keys.length > 0 ? (
          <>
          <div className={airDashboard ? "tbl-wrap key-list" : "tbl-wrap"}>
          <table className="tbl tbl-api-keys">
            <thead>
              <tr>
                <th>{t(airDashboard ? 'apiKeys.colKey' : 'apiKeys.colName')}</th>
                {!airDashboard && <th>{t('apiKeys.colKey')}</th>}
                {!airDashboard && <th>{t('apiKeys.colScopes')}</th>}
                <th>{t('apiKeys.colAccess')}</th>
                <th>{t('apiKeys.colCreated')}</th>
                <th>{t('apiKeys.colLastUsed')}</th>
                <th className="right">{airDashboard ? t('inboxes.colActions') : ""}</th>
              </tr>
            </thead>
            <tbody>
              {(taskView ? groupConnections(keys) : keys).map(k => (
                <tr key={k.id}>
                  {!airDashboard && <td><strong style={{ fontWeight: 600 }}>{k.name}</strong></td>}
                  <td>
                    {airDashboard && <strong>{k.name}</strong>}
                    <div className={airDashboard ? "key-prefix" : undefined} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <code className="mono" style={airDashboard ? undefined : { background: "var(--bg-sunken)", padding: "3px 8px", borderRadius: 6, letterSpacing: "0.01em" }}>
                        {airDashboard ? `mcpe_${k.keyPrefix}••••` : maskedKey(k.keyPrefix)}
                      </code>
                      <Btn
                        variant="ghost"
                        size="sm"
                        icon={copiedId === k.id ? "check" : "copy"}
                        onClick={() => copyPrefix(k)}
                        title={t('apiKeys.copyPrefix')}
                        aria-label={copiedId === k.id ? t('copy.copied') : t('apiKeys.copyPrefix')}
                      >{""}</Btn>
                    </div>
                  </td>
                  <td data-label={t(airDashboard ? 'apiKeys.colAccess' : 'apiKeys.colScopes')}>
                    {airDashboard && <span className="key-access">{k.inboxIds == null
                      ? t('apiKeys.accessAll')
                      : t('apiKeys.accessCount', { count: k.inboxIds.length })}</span>}
                    {airDashboard && k.scopes.length > 0 ? (
                      <details className="key-scopes">
                        <summary>{t('apiKeys.createModal.permissions')} ({k.scopes.length})</summary>
                        <ul>{k.scopes.map(scope => <li key={scope}>{taskView && describeScope(scope, t)}<code>{scope}</code></li>)}</ul>
                      </details>
                    ) : <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {k.scopes.length === 0
                        ? <span style={{ fontFamily: "var(--font-sans)", fontSize: 12, color: "var(--fg-3)" }}>{t('apiKeys.noScopes')}</span>
                        : k.scopes.map(s => <Badge key={s} tone="neutral">{s}</Badge>)
                      }
                    </div>}
                  </td>
                  {!airDashboard && <td>
                    {k.inboxIds == null
                      ? <Badge tone="live">{t('apiKeys.accessAll')}</Badge>
                      : <Badge tone="neutral">{t('apiKeys.accessCount', { count: k.inboxIds.length })}</Badge>
                    }
                  </td>}
                  <td data-label={t('apiKeys.colCreated')} style={{ whiteSpace: "nowrap", color: "var(--fg-2)", fontFamily: "var(--font-sans)", fontSize: 13 }}>
                    {formatDate(k.createdAt)}
                  </td>
                  <td data-label={t('apiKeys.colLastUsed')} style={{ whiteSpace: "nowrap", color: k.lastUsedAt ? "var(--fg-2)" : "var(--fg-3)", fontFamily: "var(--font-sans)", fontSize: 13 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      {formatLastUsed(k.lastUsedAt, t)}
                      {idleDays(k) >= DORMANT_AFTER_DAYS && (
                        <Badge tone="amber" dot="amber">{t('apiKeys.dormant')}</Badge>
                      )}
                    </div>
                  </td>
                  <td className="right">
                    {mayChange(k) ? (
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                        {onUpdate && (
                          <Btn variant="secondary" size="sm" icon="settings" onClick={() => setEditKey(k)}>{t('apiKeys.editAccess')}</Btn>
                        )}
                        <Btn variant="danger" size="sm" onClick={() => handleRevokeRequest(k)}>{t('apiKeys.revoke')}</Btn>
                      </div>
                    ) : (
                      <span data-testid="key-not-yours" style={{ fontFamily: "var(--font-sans)", fontSize: 12, color: "var(--fg-3)" }}>
                        {t('apiKeys.notYours')}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {/*
            The one thing this page did not say, and the reason a connector can
            outlive the user's belief that they removed it: disconnecting or
            deleting a connector inside Claude is a change on Claude's side.
            Calling our revocation endpoint is optional under RFC 7009 and
            clients do not always do it, so the row above can still be a live
            credential. This page is where access actually ends.
          */}
          <p className="key-notice" data-testid="revoke-reality" style={{ margin: 0, padding: "12px 20px 14px", borderTop: "1px solid var(--border-1)", fontFamily: "var(--font-sans)", fontSize: 12.5, color: "var(--fg-3)", lineHeight: 1.6 }}>
            {t('apiKeys.revokeReality')}
          </p>
          </>
        ) : (
          <div className="empty">
            <div className="ico"><Icon name="key" size={20} /></div>
            <h3>{t('apiKeys.emptyTitle')}</h3>
            <p>{t('apiKeys.emptyDesc')}</p>
            <div style={{ marginTop: 8 }}>
              <Btn variant="primary" icon="plus" onClick={() => setCreateOpen(true)} disabled={creating}>{t('apiKeys.newKey')}</Btn>
            </div>
          </div>
        )}
      </div>

      <div className="card key-config" style={{ marginTop: 14 }}>
        <div className="card-h">
          <div>
            <div className="title">{t('apiKeys.connectUrlTitle')}</div>
            <div className="sub">{t.rich('apiKeys.connectUrlSub', RICH)}</div>
          </div>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <CopyField
            value={JSON.stringify({
              url: mcpUrl,
              headers: { Authorization: 'Bearer YOUR_API_KEY' },
            }, null, 2)}
            language="json"
            label={airDashboard ? 'JSON' : t('apiKeys.mcpServerUrl')}
            multiline
          />
          <div className="key-warning" style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-3)', lineHeight: 1.6 }}>
            {t.rich('apiKeys.urlWarning', RICH)}
          </div>
          <CopyField
            value={`curl -X POST ${mcpUrl} \\\n  -H "Authorization: Bearer YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`}
            language="bash"
            label={airDashboard ? 'cURL' : t('apiKeys.authHeaderLabel')}
            multiline
          />
        </div>
      </div>

      {/* Webhooks for new mail sit with the keys: both are how your own agents use MCPEmails. */}
      <WebhooksPanel workspaceId={workspaceId} inboxes={inboxes} planName={planDisplayName} />

      {confirmKey && (
        <RevokeDialog
          apiKey={confirmKey}
          revoking={revoking}
          onConfirm={handleRevokeConfirm}
          onCancel={handleRevokeCancel}
        />
      )}

      {createOpen && (
        <CreateKeyModal
          onCreate={handleCreate}
          onCancel={() => setCreateOpen(false)}
          existingNames={keys.map(k => k.name)}
        />
      )}

      {revealData && (
        <KeyRevealModal
          rawKey={revealData.rawKey}
          keyName={revealData.name}
          scopes={revealData.scopes ?? []}
          mcpUrl={mcpUrl}
          onDone={handleRevealDone}
        />
      )}

      {editKey && (
        <EditConnectionModal
          apiKey={editKey}
          scopeCap={userRole == null ? 'none' : capFor(editKey)}
          inboxes={inboxes}
          onSave={onUpdate}
          onClose={() => setEditKey(null)}
        />
      )}
    </div>
  );
}

/* ---------------- Workflows ---------------- */

// Kept separate from the customer-facing workflow library above. Bulk-run
// controls need their own route/API wiring before they can replace it.
//
// Stop is an operator action (owner/admin/member). Viewers are read-only, and
// PATCH /api/workflows/runs refuses them with a 403, so for a viewer the button
// is shown disabled with the reason beside it instead of failing on click.
export const BULK_RUNS_ACTIVE_POLL_MS = 5_000;
export const BULK_RUNS_IDLE_POLL_MS = 60_000;
const isActiveBulkRun = (run) => run.status === 'running' || run.status === 'cancelling';

const BULK_RUNS_HEAD = <thead><tr><th>Action</th><th>Inbox</th><th>Progress</th><th>Status</th><th>Started</th><th /></tr></thead>;

function BulkRunsPanel({ userRole }) {
  const t = useTranslations('dashboard');
  const canStop = canOperateWorkspace(userRole);
  const [actionError, setError] = useState('');
  const [cancelling, setCancelling] = useState(null);

  // Through the dashboard cache ('live': runs start from an MCP client, not
  // this page). The cached list shows at once on coming back; a refresh runs
  // on every visit, then every 5 s while a run is in flight and 60 s while
  // idle, paused while the tab is hidden and refreshed the moment it is shown.
  // The idle refresh is what notices a new run. A cadence change restarts
  // the clock from the answer that changed it.
  const [lastActive, setLastActive] = useState(false);
  const { data, error: loadError, isLoading: loading, isFresh, mutate } = useDashboardData('/api/workflows/runs', {
    tier: 'live',
    refreshMs: lastActive ? BULK_RUNS_ACTIVE_POLL_MS : BULK_RUNS_IDLE_POLL_MS,
  });
  const runs = data?.runs || [];
  const anyActive = runs.some(isActiveBulkRun);
  if (data !== undefined && anyActive !== lastActive) setLastActive(anyActive);
  // A failed Stop is cleared by the next answer that changes the list.
  const [errorFor, setErrorFor] = useState(data);
  if (errorFor !== data) {
    setErrorFor(data);
    if (actionError) setError('');
  }
  const error = actionError
    || (loadError ? (typeof loadError.body?.error === 'string' ? loadError.body.error : 'Failed to load runs.') : '');

  const cancel = async (id) => {
    setCancelling(id);
    setError('');
    try {
      const response = await fetch('/api/workflows/runs', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not request cancellation.');
      await mutate();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not request cancellation.'); }
    finally { setCancelling(null); }
  };

  return <section style={{ marginTop: 28 }}>
    {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
    {!canStop && <div className="alert" role="status" data-testid="bulk-runs-viewer-notice" style={{ marginBottom: 12 }}>{t('workflows.bulkRuns.viewerNotice')}</div>}
    <div className="card">
      <div className="card-h">
        <div className="grow">
          <div className="title">Large-work controls</div>
          <div className="sub">See bulk inbox work as it happens. Stop prevents work that has not started; it does not undo messages already changed.</div>
        </div>
      </div>
      {/* The card and its title never wait; only the rows do. While the
          first copy loads, the table head shows over shimmer rows inside a
          block that keeps the height the list last had. */}
      <StableBlock
        id="workflows-runs"
        className="tbl-wrap"
        loading={loading}
        skeleton={<table className="tbl" data-testid="bulk-runs-skeleton">{BULK_RUNS_HEAD}<SkeletonTableRows columns={['55%', '70%', '60%', '45%', '65%', null]} rows={3} cellHeight={20} /></table>}
      >
      {data === undefined ? null : runs.length === 0 ? <div className="empty"><div className="ico"><Icon name="activity" size={20} /></div><h3>No large-work runs yet</h3><p>Bulk move and flag actions will appear here while they run.</p></div> :
        <table className="tbl">{BULK_RUNS_HEAD}<tbody>{runs.map((run) => {
          const active = isActiveBulkRun(run);
          const label = run.operation.replaceAll('_', ' ');
          const status = run.status.replaceAll('_', ' ');
          return <tr key={run.id}><td style={{ fontWeight: 500 }}>{label.charAt(0).toUpperCase() + label.slice(1).toLowerCase()}</td><td>{run.inbox}</td><td><span style={{ fontVariantNumeric: 'tabular-nums' }}>{run.processed} / {run.total}</span> <span className="sub">processed · {run.succeeded} changed{run.failed ? ` · ${run.failed} failed` : ''}</span></td><td><Badge tone={run.status === 'completed' ? 'live' : run.status === 'cancelled_partial' ? 'amber' : active ? 'brand' : 'red'}>{status.charAt(0).toUpperCase() + status.slice(1)}</Badge></td><td className="sub" style={{ whiteSpace: 'nowrap' }}>{new Date(run.createdAt).toLocaleString()}</td><td className="right">{active && <Btn variant="secondary" size="sm" disabled={!canStop || !isFresh || run.status === 'cancelling' || cancelling === run.id} title={canStop ? undefined : t('workflows.bulkRuns.stopViewerTitle')} onClick={canStop ? () => cancel(run.id) : undefined}>{run.status === 'cancelling' ? 'Stopping…' : 'Stop'}</Btn>}</td></tr>;
        })}</tbody></table>}
      </StableBlock>
    </div>
  </section>;
}

/* ---------------- Usage ---------------- */

/**
 * UsagePage: real data from activity_log, passed as the `usageData` prop.
 *
 * A history view with one meter at the top. The allowance bar was removed in
 * the 2026-08-19 repricing because the number it showed (the silent abuse
 * ceiling) was not something a customer could buy their way out of. It is
 * back since 2026-09-12 for exactly one case, a metered Free workspace,
 * because that number is now public, sold, and the one the MCP edge function
 * refuses at: 150 email actions a month after a 3-day grace period
 * (docs/PLAN-free-action-cap-150.md). From 80% the strip is joined by a
 * banner that names the plan that removes the cap, carrying the offer to
 * checkout and to /pricing the same way the inbox-cap notice does. Paid plans
 * still have a ceiling and it is still deliberately invisible here: they
 * arrive with `actionAllowance.monthly.cap` null and get no bar at all.
 *
 * usageData shape:
 *   dailyCounts  Array<{ date: "YYYY-MM-DD", count: number }>, 30 entries oldest-first
 *   totalCalls   number  (sum over the 30-day window)
 *   byTool       Array<{ tool: string, count: number, pct: number }>, sorted desc
 *   byInbox      Array<{ inboxId: string, label: string, address: string, count: number, pct: number }>, sorted desc
 */
export function UsagePage({ usageData, planLimits, actionAllowance = null, stripePrices = null, workspaceId = null, onConnect, onGoToKeys }) {
  const airDashboard = useAirDashboard();
  const t = useTranslations('dashboard');
  // The banner's annual CTA label lives beside the modal's, in dashboardChrome.
  const trc = useTranslations('dashboardChrome');
  // Monthly by default, like every paywall in the product; the choice control
  // in the banner can switch it. Hoisted here because the banner renders from
  // a conditional and hooks cannot live inside it.
  const [capInterval, setCapInterval] = useState('month');
  const { locale } = useAppLocale();
  const inCurrency = usePriceText();
  const allowanceState = allowanceTileState(actionAllowance);
  const allowance = allowanceProgress(actionAllowance);
  const {
    dailyCounts = [],
    totalCalls = 0,
    byTool = [],
    byInbox = [],
  } = usageData ?? {};

  // The analytics window this plan buys (Free 30, Personal 90, Pro and
  // Business 730). Every figure on this page comes from a query scoped to it.
  const historyDays = planLimits?.historyDays ?? 30;
  // What is drawn: the window minus the quiet days before the first call, never
  // under 30. Rows past 90 days were deleted on every plan until 2026-10-20, so
  // a 730-day window would otherwise chart ~640 empty days and divide the
  // average by days that never had data. The labels quote what is drawn.
  const shownCounts = trimLeadingQuietDays(dailyCounts);
  const shownDays = shownCounts.length || historyDays;

  // Derived stats
  const avgPerDay = totalCalls > 0 ? Math.round(totalCalls / shownDays) : 0;
  const busiestDay = dailyCounts.reduce(
    (best, d) => (d.count > best.count ? d : best),
    { date: '', count: 0 },
  );

  // Show a page-level empty state when there is no usage data yet.
  const isEmpty = totalCalls === 0;

  return (
    <div className="page">
      <PageHeader
        title={t('usage.title')}
        sub={t('usage.sub', { days: shownDays })}
      />

      {/* The allowance strip: bar plus one sentence for a metered Free
          workspace, one sentence alone for grace and exempt, nothing for a
          paid plan. Above both the empty and the normal state, because a
          workspace in its grace week has usually made no calls yet and that
          is precisely when "not counted until" is worth reading. */}
      {allowanceState !== 'plain' && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: 12,
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          color: 'var(--fg-3)',
        }}>
          <ActionAllowanceBar progress={allowance} width={120} height={4} />
          <span>
            {allowanceState === 'counting'
              ? (allowance.atLimit
                  ? t('usage.allowanceReached', { cap: allowance.cap, date: formatUtcDate(actionAllowance.monthly.resets_at) })
                  : t('usage.allowanceCounting', { used: allowance.used, cap: allowance.cap, date: formatUtcDate(actionAllowance.monthly.resets_at) }))
              : allowanceState === 'grace'
                ? t('usage.allowanceGrace', { date: formatUtcDate(actionAllowance.grace_ends_at) })
                : t('usage.allowanceExempt')}
          </span>
        </div>
      )}

      {/* From 80% of the allowance: the numbers, what stops at the cap, and
          the plan that removes it. Same shape as the inbox-cap notice on the
          Inboxes page, same offer module pattern (usage-cap-offer.mjs), same
          two links: a locale-aware Link to /pricing and a plain anchor to the
          checkout route that must never be prefetched. Both are built by the
          offer module so they carry plan, interval and offer=usage_cap, the
          same three values the 80% and 100% emails carry. No paywall beacon
          here either: nothing was refused by rendering this. */}
      {showUsageCapBanner(actionAllowance) && (() => {
        const offer = usageCapOffer({ reached: allowance.atLimit });
        const annual = annualOfferForPlan(stripePrices, offer.plan);
        const tone = allowanceTone(allowance);
        const copyValues = {
          used: allowance.used,
          cap: allowance.cap,
          date: formatUtcDate(actionAllowance.monthly.resets_at),
        };
        return (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            padding: '14px 16px',
            marginBottom: 12,
            background: 'var(--brand-soft)',
            border: `1px solid ${tone === 'red' ? 'rgba(239,68,68,0.35)' : 'rgba(37,71,229,0.18)'}`,
            borderRadius: 10,
          }}>
            <Icon name="zap" size={16} color={allowanceToneColor(tone)} />
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <div style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 13.5,
                fontWeight: 600,
                color: 'var(--fg-1)',
                marginBottom: 2,
              }}>
                {t(offer.titleKey)}
              </div>
              <div style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 12.5,
                color: 'var(--fg-3)',
                lineHeight: 1.5,
              }}>
                {inCurrency(t(offer.bodyKey, copyValues))}
              </div>
              {/* What $5 buys, in the Billing card's own words. */}
              <div style={{
                marginTop: 6,
                fontFamily: 'var(--font-sans)',
                fontSize: 12,
                color: 'var(--fg-3)',
              }}>
                {offer.featureKeys.map((key) => t(key)).join(' · ')}
              </div>
              {annual && (
                <div style={{ marginTop: 10 }}>
                  <UpgradeIntervalChoice
                    offer={annual}
                    value={capInterval}
                    onChange={setCapInterval}
                    size="sm"
                  />
                </div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Link
                href={usageCapCompareHref(offer.plan, capInterval === 'year')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: 32,
                  padding: '0 10px',
                  color: 'var(--fg-2)',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 12.5,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {t('usage.capCompare')}
              </Link>
              <a
                href={usageCapCheckoutHref(offer.plan, capInterval === 'year', locale)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 32,
                  padding: '0 14px',
                  background: 'var(--brand)',
                  color: '#fff',
                  borderRadius: 8,
                  fontFamily: 'var(--font-sans)',
                  fontSize: 12.5,
                  fontWeight: 500,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {inCurrency(upgradeCtaLabel(trc, {
                  offer: annual,
                  interval: capInterval,
                  planName: planDisplayName(offer.plan),
                  monthlyLabel: t(offer.ctaKey),
                }))}
              </a>
            </div>
            {/* The action allowance is a Free-plan limit, so this button
                always opens a new subscription. */}
            <CheckoutReassurance locale={locale} align="right" style={{ flexBasis: '100%' }} />
            {/* The 3-month pass, below the subscription offer, only once the
                server says this workspace has been at a cap for 72 hours and
                is in the pass arm (PersonalPass.jsx, pass-offer.ts). */}
            <PassOfferLine surface="cap_banner" workspaceId={workspaceId} enabled={allowance.atLimit} />
          </div>
        );
      })()}

      {isEmpty ? (
        /* ── Empty state ───────────────────────────────────────────────── */
        <div className="card" style={{ marginTop: 14 }}>
          <div className="empty">
            <div className="ico">
              <Icon name="activity" size={20} />
            </div>
            <h3>{t('usage.emptyTitle')}</h3>
            <p>
              {t('usage.emptyDesc')}
            </p>
            <div style={{ marginTop: 12, display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              {onConnect && (
                <Btn variant="primary" icon="plus" onClick={onConnect}>
                  {t('usage.connectInbox')}
                </Btn>
              )}
              {onGoToKeys && (
                <Btn variant="secondary" icon="key" onClick={onGoToKeys}>
                  {t('usage.createApiKey')}
                </Btn>
              )}
              <a
                href="/docs"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 13,
                  color: 'var(--brand)',
                  textDecoration: 'none',
                  fontWeight: 500,
                  padding: '0 2px',
                }}
              >
                {t('usage.viewDocs')}
              </a>
            </div>
          </div>
        </div>
      ) : airDashboard ? (
        <UsageInsights dailyCounts={shownCounts} totalCalls={totalCalls} byTool={byTool} byInbox={byInbox} shownDays={shownDays} />
      ) : (
        /* ── Normal state ──────────────────────────────────────────────── */
        <>
          {/* Summary stats */}
          <div className="stat-grid usage-stat-grid">
            <div className="stat">
              <div className="label">{t('usage.totalCalls', { days: shownDays })}</div>
              <div className="value">{totalCalls.toLocaleString()}</div>
              <div className="delta">{t('usage.totalCallsDelta')}</div>
            </div>
            <div className="stat">
              <div className="label">{t('usage.dailyAverage')}</div>
              <div className="value">{avgPerDay.toLocaleString()}</div>
              <div className="delta">{t('usage.dailyAverageDelta')}</div>
            </div>
            <div className="stat">
              <div className="label">{t('usage.busiestDay')}</div>
              <div className="value">{busiestDay.count.toLocaleString()}</div>
              <div className="delta">
                {busiestDay.date ? formatBarDate(busiestDay.date) : '–'}
              </div>
            </div>
          </div>

          {/* 30-day bar chart */}
          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-h">
              <div>
                <div className="title">{t('usage.callsPerDayTitle')}</div>
                <div className="sub">{t('usage.callsPerDaySub', { days: shownDays })}</div>
              </div>
            </div>
            <div className="card-body">
              <UsageChart30 dailyCounts={shownCounts} />
            </div>
          </div>

          {/* Breakdown by tool */}
          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-h">
              <div className="title">{t('usage.callsByToolTitle')}</div>
            </div>
            {byTool.length === 0 ? (
              <div className="empty" style={{ padding: '28px 20px' }}>
                <div className="ico"><Icon name="zap" size={18} /></div>
                <h3 style={{ fontSize: 14 }}>{t('usage.noToolCallsTitle')}</h3>
                <p style={{ fontSize: 12.5 }}>{t('usage.noToolCallsDesc', { days: historyDays })}</p>
              </div>
            ) : (
              <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{t('usage.colTool')}</th>
                    <th>{t('usage.colCalls')}</th>
                    <th>{t('usage.colShare')}</th>
                    <th style={{ width: 200 }}>{''}</th>
                  </tr>
                </thead>
                <tbody>
                  {byTool.map((row) => (
                    <tr key={row.tool}>
                      <td>
                        <code
                          className="mono"
                          style={{ color: 'var(--cobalt-700)', fontWeight: 500 }}
                        >
                          {row.tool}
                        </code>
                      </td>
                      <td className="mono">{row.count.toLocaleString()}</td>
                      <td className="mono">{row.pct}%</td>
                      <td>
                        <div style={{
                          height: 6,
                          borderRadius: 3,
                          background: 'var(--ink-100)',
                          overflow: 'hidden',
                        }}>
                          <div style={{
                            width: row.pct + '%',
                            height: '100%',
                            background: 'var(--cobalt-500)',
                            borderRadius: 3,
                            transition: 'width 400ms var(--ease-out)',
                          }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>

          {/* Breakdown by inbox: only shown when multiple inboxes have activity */}
          {byInbox.length > 0 && (
            <div className="card" style={{ marginTop: 14 }}>
              <div className="card-h">
                <div className="title">{t('usage.callsByInboxTitle')}</div>
              </div>
              <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{t('usage.colInbox')}</th>
                    <th>{t('usage.colAddress')}</th>
                    <th>{t('usage.colCalls')}</th>
                    <th>{t('usage.colShare')}</th>
                    <th style={{ width: 200 }}>{''}</th>
                  </tr>
                </thead>
                <tbody>
                  {byInbox.map((ib) => (
                    <tr key={ib.inboxId} style={ib.archived ? { opacity: 0.6 } : undefined}>
                      <td>
                        <strong style={{ fontWeight: 600, color: ib.archived ? 'var(--fg-3)' : undefined }}>
                          {ib.label}
                        </strong>
                        {ib.archived && (
                          <span style={{ marginLeft: 8 }}>
                            <Badge tone="neutral">{t('usage.inboxArchived')}</Badge>
                          </span>
                        )}
                      </td>
                      <td className="mono" style={{ color: 'var(--fg-3)' }}>
                        {ib.address}
                      </td>
                      <td className="mono">{ib.count.toLocaleString()}</td>
                      <td className="mono">{ib.pct}%</td>
                      <td>
                        <div style={{
                          height: 6,
                          borderRadius: 3,
                          background: 'var(--ink-100)',
                          overflow: 'hidden',
                        }}>
                          <div style={{
                            width: ib.pct + '%',
                            height: '100%',
                            background: 'var(--cobalt-400)',
                            borderRadius: 3,
                            transition: 'width 400ms var(--ease-out)',
                          }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ---------------- Settings ---------------- */

/**
 * ProfileSection: display name update form + read-only email display.
 *
 * Calls PATCH /api/user/profile on submit and surfaces success / error
 * feedback inline below the form using the same inline feedback pattern
 * used elsewhere in the dashboard.
 *
 * Props:
 *   displayName  current display name from the users table (may be empty string)
 *   email        read-only email address from Supabase Auth (never editable here)
 */
function ProfileSection({ displayName: initialDisplayName, email }) {
  const t = useTranslations('dashboard');
  const [name, setName] = useState(initialDisplayName ?? '');
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  // Title and phone for the company signature ({title}, {phone}; MCPE-15).
  // Read from GET /api/user/profile through the dashboard cache ('settled':
  // only this person changes it). The two fields are in the layout from the
  // first frame, disabled and empty with a shimmer until it answers, so the
  // card never grows when the answer lands.
  const { data: profile, isLoading: profileLoading, mutate: mutateProfile } = useDashboardData('/api/user/profile');
  const sigSaved = profile
    ? { title: profile.signatureTitle ?? '', phone: profile.signaturePhone ?? '' }
    : null;
  const [sigTitle, setSigTitle] = useState('');
  const [sigPhone, setSigPhone] = useState('');
  // The saved values the two inputs were last filled from. The inputs follow
  // a newer saved copy only while they still hold the old one, so a
  // background refresh never overwrites what is being typed.
  const [sigSeed, setSigSeed] = useState(null);
  if (sigSaved && (sigSeed === null || sigSeed.title !== sigSaved.title || sigSeed.phone !== sigSaved.phone)) {
    const untouched = sigSeed === null || (sigTitle.trim() === sigSeed.title && sigPhone.trim() === sigSeed.phone);
    if (untouched) {
      setSigSeed(sigSaved);
      setSigTitle(sigSaved.title);
      setSigPhone(sigSaved.phone);
    }
  }
  const sigDirty = sigSaved !== null && (sigTitle.trim() !== sigSaved.title || sigPhone.trim() !== sigSaved.phone);

  // Email change is its own self-contained flow: it does not write the users
  // table directly — POST /api/user/email starts a confirmation flow and the
  // address only changes once the user clicks the link sent to the new inbox.
  const [emailValue, setEmailValue] = useState(email ?? '');
  const [emailSaving, setEmailSaving] = useState(false);
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const normalizedEmail = emailValue.trim().toLowerCase();
  const emailDirty = normalizedEmail !== (email ?? '').toLowerCase();
  const emailValid = EMAIL_RE.test(normalizedEmail) && normalizedEmail.length <= 254;

  const handleEmailSubmit = async () => {
    if (emailSaving || !emailDirty) return;
    if (!emailValid) {
      toast({ message: t('settings.profile.errEmailInvalid'), variant: 'error' });
      return;
    }

    setEmailSaving(true);
    try {
      const res = await fetch('/api/user/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
      });

      if (!res.ok) {
        let message = t('settings.profile.errEmailFailed');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') message = data.error;
        } catch { /* ignore */ }
        toast({ message, variant: 'error' });
        return;
      }

      toast({ message: t('settings.profile.emailConfirmSent', { email: normalizedEmail }), variant: 'success' });
    } catch {
      toast({ message: t('settings.profile.networkError'), variant: 'error' });
    } finally {
      setEmailSaving(false);
    }
  };

  // True when there is a pending unsaved change
  const isDirty = name.trim() !== (initialDisplayName ?? '').trim() || sigDirty;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    const trimmed = name.trim();
    if (trimmed.length === 0) {
      toast({ message: t('settings.profile.errEmpty'), variant: 'error' });
      return;
    }
    if (trimmed.length > 100) {
      toast({ message: t('settings.profile.errTooLong'), variant: 'error' });
      return;
    }

    setSaving(true);

    try {
      const res = await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: trimmed,
          ...(sigSaved !== null ? { signatureTitle: sigTitle, signaturePhone: sigPhone } : {}),
        }),
      });

      if (!res.ok) {
        let message = t('settings.profile.errSaveFailed');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') message = data.error;
        } catch { /* ignore */ }
        toast({ message, variant: 'error' });
        return;
      }

      if (sigSaved !== null) {
        // Write the server's answer through, so coming back shows it.
        const answer = await res.json().catch(() => null);
        const next = {
          title: typeof answer?.signatureTitle === 'string' ? answer.signatureTitle : (answer?.signatureTitle === null ? '' : sigTitle.trim()),
          phone: typeof answer?.signaturePhone === 'string' ? answer.signaturePhone : (answer?.signaturePhone === null ? '' : sigPhone.trim()),
        };
        await mutateProfile(current => ({ ...(current ?? {}), signatureTitle: next.title, signaturePhone: next.phone }), { revalidate: false });
        // The inputs now hold the saved values (maybe with spaces the server
        // trimmed): later saved copies may fill them again.
        setSigSeed(next);
      }
      toast({ message: t('settings.profile.updated'), variant: 'success' });
    } catch {
      toast({ message: t('settings.profile.networkError'), variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setName(initialDisplayName ?? '');
    if (sigSaved !== null) {
      setSigSeed(sigSaved);
      setSigTitle(sigSaved.title);
      setSigPhone(sigSaved.phone);
    }
  };

  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.profile.title')}</div>
          <div className="sub">{t('settings.profile.sub')}</div>
        </div>
      </div>
      <form onSubmit={handleSubmit}>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Display name: editable */}
          <div className="field">
            <label
              htmlFor="profile-display-name"
              style={{
                display: 'block',
                fontFamily: 'var(--font-sans)',
                fontSize: 13,
                fontWeight: 500,
                color: 'var(--fg-2)',
                marginBottom: 6,
              }}
            >
              {t('settings.profile.displayName')}
            </label>
            <input
              id="profile-display-name"
              className="input"
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              disabled={saving}
              maxLength={100}
              placeholder={t('settings.profile.namePlaceholder')}
              style={{ width: '100%', boxSizing: 'border-box' }}
              autoComplete="name"
            />
          </div>

          {/* Title and phone: what {title} and {phone} become in a company signature */}
          <div className="field" data-profile-signature-fields aria-busy={profileLoading || undefined}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                <label htmlFor="profile-signature-title" style={{ display: 'block', fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500, color: 'var(--fg-2)', marginBottom: 6 }}>
                  {t('settings.profile.signatureTitle')}
                </label>
                <div className="input-sk-wrap">
                  <input
                    id="profile-signature-title"
                    className="input"
                    type="text"
                    value={sigTitle}
                    onChange={e => setSigTitle(e.target.value)}
                    disabled={saving || sigSaved === null}
                    maxLength={100}
                    autoComplete="organization-title"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                  {profileLoading && <span className="sk input-sk" aria-hidden="true" style={{ width: '45%' }} />}
                </div>
              </div>
              <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                <label htmlFor="profile-signature-phone" style={{ display: 'block', fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500, color: 'var(--fg-2)', marginBottom: 6 }}>
                  {t('settings.profile.signaturePhone')}
                </label>
                <div className="input-sk-wrap">
                  <input
                    id="profile-signature-phone"
                    className="input"
                    type="tel"
                    value={sigPhone}
                    onChange={e => setSigPhone(e.target.value)}
                    disabled={saving || sigSaved === null}
                    maxLength={40}
                    autoComplete="tel"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                  {profileLoading && <span className="sk input-sk" aria-hidden="true" style={{ width: '55%' }} />}
                </div>
              </div>
            </div>
            <span style={{ display: 'block', marginTop: 4, fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
              {t('settings.profile.signatureHint')}
            </span>
          </div>

          {/* Email: editable via a confirmation flow */}
          <div className="field">
            <label
              htmlFor="profile-email"
              style={{
                display: 'block',
                fontFamily: 'var(--font-sans)',
                fontSize: 13,
                fontWeight: 500,
                color: 'var(--fg-2)',
                marginBottom: 6,
              }}
            >
              {t('settings.profile.email')}
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <input
                id="profile-email"
                className="input"
                type="email"
                value={emailValue}
                onChange={e => setEmailValue(e.target.value)}
                disabled={emailSaving}
                maxLength={254}
                autoComplete="email"
                style={{ flex: 1, minWidth: 0, boxSizing: 'border-box' }}
                aria-describedby="profile-email-hint"
              />
              <Btn
                variant="secondary"
                type="button"
                onClick={handleEmailSubmit}
                disabled={emailSaving || !emailDirty || !emailValid}
              >
                {emailSaving ? t('settings.profile.emailSending') : t('settings.profile.emailChange')}
              </Btn>
            </div>
            <span
              id="profile-email-hint"
              style={{
                display: 'block',
                marginTop: 4,
                fontFamily: 'var(--font-sans)',
                fontSize: 12,
                color: 'var(--fg-3)',
              }}
            >
              {t('settings.profile.emailHint')}
            </span>
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Btn
              variant="secondary"
              type="button"
              onClick={handleCancel}
              disabled={saving || !isDirty}
            >
              {t('settings.profile.cancel')}
            </Btn>
            <Btn
              variant="primary"
              type="submit"
              disabled={saving || !isDirty}
            >
              {saving ? t('settings.profile.saving') : t('settings.profile.saveChanges')}
            </Btn>
          </div>
        </div>
      </form>
    </div>
  );
}

/**
 * PasswordSection: change-password form.
 *
 * Collects the current password (for re-authentication / verification) plus
 * a new password and a confirmation field. Validation is done client-side
 * first; the API route performs server-side validation and verifies the
 * current password via supabase.auth.signInWithPassword before calling
 * supabase.auth.updateUser({ password: newPassword }).
 *
 * Success and error feedback are surfaced via the parent's toast handler
 * (onToast) rather than inline, matching the pattern used by other
 * dashboard actions (inbox disconnect, key revoke, etc.).
 */
function PasswordSection() {
  const t = useTranslations('dashboard');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  // Inline error for client-side validation failures only.
  // Server-side errors are surfaced via the toast.
  const [inlineError, setInlineError] = useState(null);
  const { toast } = useToast();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    setInlineError(null);

    // Client-side validation: surface immediately inline so the user can
    // fix typos without waiting for a round trip.
    if (!currentPassword) {
      setInlineError(t('settings.password.errCurrentRequired'));
      return;
    }
    if (!newPassword) {
      setInlineError(t('settings.password.errNewRequired'));
      return;
    }
    if (newPassword.length < 8) {
      setInlineError(t('settings.password.errTooShort'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setInlineError(t('settings.password.errMismatch'));
      return;
    }
    if (currentPassword === newPassword) {
      setInlineError(t('settings.password.errSame'));
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/user/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (!res.ok) {
        let message = t('settings.password.errUpdateFailed');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') message = data.error;
        } catch { /* ignore JSON parse failure */ }
        toast({ message, variant: 'error' });
        return;
      }

      // Clear all fields on success so the form is ready for future use.
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({ message: t('settings.password.updated'), variant: 'success' });
    } catch {
      toast({ message: t('settings.password.networkError'), variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const labelStyle = {
    display: 'block',
    fontFamily: 'var(--font-sans)',
    fontSize: 13,
    fontWeight: 500,
    color: 'var(--fg-2)',
    marginBottom: 6,
  };

  return (
    <div className="card" style={{ maxWidth: 640, marginTop: 14 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.password.title')}</div>
          <div className="sub">{t('settings.password.sub')}</div>
        </div>
      </div>
      <form onSubmit={handleSubmit}>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Current password */}
          <div className="field">
            <label htmlFor="pwd-current" style={labelStyle}>
              {t('settings.password.current')}
            </label>
            <input
              id="pwd-current"
              className="input"
              type="password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              disabled={saving}
              autoComplete="current-password"
              style={{ width: '100%', boxSizing: 'border-box' }}
            />
          </div>

          {/* New password */}
          <div className="field">
            <label htmlFor="pwd-new" style={labelStyle}>
              {t('settings.password.new')}
            </label>
            <input
              id="pwd-new"
              className="input"
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              disabled={saving}
              autoComplete="new-password"
              style={{ width: '100%', boxSizing: 'border-box' }}
            />
          </div>

          {/* Confirm new password */}
          <div className="field">
            <label htmlFor="pwd-confirm" style={labelStyle}>
              {t('settings.password.confirm')}
            </label>
            <input
              id="pwd-confirm"
              className="input"
              type="password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              disabled={saving}
              autoComplete="new-password"
              style={{ width: '100%', boxSizing: 'border-box' }}
            />
          </div>

          {/* Inline validation error */}
          {inlineError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                fontFamily: 'var(--font-sans)',
                fontSize: 13,
                background: 'var(--red-100)',
                border: '1px solid rgba(229,72,77,0.25)',
                color: 'var(--red-700)',
              }}
            >
              {inlineError}
            </div>
          )}

          {/* Action */}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Btn variant="primary" type="submit" disabled={saving}>
              {saving ? t('settings.password.updating') : t('settings.password.updatePassword')}
            </Btn>
          </div>
        </div>
      </form>
    </div>
  );
}

/* ── BillingSection ───────────────────────────────────────────────────────── */

/**
 * Plan feature lists. Displayed prices come from live Stripe data (passed in
 * via `stripePrices`) and, when a Stripe price ID isn't configured, from the
 * catalogue in src/lib/stripe/plans.ts. No price is written here: this table
 * used to carry its own copy, still quoting Pro at $29 after it became $15.
 * Stripe price IDs are resolved server-side by POST /api/stripe/checkout.
 */
const BILLING_PLANS = [
  {
    id: 'personal',
    name: PLAN_DISPLAY_NAMES.personal,
    // personalFeature3 was "Analytics" and is gone: the usage analytics
    // dashboard is on Free too, with the same 30-day window, so it was never
    // something Personal bought. personalFeatureActions is the real delta that
    // arrived on 2026-09-12: Free is metered at 150 email actions a month,
    // Personal has no monthly cap a customer can reach (its ceiling is a
    // silent abuse guard and is never quoted). What is listed is what the
    // code enforces. The usage-cap banner renders these same keys.
    featureKeys: ['billing.plans.personalFeature1', 'billing.plans.personalFeatureActions', 'billing.plans.personalFeature2', 'billing.plans.personalFeature4'],
    highlighted: false,
  },
  {
    id: 'solo',
    name: PLAN_DISPLAY_NAMES.solo,
    // soloFeatureChatClosed / soloFeatureAllInboxes: the Pro features, new at
    // launch and gated to Pro and Business (see PLANS.solo.features).
    featureKeys: ['billing.plans.soloFeature1', 'billing.plans.soloFeature2', 'billing.plans.soloFeature3', 'billing.plans.soloFeatureChatClosed', 'billing.plans.soloFeatureAllInboxes', 'billing.plans.soloFeature4'],
    // Pro is the highlighted plan: ten mailboxes for one person running a
    // business is the upgrade nearly everyone here actually wants. Business
    // pays off past ten mailboxes or once other people need in.
    highlighted: true,
  },
  {
    id: 'pro',
    name: PLAN_DISPLAY_NAMES.pro,
    // Only what Business does today: see the features note on PLANS.pro.
    featureKeys: ['billing.plans.businessFeature1', 'billing.plans.businessFeature2', 'billing.plans.businessFeature3', 'billing.plans.businessFeature4', 'billing.plans.businessFeature5'],
    // Business billed per person (stripePrices.pro.perPerson): "members at no
    // extra cost" and the flat mailbox line stop being true, so these replace
    // the list above. Numbers pinned by business-seat-copy.test.ts.
    seatFeatureKeys: ['billing.plans.businessFeature1', 'billing.plans.businessSeatFeaturePrivate', 'billing.plans.businessSeatFeatureCompany', 'billing.plans.businessSeatFeatureRoles', 'billing.plans.businessFeature4', 'billing.plans.businessSeatFeatureRules', 'billing.plans.businessSeatFeatureAudit'],
    highlighted: false,
  },
];

/**
 * Format a Stripe amount for display.
 *
 * Stripe reports money in the currency's smallest unit, which is NOT always
 * 1/100 of a unit (JPY has no minor unit at all), so the divisor comes from
 * Intl rather than from a hardcoded 100. Falls back to a plain decimal if the
 * runtime rejects the currency code, because a confirmation dialog that cannot
 * render its own number is worse than an unstyled one.
 */
/** Whole rupees from paise, with the rupee sign: "₹499", "₹4,799". */
function formatInr(paise, locale) {
  try {
    return new Intl.NumberFormat(locale === 'en' ? 'en-IN' : locale, {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(Math.round(paise / 100));
  } catch {
    return `₹${Math.round(paise / 100)}`;
  }
}

function formatMoney(cents, currency, locale) {
  const code = (currency || 'usd').toUpperCase();
  try {
    const fmt = new Intl.NumberFormat(locale || 'en', {
      style: 'currency',
      currency: code,
    });
    const digits = fmt.resolvedOptions().maximumFractionDigits ?? 2;
    return fmt.format(cents / Math.pow(10, digits));
  } catch {
    return `${(cents / 100).toFixed(2)} ${code}`;
  }
}

/**
 * A Unix-seconds timestamp as a plain calendar date in the user's locale.
 *
 * Deliberately NOT named formatDate: this file already has one, taking an ISO
 * string, and a second module-level declaration of that name would silently
 * replace it everywhere.
 */
function formatRenewalDate(unixSeconds, locale) {
  if (!unixSeconds) return null;
  try {
    return new Intl.DateTimeFormat(locale || 'en', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return null;
  }
}

/**
 * BillingSection: shows the current plan and upgrade options.
 *
 * Every account sees cards for the tiers ABOVE the one it holds, and a paid
 * account additionally sees its subscription summary and the Stripe portal
 * link. The two are stacked, not exclusive: the portal on this Stripe account
 * cannot offer a plan list, so hiding the cards from every paying customer
 * left a capped Personal subscriber with no upgrade path in the product at
 * all. Top of the ladder (Team, a comped grant, or a legacy 'enterprise' row)
 * sees the portal alone.
 *
 * It used to open with a live meter of MCP calls against a monthly allowance.
 * That is gone: volume is not what a plan buys any more, so the summary now
 * states the thing the plan actually governs, connected inboxes, and says so
 * positively for the grandfathered cohort rather than leaving them guessing.
 *
 * Props:
 *   currentPlan:  'free' | 'personal' | 'solo' | 'pro' | 'enterprise' from
 *                 workspaces.plan, already resolved to 'pro' for a comped grant.
 *   maxInboxes:   number | null. null means unlimited, which is also how a
 *                 grandfathered free account arrives here.
 *   inboxCount:   inboxes connected right now.
 *   grandfathered true when unlimited inboxes come from the pre-repricing
 *                 entitlement rather than from a paid plan.
 *   actionAllowance the /api/usage shape, or null. "What your plan includes"
 *                 states the Free action allowance from it (used of the cap,
 *                 the grace week, or the early-member exemption) and says only
 *                 "no monthly action cap" for a paid plan, whose ceiling
 *                 arrives here as null and is never quoted. Null itself (the
 *                 RPC failed) states nothing.
 */
/** The checkout route's pass refusals; each has a billing.checkoutError sentence. */
const PASS_ERROR_CODES = new Set(['pass_unavailable', 'already_subscribed', 'pass_already_queued', 'pass_monthly_not_yet']);

function BillingSection({
  currentPlan,
  compedScale = false,
  stripePrices,
  upgradeIntent,
  maxInboxes = null,
  inboxCount = 0,
  grandfathered = false,
  proInboxesKept = false,
  actionAllowance = null,
  businessShaped = false,
  passState = null,
  workspaceId = null,
  seasonalSwitch = null,
  annualSwitch = null,
}) {
  const t = useTranslations('dashboard');
  const trc = useTranslations('dashboardChrome');
  // Matches the pricing page, where annual is preselected. An upgrade intent
  // arriving from /pricing overrides this with whatever the visitor actually
  // chose there.
  const [interval, setInterval] = useState('year');
  const [upgrading, setUpgrading] = useState(null); // planId while loading
  const [openingPortal, setOpeningPortal] = useState(false);
  // Business billed per person (stripePrices.pro.perPerson, only while the
  // business_seat_pricing switch is on). Nothing to choose: checkout bills
  // max(minimum, people who connect a mailbox), and the bill follows them.
  const businessMinPeople = stripePrices?.pro?.perPerson?.minPeople ?? null;
  const automaticUpgradeStarted = useRef(false);
  const { locale } = useAppLocale();
  const inCurrency = usePriceText();
  // The quote an existing subscriber must accept before their live
  // subscription is re-priced: { planId, planName, interval, preview }.
  // Null whenever no dialog is open. See handleUpgrade.
  const [pendingChange, setPendingChange] = useState(null);
  const [confirmingChange, setConfirmingChange] = useState(false);
  // An upgrade Stripe accepted but could not collect: the card needs 3DS or
  // failed. Carries the hosted invoice URL the customer can pay it at.
  const [paymentRequired, setPaymentRequired] = useState(null);
  const { toast } = useToast();

  // Billing funnel: record that this user actually saw the plans.
  usePricingView('dashboard_billing');

  /** Open the Stripe Customer Portal in the same tab. */
  const handleOpenPortal = async () => {
    if (openingPortal) return;
    setOpeningPortal(true);
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' });
      const data = await res.json();

      if (!res.ok) {
        const message =
          typeof data?.error === 'string'
            ? data.error
            : t('billing.errPortalFailed');
        toast({ message, variant: 'error' });
        return;
      }

      if (typeof data?.url === 'string') {
        window.location.href = data.url;
      } else {
        toast({ message: t('billing.errUnexpected'), variant: 'error' });
      }
    } catch {
      toast({ message: t('billing.networkError'), variant: 'error' });
    } finally {
      setOpeningPortal(false);
    }
  };

  /**
   * Step one of buying anything from this screen.
   *
   * For an account with no subscription this is unchanged: the server answers
   * with a Stripe Checkout URL and the buyer goes to the hosted page, which
   * states the price and takes their explicit action before any money moves.
   *
   * For an existing subscriber there is no hosted page, because the price is
   * swapped on the subscription they already have. The server therefore
   * refuses to act on the first request and answers with a QUOTE instead. That
   * quote goes into a dialog, and only if the customer accepts it does
   * `confirmPlanChange` send the second request that actually charges them.
   * One click used to be enough to re-price a live subscription with the
   * amount never shown.
   */
  const handleUpgrade = async (planId, checkoutInterval = interval, source = null) => {
    if (upgrading) return;
    setUpgrading(planId);
    let handingOff = false;
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The buyer's language picks the hosted page's (the locales with a
        // deck in checkout-locale.ts, else English). Read at call time, not
        // from `locale`: the ?upgrade= effect below calls this on mount,
        // before the provider has resolved the stored choice into context.
        body: JSON.stringify({ planId, interval: checkoutInterval, locale: preferredAppLocale() }),
      });

      const data = await res.json();

      if (!res.ok) {
        // A pause or switch is booked: the billing card's own sentence, which
        // points at Resume / Keep, instead of the server's English.
        const message = data?.error_code === 'plan_change_pending'
          ? t('billing.planChange.pendingCheckout')
          : PASS_ERROR_CODES.has(data?.error_code)
            ? t(`billing.checkoutError.${data.error_code}`)
            : typeof data?.error === 'string'
              ? data.error
              : t('billing.errCheckoutFailed');
        toast({ message, variant: 'error' });
        return;
      }

      if (typeof data?.url === 'string') {
        // Redirect to Stripe Checkout hosted page. The browser is leaving, so
        // the busy state must stay on until it does.
        handingOff = true;
        window.location.href = data.url;
      } else if (data?.confirmation_required === true) {
        // Nothing has changed and nothing has been charged. Show the numbers.
        setPendingChange({
          planId: data.plan_id ?? planId,
          planName: data.plan,
          interval: data.interval ?? checkoutInterval,
          preview: data.preview ?? null,
          quotedPriceId: typeof data.quoted_price_id === 'string' ? data.quoted_price_id : null,
          // Which card asked, for the funnel only (annual-switch.ts).
          source,
        });
      } else {
        toast({ message: t('billing.errCheckoutUnexpected'), variant: 'error' });
      }
    } catch {
      toast({ message: t('billing.networkError'), variant: 'error' });
    } finally {
      if (!handingOff) setUpgrading(null);
    }
  };

  /**
   * Step two: the customer has seen the amount and said yes.
   *
   * This is the only call in the product that can charge a card without a
   * hosted Stripe page, and it exists only as the direct result of a click on
   * the confirm button in the dialog.
   */
  const confirmPlanChange = async () => {
    if (!pendingChange || confirmingChange) return;
    setConfirmingChange(true);
    // An applied change ends in a reload. Clearing the busy state first would
    // re-enable the button for the split second before the page goes, which is
    // long enough to fire a second swap.
    let reloading = false;
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: pendingChange.planId,
          interval: pendingChange.interval,
          confirm: true,
          // The offer this quote was priced with. If it has ended by now the
          // server charges nothing and sends a fresh quote (handled below).
          ...(pendingChange.preview?.seasonalOffer?.offerId
            ? { offer: pendingChange.preview.seasonalOffer.offerId }
            : {}),
          // The plan price this quote was priced with. If a different price
          // applies by now, the server charges nothing and quotes again.
          ...(pendingChange.quotedPriceId ? { quotedPriceId: pendingChange.quotedPriceId } : {}),
          ...(pendingChange.source === 'annual_switch' ? { source: 'annual_switch' } : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        // A pause or switch is booked: the billing card's own sentence, which
        // points at Resume / Keep, instead of the server's English.
        const message = data?.error_code === 'plan_change_pending'
          ? t('billing.planChange.pendingCheckout')
          : typeof data?.error === 'string'
            ? data.error
            : t('billing.errCheckoutFailed');
        toast({ message, variant: 'error' });
        setPendingChange(null);
        return;
      }

      if (data?.changed === true) {
        // Paid and applied. Say what happened and what it cost, THEN reload to
        // pick up the new plan. Reloading in the same tick used to destroy the
        // toast before it was ever painted, so a successful $29 upgrade looked
        // like a page that flickered and did nothing.
        reloading = true;
        setPendingChange(null);
        const paid =
          typeof data.amount_paid_cents === 'number' && data.amount_paid_cents > 0
            ? formatMoney(data.amount_paid_cents, data.currency, locale)
            : null;
        toast({
          message: paid
            ? t('billing.planChangedCharged', { plan: data.plan, amount: paid })
            : t('billing.planChanged', { plan: data.plan }),
          variant: 'success',
        });
        // Also gives the subscription.updated webhook a moment to project the
        // new plan, so the reloaded page usually already shows it.
        window.setTimeout(() => window.location.reload(), 2500);
      } else if (data?.payment_required === true) {
        // Stripe is holding the change until the invoice is paid. The customer
        // is still on the plan they already paid for, and saying so plainly
        // matters more than anything else on this screen: they must not walk
        // away believing they upgraded.
        setPendingChange(null);
        setPaymentRequired({
          planName: data.plan,
          invoiceUrl: typeof data.invoice_url === 'string' ? data.invoice_url : null,
        });
      } else if (data?.confirmation_required === true) {
        // The quoted seasonal offer ended between the quote and the click.
        // Nothing was charged; show the new quote and let them decide again.
        setPendingChange({
          planId: data.plan_id ?? pendingChange.planId,
          planName: data.plan ?? pendingChange.planName,
          interval: data.interval ?? pendingChange.interval,
          preview: data.preview ?? null,
          offerEnded: data.seasonal_offer_ended === true,
          priceChanged: data.price_changed === true,
          quotedPriceId: typeof data.quoted_price_id === 'string' ? data.quoted_price_id : null,
          source: pendingChange.source ?? null,
        });
      } else {
        toast({ message: t('billing.errCheckoutUnexpected'), variant: 'error' });
        setPendingChange(null);
      }
    } catch {
      toast({ message: t('billing.networkError'), variant: 'error' });
    } finally {
      if (!reloading) {
        setConfirmingChange(false);
        setUpgrading(null);
      }
    }
  };

  const isOnPaidPlan =
    currentPlan === 'personal' ||
    currentPlan === 'solo' ||
    currentPlan === 'pro' ||
    currentPlan === 'enterprise';

  // GRANDFATHERING. Every plan is offered to every account, including the
  // pre-repricing cohort. This used to filter Personal out for them, matching a
  // 409 in checkout-core, on the theory that three inboxes would be a downgrade
  // from unlimited. Both are gone as of 2026-09-07 and neither should come
  // back: the grant lifts `maxInboxes` and nothing else, it survives onto a
  // paid plan (nothing clears the entitlement when a subscription activates),
  // and Personal raises their burst rate 60/min to 120/min and adds the
  // billing portal and priority email support. (The Free action allowance is not a
  // delta for this cohort: every workspace from before 2026-09-12 is exempt
  // from it for good.) So it is a strict upgrade for them, and hiding the
  // card meant the cohort could not buy at all: the card was the only way to
  // reach the checkout.
  const offeredPlans = BILLING_PLANS;

  // The tiers this customer can actually move UP to.
  //
  // Personal is the first paid tier with a hard inbox cap, so a paying customer
  // now has somewhere left to go. This section used to be a binary: paid plans
  // got the portal and nothing else, and the upgrade cards existed only on the
  // free branch. A Personal customer who hit three inboxes therefore had no
  // upgrade path anywhere in the product, and the Stripe portal cannot supply
  // one (see app/api/stripe/checkout/route.ts: Stripe silently drops
  // features.subscription_update.products on this account).
  //
  // An unrecognised plan ranks -1 (legacy 'enterprise') and is treated as
  // having no self-service move, exactly as before.
  const currentRank = planRank(currentPlan);
  const upgradablePlans =
    currentRank === -1
      ? []
      : offeredPlans.filter(plan => planRank(plan.id) > currentRank);

  // The SAME tier at the other billing interval, which is a real self-service
  // move and not an upgrade by rank, so `upgradablePlans` can never contain it.
  //
  // It has to be named here because the annual price is sold from the paywall
  // and the pricing page, and both send the buyer through GET
  // /api/stripe/checkout/start. For an existing subscriber that route cannot
  // show a price, so it hands the intent back to this screen as
  // ?upgrade=<plan>&interval=<i>. Until 2026-09-14 checkout-core refused those
  // with a 409 `already_on_plan` before it ever read the interval; with that
  // gone, the intent arrives here and would be dropped in silence by the rank
  // test alone, which would leave monthly-to-annual just as unreachable as
  // before, one layer further out.
  //
  // A comped account is excluded: `currentPlan` is its EFFECTIVE 'pro', there
  // is no subscription of its own to re-price, and checkout-core refuses it.
  // A legacy 'enterprise' plan is excluded by construction, since it is not in
  // the catalogue this searches.
  const intervalSwitchPlanId =
    isOnPaidPlan && !compedScale
      ? (offeredPlans.find(plan => plan.id === currentPlan)?.id ?? null)
      : null;

  // The Black Week switch card. Only for the plan this account pays for, on
  // the same self-service path as any interval switch, and only while live.
  const switchOffer =
    intervalSwitchPlanId !== null &&
    seasonalSwitch?.planId === intervalSwitchPlanId
      ? liveSeasonalOffer(seasonalSwitch)
      : null;
  const switchValues = switchOffer ? seasonalOfferValues(switchOffer, locale) : null;

  // A paid-plan CTA on the pricing page is a direct request to begin Stripe
  // Checkout. The URL carries only a validated plan and interval; remove it
  // once consumed so refresh/back cannot accidentally initiate it again.
  useEffect(() => {
    if (!upgradeIntent || automaticUpgradeStarted.current) return;
    automaticUpgradeStarted.current = true;
    // Consume the intent even when we do not act on it, so a refresh cannot
    // retry.
    window.history.replaceState(window.history.state, '', '/dashboard/settings');
    // Act on the intent only when it names a tier this account is actually
    // offered, which is the same test the cards below render from. That one
    // check covers every case that must not open a payment off a URL: the plan
    // already held, a downgrade, a comped grant (which resolves to an effective
    // 'pro' and so has nothing above it), and a legacy plan. A grandfathered
    // account is NOT one of these cases: ?upgrade=personal from one of them is
    // a real upgrade and is honoured, see the offeredPlans note above.
    //
    // It deliberately no longer refuses every paid plan: `?upgrade=solo` sent
    // from a Personal customer's inbox-cap prompt is the intended path, and it
    // used to be discarded in silence onto a page with no cards at all.
    //
    // The second clause is the interval switch described above: the plan the
    // account already pays for, at the other interval. It is not a free pass to
    // re-price anything, because nothing here charges: handleUpgrade's first
    // request can only come back with a quote, and a request for the interval
    // already in force is refused by the server as `already_on_plan_interval`.
    const intentIsOffered =
      upgradablePlans.some(plan => plan.id === upgradeIntent.planId) ||
      upgradeIntent.planId === intervalSwitchPlanId;
    if (!intentIsOffered) return;
    // Applies the already-validated upgrade intent once, as described above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInterval(upgradeIntent.interval);
    handleUpgrade(upgradeIntent.planId, upgradeIntent.interval);
  // Intent is parsed and validated by DashboardApp. This effect must run once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upgradeIntent]);

  // Report back from GET /api/stripe/checkout/start.
  //
  // The fast buy path never renders this page on the way to Stripe, so when it
  // refuses (a comped grant, an unconfigured price) or when it swaps an
  // existing subscriber's price in place, it lands the buyer here carrying the
  // reason on the URL. Without this a refusal would arrive as a billing screen
  // that silently did nothing, which reads as a broken product at the worst
  // possible moment.
  //
  // Params are consumed once and stripped, exactly like ?upgrade= above, so a
  // refresh or a back button cannot replay the toast.
  const statusParamsHandled = useRef(false);
  useEffect(() => {
    if (statusParamsHandled.current) return;
    statusParamsHandled.current = true;

    const params = new URLSearchParams(window.location.search);
    // From the annual renewal reminder email: "switch to monthly before the
    // renewal". The plan already paid for, at the other interval, through the
    // same quote dialog as every change, so nothing is charged from the link.
    if (params.get('switch_interval') === 'month') {
      window.history.replaceState(window.history.state, '', '/dashboard/settings');
      // Applies the one-shot URL intent once, like ?upgrade= above; it only quotes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (intervalSwitchPlanId !== null) handleUpgrade(intervalSwitchPlanId, 'month');
      return;
    }
    // Back from a 3-month pass Checkout. A cancelled one needs no word; a paid
    // one is confirmed and the page reloads once the webhook has had a moment
    // to record the pass and project Personal.
    const passReturn = params.get('pass');
    if (passReturn === 'started' || passReturn === 'cancelled') {
      window.history.replaceState(window.history.state, '', '/dashboard/settings');
      if (passReturn === 'started') {
        toast({ message: t('billing.pass.started'), variant: 'success' });
        window.setTimeout(() => window.location.reload(), 3500);
      }
      return;
    }
    const checkoutError = params.get('checkout_error');
    const billingStatus = params.get('billing');
    const billingChanged = billingStatus === 'changed';
    const billingPaymentRequired = billingStatus === 'payment_required';
    if (!checkoutError && !billingChanged && !billingPaymentRequired) return;

    window.history.replaceState(window.history.state, '', '/dashboard/settings');

    if (billingChanged) {
      toast({
        message: t('billing.planChanged', { plan: planDisplayName(params.get('plan')) }),
        variant: 'success',
      });
      return;
    }

    if (billingPaymentRequired) {
      // Unreachable today: only a confirmed change can end here, and the
      // redirecting entry point never confirms one. It is handled anyway, as a
      // toast rather than the dialog, because no invoice URL survives a
      // redirect and the half that matters is "you were NOT upgraded".
      toast({
        message: t('billing.paymentRequiredToast', {
          plan: planDisplayName(params.get('plan')),
        }),
        variant: 'error',
      });
      return;
    }

    // One key per refusal reason, falling back to the generic checkout failure
    // for any reason the message bundle does not name yet. A missing key must
    // degrade to a real sentence, never to a raw key path on a billing screen.
    const key = `billing.checkoutError.${checkoutError}`;
    toast({
      message: t.has(key) ? t(key) : t('billing.errCheckoutFailed'),
      variant: 'error',
    });
  // Runs once on mount: the URL is read directly, not from a prop.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Display label for the current plan. "free" is translated; the paid tiers use
  // their customer-facing names, never the internal ids ('solo' / 'pro').
  const planKey = currentPlan ?? 'free';
  const planDisplay = compedScale
    ? `${PLAN_DISPLAY_NAMES.pro} (comped)`
    : planKey === 'free'
      ? t('billing.free')
      : planDisplayName(planKey);

  // Inbox allowance. null = unlimited, which covers paid plans, comped
  // accounts, and the grandfathered pre-repricing cohort alike.
  const inboxesUnlimited = maxInboxes == null;

  // Action allowance, stated in the same list as the inbox allowance and read
  // from the row the MCP edge function enforces from, so the billing screen and
  // the refusal an agent receives quote one number. The four cases are the four
  // states of allowance-view.mjs: a metered Free workspace counts, one inside
  // its first week says when counting starts, an exempt one says it is never
  // counted, and anything else (every paid plan) says only that there is no cap
  // it can reach. A paid ceiling is a silent abuse guard, never a figure on a
  // billing screen, and it arrives here as cap null. No allowance at all (the
  // RPC failed) renders no line rather than a guess.
  const billingAllowanceState = allowanceTileState(actionAllowance);
  const billingAllowanceProgress = allowanceProgress(actionAllowance);
  const allowanceLine =
    billingAllowanceState === 'counting'
      ? t('billing.actionsUsed', {
          used: billingAllowanceProgress.used,
          cap: billingAllowanceProgress.cap,
          date: formatUtcDate(actionAllowance.monthly.resets_at),
        })
      : billingAllowanceState === 'grace' && actionAllowance.monthly.cap != null
        ? t('billing.actionsGrace', {
            cap: actionAllowance.monthly.cap,
            date: formatUtcDate(actionAllowance.grace_ends_at),
          })
        : billingAllowanceState === 'exempt'
          ? t('billing.actionsExempt')
          : actionAllowance
            ? t('billing.actionsNoCap')
            : null;

  return (
    <div className="card billing-section">
      <div className="card-h">
        <div>
          <div className="title">{t('billing.title')}</div>
          <div className="sub">{t('billing.sub')}</div>
        </div>
        {/* Current plan badge */}
        <div style={{ marginLeft: 'auto' }}>
          <Badge tone={currentPlan === 'free' ? 'neutral' : 'brand'}>
            {t('billing.planBadge', { plan: planDisplay })}
          </Badge>
        </div>
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* ── What the plan actually governs ──────────────────────────────
            One line, no bar. A progress bar here would be scarcity theatre for
            a paid or grandfathered account, and the free account already meets
            the real limit at the point it matters: the second inbox. */}
        <div className="billing-includes" style={{
          padding: '14px 16px',
          background: 'var(--bg-sunken)',
          borderRadius: 10,
          border: '1px solid var(--border-1)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}>
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600, color: 'var(--fg-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            {t('billing.planIncludes')}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13.5, color: 'var(--fg-1)' }}>
            <Icon name="check" size={13} color="var(--mint-600)" />
            <span>
              {inboxesUnlimited
                ? t('billing.inboxesUnlimited')
                : maxInboxes === 1
                  ? t('billing.inboxesOne')
                  : t('billing.inboxesUsed', { count: inboxCount, max: maxInboxes })}
            </span>
          </div>
          {inboxesUnlimited && (
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
              {t('billing.inboxesCount', { count: inboxCount })}
            </div>
          )}
          {/* Pro bought before the 2026-10 cap keeps unlimited inboxes. Said
              once, here, so the "10 mailboxes" on the pricing page does not
              read as a change to their own plan. */}
          {proInboxesKept && (
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
              {t('billing.proInboxesKept')}
            </div>
          )}
          {/* Business bills mailboxes above the included ten, across every
              workspace on the subscription. Comped accounts pay nothing. */}
          {currentPlan === 'pro' && !compedScale && (
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
              {inCurrency(t('billing.businessMailboxRate'))}
            </div>
          )}
          {allowanceLine && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13.5, color: 'var(--fg-1)' }}>
              <Icon name="check" size={13} color="var(--mint-600)" />
              <span>{allowanceLine}</span>
            </div>
          )}
        </div>

        {/* Grandfathered accounts keep unlimited inboxes for free, forever.
            Saying so once, quietly and positively, beats leaving someone to
            wonder why a paywall everyone else hit never appeared for them. */}
        {grandfathered && (
          <div style={{
            padding: '12px 14px',
            background: 'var(--brand-soft)',
            border: '1px solid rgba(37,71,229,0.18)',
            borderRadius: 10,
            fontFamily: 'var(--font-sans)',
          }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg-1)', marginBottom: 4 }}>
              {t('billing.grandfatheredTitle')}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--fg-2)', lineHeight: 1.5 }}>
              {t('billing.grandfatheredBody')}
            </div>
          </div>
        )}

        {passState && (
          /* A 3-month pass holder: no subscription to manage, so the pass and
             the ways to keep Personal take the portal box's place. */
          <PassBillingPanel
            passState={passState}
            stripePrices={stripePrices}
            onSubscribe={(planId, checkoutInterval) => handleUpgrade(planId, checkoutInterval)}
            busy={upgrading}
          />
        )}

        {isOnPaidPlan && !passState && (
          /* Paid plan: show active subscription summary + portal button */
          <div style={{
            padding: '16px',
            background: 'var(--bg-sunken)',
            borderRadius: 10,
            border: '1px solid var(--border-1)',
          }}>
            {/* Plan heading row */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}>
              <div>
                <div style={{
                  fontFamily: 'var(--font-sans)',
                  fontSize: 13.5,
                  fontWeight: 600,
                  color: 'var(--fg-1)',
                  marginBottom: 4,
                }}>
                  {t('billing.onPlan', { plan: planDisplay })}
                </div>
                <div style={{
                  fontFamily: 'var(--font-sans)',
                  fontSize: 12.5,
                  color: 'var(--fg-3)',
                  lineHeight: 1.5,
                }}>
                  {t('billing.portalDesc')}
                </div>
              </div>

              {/* Portal CTA */}
              <div style={{ flexShrink: 0 }}>
                <Btn
                  variant="secondary"
                  icon="refresh"
                  onClick={handleOpenPortal}
                  disabled={openingPortal}
                >
                  {openingPortal ? t('billing.openingPortal') : t('billing.manageBilling')}
                </Btn>
              </div>
            </div>

            {/* Divider */}
            <div style={{
              marginTop: 14,
              paddingTop: 14,
              borderTop: '1px solid var(--border-1)',
              display: 'flex',
              gap: 20,
              flexWrap: 'wrap',
            }}>
              {/* What you can do in the portal */}
              {[
                'billing.portalItem1',
                'billing.portalItem2',
                'billing.portalItem3',
              ].map(itemKey => (
                <div key={itemKey} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}>
                  <Icon name="check" size={12} color="var(--mint-600)" />
                  <span style={{
                    fontFamily: 'var(--font-sans)',
                    fontSize: 12,
                    color: 'var(--fg-3)',
                  }}>
                    {t(itemKey)}
                  </span>
                </div>
              ))}
            </div>

            {/* "Send invoices to": a copy of every paid invoice to a
                bookkeeping address (InvoiceEmailSection.jsx). */}
            <InvoiceEmailSection />
          </div>
        )}

        {/* Pause, switch to Personal, switch to Free, and the banners for a
            change already booked. Renders nothing while both flags are off
            for this account (its routes answer 404). */}
        <PlanChangeBlock toast={toast} />

        {/* Black Week 2026: monthly Personal or Pro owners only. The server
            decided eligibility from the live subscription (current monthly
            price, never redeemed, see src/lib/stripe/seasonal-switch.ts);
            this only re-checks the plan and that the window has not closed
            on this clock. The button goes through the same two-step quote as
            every other plan change, so nothing is charged from this card. */}
        {switchOffer && switchValues && !passState && (
          <div
            data-seasonal-switch={switchOffer.planId}
            style={{
              padding: '14px 16px',
              background: 'var(--brand-soft)',
              border: '1px solid rgba(37,71,229,0.18)',
              borderRadius: 10,
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              fontFamily: 'var(--font-sans)',
            }}
          >
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--fg-1)', lineHeight: 1.5 }}>
                {inCurrency(trc('seasonal.switchBody', switchValues))}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--fg-3)', marginTop: 4 }}>
                {trc('seasonal.ends', { date: switchValues.date, time: switchValues.time })}
              </div>
            </div>
            <Btn
              variant="primary"
              onClick={() => handleUpgrade(switchOffer.planId, 'year')}
              disabled={upgrading !== null}
            >
              {upgrading === switchOffer.planId ? trc('seasonal.switchBusy') : trc('seasonal.switchCta')}
            </Btn>
          </div>
        )}

        {/* Monthly-to-annual, permanent, for an owner on the current monthly
            price (src/lib/billing/annual-switch.ts). Hidden while the Black
            Week card shows: the server never sends both. Same two-step quote
            as every plan change, so nothing is charged from this card. */}
        {!switchOffer && !passState && intervalSwitchPlanId !== null &&
          annualSwitch?.planId === intervalSwitchPlanId && (
          <AnnualSwitchCard
            annualSwitch={annualSwitch}
            stripePrices={stripePrices}
            workspaceId={workspaceId}
            onSwitch={(planId) => handleUpgrade(planId, 'year', 'annual_switch')}
            busy={upgrading === annualSwitch.planId}
            disabled={upgrading !== null}
          />
        )}

        {upgradablePlans.length > 0 && (
          /* Anything left above this account on the ladder gets a card.
             For a free account that is the whole ladder, exactly as before. For
             a paying one the cards sit ALONGSIDE the portal box rather than
             instead of it, because the portal on this Stripe account cannot
             offer a plan list at all. */
          <>
            {/* Interval toggle. The markup that used to be written out here is
                now IntervalToggle, shared with the two inbox-cap paywalls, so
                the dashboard draws this control once instead of three times.
                The copy and the annual default are unchanged. */}
            <IntervalToggle
              value={interval}
              onChange={setInterval}
              ariaLabel={t('billing.title')}
              options={[
                { value: 'month', label: t('billing.monthly') },
                { value: 'year', label: t('billing.annual') },
              ]}
            />

            {/* Plan upgrade cards */}
            <div className="billing-plans">
              {upgradablePlans.map(plan => {
                // Custom-priced plans (Enterprise) never show a numeric price.
                const liveMonthlyCents = stripePrices?.[plan.id]?.monthlyCents;
                const liveYearlyCents = stripePrices?.[plan.id]?.yearlyCents;

                const monthlyCents =
                  liveMonthlyCents != null && liveMonthlyCents > 0
                    ? liveMonthlyCents
                    : CATALOGUE[plan.id]?.monthlyPriceCents ?? null;
                const yearlyCents =
                  liveYearlyCents != null && liveYearlyCents > 0
                    ? liveYearlyCents
                    : CATALOGUE[plan.id]?.yearlyPriceCents ?? null;
                const isCustom = monthlyCents == null;

                // Formatted from cents, never Math.round-ed to whole dollars:
                // Personal's $86.40 a year is $7.20 a month, not $7.
                const price = isCustom
                  ? null
                  : interval === 'year' && yearlyCents
                  ? inCurrency(formatPriceCents(Math.round(yearlyCents / 12)))
                  : inCurrency(formatPriceCents(monthlyCents));
                // The message writes its own "$"; hand it the bare amount.
                const yearlyAnnualTotal = yearlyCents ? formatAmountCents(yearlyCents, locale) : null;

                const isCurrentPlanMatch = currentPlan === plan.id;
                const isLoading = upgrading === plan.id;
                const perPerson = plan.id === 'pro' && businessMinPeople != null;
                return (
                  <div key={plan.id} className="billing-plan" data-highlighted={plan.highlighted}>
                    {/* Plan name + price */}
                    <div className="billing-plan-details">
                      <div className="billing-plan-heading">
                        <h3>{plan.name}</h3>
                        {/* Same card for everyone; for a workspace on a
                            company domain the badge says why it is the one
                            to pick (see lib/segment/consumer-domains). */}
                        {plan.highlighted && (
                          <Badge tone="brand">
                            {t(businessShaped ? 'billing.recommendedBusiness' : 'billing.mostPopular')}
                          </Badge>
                        )}
                      </div>
                      <div className="billing-plan-price">
                        <span style={{
                          fontFamily: 'var(--font-sans)',
                          fontSize: 26,
                          fontWeight: 700,
                          color: 'var(--fg-1)',
                          lineHeight: 1,
                        }}>
                          {isCustom ? t('billing.custom') : price}
                        </span>
                        {!isCustom && (
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                            {t(perPerson ? 'billing.perPersonPerMonth' : 'billing.perMonth')}
                          </span>
                        )}
                      </div>
                      {perPerson && !isCustom && (
                        <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11.5, color: 'var(--fg-3)', marginTop: 4, lineHeight: 1.4 }}>
                          {inCurrency(t('billing.businessPerPersonNote', {
                            price: formatAmountCents(monthlyCents, locale),
                            min: businessMinPeople,
                          }))}
                        </div>
                      )}
                      {!isCustom && interval === 'year' && (
                        <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11.5, color: 'var(--fg-3)', marginTop: 2 }}>
                          {inCurrency(t('billing.billedYearly', { total: yearlyAnnualTotal }))}
                        </div>
                      )}
                      {/* India (inr.ts): the INR price checkout charges, when on. */}
                      {!isCustom && stripePrices?.[plan.id]?.inr && (
                        <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11.5, color: 'var(--fg-2)', marginTop: 4, lineHeight: 1.4 }}>
                          {t(interval === 'year' ? 'billing.indiaPriceYearly' : 'billing.indiaPriceMonthly', {
                            price: formatInr(
                              interval === 'year'
                                ? stripePrices[plan.id].inr.yearlyCents
                                : stripePrices[plan.id].inr.monthlyCents,
                              locale,
                            ),
                          })}
                        </div>
                      )}
                      {/* Black Week 2026: annual Personal and Pro only. */}
                      {!isCustom && interval === 'year' && liveSeasonalOffer(stripePrices?.[plan.id]?.seasonalOffer) && (
                        <div style={{ marginTop: 8 }}>
                          <SeasonalOfferNote offer={stripePrices[plan.id].seasonalOffer} size="sm" />
                        </div>
                      )}
                      {plan.id === 'pro' && (
                        <FounderPriceNote founder={stripePrices?.pro?.founder} size="sm" />
                      )}
                    </div>

                    {/* Feature list */}
                    <ul>
                      {(perPerson && plan.seatFeatureKeys ? plan.seatFeatureKeys : plan.featureKeys).map(featKey => (
                        <li key={featKey} style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                          <Icon name="check" size={12} color="var(--mint-600)" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{inCurrency(t(featKey))}</span>
                        </li>
                      ))}
                    </ul>

                    {/* CTA */}
                    {isCustom ? (
                      <a
                        className="btn btn-secondary"
                        href="mailto:sales@mcpemails.com"
                        style={{ marginTop: 'auto', textAlign: 'center', justifyContent: 'center' }}
                      >
                        {t('billing.talkToSales')}
                      </a>
                    ) : (
                      <Btn
                        variant={plan.highlighted ? 'primary' : 'secondary'}
                        onClick={() => handleUpgrade(plan.id)}
                        disabled={isCurrentPlanMatch || isLoading || upgrading !== null}
                        style={{ marginTop: 'auto' }}
                      >
                        {isLoading
                          ? t('billing.redirecting')
                          : isCurrentPlanMatch
                          ? t('billing.currentPlan')
                          : t('billing.getPlan', { plan: plan.name })}
                      </Btn>
                    )}
                  </div>
                );
              })}
            </div>

            {/* "You'll be redirected to Stripe to complete payment" is true
                only for a first subscription. An existing subscriber's price is
                swapped in place on the subscription they already have, so this
                promise would be a lie to exactly the people it is shown to. */}
            {!isOnPaidPlan && (
              <p style={{
                margin: 0,
                fontFamily: 'var(--font-sans)',
                fontSize: 12,
                color: 'var(--fg-3)',
                lineHeight: 1.5,
              }}>
                {t('billing.redirectNote')}
              </p>
            )}
            {/* Same rule as the redirect note: only a first subscription.
                A pass holder's Personal starts at the pass end, so the pass
                panel above says so instead. */}
            {!isOnPaidPlan && !passState && (
              <CheckoutReassurance locale={locale} />
            )}
            {/* The 3-month pass, below every subscription option, for a Free
                workspace the server says has been at a cap for 72 hours. */}
            {currentPlan === 'free' && !compedScale && (
              <PassOfferLine surface="cap_banner" workspaceId={workspaceId} />
            )}
            <p style={{ fontSize: 12, color: 'var(--fg-3)', lineHeight: 1.5, marginTop: 4 }}>
              {t('billing.customNote')} <a href="mailto:sales@mcpemails.com" style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('billing.contactUs')}</a>.
            </p>
          </>
        )}
      </div>

      {pendingChange && (
        <PlanChangeDialog
          change={pendingChange}
          currentPlanId={currentPlan}
          currentPlanName={planDisplay}
          locale={locale}
          busy={confirmingChange}
          onConfirm={confirmPlanChange}
          onCancel={() => {
            if (confirmingChange) return;
            setPendingChange(null);
            setUpgrading(null);
          }}
        />
      )}

      {paymentRequired && (
        <PaymentRequiredDialog
          planName={paymentRequired.planName}
          invoiceUrl={paymentRequired.invoiceUrl}
          onClose={() => setPaymentRequired(null)}
        />
      )}
    </div>
  );
}

/**
 * The confirmation an existing subscriber sees before their live subscription
 * is re-priced.
 *
 * This dialog is the entire reason the checkout API answers a plan change with
 * a quote instead of performing it. A first-time buyer gets Stripe's hosted
 * page, which names the amount and takes a deliberate action before any money
 * moves. A subscriber has a card on file and never sees that page, so without
 * this they got a plan change, and a changed bill, off one click on a button
 * whose only text was "Get Team".
 *
 * It states four things, in the order a person actually asks them: what they
 * are moving to, what leaves their card now, what was credited back for the
 * plan they are leaving, and what it costs from the next renewal on.
 *
 * `change.preview` is null when Stripe could not price the change. The dialog
 * still appears; it simply says the exact prorated amount will be on the
 * invoice rather than inventing a figure.
 *
 * TWO SHAPES, because since 2026-09-14 a subscriber can also change only the
 * INTERVAL of the plan they already hold (checkout-core used to refuse that
 * with a 409 before it read the interval at all). Written for a tier change
 * alone, this dialog told those customers they were "moving from Personal to
 * Personal", and then made two claims that are false for an interval switch:
 * a next-renewal date taken from the period they are leaving, and a note
 * promising the renewal date does not change. Changing the interval restarts
 * the billing period, so the renewal date is exactly what does move. The
 * same-plan branch states that instead, and shows no date at all rather than
 * the stale one: the preview carries the CURRENT period end, and the new one
 * is Stripe's to set when the swap is made.
 */
/** One label/value line of the plan-change summary. */
function SummaryRow({ label, value, strong = false }) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 16,
      fontFamily: 'var(--font-sans)',
    }}>
      <span style={{ fontSize: 12.5, color: 'var(--fg-3)' }}>{label}</span>
      <span style={{
        fontSize: strong ? 15 : 13,
        fontWeight: strong ? 700 : 500,
        color: 'var(--fg-1)',
        textAlign: 'right',
      }}>
        {value}
      </span>
    </div>
  );
}

function PlanChangeDialog({ change, currentPlanId, currentPlanName, locale, busy, onConfirm, onCancel }) {
  const t = useTranslations('dashboard');
  const trc = useTranslations('dashboardChrome');
  const { preview } = change;

  // Compared by id, not by display name: the names are translated in one place
  // and built in another ('Pro (comped)'), and a mismatch here would word the
  // dialog for the wrong kind of change at the moment money is agreed to.
  const isIntervalSwitch = change.planId === currentPlanId;

  const dueNow =
    preview && preview.amountDueNowCents > 0
      ? formatMoney(preview.amountDueNowCents, preview.currency, locale)
      : null;
  const credit =
    preview && preview.creditCents > 0
      ? formatMoney(preview.creditCents, preview.currency, locale)
      : null;
  const recurring =
    preview && preview.recurringCents > 0
      ? formatMoney(preview.recurringCents, preview.currency, locale)
      : null;
  const renewalDate = preview ? formatRenewalDate(preview.nextRenewalAt, locale) : null;

  const intervalLabel =
    change.interval === 'year' ? t('billing.perYearWord') : t('billing.perMonthWord');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0,0,0,0.45)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-change-title"
        style={{
          width: 440,
          maxWidth: 'calc(100vw - 32px)',
          background: 'var(--surface)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
          borderRadius: 12,
        }}
        onKeyDown={(e) => { if (isKey(e, 'Escape') && !busy) onCancel(); }}
      >
        <div className="card-h">
          <div>
            <div className="title" id="plan-change-title" style={{ fontSize: 15 }}>
              {isIntervalSwitch
                ? t(change.interval === 'year'
                    ? 'billing.confirmTitleYear'
                    : 'billing.confirmTitleMonth')
                : t('billing.confirmTitle', { plan: change.planName })}
            </div>
            <div className="sub" style={{ marginTop: 4 }}>
              {isIntervalSwitch
                ? t('billing.confirmSubInterval', { plan: change.planName })
                : t('billing.confirmSub', { from: currentPlanName, to: change.planName })}
            </div>
          </div>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{
            padding: '14px 16px',
            background: 'var(--bg-sunken)',
            border: '1px solid var(--border-1)',
            borderRadius: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}>
            {credit && <SummaryRow label={t('billing.confirmCredit')} value={`- ${credit}`} />}
            <SummaryRow
              label={t('billing.confirmDueNow')}
              value={dueNow ?? (preview ? formatMoney(0, preview.currency, locale) : t('billing.confirmAmountUnknown'))}
              strong
            />
            {recurring && (
              <div style={{ paddingTop: 10, borderTop: '1px solid var(--border-1)' }}>
                <SummaryRow
                  label={t('billing.confirmThen')}
                  value={`${recurring} ${intervalLabel}`}
                />
                {/* Business above ten mailboxes: the figure is the base price
                    plus the extras, so say so rather than show a number that
                    is not the list price without a reason. */}
                {preview.extraMailboxes > 0 && (
                  <div style={{ marginTop: 6, fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>
                    {t('billing.confirmExtraMailboxes', { count: preview.extraMailboxes })}
                  </div>
                )}
              </div>
            )}
            {/* The date in the preview is the end of the period being left. It
                survives a tier change untouched and is wrong the moment the
                interval moves, so it is shown only where it is true. */}
            {renewalDate && !isIntervalSwitch && (
              <SummaryRow label={t('billing.confirmRenews')} value={renewalDate} />
            )}
          </div>

          {/* Black Week 2026: the quote already includes the first-year
              price (checkout-core prices the swap with the coupon). */}
          {preview?.seasonalOffer && <SeasonalOfferNote offer={preview.seasonalOffer} />}
          {change.offerEnded && !preview?.seasonalOffer && (
            <p data-seasonal-ended="true" style={{
              margin: 0,
              fontFamily: 'var(--font-sans)',
              fontSize: 13,
              color: 'var(--fg-1)',
              lineHeight: 1.5,
            }}>
              {trc('seasonal.ended')}
            </p>
          )}
          {change.priceChanged && !change.offerEnded && (
            <p data-price-changed="true" style={{
              margin: 0,
              fontFamily: 'var(--font-sans)',
              fontSize: 13,
              color: 'var(--fg-1)',
              lineHeight: 1.5,
            }}>
              {trc('founder.priceChanged')}
            </p>
          )}

          <p style={{
            margin: 0,
            fontFamily: 'var(--font-sans)',
            fontSize: 12,
            color: 'var(--fg-3)',
            lineHeight: 1.5,
          }}>
            {isIntervalSwitch
              ? (preview
                  ? t('billing.confirmNoteInterval')
                  : t('billing.confirmNoteIntervalNoPreview'))
              : (preview ? t('billing.confirmNote') : t('billing.confirmNoteNoPreview'))}
          </p>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Btn variant="secondary" onClick={onCancel} disabled={busy}>
              {t('billing.confirmCancel')}
            </Btn>
            <Btn variant="primary" onClick={onConfirm} disabled={busy}>
              {busy
                ? t('billing.confirming')
                : dueNow
                  ? t('billing.confirmPay', { amount: dueNow })
                  : t('billing.confirmChange')}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Shown when Stripe accepted the plan change but could not collect for it,
 * which in practice means a card that needs 3DS authentication or one that
 * failed.
 *
 * The subscription is UNCHANGED and Stripe is holding the swap as a pending
 * update, so the single most important thing on this screen is that the
 * customer does not walk away believing they upgraded. The invoice link is
 * what completes it: paying it makes Stripe apply the held change by itself.
 */
function PaymentRequiredDialog({ planName, invoiceUrl, onClose }) {
  const t = useTranslations('dashboard');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0,0,0,0.45)',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-required-title"
        style={{
          width: 420,
          maxWidth: 'calc(100vw - 32px)',
          background: 'var(--surface)',
          boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
          borderRadius: 12,
        }}
      >
        <div className="card-h" style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <Icon name="alert-triangle" size={18} color="var(--amber-700)" style={{ marginTop: 2, flexShrink: 0 }} />
          <div>
            <div className="title" id="payment-required-title" style={{ fontSize: 15 }}>
              {t('billing.paymentRequiredTitle')}
            </div>
            <div className="sub" style={{ marginTop: 4 }}>
              {t('billing.paymentRequiredSub', { plan: planName })}
            </div>
          </div>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <p style={{
            margin: 0,
            fontFamily: 'var(--font-sans)',
            fontSize: 12.5,
            color: 'var(--fg-2)',
            lineHeight: 1.5,
          }}>
            {t('billing.paymentRequiredBody')}
          </p>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Btn variant="secondary" onClick={onClose}>
              {t('billing.paymentRequiredClose')}
            </Btn>
            {invoiceUrl && (
              <a
                className="btn btn-primary"
                href={invoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textAlign: 'center', justifyContent: 'center' }}
              >
                {t('billing.paymentRequiredPay')}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * LanguageSection: lets the user switch the app interface language.
 * The choice is persisted to localStorage by AppLocaleProvider.
 */
function LanguageSection() {
  const t = useTranslations('dashboard');
  const { locale, setLocale } = useAppLocale();

  // Each language is shown by its own native name (autonym) so the option is
  // recognizable regardless of the current interface language.
  const LOCALE_LABELS = { en: 'English', nb: 'Norsk', es: 'Español', fr: 'Français', zh: '中文', de: 'Deutsch', pt: 'Português (Brasil)', ja: '日本語', it: 'Italiano', ko: '한국어' };
  const options = routing.locales.map((value) => ({ value, label: LOCALE_LABELS[value] || value }));

  return (
    <div className="card" style={{ maxWidth: 640, marginTop: 14 }}>
      <div className="card-h"><div className="title">{t('settings.languageHeading')}</div></div>
      <div className="card-body">
        {/* A select, not a segmented control: nine autonyms overflowed the
            card and stacked CJK names one glyph per line. */}
        <select
          className="input language-select"
          value={locale}
          onChange={(e) => setLocale(e.target.value)}
          aria-label={t('settings.languageHeading')}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} lang={languageTag(opt.value)}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * WorkspaceSection: controlled rename form for the active workspace.
 *
 * Updates display_name (not slug — slugs are used in MCP endpoint URLs and
 * changing them would break existing client configs). The label says
 * "Workspace name" and the field is pre-filled with the current display_name.
 * On success the parent's onWorkspaceUpdate callback is called so the sidebar
 * and breadcrumb (which read workspace.displayName) reflect the new name.
 */
function WorkspaceSection({ workspace, onWorkspaceUpdate }) {
  const t = useTranslations('dashboard');
  const { toast } = useToast();

  function currentName() {
    return workspace?.displayName ?? workspace?.display_name ?? workspace?.slug ?? '';
  }

  const [name, setName] = useState(() => currentName());
  // Track the last-saved name so isDirty stays correct after a successful save.
  const [savedName, setSavedName] = useState(() => currentName());
  const [saving, setSaving] = useState(false);

  // Re-sync when the active workspace changes (workspace switch or external update).
  useEffect(() => {
    const n = currentName();
    // Re-syncs the form when the active workspace changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(n);
    setSavedName(n);
  }, [workspace?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const isDirty = name.trim() !== savedName.trim();

  function handleCancel() {
    setName(savedName);
  }

  async function handleSave() {
    if (saving || !isDirty) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast({ message: 'Workspace name cannot be empty.', variant: 'error' });
      return;
    }
    if (trimmed.length > 60) {
      toast({ message: 'Workspace name must be 60 characters or fewer.', variant: 'error' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ message: data.error ?? 'Failed to update workspace name.', variant: 'error' });
        return;
      }
      // Update saved baseline so isDirty resets correctly.
      setSavedName(trimmed);
      // Propagate the new name up so sidebar + breadcrumb update instantly.
      if (onWorkspaceUpdate) {
        onWorkspaceUpdate({ ...workspace, displayName: trimmed, display_name: trimmed });
      }
      toast({ message: 'Workspace name updated.', variant: 'success' });
    } catch {
      toast({ message: 'Network error. Please try again.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 640, marginTop: 14 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.workspace.title')}</div>
          <div className="sub">
            {t('settings.workspace.sub', { name: currentName() })}
          </div>
        </div>
      </div>
      <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="field">
          <label
            htmlFor="settings-workspace-name"
            style={{
              display: 'block',
              fontFamily: 'var(--font-sans)',
              fontSize: 13,
              fontWeight: 500,
              color: 'var(--fg-2)',
              marginBottom: 6,
            }}
          >
            {t('settings.workspace.name')}
          </label>
          <input
            id="settings-workspace-name"
            className="input"
            value={name}
            onChange={e => setName(e.target.value)}
            disabled={saving}
            style={{ width: '100%', boxSizing: 'border-box' }}
          />
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Btn variant="secondary" onClick={handleCancel} disabled={saving || !isDirty}>
            {t('settings.workspace.cancel')}
          </Btn>
          <Btn variant="primary" onClick={handleSave} disabled={saving || !isDirty}>
            {saving ? 'Saving…' : t('settings.workspace.saveChanges')}
          </Btn>
        </div>
      </div>
    </div>
  );
}

/**
 * DraftEditorSection: the workspace-wide draft editor card preference.
 *
 * WHY IT LIVES HERE AND NOT ONLY ON THE INBOX. The flag exists at two grains
 * and the workspace one is the grain the MCP tool itself talks about: the card
 * is offered per workspace, and one switch here turns it off for every mailbox
 * at once. The per-inbox control in the inbox detail modal is the finer tool,
 * for the mailbox where a card is unwelcome.
 *
 * ROLLOUT. `workspace.draftEditorEnabled` is our internal gate, not a customer
 * setting. A workspace that is not gated in gets no card here at all, rather
 * than a toggle with nothing behind it.
 *
 * That is a statement about the SCREEN, not about secrecy. AppLocaleProvider
 * statically imports all five `dashboard.json` files, so "Draft editor card"
 * and every string below it sit in one shared client chunk that ten app-realm
 * routes pull in: /dashboard, but also /login, /signup, /authorize,
 * /invite/[token], /approvals/[id] and the /auth screens. Anyone who reads the
 * bundle can see the feature exists, whether or not their workspace is gated
 * in. The gate keeps an un-gated workspace from being offered a control that
 * does nothing; it is not, and must never be relied on as, a way to keep an
 * unreleased feature confidential.
 *
 * ROLE. PATCH /api/workspaces/[id] refuses anyone below admin. The control is
 * therefore rendered read-only with the reason stated for a member or viewer,
 * instead of letting them tick a box that 403s. It is still shown to them, so
 * the absence of a card in their chat has a visible explanation.
 *
 * SENSE. The column is `draft_editor_hidden`; the checkbox says "show". The
 * flip happens once, in `hiddenFromShown`, on the way into the PATCH body.
 */
function DraftEditorSection({ workspace, userRole, onWorkspaceUpdate }) {
  const t = useTranslations('dashboard');
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  const control = workspaceDraftEditorControl({
    rolledOut: workspace?.draftEditorEnabled === true,
    hidden: workspace?.draftEditorHidden === true,
    canManage: userRole === 'owner' || userRole === 'admin' || workspace?.isOwner === true,
  });

  if (!control.visible) return null;

  async function handleToggle(nextShown) {
    if (saving || !control.editable) return;
    const hidden = hiddenFromShown(nextShown);
    const previousHidden = workspace?.draftEditorHidden === true;
    setSaving(true);
    // Optimistic: the checkbox is the state, so it has to move now. The parent
    // holds the workspace, which is also what the Inboxes page reads, so the
    // per-inbox controls lock and unlock in the same tick.
    if (onWorkspaceUpdate) {
      onWorkspaceUpdate({ ...workspace, draftEditorHidden: hidden });
    }
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftEditorHidden: hidden }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (onWorkspaceUpdate) {
          onWorkspaceUpdate({ ...workspace, draftEditorHidden: previousHidden });
        }
        toast({
          message: typeof data.error === 'string' ? data.error : t('settings.draftEditor.saveFailed'),
          variant: 'error',
        });
        return;
      }
      toast({ message: t('settings.draftEditor.saved'), variant: 'success' });
    } catch {
      if (onWorkspaceUpdate) {
        onWorkspaceUpdate({ ...workspace, draftEditorHidden: previousHidden });
      }
      toast({ message: t('settings.draftEditor.networkError'), variant: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 640, marginTop: 14 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.draftEditor.title')}</div>
          <div className="sub">{t('settings.draftEditor.sub')}</div>
        </div>
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label
          htmlFor="settings-draft-editor"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontFamily: 'var(--font-sans)',
            fontSize: 13,
            color: control.editable ? 'var(--fg-1)' : 'var(--fg-3)',
            cursor: control.editable ? 'pointer' : 'default',
          }}
        >
          <input
            id="settings-draft-editor"
            type="checkbox"
            checked={control.shown}
            onChange={e => handleToggle(e.target.checked)}
            disabled={!control.editable || saving}
            style={{ accentColor: 'var(--brand)' }}
          />
          {t('settings.draftEditor.show')}
        </label>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)', lineHeight: 1.55 }}>
          {t('settings.draftEditor.help')}
        </div>
        {control.lockedBy === 'role' && (
          <div
            style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, color: 'var(--fg-2)', lineHeight: 1.55 }}
            role="note"
          >
            {/* A member and a viewer are both locked out here, but only a
                member can fall back to the per-inbox control: canManageInbox
                is `userRole !== 'viewer'` and PATCH /api/inboxes/[id] refuses a
                viewer outright. Pointing a viewer at the Inboxes page would
                send them to a control that is disabled for the same reason. */}
            {t(userRole === 'viewer'
              ? 'settings.draftEditor.viewerNote'
              : 'settings.draftEditor.roleNote')}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* DeleteWorkspaceSection                                              */
/*                                                                     */
/* Workspace-scoped danger zone. Soft-deletes ONLY the active          */
/* workspace and its data (inboxes, API keys, members, invites),       */
/* leaving the user's account and any other workspaces untouched.      */
/*                                                                     */
/* Visibility/behaviour:                                               */
/*   - Only the workspace OWNER sees this card (admins/members cannot  */
/*     delete a workspace).                                            */
/*   - If this is the user's ONLY workspace, deletion is disabled with */
/*     a note pointing them to "Delete account" — a user must always   */
/*     have at least one workspace.                                    */
/*   - Otherwise: clicking opens a confirm dialog that requires typing */
/*     the workspace name, then DELETE /api/workspaces/[id] and a      */
/*     redirect to /dashboard (the server resolves a new active ws).   */
/* ------------------------------------------------------------------ */
function DeleteWorkspaceSection({ workspace, isOwner, isOnlyWorkspace }) {
  const t = useTranslations('dashboard');
  const [open, setOpen] = useState(false);
  const [confirmValue, setConfirmValue] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const wsName = workspace?.displayName ?? workspace?.display_name ?? workspace?.slug ?? '';

  // Only the owner may delete the workspace.
  if (!isOwner) return null;

  const nameMatches =
    confirmValue.trim().toLowerCase() === wsName.trim().toLowerCase();

  function handleOpen() {
    if (isOnlyWorkspace) return;
    setConfirmValue('');
    setError(null);
    setOpen(true);
  }

  function handleCancel() {
    if (deleting) return;
    setOpen(false);
    setConfirmValue('');
    setError(null);
  }

  async function handleConfirm() {
    if (!nameMatches || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmName: confirmValue.trim() }),
      });
      if (!res.ok) {
        let msg = t('settings.deleteWorkspace.errFailed');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') msg = data.error;
        } catch { /* ignore */ }
        setError(msg);
        setDeleting(false);
        return;
      }
      // Workspace gone. Reload the dashboard; the server picks a new active ws.
      // Full reload on purpose: the workspace was deleted, so the server has to choose a new active one.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/dashboard');
    } catch {
      setError(t('settings.deleteWorkspace.networkError'));
      setDeleting(false);
    }
  }

  return (
    <>
      {/* Danger zone card (workspace-scoped) */}
      <div
        className="card"
        style={{
          maxWidth: 640,
          marginTop: 14,
          borderColor: 'rgba(229,72,77,0.25)',
        }}
      >
        <div className="card-h" style={{ borderColor: 'rgba(229,72,77,0.25)' }}>
          <div>
            <div className="title" style={{ color: 'var(--red-700)' }}>
              {t('settings.deleteWorkspace.title')}
            </div>
            <div className="sub">
              {isOnlyWorkspace
                ? t('settings.deleteWorkspace.onlyWorkspaceNote')
                : t('settings.deleteWorkspace.sub', { name: wsName })}
            </div>
          </div>
        </div>
        <div
          className="card-body"
          style={{ display: 'flex', justifyContent: 'flex-end' }}
        >
          <Btn variant="danger" onClick={handleOpen} disabled={isOnlyWorkspace}>
            {t('settings.deleteWorkspace.button')}
          </Btn>
        </div>
      </div>

      {/* Confirmation dialog */}
      {open && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0,0,0,0.45)',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCancel();
          }}
        >
          <div
            className="card"
            style={{
              width: 420,
              maxWidth: 'calc(100vw - 32px)',
              background: 'var(--surface)',
              borderColor: 'rgba(229,72,77,0.35)',
              boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
              borderRadius: 12,
            }}
          >
            <div
              className="card-h"
              style={{
                borderColor: 'rgba(229,72,77,0.35)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
              }}
            >
              <Icon
                name="alert-triangle"
                size={18}
                color="var(--red-600)"
                style={{ marginTop: 2, flexShrink: 0 }}
              />
              <div>
                <div
                  className="title"
                  style={{ color: 'var(--red-700)', fontSize: 15 }}
                >
                  {t('settings.deleteWorkspace.dialogTitle', { name: wsName })}
                </div>
                <div className="sub" style={{ marginTop: 4 }}>
                  {t('settings.deleteWorkspace.dialogSub')}
                </div>
              </div>
            </div>

            <div
              className="card-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
              <div>
                <label
                  htmlFor="delete-workspace-confirm"
                  style={{
                    display: 'block',
                    fontFamily: 'var(--font-sans)',
                    fontSize: 13,
                    fontWeight: 500,
                    color: 'var(--fg-2)',
                    marginBottom: 8,
                  }}
                >
                  {t('settings.deleteWorkspace.typePrefix')}{' '}
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 12,
                      color: 'var(--fg-1)',
                      background: 'var(--surface-2)',
                      padding: '1px 5px',
                      borderRadius: 4,
                    }}
                  >
                    {wsName}
                  </span>{' '}
                  {t('settings.deleteWorkspace.typeToConfirm')}
                </label>
                <input
                  id="delete-workspace-confirm"
                  className="input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmValue}
                  onChange={(e) => {
                    setConfirmValue(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (isKey(e, 'Enter') && nameMatches) handleConfirm();
                    if (isKey(e, 'Escape')) handleCancel();
                  }}
                  placeholder={wsName}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  disabled={deleting}
                  autoFocus
                />
              </div>

              {error && (
                <div
                  style={{
                    fontFamily: 'var(--font-sans)',
                    fontSize: 13,
                    color: 'var(--red-600)',
                    padding: '8px 12px',
                    background: 'rgba(229,72,77,0.07)',
                    borderRadius: 6,
                    border: '1px solid rgba(229,72,77,0.2)',
                  }}
                >
                  {error}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <Btn variant="secondary" onClick={handleCancel} disabled={deleting}>
                  {t('settings.deleteWorkspace.cancel')}
                </Btn>
                <Btn
                  variant="danger"
                  onClick={handleConfirm}
                  disabled={!nameMatches || deleting}
                >
                  {deleting
                    ? t('settings.deleteWorkspace.deleting')
                    : t('settings.deleteWorkspace.button')}
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// Move keyboard navigation into the chosen section without changing the
// route, remounting forms, or discarding an unsaved draft.
function focusDashboardSection(section) {
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: 'start' });
}

/**
 * SettingsSectionLabel: a lightweight scope heading used to group the settings
 * cards into "Account" vs "Workspace" so it's unambiguous which actions affect
 * the whole account and which affect only the current workspace.
 */
function SettingsSectionLabel({ children }) {
  const airDashboard = useAirDashboard();
  if (airDashboard) return <h2 className="settings-group-label">{children}</h2>;
  return <div className="settings-group-label">{children}</div>;
}

/**
 * The settings page is one scrolling page with a responsive index.
 * Every card keeps its own save
 * button; the list only jumps and shows where you are. Destructive actions
 * sit together at the end, and the internal-only reset comes last.
 */
const SETTINGS_SECTIONS = [
  { id: 'profile', label: 'settings.nav.profile' },
  { id: 'sign-in', label: 'settings.nav.signIn' },
  { id: 'appearance', label: 'settings.nav.appearance', airOnly: true },
  { id: 'language', label: 'settings.nav.language' },
  { id: 'billing', label: 'settings.nav.billing' },
  { id: 'workspace', label: 'settings.sections.workspace' },
  { id: 'danger', label: 'settings.sections.dangerZone', danger: true },
  { id: 'internal', label: 'settings.nav.internal', internalOnly: true },
];

export function SettingsPage({ user, workspace, workspaces = [], userRole, inboxes = [], proFeatures = null, stripePrices, passState = null, upgradeIntent, planLimits, actionAllowance = null, inboxCount = 0, grandfathered = false, businessShaped = false, onboarding = null, onWorkspaceUpdate, onGoToInvite }) {
  const airDashboard = useAirDashboard();
  const t = useTranslations('dashboard');
  const pageRef = useRef(null);
  const [active, setActive] = useState('profile');

  // The active workspace is owned by the user when either the server-resolved
  // role is "owner" or the workspace's owner flag is set.
  const isOwner = userRole === 'owner' || workspace?.isOwner === true;
  // A user always keeps at least one workspace; deleting the only one is blocked
  // (they delete their account instead).
  const isOnlyWorkspace = (workspaces?.length ?? 0) <= 1;
  const showInternal = onboarding?.canReset === true;
  const sections = SETTINGS_SECTIONS.filter(s => (!s.internalOnly || showInternal) && (!s.airOnly || airDashboard));
  // Scroll spy: the active entry is the last section whose top has passed the
  // top of the scrolling page (or the last one, once the page hits bottom).
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return undefined;
    const onScroll = () => {

      const top = page.getBoundingClientRect().top + 48;
      let current = sections[0].id;
      for (const s of sections) {
        const el = page.querySelector(`#settings-${s.id}`);
        if (el && el.getBoundingClientRect().top <= top) current = s.id;
      }
      if (page.scrollTop + page.clientHeight >= page.scrollHeight - 2) current = sections[sections.length - 1].id;
      setActive(current);
    };
    page.addEventListener('scroll', onScroll, { passive: true });
    return () => page.removeEventListener('scroll', onScroll);
  }, [showInternal, airDashboard]); // eslint-disable-line react-hooks/exhaustive-deps

  const jump = (id) => {
    setActive(id);
    const section = pageRef.current?.querySelector(`#settings-${id}`);
    section?.scrollIntoView({ block: 'start' });
  };

  const forms = {
    'appearance': <DarkModeSwitch />,
    'profile': <>
      <ProfileSection
        displayName={user?.displayName ?? ''}
        email={user?.email ?? ''}
      />
    </>,
    'sign-in': <>
      {/* Sign-in methods (MCPE-16): link Google/GitHub to this account. */}
      <SignInMethodsSection email={user?.email ?? ''} hasPassword={user?.hasPassword ?? null} />
      {/* Password: change it, or set one when the account has none (a
          Google or GitHub signup). */}
      {user?.hasPassword === false ? <SetPasswordSection /> : <PasswordSection />}
    </>,
    'language': <>
      <LanguageSection />
    </>,
    'billing': <>
      <BillingSection
        currentPlan={workspace?.plan ?? 'free'}
        compedScale={workspace?.compedScale ?? false}
        stripePrices={stripePrices}
        upgradeIntent={upgradeIntent}
        maxInboxes={planLimits?.maxInboxes ?? null}
        inboxCount={inboxCount}
        grandfathered={grandfathered}
        proInboxesKept={planLimits?.proInboxesKept ?? false}
        actionAllowance={actionAllowance}
        businessShaped={businessShaped}
        passState={passState}
        workspaceId={workspace?.id ?? null}
        seasonalSwitch={isOwner ? (workspace?.seasonalSwitch ?? null) : null}
        annualSwitch={isOwner ? (workspace?.annualSwitch ?? null) : null}
      />
      {workspace?.referralEnabled === true && <BillingReferralCredit onOpenInvite={onGoToInvite} />}
      {workspace?.referralEnabled === true && <BillingReferralCode />}
    </>,
    'workspace': <>
      <WorkspaceSection workspace={workspace} onWorkspaceUpdate={onWorkspaceUpdate} />
      {/* Draft editor card: renders nothing unless gated into the rollout. */}
      <DraftEditorSection
        workspace={workspace}
        userRole={userRole}
        onWorkspaceUpdate={onWorkspaceUpdate}
      />
      {/* Company mailboxes: AI instructions and the company signature
          (owner/admin on Business only). */}
      <CompanyMailSection workspace={workspace} userRole={userRole} />
      {/* The Business recipient rule (owner/admin on Business only). */}
      <RecipientRuleSection workspace={workspace} userRole={userRole} />
      {/* Morning brief (Pro): renders nothing unless the feature is visible. */}
      <MorningBriefSection workspace={workspace} inboxes={inboxes} proFeatures={proFeatures} userRole={userRole} />
      {/* Google Drive / OneDrive for email_save_to_cloud (MCPE-33): the
          signed-in person's own drives in this workspace. */}
      <CloudStorageSection />
    </>,
    'danger': <>
      <DeleteWorkspaceSection
        workspace={workspace}
        isOwner={isOwner}
        isOnlyWorkspace={isOnlyWorkspace}
      />
      <DeleteAccountSection email={user?.email ?? ''} />
    </>,
    'internal': <>
        <ResetOnboardingCard onboarding={onboarding} />
    </>,
  };

  if (airDashboard) return <AirSettings
    title={t('settings.title')}
    initialSection={upgradeIntent ? 'billing' : undefined}
    sections={sections.map(({ id, label }) => ({ id, label: t(label), content: forms[id] }))}
  />;

  return (
    <div className="page" ref={pageRef}>
      <PageHeader title={t('settings.title')} sub={t('settings.sub')} />

      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settings.nav.label')}>
          {sections.map(s => (
            <button
              key={s.id}
              type="button"
              className={s.danger ? 'settings-nav-danger' : undefined}
              aria-current={active === s.id ? 'true' : undefined}
              onClick={() => jump(s.id)}
            >
              {t(s.label)}
            </button>
          ))}
        </nav>

        <div className="settings-main">
          <SettingsSectionLabel>{t('settings.sections.account')}</SettingsSectionLabel>
          {sections.map(({ id }) => (
            <section key={id} id={`settings-${id}`} className="settings-section">
              {id === 'workspace' && <SettingsSectionLabel>{t('settings.sections.workspace')}</SettingsSectionLabel>}
              {id === 'danger' && <SettingsSectionLabel>{t('settings.sections.dangerZone')}</SettingsSectionLabel>}
              {id === 'internal' && <SettingsSectionLabel>{t('settings.nav.internal')}</SettingsSectionLabel>}
              {forms[id]}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Security ---------------- */

/* ── ActiveSessionsSection ───────────────────────────────────────────────── */

/**
 * Formats an ISO timestamp as a compact relative label for "last active" display.
 * Falls back to an absolute date string for timestamps older than 7 days.
 */
function formatSessionAge(iso, t) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '–';
  const diffMs = Date.now() - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return t('security.justNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t('security.minutesAgo', { n: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t('security.hoursAgo', { n: diffHr });
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return t('security.daysAgo', { n: diffDay });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Returns a CSS class suffix for the device icon based on OS label.
 */
function deviceIcon(os) {
  if (/iphone|ipad/i.test(os)) return 'smartphone';
  if (/android/i.test(os)) return 'smartphone';
  if (/windows|macos|linux|chrome os/i.test(os)) return 'monitor';
  return 'globe';
}

/**
 * ActiveSessionsSection: lists all active Supabase Auth sessions for the
 * current user and provides a "Sign out all other sessions" action.
 *
 * Sessions are fetched client-side from GET /api/security/sessions on mount.
 * The DELETE /api/security/sessions endpoint revokes all refresh tokens except
 * the current session, so the user stays logged in on this device.
 */
function SessionsHead({ t }) {
  return (
    <thead>
      <tr>
        <th>{t('security.colDevice')}</th>
        <th>{t('security.colIp')}</th>
        <th>{t('security.colSignedIn')}</th>
        <th>{t('security.colLastActive')}</th>
        <th style={{ minWidth: 80 }}>{t('security.colStatus')}</th>
      </tr>
    </thead>
  );
}

/** The sessions table at its real size: same head, rows shaped like a session. */
function SessionsSkeleton({ t }) {
  return (
    <div className="tbl-wrap" data-testid="security-sessions-skeleton">
      <table className="tbl">
        <SessionsHead t={t} />
        <tbody aria-hidden="true">
          {[0, 1].map(i => (
            <tr key={i}>
              <td>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="sk" style={{ width: 32, height: 32, borderRadius: 8 }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span className="sk" style={{ width: 72, height: 13 }} />
                    <span className="sk" style={{ width: 52, height: 11 }} />
                  </div>
                </div>
              </td>
              <td><span className="sk" style={{ width: 88, height: 12 }} /></td>
              <td><span className="sk" style={{ width: 64, height: 12 }} /></td>
              <td><span className="sk" style={{ width: 64, height: 12 }} /></td>
              <td><span className="sk sk-pill" style={{ width: 76, height: 20 }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActiveSessionsSection() {
  const airDashboard = useAirDashboard();
  const t = useTranslations('dashboard');
  const [signingOut, setSigningOut] = useState(false);
  // Tracks which individual session IDs are currently being revoked.
  const [revokingIds, setRevokingIds] = useState(new Set());
  const { toast } = useToast();

  // Through the dashboard cache ('live': other devices sign in and out). The
  // last list shows at once; Revoke and "Sign out others" wait until this
  // visit has refreshed it, so nobody acts on a session that is already gone.
  const { data, error, isFresh, mutate } = useDashboardData('/api/security/sessions', { tier: 'live' });
  const sessions = data === undefined ? null : (data?.sessions ?? []);   // null = loading
  const fetchErr = !error
    ? null
    : (typeof error.body?.error === 'string'
      ? error.body.error
      : t(error instanceof DashboardFetchError ? 'security.errLoadSessions' : 'security.networkError'));
  const setSessions = (update) => mutate(
    current => ({ ...(current ?? {}), sessions: update(current?.sessions ?? []) }),
    { revalidate: false },
  );
  const loadSessions = () => { mutate(); };

  const otherSessionCount = sessions
    ? sessions.filter(s => !s.isCurrent).length
    : 0;

  const handleSignOutOthers = async () => {
    if (signingOut || !isFresh || otherSessionCount === 0) return;
    setSigningOut(true);
    try {
      const res = await fetch('/api/security/sessions', { method: 'DELETE' });
      if (!res.ok) {
        let msg = t('security.errSignOut');
        try { const d = await res.json(); if (typeof d?.error === 'string') msg = d.error; } catch { /* ignore */ }
        toast({ message: msg, variant: 'error' });
        return;
      }
      // Remove all non-current sessions from the cached list
      setSessions(prev => prev.filter(s => s.isCurrent));
      toast({
        message: otherSessionCount === 1
          ? t('security.signedOutOne')
          : t('security.signedOutMany', { count: otherSessionCount }),
        variant: 'success',
      });
    } catch {
      toast({ message: t('security.networkError'), variant: 'error' });
    } finally {
      setSigningOut(false);
    }
  };

  // Per-row revoke: calls DELETE /api/security/sessions with the session id.
  const handleRevokeSession = async (sessionId) => {
    if (!isFresh || revokingIds.has(sessionId)) return;
    setRevokingIds(prev => new Set([...prev, sessionId]));
    try {
      const res = await fetch('/api/security/sessions', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      if (!res.ok) {
        let msg = 'Failed to revoke session.';
        try { const d = await res.json(); if (typeof d?.error === 'string') msg = d.error; } catch { /* ignore */ }
        toast({ message: msg, variant: 'error' });
        return;
      }
      setSessions(prev => prev.filter(s => s.id !== sessionId));
      toast({ message: 'Session revoked.', variant: 'success' });
    } catch {
      toast({ message: t('security.networkError'), variant: 'error' });
    } finally {
      setRevokingIds(prev => { const n = new Set(prev); n.delete(sessionId); return n; });
    }
  };

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('security.sessionsTitle')}</div>
          <div className="sub">
            {t('security.sessionsSub')}
          </div>
        </div>
        {otherSessionCount > 0 && (
          <div style={{ marginLeft: 'auto' }}>
            <Btn
              variant="danger"
              size="sm"
              onClick={handleSignOutOthers}
              disabled={signingOut || !isFresh}
            >
              {signingOut
                ? t('security.signingOut')
                : (otherSessionCount === 1 ? t('security.signOutOther') : t('security.signOutOthers', { count: otherSessionCount }))}
            </Btn>
          </div>
        )}
      </div>

      {/* Fetch error */}
      {fetchErr && (
        <div style={{
          margin: '0 20px 16px',
          padding: '10px 14px',
          background: 'var(--red-100)',
          border: '1px solid rgba(229,72,77,0.25)',
          borderRadius: 8,
          fontFamily: 'var(--font-sans)',
          fontSize: 13,
          color: 'var(--red-700)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}>
          <span>{fetchErr}</span>
          <Btn variant="secondary" size="sm" onClick={loadSessions}>{t('security.retry')}</Btn>
        </div>
      )}

      {/* Sessions list. The card and its header never wait; while the first
          copy loads, the table head shows over shimmer rows in a block that
          keeps the height the list last had. */}
      <StableBlock
        id="security-sessions"
        loading={sessions === null && !fetchErr}
        skeleton={<SessionsSkeleton t={t} />}
      >
      {sessions !== null && sessions.length === 0 && (
        <div className="empty">
          <div className="ico"><Icon name="shield" size={20} /></div>
          <h3>{t('security.noSessionsTitle')}</h3>
          <p>{t('security.noSessionsDesc')}</p>
        </div>
      )}

      {sessions !== null && sessions.length > 0 && (
        <div className={airDashboard ? "tbl-wrap session-list" : "tbl-wrap"}>
        <table className="tbl">
          <SessionsHead t={t} />
          <tbody>
            {sessions.map(session => (
              <tr key={session.id} data-current={airDashboard && session.isCurrent ? "true" : undefined}>
                {/* Device */}
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{
                      width: 32, height: 32, borderRadius: 8,
                      background: 'var(--bg-sunken)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      <Icon name={deviceIcon(session.os)} size={16} color="var(--fg-3)" />
                    </div>
                    <div>
                      <div style={{
                        fontFamily: 'var(--font-sans)', fontSize: 13.5,
                        fontWeight: 600, color: 'var(--fg-1)',
                      }}>
                        {session.browser}
                      </div>
                      <div style={{
                        fontFamily: 'var(--font-sans)', fontSize: 12,
                        color: 'var(--fg-3)', marginTop: 1,
                      }}>
                        {session.os}
                      </div>
                    </div>
                  </div>
                </td>

                {/* IP address */}
                <td data-label={airDashboard ? t('security.colIp') : undefined}>
                  <code style={{
                    fontFamily: 'var(--font-mono)', fontSize: 12.5,
                    color: 'var(--fg-3)',
                  }}>
                    {session.ip ?? '–'}
                  </code>
                </td>

                {/* Signed in (created_at) */}
                <td data-label={airDashboard ? t('security.colSignedIn') : undefined} style={{ whiteSpace: 'nowrap' }}>
                  <span style={{
                    fontFamily: 'var(--font-mono)', fontSize: 12,
                    color: 'var(--fg-3)',
                  }}>
                    {formatSessionAge(session.createdAt, t)}
                  </span>
                </td>

                {/* Last active (refreshed_at or updated_at) */}
                <td data-label={airDashboard ? t('security.colLastActive') : undefined} style={{ whiteSpace: 'nowrap' }}>
                  <span style={{
                    fontFamily: 'var(--font-mono)', fontSize: 12,
                    color: 'var(--fg-3)',
                  }}>
                    {formatSessionAge(session.lastActiveAt, t)}
                  </span>
                </td>

                {/* Status badge + per-row Revoke for non-current sessions */}
                <td>
                  {session.isCurrent ? (
                    <Badge tone="live" dot="live">{t('security.thisDevice')}</Badge>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Badge tone="neutral">{t('security.active')}</Badge>
                      <Btn
                        variant="danger"
                        size="sm"
                        onClick={() => handleRevokeSession(session.id)}
                        disabled={!isFresh || revokingIds.has(session.id) || signingOut}
                      >
                        {revokingIds.has(session.id) ? 'Revoking…' : 'Revoke'}
                      </Btn>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      </StableBlock>
    </div>
  );
}

const PAGE_SIZE = 25;

/**
 * Formats an ISO timestamp as a compact absolute datetime.
 * e.g. "24 May 2026 · 14:32"
 */
function formatAuditTimestamp(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '–';
  const datePart = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timePart}`;
}

/**
 * AuditTable: renders a page of audit log entries as a table.
 *
 * Columns: Tool, Inbox, API Key, Timestamp, Status
 */
function AuditTable({ entries }) {
  const t = useTranslations('dashboard');
  // formatAuditTimestamp uses locale/timezone-dependent formatting, which
  // differs between the server (UTC) and the client (local TZ) and triggers a
  // React #418 hydration mismatch on the server-pre-rendered first page.
  // Render timestamps client-only: a stable placeholder during SSR/first paint,
  // then the real local-time value after mount.
  const [mounted, setMounted] = useState(false);
  // The mounted flag is what keeps local-time timestamps out of the server render, per the
  // comment above.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setMounted(true); }, []);
  if (entries.length === 0) {
    return (
      <div className="empty">
        <div className="ico"><Icon name="shield" size={20} /></div>
        <h3>{t('security.noCallsTitle')}</h3>
        <p>
          {t('security.noCallsDesc')}
        </p>
      </div>
    );
  }

  return (
    <div className="tbl-wrap">
    <table className="tbl">
      <thead>
        <tr>
          <th>{t('security.colTool')}</th>
          <th>{t('security.colPerson')}</th>
          <th>{t('security.colInbox')}</th>
          <th>{t('security.colApiKey')}</th>
          <th>{t('security.colTimestamp')}</th>
          <th>{t('security.colStatus')}</th>
          <th style={{ minWidth: 64 }}>{t('security.colDuration')}</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.id}>
            {/* Tool name */}
            <td>
              <code
                className="mono"
                style={{ color: 'var(--cobalt-700)', fontWeight: 500 }}
              >
                {entry.tool}
              </code>
              {/* An outbound call's send id and Message-ID (MCPE-21). */}
              {entry.sendId && (
                <div style={{ marginTop: 3, fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--fg-4)', wordBreak: 'break-all' }}>
                  <div title={t('security.sendIdLabel')}>{t('security.sendIdLabel')}: {entry.sendId}</div>
                  {entry.messageId && (
                    <div title={t('security.messageIdLabel')}>{t('security.messageIdLabel')}: {entry.messageId}</div>
                  )}
                </div>
              )}
            </td>

            {/* Person the call acted as (activity_log.user_id) */}
            <td>
              <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: entry.person ? 'var(--fg-2)' : 'var(--fg-4)' }}>
                {entry.person ? personLabel(entry.person, t) : '–'}
              </span>
            </td>

            {/* Inbox */}
            <td>
              {entry.inbox ? (
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-2)' }}>
                  {entry.inbox}
                </span>
              ) : (
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-4)' }}>
                  –
                </span>
              )}
            </td>

            {/* API key */}
            <td>
              {entry.apiKeyName ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-2)', fontWeight: 500 }}>
                    {entry.apiKeyName}
                  </span>
                  {entry.apiKeyPrefix && (
                    <code
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 11,
                        color: 'var(--fg-4)',
                      }}
                    >
                      mcpe_{entry.apiKeyPrefix}…
                    </code>
                  )}
                </div>
              ) : (
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-4)' }}>
                  –
                </span>
              )}
            </td>

            {/* Timestamp (client-only to avoid TZ-driven hydration mismatch) */}
            <td style={{ whiteSpace: 'nowrap' }}>
              <span
                suppressHydrationWarning
                style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--fg-3)' }}
              >
                {mounted ? formatAuditTimestamp(entry.createdAt) : '–'}
              </span>
            </td>

            {/* Status badge */}
            <td>
              {entry.status === 'success' ? (
                <Badge tone="live" dot="live">{t('security.statusSuccess')}</Badge>
              ) : entry.status === 'rate_limited' ? (
                <Badge tone="amber" dot="amber">{t('security.statusRateLimited')}</Badge>
              ) : (
                <div>
                  <Badge tone="red" dot="red">{t('security.statusError')}</Badge>
                  {entry.errorCode && (
                    <div style={{ marginTop: 3, fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--red-700)' }}>
                      {entry.errorCode}
                    </div>
                  )}
                </div>
              )}
            </td>

            {/* Duration */}
            <td>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--fg-3)' }}>
                {entry.durationMs != null ? `${entry.durationMs}ms` : '–'}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

/**
 * SecurityPage: active sessions list + paginated audit log of MCP tool calls.
 *
 * Props:
 *   auditLog: {
 *     entries: AuditEntry[];   // first page, pre-fetched server-side
 *     total: number;           // total row count for pagination
 *     page: number;            // current page (always 0 from server)
 *     pageSize: number;        // rows per page (always 25)
 *   }
 *
 * Subsequent pages are fetched client-side from GET /api/security/audit-log.
 */
export function SecurityPage({ auditLog, userRole, taskView = false }) {
  const [section, setSection] = useState('sessions');
  const airDashboard = useAirDashboard();
  const auditRef = useRef(null);
  const t = useTranslations('dashboard');
  const canManageAudit = userRole === 'owner' || userRole === 'admin';
  const initialEntries = auditLog?.entries ?? [];
  const initialTotal   = auditLog?.total    ?? 0;
  const pageSize       = auditLog?.pageSize ?? PAGE_SIZE;

  const [entries,  setEntries]  = useState(initialEntries);
  const [total,    setTotal]    = useState(initialTotal);
  const [page,     setPage]     = useState(0);
  const [loading,  setLoading]  = useState(false);
  const [fetchErr, setFetchErr] = useState(null);
  // One send by its send id or Message-ID (MCPE-21). `query` is what the
  // table shows; `draftQuery` is what is typed.
  const [draftQuery, setDraftQuery] = useState('');
  const [query,      setQuery]      = useState('');

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  /**
   * Fetches a page from the API and updates local state.
   * Does nothing when already loading or when the page hasn't changed.
   */
  const loadPage = async (nextPage, nextQuery = query) => {
    if (loading) return;
    setLoading(true);
    setFetchErr(null);
    try {
      const q = nextQuery ? `&q=${encodeURIComponent(nextQuery)}` : '';
      const res = await fetch(
        `/api/security/audit-log?page=${nextPage}&pageSize=${pageSize}${q}`,
      );
      if (!res.ok) {
        let msg = t('security.errLoadAudit');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') msg = data.error;
        } catch { /* ignore */ }
        setFetchErr(msg);
        return;
      }
      const data = await res.json();
      setEntries(data.entries ?? []);
      setTotal(data.total ?? 0);
      if (airDashboard && nextPage !== page) focusDashboardSection(auditRef.current);
      setPage(nextPage);
      setQuery(nextQuery);
    } catch {
      setFetchErr(t('security.networkError'));
    } finally {
      setLoading(false);
    }
  };

  const handlePrev = () => { if (page > 0) loadPage(page - 1); };
  const handleNext = () => { if (page < totalPages - 1) loadPage(page + 1); };

  const rangeStart = total === 0 ? 0 : page * pageSize + 1;
  const rangeEnd   = Math.min((page + 1) * pageSize, total);

  return (
    <div className={airDashboard ? "page air-security" : "page"} data-task-section={taskView && airDashboard ? section : undefined}>
      <PageHeader
        title={t('security.title')}
        sub={t('security.sub')}
      />

      {airDashboard && (
        <nav className="security-jumps" aria-label={t('security.title')}>
          {[
            ['sessions', 'shield', 'security.sessionsTitle'],
            ...(canManageAudit ? [['events', 'users', 'security.events.title']] : []),
            ['calls', 'activity', 'security.auditTitle'],
            ...(canManageAudit ? [['sso', 'key', 'sso.title']] : []),
          ].map(([id, icon, label]) => (
            <button key={id} type="button" aria-controls={`security-${id}`}
              aria-pressed={taskView ? section === id : undefined}
              onClick={() => {
                if (taskView) setSection(id);
                else focusDashboardSection(document.getElementById(`security-${id}`));
              }}>
              <Icon name={icon} />{t(label)}
            </button>
          ))}
        </nav>
      )}

      {airDashboard ? (
        <section id="security-sessions" tabIndex={-1} aria-label={t('security.sessionsTitle')}>
          <ActiveSessionsSection />
        </section>
      ) : <ActiveSessionsSection />}

      {canManageAudit && (airDashboard ? (
        <section id="security-events" tabIndex={-1} aria-label={t('security.events.title')}>
          <AuditTeamChanges />
        </section>
      ) : <AuditTeamChanges />)}

      <div className="card" style={{ marginTop: 14 }} ref={auditRef}
        id={airDashboard ? 'security-calls' : undefined}
        role={airDashboard ? 'region' : undefined}
        tabIndex={airDashboard ? -1 : undefined}
        aria-label={airDashboard ? t('security.auditTitle') : undefined}>
        <div className="card-h">
          <div>
            <div className="title">{t('security.auditTitle')}</div>
            <div className="sub">
              {total > 0
                ? t('security.auditShowing', { start: rangeStart, end: rangeEnd, total: total.toLocaleString() })
                : t('security.auditSub')}
            </div>
          </div>
          {canManageAudit && totalPages <= 1 && <AuditExportLink source="calls" />}
          {/* Pagination controls: only shown when there is more than one page */}
          {totalPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
              <span style={{
                fontFamily: 'var(--font-sans)',
                fontSize: 12,
                color: 'var(--fg-3)',
                userSelect: 'none',
              }}>
                {t('security.pageOf', { page: page + 1, total: totalPages })}
              </span>
              <Btn
                variant="secondary"
                size="sm"
                icon="chevron"
                onClick={handlePrev}
                disabled={page === 0 || loading}
                className={airDashboard ? 'audit-prev' : undefined}
                aria-label={airDashboard ? t('security.prevPage') : undefined}
                title={t('security.prevPage')}
              >
                {''}
              </Btn>
              <Btn
                variant="secondary"
                size="sm"
                icon="chevron"
                onClick={handleNext}
                disabled={page >= totalPages - 1 || loading}
                aria-label={airDashboard ? t('security.nextPage') : undefined}
                title={t('security.nextPage')}
              >
                {''}
              </Btn>
              {canManageAudit && <AuditExportLink source="calls" />}
            </div>
          )}
        </div>

        {/* Find one send by its send id or Message-ID (MCPE-21). */}
        <form
          role={airDashboard ? "search" : undefined}
          onSubmit={(e) => { e.preventDefault(); loadPage(0, draftQuery.trim()); }}
          style={{ display: 'flex', gap: 8, padding: '10px 20px', borderBottom: '1px solid var(--border-1)' }}
        >
          <input
            className="input"
            type="search"
            value={draftQuery}
            onChange={(e) => setDraftQuery(e.target.value)}
            placeholder={t('security.sendSearchPlaceholder')}
            aria-label={t('security.sendSearchPlaceholder')}
            style={{ flex: 1, minWidth: 0, fontSize: 13 }}
          />
          <Btn variant="secondary" size="sm" type="submit" disabled={loading}>
            {t('security.sendSearch')}
          </Btn>
          {query && (
            <Btn
              variant="ghost"
              size="sm"
              type="button"
              disabled={loading}
              onClick={() => { setDraftQuery(''); loadPage(0, ''); }}
            >
              {t('security.sendSearchClear')}
            </Btn>
          )}
        </form>

        {/* Loading overlay: subtle opacity shift while fetching subsequent pages */}
        <div aria-busy={airDashboard ? loading : undefined} style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 150ms' }}>
          <AuditTable entries={entries} />
        </div>

        {/* Fetch error */}
        {fetchErr && (
          <div role={airDashboard ? 'alert' : undefined} style={{
            margin: '12px 20px',
            padding: '10px 14px',
            background: 'var(--red-100)',
            border: '1px solid rgba(229,72,77,0.25)',
            borderRadius: 8,
            fontFamily: 'var(--font-sans)',
            fontSize: 13,
            color: 'var(--red-700)',
          }}>
            {fetchErr}
          </div>
        )}

        {/* Bottom pagination: mirrors the header controls for long tables */}
        {totalPages > 1 && entries.length > 0 && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 20px',
            borderTop: '1px solid var(--border-1)',
          }}>
            <span style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 12,
              color: 'var(--fg-3)',
            }}>
              {t('security.resultsRange', { start: rangeStart, end: rangeEnd, total: total.toLocaleString() })}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <Btn
                variant="secondary"
                size="sm"
                onClick={handlePrev}
                disabled={page === 0 || loading}
              >
                {t('security.previous')}
              </Btn>
              <Btn
                variant="secondary"
                size="sm"
                onClick={handleNext}
                disabled={page >= totalPages - 1 || loading}
              >
                {t('security.next')}
              </Btn>
            </div>
          </div>
        )}
      </div>

      {/* SAML single sign-on: owner/admin on the enterprise plan only. Last on
          the page: whether it shows is known only once GET /api/sso answers,
          so it must never appear above content already on screen. */}
      {airDashboard ? (
        <section id="security-sso" tabIndex={-1} aria-label={t('sso.title')}>
          <SsoSettingsSection userRole={userRole} />
        </section>
      ) : <SsoSettingsSection userRole={userRole} />}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   MembersPage
   Workspace member management: invite form, member list, pending invites.
   ───────────────────────────────────────────────────────────────────────────── */

const ROLE_COLORS = {
  owner:  { bg: 'var(--bg-sunken)',   color: 'var(--fg-2)',    labelKey: 'members.roleOwner'  },
  admin:  { bg: 'var(--cobalt-50)',   color: 'var(--cobalt-700, #1d4ed8)', labelKey: 'members.roleAdmin'  },
  member: { bg: 'var(--live-soft)',   color: 'var(--mint-600)', labelKey: 'members.roleMember' },
  viewer: { bg: 'rgba(245,158,11,.1)', color: 'var(--amber-600, #d97706)', labelKey: 'members.roleViewer' },
};

function RoleBadge({ role }) {
  const t = useTranslations('dashboard');
  const c = ROLE_COLORS[role] ?? ROLE_COLORS.member;
  return (
    <span style={{
      display: 'inline-block',
      padding: '2px 10px',
      borderRadius: 20,
      background: c.bg,
      color: c.color,
      fontSize: 12,
      fontWeight: 600,
      fontFamily: 'var(--font-sans)',
    }}>
      {t(c.labelKey)}
    </span>
  );
}

function MemberInitials({ displayName, email }) {
  const src = displayName?.trim() || email || '?';
  const parts = src.split(/[\s@]+/);
  const initials = parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : src.slice(0, 2).toUpperCase();
  return <Avatar initials={initials} />;
}

/**
 * The one-line note under a pending invite's address, from the stored outcome
 * of its last email (MCPE-8). Null when the email went out (or the row is
 * older than the column).
 */
function inviteEmailNote(inv) {
  switch (inv.emailStatus) {
    case 'skipped': return { key: 'members.inviteEmailSkipped', warn: true };
    case 'bounced': return { key: 'members.inviteEmailBounced', warn: true };
    case 'failed':
      return { key: inv.emailError === 'invalid_recipient' ? 'members.inviteEmailInvalid' : 'members.inviteEmailFailed', warn: true };
    case 'link': return { key: 'members.inviteSharedByLink', warn: false };
    default: return null;
  }
}

/** Same rule as src/lib/workspace/invite-delivery.ts emailReachedInvitee. */
function emailReachedInvitee(status) {
  return status !== 'failed' && status !== 'skipped' && status !== 'bounced';
}

export function MembersPage({
  taskView = false,
  billingWorkspaceId = null,
  members,
  pendingInvites,
  planLimits,
  userRole,
  currentUserId,
  workspaceName,
  onInvite,
  onCancelInvite,
  onResendInvite,
  onCopyInviteLink,
  onRemove,
  onChangeRole,
  onLeave,
  onTransferOwnership,
  inboxes = [],
  mailboxAccess = null,
  personalCounts = {},
  myInboxAccess = {},
  onSaveMailboxAccess = null,
  onMakeMailboxPersonal = null,
}) {
  const t = useTranslations('dashboard');
  const { toast } = useToast();

  // Who-can-reach-what dialogs (MCPE-5): a member, or a company mailbox
  // (editable for owner/admin, MCPE-3).
  const [reachMember,  setReachMember]  = useState(null);
  const [reachMailbox, setReachMailbox] = useState(null);

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole,  setInviteRole]  = useState('member');
  const [inviting,    setInviting]    = useState(false);
  const [inviteError, setInviteError] = useState(null);

  // Confirm-remove dialog state
  const [confirmRemove, setConfirmRemove] = useState(null); // member object or null
  const [removing,      setRemoving]      = useState(false);

  // Role-change in-flight
  const [changingRole, setChangingRole] = useState(null); // userId or null

  // Invite resend in-flight (invite id or null).
  const [resending, setResending] = useState(null);
  // "Copy link" in flight (invite id or null), and the rows whose link the
  // admin asked to see (it is always shown when the email did not go out).
  const [copyingLink, setCopyingLink] = useState(null);
  const [shownLinks, setShownLinks] = useState(() => new Set());
  // The address just invited: its pending row is brought to the middle of the
  // screen, clear of the toast in the bottom corner, so its link and actions
  // can be used at once.
  const justInvitedRef = useRef(null);
  useEffect(() => {
    const email = justInvitedRef.current;
    if (!email) return;
    const inv = pendingInvites.find((x) => x.email === email);
    if (!inv) return;
    justInvitedRef.current = null;
    const row = typeof document !== 'undefined' ? document.querySelector(`[data-invite-row="${inv.id}"]`) : null;
    row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [pendingInvites]);

  // Confirm-leave dialog state.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving,      setLeaving]      = useState(false);

  const canManage = userRole === 'owner' || userRole === 'admin';
  // Company mailboxes and who can use them; built from the inbox list when the
  // page did not load the access list (member-access.mjs).
  const companyAccess = companyMailboxes(mailboxAccess, inboxes);
  // Inviting members is a paid capability: Free is single-user (maxMembers: 1),
  // so once the owner fills the only seat there are no invites. Paid plans are
  // unlimited (maxMembers === null). Backend enforces this too (checkMemberLimit).
  const seatLimit = planLimits?.maxMembers ?? null; // null = unlimited
  const atSeatLimit = seatLimit !== null && members.length >= seatLimit;
  const canInvite = canManage && !atSeatLimit;
  // Team roles (Admin) are a separate paid capability. When invites ARE
  // allowed but roles aren't (e.g. Agent), everyone joins as a plain Member.
  const teamRolesEnabled = planLimits?.teamRolesEnabled ?? false;
  const canChangeRoles = userRole === 'owner' && teamRolesEnabled;
  // Anyone but the owner can walk out. The owner hands the workspace to
  // another member first (OwnershipCard), then leaves as an admin. The server
  // enforces the same rule (POST /api/workspaces/[id]/leave).
  const canLeave = Boolean(onLeave) && userRole !== 'owner';
  const canTransfer = Boolean(onTransferOwnership) && userRole === 'owner' && members.length > 1;

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim() || inviting) return;
    setInviting(true);
    setInviteError(null);
    try {
      const invitedEmail = inviteEmail.trim().toLowerCase();
      justInvitedRef.current = invitedEmail;
      await onInvite(invitedEmail, inviteRole);
      setInviteEmail('');
    } catch (err) {
      justInvitedRef.current = null;
      setInviteError(err.message ?? t('members.errInviteFailed'));
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveConfirm = async () => {
    if (!confirmRemove || removing) return;
    setRemoving(true);
    try {
      await onRemove(confirmRemove.userId);
      setConfirmRemove(null);
    } catch (err) {
      toast({ message: err.message ?? t('members.errRemoveFailed'), variant: 'error' });
    } finally {
      setRemoving(false);
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    setChangingRole(userId);
    try {
      await onChangeRole(userId, newRole);
    } catch (err) {
      toast({ message: err.message ?? t('members.errRoleFailed'), variant: 'error' });
    } finally {
      setChangingRole(null);
    }
  };

  const handleCancelInvite = async (inviteId) => {
    try {
      await onCancelInvite(inviteId);
    } catch (err) {
      toast({ message: err.message ?? t('members.errCancelFailed'), variant: 'error' });
    }
  };

  const handleResendInvite = async (inviteId) => {
    if (resending) return;
    setResending(inviteId);
    try {
      await onResendInvite(inviteId);
    } catch (err) {
      toast({ message: err.message ?? t('members.errResendFailed'), variant: 'error' });
    } finally {
      setResending(null);
    }
  };

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  };

  // The link is known on rows created or resent in this session; after a
  // reload only its hash exists, so a fresh one is minted (no email).
  const handleCopyInviteLink = async (inv) => {
    if (copyingLink) return;
    setShownLinks(prev => new Set(prev).add(inv.id));
    if (inv.inviteUrl) {
      const ok = await copyText(inv.inviteUrl);
      toast({ message: ok ? t('members.inviteLinkCopied') : t('members.inviteLinkShown'), variant: ok ? 'success' : 'info' });
      return;
    }
    setCopyingLink(inv.id);
    try {
      const url = await onCopyInviteLink(inv.id);
      const ok = await copyText(url);
      toast({ message: ok ? t('members.inviteNewLinkCopied') : t('members.inviteLinkShown'), variant: ok ? 'success' : 'info' });
    } catch (err) {
      toast({ message: err.message ?? t('members.inviteLinkFailed'), variant: 'error' });
    } finally {
      setCopyingLink(null);
    }
  };

  const handleLeaveConfirm = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await onLeave();
      setConfirmLeave(false);
    } catch (err) {
      toast({ message: err.message ?? t('members.errLeaveFailed'), variant: 'error' });
    } finally {
      setLeaving(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        title={t('members.title')}
        sub={`${members.length === 1 ? t('members.subOne') : t('members.subMany', { count: members.length })}${planLimits?.maxMembers ? t('members.seatLimit', { max: planLimits.maxMembers }) : ''}`}
      />

      {taskView && <p className="member-privacy">{t('members.roles.sub')}</p>}

      {/* ── What I can reach (members) ─────────────────────────────────────── */}
      {!canManage && <MyAccessCard currentUserId={currentUserId} inboxes={inboxes} myInboxAccess={myInboxAccess} />}

      {/* ── Invite form (owner/admin only) ─────────────────────────────────── */}
      {canManage && (!taskView || canInvite) && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-h">
            <div>
              <div className="title">{t('members.inviteTitle')}</div>
              <div className="sub">{t('members.inviteSub')}</div>
            </div>
          </div>
          <div className="card-body">
            {!canInvite && (
              <div style={{ fontSize: 13.5, color: 'var(--fg-3)' }}>
                {t('members.inviteUpgradeHint')}
              </div>
            )}
            {canInvite && (
              <form onSubmit={handleInviteSubmit} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <input
                  type="email"
                  placeholder={t('members.invitePlaceholder')}
                  value={inviteEmail}
                  onChange={e => setInviteEmail(e.target.value)}
                  required
                  disabled={inviting}
                  style={{
                    flex: '1 1 220px',
                    padding: '8px 12px',
                    border: '1px solid var(--border-1)',
                    borderRadius: 8,
                    fontSize: 13.5,
                    fontFamily: 'var(--font-sans)',
                    background: 'var(--bg-input, var(--bg-card))',
                    color: 'var(--fg-1)',
                    outline: 'none',
                  }}
                />
                {teamRolesEnabled && (
                  <select
                    className="input"
                    value={inviteRole}
                    onChange={e => setInviteRole(e.target.value)}
                    disabled={inviting}
                    style={{
                      width: 'auto',
                      height: 'auto',
                      padding: '8px 32px 8px 12px',
                      border: '1px solid var(--border-1)',
                      borderRadius: 8,
                      fontSize: 13.5,
                      fontFamily: 'var(--font-sans)',
                      backgroundColor: 'var(--bg-input, var(--bg-card))',
                      color: 'var(--fg-1)',
                      cursor: 'pointer',
                    }}
                  >
                    {canChangeRoles && <option value="admin">{t('members.roleAdmin')}</option>}
                    <option value="member">{t('members.roleMember')}</option>
                  </select>
                )}
                <Btn variant="primary" type="submit" disabled={inviting || !inviteEmail.trim()}>
                  {inviting ? t('members.sending') : t('members.sendInvite')}
                </Btn>
              </form>
            )}
            {canInvite && teamRolesEnabled && (
              <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--fg-3)' }} data-testid="invite-role-hint">
                {t(`members.roles.${inviteRole}`)}
              </div>
            )}
            {canInvite && !teamRolesEnabled && (
              <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--fg-3)' }}>
                {t('members.rolesLockedHint')}
              </div>
            )}
            {inviteError && (
              <div style={{ marginTop: 10, fontSize: 13, color: 'var(--red-600, #dc2626)' }}>
                {inviteError}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Member list ─────────────────────────────────────────────────────── */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('members.colMember')}</th>
                <th>{t('members.colRole')}</th>
                {canManage && <th>{t('members.access.colReach')}</th>}
                <th>{t('members.colJoined')}</th>
                {canManage && <th className="right">{''}</th>}
              </tr>
            </thead>
            <tbody>
              {members.map(m => {
                const isCurrentUser = m.userId === currentUserId;
                const isOwner = m.role === 'owner';
                const showActions = canManage && !isOwner && !isCurrentUser;
                return (
                  <tr key={m.userId}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <MemberInitials displayName={m.displayName} email={m.email} />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--fg-1)' }}>
                            {m.displayName || m.email}
                            {isCurrentUser && (
                              <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--fg-3)', fontWeight: 400 }}>
                                {t('members.you')}
                              </span>
                            )}
                          </div>
                          {m.displayName && (
                            <div style={{ fontSize: 12, color: 'var(--fg-3)' }}>{m.email}</div>
                          )}
                          {billingWorkspaceId && userRole === 'owner' && showActions && m.role !== 'viewer' && (
                            <MemberMailboxApproval workspaceId={billingWorkspaceId} member={m} />
                          )}
                        </div>
                      </div>
                    </td>
                    <td>
                      {canChangeRoles && showActions ? (
                        <select
                          value={m.role}
                          onChange={e => handleRoleChange(m.userId, e.target.value)}
                          disabled={changingRole === m.userId}
                          style={{
                            padding: '4px 8px',
                            border: '1px solid var(--border-1)',
                            borderRadius: 6,
                            fontSize: 12.5,
                            fontFamily: 'var(--font-sans)',
                            background: 'var(--bg-input, var(--bg-card))',
                            color: 'var(--fg-1)',
                            cursor: changingRole === m.userId ? 'wait' : 'pointer',
                          }}
                        >
                          <option value="admin">{t('members.roleAdmin')}</option>
                          <option value="member">{t('members.roleMember')}</option>
                        </select>
                      ) : (
                        <RoleBadge role={m.role} />
                      )}
                    </td>
                    {canManage && (
                      <td>
                        <ReachCell member={m} mailboxAccess={companyAccess} personalCounts={personalCounts} onOpen={setReachMember} />
                      </td>
                    )}
                    <td style={{ color: 'var(--fg-3)', fontSize: 13 }}>
                      {new Date(m.joinedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </td>
                    {canManage && (
                      <td className="right">
                        {showActions && (
                          <Btn
                            variant="ghost"
                            size="sm"
                            icon="trash"
                            onClick={() => setConfirmRemove(m)}
                            aria-label={t('members.removeMember', { name: m.displayName || m.email })}
                            title={t('members.removeMember', { name: m.displayName || m.email })}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Company mailboxes and who can use them (owner/admin) ───────────── */}
      {canManage && (
        <CompanyMailboxesCard mailboxAccess={companyAccess} personalCounts={personalCounts} members={members} onOpenMailbox={setReachMailbox} />
      )}

      {/* ── Pending invites ──────────────────────────────────────────────────── */}
      {canManage && pendingInvites.length > 0 && (
        <div className="card">
          <div className="card-h">
            <div>
              <div className="title">{t('members.pendingTitle')}</div>
              <div className="sub">{pendingInvites.length === 1 ? t('members.pendingSubOne') : t('members.pendingSubMany', { count: pendingInvites.length })}</div>
            </div>
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('members.colEmail')}</th>
                  <th>{t('members.colRole')}</th>
                  <th>{t('members.colSent')}</th>
                  <th>{t('members.colExpires')}</th>
                  <th className="right">{''}</th>
                </tr>
              </thead>
              <tbody>
                {pendingInvites.map(inv => (
                  <tr key={inv.id} data-invite-row={inv.id} className="invite-row">
                    <td style={{ color: 'var(--fg-1)', fontWeight: 500 }}>
                      {inv.email}
                      {/* What happened to the invite email (MCPE-8), stored on
                          the row so it survives a reload. A row whose email
                          did not go out shows its link to copy and send by
                          hand; so does any row whose link the admin asked for. */}
                      {inviteEmailNote(inv) && (
                        <div style={{ marginTop: 4, fontSize: 12, fontWeight: 400, lineHeight: 1.5, maxWidth: 520, color: inviteEmailNote(inv).warn ? 'var(--amber-800)' : 'var(--fg-3)' }}>
                          {t(inviteEmailNote(inv).key)}
                        </div>
                      )}
                      {inv.inviteUrl && (!emailReachedInvitee(inv.emailStatus) || shownLinks.has(inv.id)) && (
                        <div className="invite-link-box" data-invite-link={inv.id}>
                          {/* The whole link, wrapped, never cut off: it is what
                              the admin sends by hand. One click selects it. */}
                          <span
                            className="invite-link-url"
                            role="textbox"
                            aria-readonly="true"
                            aria-label={t('members.inviteLinkLabel', { email: inv.email })}
                            tabIndex={0}
                          >
                            {inv.inviteUrl}
                          </span>
                          <Btn
                            variant="secondary"
                            size="sm"
                            icon="copy"
                            onClick={() => handleCopyInviteLink(inv)}
                            aria-label={t('members.copyInviteLinkAria', { email: inv.email })}
                          >
                            {t('members.copyInviteLink')}
                          </Btn>
                        </div>
                      )}
                    </td>
                    <td><RoleBadge role={inv.role} /></td>
                    <td style={{ color: 'var(--fg-3)', fontSize: 13 }}>
                      {new Date(inv.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </td>
                    <td style={{ color: 'var(--fg-3)', fontSize: 13 }}>
                      {new Date(inv.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </td>
                    <td className="right" style={{ whiteSpace: 'nowrap' }}>
                      {onCopyInviteLink && (
                        <Btn
                          variant="ghost"
                          size="sm"
                          onClick={() => handleCopyInviteLink(inv)}
                          disabled={copyingLink === inv.id}
                          aria-label={t('members.copyInviteLinkAria', { email: inv.email })}
                          title={t('members.copyInviteLinkTitle')}
                        >
                          {t('members.copyInviteLink')}
                        </Btn>
                      )}
                      <Btn
                        variant="ghost"
                        size="sm"
                        onClick={() => handleResendInvite(inv.id)}
                        disabled={resending === inv.id}
                        aria-label={t('members.resendInviteAria', { email: inv.email })}
                        title={t('members.resendInvite')}
                      >
                        {resending === inv.id ? t('members.resending') : t('members.resendInvite')}
                      </Btn>
                      <Btn
                        variant="ghost"
                        size="sm"
                        icon="x"
                        onClick={() => handleCancelInvite(inv.id)}
                        aria-label={t('members.cancelInviteAria', { email: inv.email })}
                        title={t('members.cancelInvite')}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div style={{ marginTop: 16 }}><RolesGuide /></div>

      {/* ── Hand over ownership (owner only) ─────────────────────────────────── */}
      {canTransfer && (
        <OwnershipCard members={members} currentUserId={currentUserId} onTransfer={onTransferOwnership} />
      )}

      {/* ── Leave workspace (everyone except the owner) ──────────────────────── */}
      {canLeave && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-h">
            <div>
              <div className="title">{t('members.leaveTitle')}</div>
              <div className="sub">{t('members.leaveSub')}</div>
            </div>
            <Btn variant="secondary" onClick={() => setConfirmLeave(true)}>
              {t('members.leaveWorkspace')}
            </Btn>
          </div>
        </div>
      )}

      {/* ── Confirm-leave dialog ─────────────────────────────────────────────── */}
      {confirmLeave && (
        <div className="scrim" onClick={() => { if (!leaving) setConfirmLeave(false); }}>
          <div
            className="modal"
            onClick={e => e.stopPropagation()}
            style={{ width: 420 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-workspace-dialog-title"
          >
            <div className="modal-h">
              <h2 id="leave-workspace-dialog-title">{t('members.leaveDialogTitle')}</h2>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-2)', lineHeight: 1.6 }}>
                {t.rich('members.leaveDialogBody', { ...RICH, workspace: workspaceName || '' })}
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
                <Btn variant="secondary" onClick={() => { if (!leaving) setConfirmLeave(false); }} disabled={leaving}>
                  {t('members.cancel')}
                </Btn>
                <Btn variant="destructive" onClick={handleLeaveConfirm} disabled={leaving}>
                  {leaving ? t('members.leaving') : t('members.leaveWorkspace')}
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}

      {reachMember && (
        <MemberReachDialog member={reachMember} mailboxAccess={companyAccess} personalCounts={personalCounts} currentUserId={currentUserId} onClose={() => setReachMember(null)} />
      )}
      {reachMailbox && onSaveMailboxAccess && (
        <MailboxAccessDialog
          key={reachMailbox.id}
          mailbox={reachMailbox}
          members={members}
          currentUserId={currentUserId}
          onSave={onSaveMailboxAccess}
          onMakePersonal={onMakeMailboxPersonal}
          onClose={() => setReachMailbox(null)}
        />
      )}

      {/* ── Confirm-remove dialog ────────────────────────────────────────────── */}
      {confirmRemove && (
        <div className="scrim" onClick={() => { if (!removing) setConfirmRemove(null); }}>
          <div
            className="modal"
            onClick={e => e.stopPropagation()}
            style={{ width: 420 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-member-dialog-title"
          >
            <div className="modal-h">
              <h2 id="remove-member-dialog-title">{t('members.removeDialogTitle')}</h2>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-2)', lineHeight: 1.6 }}>
                {t.rich('members.removeDialogBody', { ...RICH, name: confirmRemove.displayName || confirmRemove.email })}
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
                <Btn variant="secondary" onClick={() => { if (!removing) setConfirmRemove(null); }} disabled={removing}>
                  {t('members.cancel')}
                </Btn>
                <Btn variant="destructive" icon="trash" onClick={handleRemoveConfirm} disabled={removing}>
                  {removing ? t('members.removing') : t('members.removeMemberBtn')}
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
