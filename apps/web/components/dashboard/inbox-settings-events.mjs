/**
 * Browser side of the inbox settings panel's release-health events
 * (src/lib/analytics/inbox-settings-events.ts). Fire and forget: never throws,
 * never rejects. Sent only from the side panel, never from the legacy modal.
 */
export function recordInboxSettingsEvent(event, setting = null, outcome = 'success') {
  try {
    fetch('/api/analytics/inbox-settings-event', {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event, setting, outcome }),
    }).catch(() => {});
  } catch {
    /* analytics never breaks the page */
  }
}
