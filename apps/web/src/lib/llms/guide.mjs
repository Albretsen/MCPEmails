import { MCP_URL, localizedClient } from '../clients/clients.mjs';
import { clientUi, fill } from '../clients/ui.mjs';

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

export function guideMarkdown(locale, entry, content, canonical) {
  const client = localizedClient(entry, locale);
  const ui = clientUi(locale).page;
  const title = (section) => `## ${fill(section.title, { client: client.name })}`;
  const parts = [
    `# [${content.meta.title}](${canonical})`,
    inline(content.hero.answer),
    `## ${content.method.title}`,
    inline(content.method.body),
    title(ui.how),
    steps(content.setup),
  ];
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
  return parts.join('\n\n') + '\n';
}
