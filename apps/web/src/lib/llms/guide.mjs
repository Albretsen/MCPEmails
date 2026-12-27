import { MCP_URL, localizedClient, seeAlsoClients } from '../clients/clients.mjs';
import { clientUi, fill } from '../clients/ui.mjs';
import { localizeHref, mailboxHref } from '../blog/links.mjs';

export function guidePath(locale, slug) {
  return `/data/guides/${locale}/${slug}.md`;
}

// Mirror the two inline tags supported by RichText. Config snippets are
// already plain text and must survive byte for byte.
function inline(text) {
  return text.replace(/<\/?b>/g, '**').replace(/<\/?code>/g, '`');
}

function steps(items) {
  return items.map(({ h, p }, i) => `${i + 1}. **${inline(h)}** ${inline(p)}`).join('\n');
}

function table({ colLabel, colA, colB, rows }) {
  const row = (cells) => `| ${cells.map((cell) => inline(cell).replaceAll('|', '\\|')).join(' | ')} |`;
  return [row([colLabel, colA, colB]), '| --- | --- | --- |', ...rows.map(({ label, a, b }) => row([label, a, b]))].join('\n');
}

/**
 * One setup guide (ClientSetupView.jsx) as Markdown. `postLocales(slug)` gives
 * the languages a blog post exists in; posts.js owns the answer, and the
 * caller passes it in because bare node cannot load that file.
 */
export function guideMarkdown(locale, entry, content, canonical, { postLocales = () => ['en'] } = {}) {
  const client = localizedClient(entry, locale);
  const ui = clientUi(locale).page;
  const title = (section) => `## ${fill(section.title, { client: client.name })}`;
  const absolute = (href) => new URL(href, canonical).href;
  const parts = [
    `# [${content.meta.title}](${canonical})`,
    inline(content.hero.answer),
    `## ${content.method.title}`,
    inline(content.method.body),
  ];
  if (content.answerSection?.title) {
    parts.push(`## ${content.answerSection.title}`, inline(content.answerSection.body));
  }
  const comparison = content.comparison;
  if (comparison?.rows?.length) {
    parts.push(`## ${comparison.title}`, inline(comparison.sub), table(comparison));
    if (comparison.note) parts.push(inline(comparison.note));
  }
  parts.push(title(ui.how), steps(content.setup));
  if (content.prompt) {
    parts.push(content.prompt.label, ['```', fill(content.prompt.text, { url: MCP_URL }), '```'].join('\n'));
  }
  if (client.listingUrl && content.listingLink) {
    parts.push(`[${content.listingLink}](${client.listingUrl})`);
  }
  if (client.config) {
    const label = client.configFile === 'terminal' ? ui.config.terminal : client.configFile ?? ui.config.json;
    parts.push(label, ['```', client.config(MCP_URL), '```'].join('\n'));
  }
  const mailboxes = content.mailboxes;
  if (mailboxes?.items?.length) {
    parts.push(`## ${mailboxes.title}`, inline(mailboxes.sub), mailboxes.items.map(({ name, p, href, link }) =>
      `- **${name}**: ${inline(p)} [${link}](${absolute(mailboxHref(href, locale, { postLocales }))})`).join('\n'));
  }
  const fallback = content.fallback;
  if (fallback?.steps?.length) {
    parts.push(`## ${fallback.title}`, inline(fallback.sub), steps(fallback.steps));
    if (client.fallbackCommand) {
      parts.push(ui.config.terminal, ['```', client.fallbackCommand(MCP_URL), '```'].join('\n'));
    }
  }
  if (content.gotchas?.length) {
    parts.push(title(ui.gotchas), ...content.gotchas.map(({ h, p }) => `### ${h}\n\n${inline(p)}`));
  }
  if (content.limits?.length) {
    parts.push(title(ui.limits), content.limits.map((line) => `- ${inline(line)}`).join('\n'));
  }
  if (content.faq?.length) {
    parts.push(title(ui.faq), ...content.faq.map(({ q, a }) => `### ${q}\n\n${inline(a)}`));
  }
  const seeAlso = seeAlsoClients(client.slug, locale);
  if (seeAlso.length) {
    parts.push(`## ${ui.seeAlso}`, seeAlso.map((c) =>
      `- [${fill(ui.related.link, { client: c.name })}](${absolute(localizeHref(`/docs/${c.slug}`, locale, { postLocales }))})`).join('\n'));
  }
  return parts.join('\n\n') + '\n';
}
