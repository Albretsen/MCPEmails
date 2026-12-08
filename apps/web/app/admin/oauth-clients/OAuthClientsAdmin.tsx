'use client';

import { useState } from 'react';

export interface ConfidentialClientRow {
  client_id: string;
  client_name: string;
  client_byline: string;
  redirect_uris: string[];
  scopes_allowed: string[];
  created_at: string;
  deactivated_at: string | null;
  oauth_client_secrets: { secret_prefix: string; created_at: string; revoked_at: string | null }[];
}

interface Issued {
  client_id: string;
  client_secret: string;
}

function day(iso: string | null): string {
  return iso ? iso.slice(0, 16).replace('T', ' ') + ' UTC' : '';
}

export function OAuthClientsAdmin({ initialClients, allScopes }: { initialClients: ConfidentialClientRow[]; allScopes: string[] }) {
  const [clients, setClients] = useState(initialClients);
  const [name, setName] = useState('');
  const [byline, setByline] = useState('');
  const [redirects, setRedirects] = useState('');
  const [scopes, setScopes] = useState<string[]>(allScopes);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reload() {
    const res = await fetch('/api/admin/oauth-clients', { cache: 'no-store' });
    if (res.ok) setClients(((await res.json()) as { clients: ConfidentialClientRow[] }).clients);
  }

  async function call(method: 'POST' | 'PATCH', body: unknown): Promise<Record<string, unknown> | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/oauth-clients', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setError(typeof json.error === 'string' ? json.error : `Request failed (${res.status}).`);
        return null;
      }
      await reload();
      return json;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const json = await call('POST', {
      client_name: name,
      client_byline: byline,
      redirect_uris: redirects.split(/\s+/).filter(Boolean),
      scopes,
    });
    if (json) {
      setIssued({ client_id: String(json.client_id), client_secret: String(json.client_secret) });
      setName('');
      setByline('');
      setRedirects('');
    }
  }

  async function rotate(clientId: string) {
    if (!window.confirm('Make a new secret? The current one stops working now.')) return;
    const json = await call('PATCH', { client_id: clientId, action: 'rotate_secret' });
    if (json) setIssued({ client_id: clientId, client_secret: String(json.client_secret) });
  }

  async function editRedirects(c: ConfidentialClientRow) {
    const next = window.prompt('Redirect URIs, separated by spaces (https only):', c.redirect_uris.join(' '));
    if (next === null) return;
    await call('PATCH', { client_id: c.client_id, action: 'set_redirect_uris', redirect_uris: next });
  }

  async function deactivate(clientId: string) {
    if (!window.confirm('Deactivate this client? Its users can no longer connect or refresh.')) return;
    await call('PATCH', { client_id: clientId, action: 'deactivate' });
  }

  return (
    <>
      {issued ? (
        <article className="ac-card xp-card" style={{ marginTop: 14 }} data-testid="issued-secret">
          <div className="xp-head"><h2>Copy the secret now</h2></div>
          <p className="xp-note">It is not stored and will not be shown again.</p>
          <p className="xp-note">Client ID: <code>{issued.client_id}</code></p>
          <p className="xp-note">Client secret: <code>{issued.client_secret}</code></p>
          <button type="button" onClick={() => setIssued(null)}>I copied it</button>
        </article>
      ) : null}

      {error ? <p className="xp-note xp-sum-bad">{error}</p> : null}

      <article className="ac-card xp-card" style={{ marginTop: 14 }}>
        <div className="xp-head"><h2>New client</h2></div>
        <form onSubmit={create} style={{ display: 'grid', gap: 8, maxWidth: 640 }}>
          <label>Name (shown on the consent screen)
            <input name="client_name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} style={{ width: '100%' }} />
          </label>
          <label>Byline (optional, e.g. &quot;by Slack&quot;)
            <input name="client_byline" value={byline} onChange={(e) => setByline(e.target.value)} maxLength={80} style={{ width: '100%' }} />
          </label>
          <label>Redirect URIs (https, one per line)
            <textarea name="redirect_uris" value={redirects} onChange={(e) => setRedirects(e.target.value)} required rows={3} style={{ width: '100%' }} />
          </label>
          <fieldset>
            <legend>Allowed scopes</legend>
            {allScopes.map((s) => (
              <label key={s} style={{ display: 'inline-block', marginRight: 12 }}>
                <input
                  type="checkbox"
                  name="scopes"
                  value={s}
                  checked={scopes.includes(s)}
                  onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))}
                />{' '}{s}
              </label>
            ))}
          </fieldset>
          <button type="submit" disabled={busy}>Create client</button>
        </form>
      </article>

      <article className="ac-card xp-card" style={{ marginTop: 14 }}>
        <div className="xp-head">
          <h2>Clients</h2>
          <span className="xp-pill xp-pill-draft">{clients.length}</span>
        </div>
        {clients.length === 0 ? (
          <p className="xp-note">No confidential clients yet.</p>
        ) : (
          <table className="ac-table xp-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Client ID</th>
                <th scope="col">Redirect URIs</th>
                <th scope="col">Scopes</th>
                <th scope="col">Live secret</th>
                <th scope="col">Created</th>
                <th scope="col">Status</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => {
                const live = c.oauth_client_secrets.filter((s) => !s.revoked_at);
                return (
                  <tr key={c.client_id}>
                    <td>{c.client_name}{c.client_byline ? ` (${c.client_byline})` : ''}</td>
                    <td><code>{c.client_id}</code></td>
                    <td>{c.redirect_uris.map((u) => <div key={u}><code>{u}</code></div>)}</td>
                    <td>{c.scopes_allowed.length}</td>
                    <td>{live.map((s) => <code key={s.secret_prefix}>{s.secret_prefix}…</code>)}</td>
                    <td>{day(c.created_at)}</td>
                    <td>{c.deactivated_at ? `Deactivated ${day(c.deactivated_at)}` : 'Active'}</td>
                    <td>
                      {c.deactivated_at ? null : (
                        <>
                          <button type="button" disabled={busy} onClick={() => editRedirects(c)}>Edit URIs</button>{' '}
                          <button type="button" disabled={busy} onClick={() => rotate(c.client_id)}>New secret</button>{' '}
                          <button type="button" disabled={busy} onClick={() => deactivate(c.client_id)}>Deactivate</button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </article>
    </>
  );
}
