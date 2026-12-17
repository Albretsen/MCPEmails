// Informational only. Staging routing is deployment-wide, never a user preference.
export function StagingProcessingNotice({ compact = false }) {
  if (process.env.NEXT_PUBLIC_APP_ENV !== 'staging') return null;
  const isolated = process.env.NEXT_PUBLIC_APP_URL === 'https://localhost:18443' ||
    process.env.NEXT_PUBLIC_APP_URL === 'https://eu-staging.mcpemails.com';
  return (
    <aside lang="en" style={{
      background: 'var(--cobalt-50)', color: 'var(--cobalt-900)',
      borderRadius: 8, padding: compact ? '6px 10px' : '12px 16px',
      marginTop: 8, fontSize: 13, lineHeight: 1.5,
    }}>
      <strong>EU processing test · Staging</strong>
      <div>
        {isolated
          ? 'Isolated test stack. Use synthetic accounts only. Sign-in and mailbox services run on this deployment.'
          : compact
          ? 'Use test mailboxes only. Our mailbox software runs in Stockholm and Frankfurt. Other services may process data outside the EU.'
          : 'Mailbox setup runs in Stockholm. MCP and webmail requests run in Frankfurt. Network gateways, support, your mail provider and AI app may handle data outside the EU. Use test data only. Mailbox notices link to the dashboard and omit message details. Connected services and delivery destinations you enable may receive data outside the EU. Uploaded signature images are visible to anyone with the image link.'}
      </div>
    </aside>
  );
}
