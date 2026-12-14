// Operator-only, read-only inspection. Report counts without retrieving raw events.
import { client } from './posthog-dashboards.mjs';
import { pathToFileURL } from 'node:url';

export async function privacyCheck(api) {
  const query = `
SELECT count() AS events,
  countIf(match(toString(properties.$pathname), '/(invite|approvals/link|u|r)/[A-Za-z0-9_-]{8,}')) AS possible_private_paths,
  countIf(position(toString(properties.$current_url), '?') > 0
    OR position(toString(properties.$referrer), '?') > 0) AS with_query,
  countIf(position(elements_chain, 'attr__aria-label=') > 0) AS with_labels,
  countIf(properties.$set.email IS NOT NULL OR properties.$set.$email IS NOT NULL) AS with_email_property
FROM events WHERE timestamp >= now() - INTERVAL 90 DAY`.trim();
  const data = await api('query/', { query: { kind: 'HogQLQuery', query }, refresh: 'blocking' });
  const counts = data.results?.[0];
  if (!Array.isArray(counts) || counts.length !== 5 || !counts.every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw Error('Expected five aggregate counts from PostHog.');
  }
  const [events, possiblePrivatePaths, withQuery, withLabels, withEmailProperty] = counts;
  return { events, possiblePrivatePaths, withQuery, withLabels, withEmailProperty };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await privacyCheck(client(process.env))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
