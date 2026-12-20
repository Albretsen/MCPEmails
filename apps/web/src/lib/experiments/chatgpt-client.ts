import { connectorSourceFromAuthorize } from '@/lib/acquisition-context.mjs';

export function reportConnectorStep(step: string) {
  try {
    if (connectorSourceFromAuthorize(new URL(window.location.href)) !== 'connector_chatgpt') return;
    void fetch('/api/air-exposure?connector=chatgpt', {
      method: 'POST', keepalive: true, referrerPolicy: 'origin',
      headers: { 'x-connector-step': step },
    }).catch(() => {});
  } catch { /* Navigation takes precedence. */ }
}
