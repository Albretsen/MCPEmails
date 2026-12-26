import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { managedMobileReady, mobileOrigin, mobileScheme } from '@/lib/mobile/deployment';
import { browserCookie, pairCookie, type Target } from '@/lib/mobile/browser';
import { taskCookie } from '@/lib/mobile/task-tab.mjs';
import { markerCookie } from '@/lib/mobile/assistant-attempt';

const messages = {
  en: {
    denied: 'Couldn’t confirm browser sign-out',
    inbox: 'Connect an inbox', assistant: 'Connect an AI assistant', settings: 'Open settings',
    title: 'Check your account', info: 'This link expired or the account or workspace in this browser differs from the one in the app.',
    clear: 'Sign out in this browser', note: 'This clears the MCPEmails sign-in in this browser only. Your app stays signed in.',
    done: 'Browser sign-in cleared', back: 'Return to MCPEmails',
    retry: 'Return to the app to open a fresh link. If you’re in a browser sheet, close it and choose the same task again.',
  },
  nb: {
    denied: 'Kunne ikke bekrefte utlogging i nettleseren',
    inbox: 'Koble til en innboks', assistant: 'Koble til en KI-assistent', settings: 'Åpne innstillinger',
    title: 'Sjekk kontoen din', info: 'Lenken er utløpt, eller du bruker en annen konto eller et annet arbeidsområde i nettleseren enn i appen.',
    clear: 'Logg ut i denne nettleseren', note: 'Du logges bare ut av MCPEmails i denne nettleseren. Du er fortsatt logget inn i appen.',
    done: 'Logget ut i nettleseren', back: 'Tilbake til MCPEmails',
    retry: 'Gå tilbake til appen for å åpne en ny lenke. Hvis du er i et nettleservindu i appen, lukker du det og velger samme oppgave på nytt.',
  },
  es: {
    denied: 'No se pudo confirmar el cierre de sesión en el navegador',
    inbox: 'Conectar un buzón', assistant: 'Conectar un asistente de IA', settings: 'Abrir ajustes',
    title: 'Comprueba tu cuenta', info: 'El enlace ha caducado o la cuenta o el espacio de trabajo del navegador no coincide con el de la aplicación.',
    clear: 'Cerrar sesión en este navegador', note: 'Solo se cerrará tu sesión de MCPEmails en este navegador. La sesión de la aplicación seguirá abierta.',
    done: 'Sesión del navegador cerrada', back: 'Volver a MCPEmails',
    retry: 'Vuelve a la aplicación para abrir un enlace nuevo. Si estás en una ventana del navegador dentro de la aplicación, ciérrala y vuelve a elegir la misma tarea.',
  },
  fr: {
    denied: 'Déconnexion du navigateur non confirmée',
    inbox: 'Connecter une boîte mail', assistant: 'Connecter un assistant IA', settings: 'Ouvrir les réglages',
    title: 'Vérifiez votre compte', info: 'Ce lien a expiré ou le compte ou l’espace de travail du navigateur diffère de celui de l’application.',
    clear: 'Se déconnecter dans ce navigateur', note: 'Seule la session MCPEmails de ce navigateur sera fermée. Votre session dans l’application reste ouverte.',
    done: 'Session du navigateur fermée', back: 'Retour à MCPEmails',
    retry: 'Revenez dans l’application pour ouvrir un nouveau lien. Si le navigateur est intégré à l’application, fermez-le et choisissez à nouveau la même tâche.',
  },
  de: {
    denied: 'Abmeldung im Browser nicht bestätigt',
    inbox: 'Postfach verbinden', assistant: 'KI-Assistenten verbinden', settings: 'Einstellungen öffnen',
    title: 'Konto prüfen', info: 'Der Link ist abgelaufen oder das Konto oder der Arbeitsbereich im Browser stimmt nicht mit der App überein.',
    clear: 'In diesem Browser abmelden', note: 'Du wirst nur in diesem Browser von MCPEmails abgemeldet. In der App bleibst du angemeldet.',
    done: 'Im Browser abgemeldet', back: 'Zurück zu MCPEmails',
    retry: 'Öffne in der App einen neuen Link. Wenn der Browser in der App geöffnet ist, schließe ihn und wähle die Aufgabe erneut aus.',
  },
  zh: {
    denied: '无法确认浏览器已退出登录',
    inbox: '连接邮箱', assistant: '连接 AI 助手', settings: '打开设置',
    title: '请检查账户', info: '链接已过期，或者这个浏览器里的账户或工作区和应用里的不一致。',
    clear: '在这个浏览器中退出登录', note: '只会退出这个浏览器里的 MCPEmails 登录，应用里仍保持登录。',
    done: '浏览器已退出登录', back: '返回 MCPEmails',
    retry: '请回到应用，重新打开一个新链接。如果现在是应用内的浏览器窗口，请关闭它，再选一次同样的操作。',
  },
};
const css = `
:root{color-scheme:light dark;--paper:#fff;--ink:#0b2445;--muted:#425975;--brand:#2547e5;--sky:#c1e6ff}
@media(prefers-color-scheme:dark){:root{--paper:#10192b;--ink:#eff5ff;--muted:#b5cbe4;--sky:#19365c}}
body{margin:0;color:var(--ink);font:1rem/1.5 system-ui,sans-serif;min-height:100svh;background:linear-gradient(var(--sky),var(--paper) 65%)}
main{max-width:28rem;margin:auto;padding:clamp(1rem,8svh,5rem) 1.25rem calc(5rem + env(safe-area-inset-bottom))}
header{font-weight:700;font-size:1.2rem;margin-bottom:2rem}
small{font-size:.91rem;color:var(--muted)}
h1{font-size:1.75rem;letter-spacing:-.04em;line-height:1.2;margin:.4rem 0 .75rem}
a,button{display:block;box-sizing:border-box;width:100%;padding:.85rem;text-align:center;text-decoration:none;font:inherit;font-weight:600;color:white;background:var(--brand);border:0;border-radius:1rem;cursor:pointer;margin:.8rem 0}
button{background:transparent;border:1px solid currentColor;color:var(--ink)}
form{margin-top:2rem}`;
const policy = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'sha256-" +
  createHash('sha256').update(css).digest('base64') + "'";
const nonce = '__Host-mcpe-recover';
const local = { secure: true, path: '/', httpOnly: true, sameSite: 'strict' } as const;
const code = /^[\w-]{22}$/;
function sessions(req: NextRequest) {
  const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0];
  const auth = 'sb-' + project + '-auth-token';
  return req.cookies.getAll().filter(({ name }) =>
    name === browserCookie || name === auth || (name.startsWith(auth) && /^\.\d+$/.test(name.slice(auth.length))));
}
function binding(req: NextRequest, state: string, secret: string) {
  // Middleware drops a superseded temporary bridge when a full login is
  // present. Bind to the effective account even across that cookie cleanup.
  const cookies = sessions(req);
  const full = cookies.filter(c => c.name !== browserCookie);
  const effective = (full.length ? full : cookies)
    .map(({ name, value }) => ({ name, value }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return createHash('sha256').update(JSON.stringify([state, secret, effective])).digest('hex');
}

// Never echo an incoming URL, ticket or account identifier. The salt only
// lets a still-mounted app match a retry request to its own presentation.
export function recovery(req: NextRequest, target: Target, state: string) {
  return page(req.headers, target, state, 'mismatch', req);
}

function page(headers: Headers, target: Target, state: string, result: 'mismatch' | 'denied' | 'cleared', req?: NextRequest) {
  const tag = headers.get('accept-language')?.slice(0, 2).toLowerCase() ?? '';
  const lang = (['nb','fr','es','de','zh'] as const).find(k => k === tag) ?? 'en';
  const t = messages[lang];
  const label = target === 'assistant' || target === 'inbox' ? t[target] : t.settings;
  // Only emit the approved base64url alphabet. Encode for both the
  // double-quoted form value and the app's retry query parameter.
  const encodedState = code.test(state) ? encodeURIComponent(state) : '';
  const secret = req && sessions(req).length && encodedState ? randomBytes(32).toString('hex') : '';
  const reset = req && secret ? `<form action="/api/mobile/handoff?recover=1" method="post">
<input type="hidden" name="state" value="${encodedState}"><input type="hidden" name="proof" value="${encodeURIComponent(binding(req, state, secret))}">
<small>${t.note}</small><button type="submit">${t.clear}</button></form>` : '';
  const retry = encodedState ? '?retry=' + encodedState : '';
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>MCPEmails</title><style>${css}</style></head>
<body><main><header>MCPEmails</header>${result === 'mismatch' ? '<small>' + label + '</small>' : ''}
<h1>${result === 'cleared' ? t.done : result === 'denied' ? t.denied : t.title}</h1>${result === 'mismatch' ? '<p>' + t.info + '</p>' : ''}
<p>${t.retry}</p><a href="${mobileScheme()}://browser/complete${retry}">${t.back}</a>${reset}</main></body></html>`;
  const response = new NextResponse(html, { status: result === 'cleared' ? 200 : 403, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy, 'Cache-Control': 'private, no-store',
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin', 'X-Robots-Tag': 'noindex',
  } });
  if (secret) response.cookies.set(nonce, secret, { ...local, maxAge: 300 });
  return response;
}

// Safari and intermediaries can omit Content-Length. Bound the actual bytes
// even if a sender provides a smaller length or streams the request.
async function readForm(request: Request) {
  const length = request.headers.get('content-length');
  const limit = 256;
  if (!request.body || (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))) return;
  const reader = request.body.getReader();
  const body = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > limit) {
      void reader.cancel().catch(() => {});
      return;
    }
    body.set(value, size);
    size += value.byteLength;
  }
  return new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(0, size)));
}

export async function clearBrowser(request: Request) {
  // An empty response on a browser navigation can trigger a file download.
  // Denials never mint a new proof, change cookies or imply sign-out.
  const deny = () => page(request.headers, 'attention', '', 'denied');
  try {
    const origin = mobileOrigin();
    const source = request.headers.get('origin');
    const referer = request.headers.get('referer');
    if (!managedMobileReady() || request.method !== 'POST' || new URL(request.url).origin !== origin ||
        (source !== null ? source !== origin : !referer || new URL(referer).origin !== origin) ||
        request.headers.has('authorization') ||
        !/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? '') ||
        (request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin') return deny();
    const form = await readForm(request);
    if (!form || form.size !== 2) return deny();
    const state = form.get('state') ?? '';
    const proof = form.get('proof') ?? '';
    // A route may receive a Web Request, or NextRequest from a different
    // bundle. Read the submitted cookies without relying on class identity.
    const submitted = new NextRequest(request.url, { headers: request.headers });
    const secret = submitted.cookies.get(nonce)?.value ?? '';
    if (!code.test(state) || !/^[a-f0-9]{64}$/.test(secret) || !/^[a-f0-9]{64}$/.test(proof) ||
        !timingSafeEqual(Buffer.from(proof), Buffer.from(binding(submitted, state, secret)))) return deny();
    const reply = page(request.headers, 'attention', state, 'cleared');
    for (const name of new Set([...sessions(submitted).map(c => c.name), pairCookie, nonce, markerCookie, taskCookie,
      '__Host-mcpe-inbox', '__Host-mcpe-consent', 'mcpe_active_ws'])) {
      reply.cookies.set(name, '', { ...local, maxAge: 0 });
    }
    return reply;
  } catch { return deny(); }
}
