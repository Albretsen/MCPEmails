// Served solely by the private operator socket. The navigation script is
// constant and contains no account data, including on the login page.
function installLink() {
  function mount() {
    const inboxes = document.querySelector('.sidebar nav.nav a[href="/dashboard/inboxes"]');
    if (!inboxes || inboxes.parentElement.querySelector('[data-eu-providers]')) return;
    const link = document.createElement('a');
    link.href = '/dashboard/providers';
    link.className = 'nav-item';
    link.setAttribute('data-eu-providers', '');
    link.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.7" aria-hidden="true"><path d="M12 3 4 6v5c0 4.6 3 7.9 8 10 5-2.1 8-5.4 8-10V6z"/><path d="m8.5 11.8 2.3 2.3 4.7-4.7"/></svg><span>Provider access</span>';
    inboxes.after(link);
  }
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  mount();
}

export const navScript = () => '(' + installLink.toString() + ')();';

function providerPage() {
  const names = { gmail: 'Gmail', outlook: 'Outlook' };
  const labels = {
    connected: 'Connected', disconnected: 'Disconnected',
    reconnect: 'Reconnect required', error: 'Check failed',
  };
  const list = document.querySelector('#accounts');
  const notice = document.querySelector('#notice');
  const reload = document.querySelector('#reload');
  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
  }
  function card({ provider, email, status, verifiedAt }) {
    if (!Object.hasOwn(names, provider) || !Object.hasOwn(labels, status) ||
        typeof email !== 'string') throw Error();
    const account = document.createElement('article');
    const heading = document.createElement('header');
    heading.append(element('h2', names[provider]), element('span', labels[status], 'badge ' + status));
    const latest = verifiedAt ? 'Last verified ' + new Date(verifiedAt).toLocaleString() : 'No successful verification yet';
    account.append(heading, element('p', email, 'address'), element('p', latest, 'time'));
    if (status === 'error') account.append(element('p', 'Try refreshing access again. The last successful check is shown above.'));
    if (status === 'disconnected' || status === 'reconnect') {
      const help = document.createElement('details');
      help.append(element('summary', status === 'reconnect' ? 'How to reconnect' : 'How to connect'));
      help.append(element('p', 'From the repository root on the approved Mac, run the following command. Sign in with the test address above, approve access and return here to reload the status.'));
      help.append(element('code', './self-host/eu-stack/oauth/connect ' + provider));
      account.append(help);
    }
    const actions = document.createElement('footer');
    for (const action of ['refresh', 'disconnect']) {
      if (status === 'disconnected' || (action === 'refresh' && status === 'reconnect')) continue;
      const button = element('button', action === 'refresh' ? 'Refresh access' : 'Disconnect', action);
      button.onclick = () => {
        if (action === 'disconnect' && !confirm('Remove the saved ' + names[provider] +
          ' grant from German staging? To revoke consent, also remove the app in the provider’s account settings.')) return;
        update('/api/eu/' + provider + '/' + action);
      };
      actions.append(button);
    }
    if (actions.childElementCount) account.append(actions);
    return account;
  }

  let pending = false;
  async function update(action) {
    if (pending) return;
    pending = true;
    for (const button of document.querySelectorAll('button')) button.disabled = true;
    notice.textContent = action ? 'Updating access…' : 'Checking connections…';
    try {
      const request = async (path, options = {}) => {
        const response = await fetch(path, {
          // A no-referrer policy can serialize Origin as null on POST.
          // Only the private origin receives the dashboard URL.
          mode: 'same-origin', referrerPolicy: 'same-origin', credentials: 'same-origin', cache: 'no-store',
          redirect: 'error', signal: AbortSignal.timeout(55000), ...options,
        });
        if (response.status === 401) throw Error('session');
        if (!response.ok) throw Error();
        return response;
      };
      if (action) await request(action, { method: 'POST', headers: { 'X-EU-Action': '1' } });
      const rows = await (await request('/api/eu/accounts')).json();
      list.replaceChildren(...rows.map(card));
      notice.textContent = rows.length ? '' : 'No test providers configured.';
    } catch (error) {
      list.replaceChildren();
      notice.textContent = error.message === 'session'
        ? 'Your session has expired. Sign in again from the dashboard.'
        : 'Provider status is unavailable. Reload before trying again.';
    } finally {
      pending = false;
      reload.disabled = false;
    }
  }
  reload.onclick = () => update();
  window.addEventListener('pagehide', () => list.replaceChildren());
  window.addEventListener('pageshow', event => { if (event.persisted) update(); });
  update();
}

export function dashboard() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Provider access · MCPEmails</title>
<style>
:root{color-scheme:light dark;--ink:#14233b;--text:#485569;--link:#2143c8;--line:#dde2ea;--paper:#fff;--bg:#f7f8f9}
@media(prefers-color-scheme:dark){:root{--ink:#f1f3f7;--text:#c4cbd6;--link:#adc2ff;--line:#313946;--paper:#151a23;--bg:#1c222d}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,sans-serif}
main{max-width:900px;margin:auto;padding:24px clamp(18px,5vw,44px)}
nav,header,footer,.title{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
nav,header,.title{justify-content:space-between}nav{padding-bottom:22px;border-bottom:1px solid var(--line)}
nav strong{font-size:19px;letter-spacing:-.6px;color:var(--ink)}a,summary{color:var(--link);font-weight:600}
a{text-decoration:none}a:hover{text-decoration:underline}h1,h2{color:var(--ink);letter-spacing:-.04em;margin:0}
h1{font-size:clamp(27px,5vw,36px)}h2{font-size:22px}.title{margin-top:32px}p{margin:8px 0}
button,summary{cursor:pointer;font:600 14px system-ui}button{padding:9px 14px;border-radius:9px;border:1px solid var(--line);color:var(--ink);background:var(--paper)}
button:hover{border-color:var(--link)}button:disabled{opacity:.55;cursor:wait}.refresh{background:#244bda;color:white;border-color:transparent}
#accounts{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));margin-top:20px}
article{border:1px solid var(--line);background:var(--paper);padding:24px;border-radius:14px}
.badge{font-size:12px;font-weight:650;background:var(--bg);border-radius:20px;padding:4px 10px}
.connected{background:#dcf6ea;color:#166244}.error,.reconnect{background:#fff2d6;color:#894810}
code{display:block;overflow-wrap:anywhere;font-size:13px;background:var(--bg);padding:10px;border-radius:6px}
.address{overflow-wrap:anywhere;color:var(--ink);font-weight:500}.time,aside{font-size:13px}
footer,details,aside{margin-top:22px}aside{max-width:75ch}#notice:empty{display:none}
</style></head>
<body><main>
<nav><strong>MCPEmails</strong><a href="/dashboard/inboxes">Back to inboxes</a></nav>
<div class="title"><h1>Provider access</h1><button id="reload">Reload status</button></div>
<p>German staging checks access to each test mailbox hourly. Refresh access to run a check now.</p>
<div id="notice" role="status"></div><section id="accounts" aria-label="Test accounts"></section>
<aside>These checks verify the account and mailbox metadata. They do not read messages or add mailboxes to the inbox list.</aside>
</main><script>(${providerPage.toString()})();</script></body></html>`;
}
