import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const postsDir = join(here, 'posts');
const translationsDir = join(here, 'translations');

const read = (path) => readFileSync(path, 'utf8');

/**
 * Pull the `content:` template literal out of a post or translation module.
 * Every one of these files is a single object literal whose `content` is the
 * last field, so the body runs from the backtick after `content:` to the final
 * backtick in the file.
 */
const contentOf = (source) => {
  const field = source.indexOf('content:');
  assert.notEqual(field, -1, 'file has no content field');
  const open = source.indexOf('`', field);
  const close = source.lastIndexOf('`');
  assert.ok(close > open, 'file has no content template literal');
  return source.slice(open + 1, close);
};

const translatedSlugs = readdirSync(translationsDir)
  .filter((entry) => entry !== 'index.js')
  .filter((slug) => existsSync(join(postsDir, `${slug}.js`)))
  .sort();

// ---------------------------------------------------------------------------
// Outlook / Microsoft 365 is live
// ---------------------------------------------------------------------------

/**
 * The Outlook / Microsoft 365 connector launched on 2026-09-25. Before that,
 * every post carried an "in progress, cannot be connected" note, and this file
 * checked that each translation carried it as often as English. Those notes are
 * now false, so the check is inverted: no post or translation may still say
 * Outlook is unavailable.
 *
 * These match the in-progress and coming-soon wording each locale actually
 * used, and there is more than one phrasing per locale: nb wrote both "under
 * utvikling" and "under arbeid", zh both "正在开发中" and "仍在开发中". They are
 * only ever applied to lines that also mention Outlook or Microsoft 365, so a
 * loose phrase like "en cours" cannot match unrelated prose.
 */
const IN_PROGRESS = {
  en: /in progress|not yet generally available|coming soon|can't connect|cannot be connected|not connectable yet/i,
  es: /en desarrollo|pr[oó]ximamente|a[uú]n no disponible|no puedes conectar|no se pueden conectar|todav[ií]a no (?:es )?conectable/i,
  fr: /en cours|bient[oô]t disponible|pas encore disponible|ne pouvez pas connecter|peuvent pas encore|pas encore connectable/i,
  nb: /under utvikling|under arbeid|kommer snart|enn[aå] ikke allment tilgjengelig|kan (?:enn[aå] )?ikke kobles?|ikke mulig [aå] koble til enn[aå]/i,
  zh: /(?:正|仍)在开发中|即将推出|尚未全面开放|尚未在生产环境中提供|无法在生产环境中连接|目前还不能连接/,
  de: /in Entwicklung|in Arbeit|demn[aä]chst verf[uü]gbar|kommt bald|noch nicht allgemein verf[uü]gbar|(?:k[oö]nnen|l[aä]sst sich) (?:noch )?nicht verbunden|noch nicht verbindbar/i,
  pt: /em desenvolvimento|em breve|ainda n[aã]o (?:est[aá] )?dispon[ií]vel para todos|ainda n[aã]o (?:[eé] poss[ií]vel|pode) conectar|ainda n[aã]o conect[aá]vel/i,
  ja: /開発中|近日(?:公開|提供)|まだ一般提供されていません|まだ接続できません|まだ接続できない/,
  it: /in (?:fase di )?sviluppo|prossimamente|(?<!posta )in arrivo|non (?:[eè] )?ancora disponibile|non (?:si pu[oò]|puoi) ancora collegare|non ancora collegabile/i,
  ko: /개발 중|준비 중|출시 예정|곧 (?:출시|제공|지원)|아직 정식(?:으로)? (?:제공|출시)되지 않|아직 연결할 수 없|아직 연결이 불가능/,
};

/**
 * The work/school caveat. Microsoft's default consent policy keeps many
 * employees from approving mailbox access themselves, so an IT admin has to
 * approve the app once for the organisation. Wherever English tells a reader
 * about Microsoft 365 and that admin step on the same line, each translation has
 * to do so just as often, or a locale ends up promising a one-click connect
 * that business readers cannot complete.
 */
const ADMIN_CAVEAT = {
  en: /\bIT admin\b|admin approval/i,
  es: /administrador de TI|aprobaci[oó]n de un administrador/i,
  fr: /administrateur informatique|approbation de l.administrateur/i,
  nb: /IT-ansvarlig|administratorgodkjenning/i,
  zh: /IT 管理员|管理员批准/,
  de: /IT-Administrator|IT-Admin|Administrator-?(?:genehmigung|freigabe)|Freigabe durch (?:einen|Ihren|die) (?:IT-)?Admin/i,
  pt: /administrador de TI/i,
  ja: /IT管理者/,
  it: /amministratore IT|approvazione dell.amministratore/i,
  ko: /IT 관리자|관리자 승인/,
};

const localeFiles = (slug) =>
  readdirSync(join(translationsDir, slug))
    .sort()
    .map((file) => ({ locale: file.replace(/\.js$/, ''), path: join(translationsDir, slug, file) }));

const outlookLines = (source) =>
  contentOf(source)
    .split('\n')
    .filter((line) => line.includes('Outlook') || line.includes('Microsoft 365'));

const inProgressNotes = (source, locale) => {
  const pattern = IN_PROGRESS[locale];
  assert.ok(pattern, `no in-progress pattern for locale ${locale}`);
  return outlookLines(source).filter((line) => pattern.test(line));
};

const adminCaveats = (source, locale) => {
  const pattern = ADMIN_CAVEAT[locale];
  assert.ok(pattern, `no admin-caveat pattern for locale ${locale}`);
  return contentOf(source)
    .split('\n')
    .filter((line) => line.includes('Microsoft 365') && pattern.test(line));
};

const allPostSlugs = readdirSync(postsDir)
  .filter((file) => file.endsWith('.js'))
  .map((file) => file.replace(/\.js$/, ''))
  .sort();

for (const slug of allPostSlugs) {
  test(`${slug}: no locale still says Outlook cannot be connected`, () => {
    const files = [
      { locale: 'en', path: join(postsDir, `${slug}.js`) },
      ...(existsSync(join(translationsDir, slug)) ? localeFiles(slug) : []),
    ];

    for (const { locale, path } of files) {
      const stale = inProgressNotes(read(path), locale);
      assert.deepEqual(
        stale,
        [],
        `${path.slice(here.length + 1)} still says Outlook / Microsoft 365 is unavailable, but it launched: ${stale[0]?.slice(0, 160)}`,
      );
    }
  });
}

for (const slug of translatedSlugs) {
  test(`${slug}: every translation carries the Microsoft 365 admin-approval caveat as often as English`, () => {
    const english = adminCaveats(read(join(postsDir, `${slug}.js`)), 'en');

    for (const { locale, path } of localeFiles(slug)) {
      const translated = adminCaveats(read(path), locale);
      assert.equal(
        translated.length,
        english.length,
        `${slug}/${locale}.js carries ${translated.length} Microsoft 365 admin-approval caveat(s), English carries ${english.length}. ` +
          'A translation must not drop the work/school caveat or add one English does not make.',
      );
    }
  });
}

/**
 * Gmail's default connect path is a Google app password over IMAP, with Sign in
 * with Google as the alternative. "One-click OAuth", "Gmail uses OAuth" and a
 * "Gmail (OAuth)" heading all describe the old default and read as the only way
 * in, so no post or translation may say them again.
 */
const GMAIL_ONE_CLICK = {
  en: /one-click OAuth|Gmail uses OAuth|Gmail \(OAuth\)|Gmail connection uses Google OAuth/i,
  es: /OAuth (?:con|de) un clic|Gmail usa OAuth|Gmail \(OAuth\)|conexión con Gmail usa Google OAuth/i,
  fr: /OAuth en un clic|Gmail utilise OAuth|Gmail \(OAuth\)|connexion Gmail utilise Google OAuth/i,
  nb: /ett-klikks OAuth|Gmail bruker OAuth|Gmail \(OAuth\)|Gmail-tilkoblingen bruker Google OAuth/i,
  zh: /一键 ?OAuth|Gmail 使用 OAuth|Gmail（OAuth）|Gmail 连接使用 Google OAuth/,
  de: /OAuth mit einem Klick|Ein-Klick-OAuth|Gmail (?:nutzt|verwendet) OAuth|Gmail \(OAuth\)|Gmail-Verbindung (?:nutzt|verwendet) Google OAuth/i,
  pt: /OAuth (?:com|em) um clique|Gmail usa OAuth|Gmail \(OAuth\)|conex[aã]o (?:com o|do) Gmail usa (?:o )?Google OAuth/i,
  ja: /ワンクリック(?:で)?(?:の)? ?OAuth|GmailはOAuthを使用|Gmail ?[（(]OAuth[）)]|Gmailの接続はGoogle OAuthを使用/,
  it: /OAuth (?:con|in) un clic|Gmail usa OAuth|Gmail \(OAuth\)|collegamento (?:con|a|di) Gmail usa (?:il )?Google OAuth/i,
  ko: /원클릭 ?OAuth|클릭 한 번(?:으로|의|만으로)? ?(?:하는 )?OAuth|Gmail은 OAuth를 사용|Gmail ?[（(]OAuth[）)]|Gmail 연결은 Google OAuth를 사용/,
};

for (const slug of allPostSlugs) {
  test(`${slug}: no locale calls Gmail a one-click OAuth connect`, () => {
    const files = [
      { locale: 'en', path: join(postsDir, `${slug}.js`) },
      ...(existsSync(join(translationsDir, slug)) ? localeFiles(slug) : []),
    ];

    for (const { locale, path } of files) {
      const pattern = GMAIL_ONE_CLICK[locale];
      assert.ok(pattern, `no one-click pattern for locale ${locale}`);
      const hits = contentOf(read(path))
        .split('\n')
        .filter((line) => line.includes('Gmail') && pattern.test(line));
      assert.deepEqual(
        hits,
        [],
        `${path.slice(here.length + 1)} still sells Gmail as one-click OAuth: ${hits[0]?.slice(0, 160)}`,
      );
    }
  });
}

test('the Outlook guide is indexable now that the connector is live', () => {
  const source = read(join(postsDir, 'connect-outlook-microsoft-365-ai-agent-mcp.js'));
  assert.doesNotMatch(source, /noindex\s*:\s*true/, 'the Outlook guide is still flagged noindex');
});

// ---------------------------------------------------------------------------
// House style: no em dashes
// ---------------------------------------------------------------------------

/**
 * House rule is no em dashes, in any language. Every English post and every
 * fr, es, nb, de, pt and ja translation is clean (swept 2026-11-10); only the
 * zh translations of 16 posts still carry them, so this pins every slug whose
 * files are all clean. Add a slug here as its zh file is cleaned.
 */
const EM_DASH_CLEAN_SLUGS = [
  'ai-agent-email-workflows-and-prompts',
  'ai-email-for-agencies-and-client-work',
  'approve-ai-agent-email-sends',
  'automated-email-triage-rules',
  'claude-imap-connector',
  'connect-business-email-custom-domain-to-ai-agent',
  'extract-email-attachments-for-ai',
  'gmail-labels-vs-imap-folders-ai-agents',
  'multiple-email-accounts-in-claude-and-chatgpt',
  'prevent-duplicate-ai-agent-email-sends',
  'can-claude-read-my-email',
  'chatgpt-icloud-mail-plugin',
  'daily-email-briefing-with-claude-and-chatgpt',
  'multiple-email-accounts-in-claude-cowork',
  'claude-custom-connectors-explained',
  'connect-chatgpt-to-email',
  'connect-chatgpt-to-outlook-com-hotmail',
  'connect-claude-to-email',
  'connect-claude-to-outlook-com-hotmail',
  'connect-claude-to-apple-mail',
  'connect-gmail-to-claude',
  'connect-outlook-microsoft-365-ai-agent-mcp',
  'manage-multiple-email-accounts-with-ai',
  'schedule-email-with-claude-and-chatgpt',
  'what-is-an-app-password',
  'connect-yahoo-mail-to-chatgpt-and-claude',
  'can-chatgpt-read-my-email',
  'can-grok-read-my-email',
  'add-custom-mcp-server-to-gemini-app',
  'can-copilot-read-gmail',
  'can-gemini-read-my-email',
  'can-meta-ai-read-my-email',
  'can-perplexity-read-my-email',
  'connect-multiple-email-accounts-to-grok',
  'connect-multiple-email-accounts-to-gemini',
  'can-gemini-send-emails',
  'gemini-business-email-custom-domain',
  'gemini-custom-apps-missing',
  'gemini-email-connectors-compared',
];

for (const slug of EM_DASH_CLEAN_SLUGS) {
  const files = [
    join(postsDir, `${slug}.js`),
    // An English-only post has no translations folder yet.
    ...(existsSync(join(translationsDir, slug))
      ? readdirSync(join(translationsDir, slug)).map((file) => join(translationsDir, slug, file))
      : []),
  ];

  for (const path of files) {
    const label = path.slice(here.length + 1);
    test(`${label} uses no em dash`, () => {
      const source = read(path);
      const index = source.indexOf('—');
      assert.equal(
        index,
        -1,
        `${label} contains an em dash near: ${source.slice(Math.max(0, index - 40), index + 40)}`,
      );
    });
  }
}

test('an ordered list that resumes after a code block keeps its number', async () => {
  const { renderMarkdown } = await import('./markdown.js');
  const { html } = renderMarkdown('1. One\n2. Two\n\n```\nhttps://example.com\n```\n\n4. Four\n5. Five\n');
  assert.match(html, /<ol>\s*<li>One<\/li>/);
  assert.match(html, /<ol start="4"><li>Four<\/li><li>Five<\/li><\/ol>/);
});
