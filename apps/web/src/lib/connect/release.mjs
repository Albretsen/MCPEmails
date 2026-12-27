import { PROVIDERS, getProvider } from './providers.mjs';
import { leadSiblings } from './locale-leads.mjs';

/**
 * Staged release of the provider landing pages.
 *
 * The original schedule put these 106 pages out in ten weekly waves, from
 * 2026-08-31 to 2026-11-02, for three stated reasons. Eight days of production
 * data settled all three, so the schedule is now collapsed into three dates.
 *
 *  1. Crawl budget. Wrong at this size. Crawl budget binds on sites in the tens
 *     of thousands of URLs; this domain went from ~42 to ~150. Unpublished
 *     pages were not saving a budget that was ever under pressure.
 *  2. A learning loop, to see whether the format ranks before committing the
 *     other 90 pages to it. This one worked, and it answered fast. Wave 1
 *     carried five genuinely new pages (imap, gmx, ionos, aol, migadu). Within
 *     eight days gmx, ionos and imap had produced 9 attributed signups, 6 of
 *     them organic Google, which is 19% of every signup ever attributed to a
 *     /connect page. The format ranks in days, not months. There is nothing
 *     further to learn by waiting, and each week of waiting costs the tail of
 *     the set its own indexing lead time on top.
 *  3. Blast radius, so a systematic error surfaces on ten pages rather than
 *     all of them. Still valid, but it attaches to specific pages rather than
 *     to a calendar. The pages with weak sourcing are held below by name.
 *
 * Wave numbers are kept as cohort identifiers even where several now share a
 * date: they record which batch a page was researched and generated in, which
 * is what a blast-radius diagnosis needs. They are no longer a queue.
 *
 * A wave is released when its date has passed. `null` is a deliberate hold: the
 * pages stay private until a human changes this file, because what gates them
 * is a review that has not happened, not a date that has not arrived.
 *
 * Every route on this site renders per request (Set-Cookie from the experiment
 * assignment forces it), so a wave goes live on its date with no deploy. If
 * these pages are ever made statically generated, this gate freezes at build
 * time and will need a revalidate window to match.
 */
export const RELEASE_WAVES = {
  1: '2026-08-31',
  2: '2026-09-07',
  // Everything the product can actually connect: hosting, cPanel, privacy,
  // regional and ISP mailboxes.
  3: '2026-09-08',
  4: '2026-09-08',
  5: '2026-09-08',
  6: '2026-09-08',
  7: '2026-09-08',
  // Self-hosted stacks, then the wave-9 set researched as `blocked` (Outlook,
  // Office365, Proton, Tutanota, Hey), whose honest answer was "no". A week
  // behind the rest so the supported pages are the ones indexed first. Outlook
  // and Office365 have since gone live on the Microsoft Graph connector and
  // moved to the consumer and business categories; the wave is unchanged.
  8: '2026-09-15',
  9: '2026-09-15',
  // Brazilian, Japanese and DACH hosts researched and probed on 2026-11-04:
  // Yahoo! JAPAN, OCN, BIGLOBE, @nifty, Locaweb, KingHost, Vodafone and A1.
  // Numbered below the held cohort because a dated wave may not follow a held
  // one; the held set was wave 10 until this cohort was added.
  10: '2026-11-04',
  // Italian, Czech and Polish hosts researched on official help pages and
  // probed on 2026-11-10: Aruba, Libero and Virgilio, TIM, Tiscali, PEC
  // (Aruba PEC, Legalmail, Poste), Centrum/Atlas/Volný and Gazeta.pl, plus
  // WP.pl, checked against pomoc.wp.pl and moved out of the held cohort.
  11: '2026-11-10',
  // The review cohort, read against current vendor pages and re-probed on
  // 2026-11-11: Optimum (username rule and SMTP corrected from faq.optimum.net),
  // Rogers (both vendor pages still contradict each other on app passwords and
  // the page says so), SFR (rewritten from assistance.sfr.fr: one SFR password,
  // not two), StartMail (sourced from support.startmail.com) and Spark Xtra
  // (server capabilities changed since August). Frontier stays held, below.
  12: '2026-11-11',
  // Hosting platforms our users connect that had no page: cyber_Folks,
  // TransIP, Combell, Hostpoint, Websupport, REG.RU, 20i StackMail and Arsys,
  // researched on the vendors' own help pages and probed on 2026-11-11.
  13: '2026-11-11',
  // Japanese carriers, ISPs and web hosts, researched on the vendors' own help
  // pages and probed on 2026-11-30: docomo, au, SoftBank, So-net, plala, eo,
  // J:COM, Xserver, Sakura Internet and Lolipop.
  14: '2026-11-30',
  // UK and US internet providers and hosts, plus XS4ALL and Bouygues Telecom,
  // researched on the vendors' own help pages and probed on 2026-12-02: BT Mail,
  // Virgin Media Mail, Sky Yahoo Mail, TalkTalk Mail, 123 Reg, Fasthosts,
  // Spectrum, XS4ALL and Bouygues Telecom.
  15: '2026-12-02',
  // Hosts and mailboxes our users already connect by hand, same method, same
  // day: ALL-INKL.COM, home.pl, nazwa.pl, Movistar, Fastweb, UKR.NET, Tencent
  // Exmail and Kakao Mail. Bell (no TLS probe possible, and Bell limits mail
  // apps to a list of countries), Nate (its SMTP server refused the prober) and
  // Walla (its help documents no IMAP) were researched and left out.
  16: '2026-12-02',
  // HELD, not scheduled. Frontier: frontier.com answers our network with a
  // 403 "Verizon Information Security Policy" page, so the two vendor sources
  // the page rests on could not be re-read, and smtp.frontier.com completes a
  // TLS handshake on 465 but never sends a greeting. Set a date once someone
  // has read the Frontier pages from a network they admit. (This was wave 12
  // until the two 2026-11-11 cohorts were added, wave 14 until the Japanese
  // cohort was, and wave 15 until the two 2026-12-02 cohorts were: a dated
  // wave may not follow a held one.)
  17: null,
};

/**
 * Escape hatch for previewing the whole set: unreleased pages render, and are
 * still kept out of the sitemap and the hub. Set CONNECT_RELEASE_ALL=1 in a
 * preview environment. It must never be set in production, or the schedule is
 * decorative.
 */
function releaseAll() {
  return process.env.CONNECT_RELEASE_ALL === '1';
}

export function waveReleaseDate(wave) {
  return RELEASE_WAVES[wave] ?? null;
}

export function isReleased(provider, now = new Date()) {
  if (!provider) return false;
  const date = RELEASE_WAVES[provider.wave];
  // No date means either a deliberate hold (the wave is present and null) or a
  // data error (the wave is unknown). Both stay private, so the failure mode is
  // a missing page rather than a surprise one.
  if (!date) return false;
  return now >= new Date(`${date}T00:00:00.000Z`);
}

/** Released providers. This is the list every public surface must be built from. */
export function releasedProviders(now = new Date()) {
  return PROVIDERS.filter((p) => isReleased(p, now));
}

/** True when the page may render at all, honouring the preview override. */
export function isViewable(provider, now = new Date()) {
  return isReleased(provider, now) || releaseAll();
}

/** Locale/provider pairs for released providers only. */
export function releasedProviderParams(now = new Date()) {
  const out = [];
  for (const p of PROVIDERS) {
    if (!isReleased(p, now) && !releaseAll()) continue;
    for (const locale of p.locales) out.push({ locale, provider: p.slug });
  }
  return out;
}

/**
 * Siblings pinned to the front of a page's related list, ahead of the rotation.
 *
 * The rotation is fair to every page in a silo, which is right for the long
 * tail and wrong for the two providers most readers actually arrive with.
 * Outlook launched in the last research wave, so by rotation alone it and
 * Microsoft 365 drew fewer inbound links than Gmail. The consumer pages pin
 * the other big consumer mailboxes, and the web hosts that resell Microsoft 365
 * pin the page that explains how that mailbox connects, since "my GoDaddy mail
 * is really Microsoft 365" is the likeliest next question on those pages.
 * Pinned entries still pass the release gate and never include the page itself.
 */
export const PINNED_RELATED = {
  gmail: ['google-workspace', 'outlook', 'office365'],
  outlook: ['office365', 'gmail'],
  office365: ['outlook', 'gmail'],
  'google-workspace': ['gmail', 'office365'],
  icloud: ['gmail', 'outlook'],
  yahoo: ['gmail', 'outlook'],
  imap: ['gmail', 'outlook'],
  godaddy: ['office365'],
  ionos: ['office365'],
  ovh: ['office365'],
  'one-com': ['office365'],
  rackspace: ['office365'],
};

/**
 * Siblings to link from a provider page, restricted to what is already public.
 *
 * Linking an unreleased page would put a 404 in front of both readers and
 * crawlers, and a page that links into a wave that does not exist yet is worse
 * than a page with fewer links. Pinned siblings (above) first, then the same
 * category, rotating so that a large silo does not point every page at the
 * same six.
 *
 * The list is then topped up from every other released provider, because a
 * silo can be smaller than `limit` and briefly is for most of the rollout:
 * `generic` has exactly one member, so /connect/imap would otherwise carry no
 * outbound links at all, and it is the highest-priority page here. Internal
 * links are the whole reason this set is crawlable, so running out of siblings
 * has to degrade into a wider net rather than into nothing.
 *
 * With `locale`, only providers whose page exists in that locale are linked.
 * A scoped locale (src/i18n/locale-policy.mjs) may lack some providers, and the
 * page links its siblings with the locale prefix, so an unfiltered list would
 * put a 404 on a localized page. Without `locale` the list is not filtered.
 * A language with lead mailboxes of its own pins those (locale-leads.mjs).
 */
export function relatedProviders(slug, limit = 6, now = new Date(), locale = null) {
  const self = getProvider(slug);
  if (!self) return [];
  const pool = releasedProviders(now).filter(
    (p) => p.slug !== slug && (!locale || p.locales.includes(locale)),
  );

  // Rotate by slug so each page in a category seeds a different slice.
  const rotate = (list) => {
    const start = Math.max(0, list.findIndex((p) => p.slug > slug));
    return [...list.slice(start), ...list.slice(0, start)];
  };

  const out = [];
  const taken = new Set();
  const add = (p) => {
    if (!p || out.length >= limit || taken.has(p.slug)) return;
    out.push(p);
    taken.add(p.slug);
  };

  for (const pinned of leadSiblings(slug, locale) ?? PINNED_RELATED[slug] ?? []) add(pool.find((p) => p.slug === pinned));
  for (const p of rotate(pool.filter((x) => x.category === self.category))) add(p);
  if (out.length < limit) {
    // Generic IMAP first when it is not already in: it is the page that answers
    // "my provider is not listed", which is the likeliest next question.
    add(pool.find((p) => p.slug === 'imap'));
    for (const p of rotate(pool.filter((x) => x.category !== self.category))) add(p);
  }
  return out;
}

/** True when a wave is deliberately parked with no date, rather than queued. */
export function isHeld(wave) {
  return Object.hasOwn(RELEASE_WAVES, wave) && RELEASE_WAVES[wave] === null;
}

/** Rollout progress, for the release-status script and for sanity checks. */
export function releaseStatus(now = new Date()) {
  const byWave = {};
  for (const p of PROVIDERS) {
    (byWave[p.wave] ??= []).push(p.slug);
  }
  return Object.entries(byWave)
    .map(([wave, slugs]) => ({
      wave: Number(wave),
      date: RELEASE_WAVES[wave] ?? null,
      held: isHeld(wave),
      // Asked through isReleased so a held wave and a released one can never
      // disagree between this report and what the routes actually serve.
      released: isReleased({ wave: Number(wave) }, now),
      count: slugs.length,
      slugs: slugs.sort(),
    }))
    .sort((a, b) => a.wave - b.wave);
}
