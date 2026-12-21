import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { managedMobileReady, mobileOrigin, mobileScheme } from '@/lib/mobile/deployment';
import { browserCookie, pairCookie, type Target } from '@/lib/mobile/browser';
import { markerCookie } from '@/lib/mobile/assistant-attempt';

const messages = {
  en: {
    inbox: 'Connect an inbox', assistant: 'Connect an AI assistant', settings: 'Open settings',
    title: 'Check your account', info: 'This link expired or the account or workspace in this browser differs from the one in the app.',
    clear: 'Sign out in this browser', note: 'This clears the MCPEmails sign-in in this browser only. Your app stays signed in.',
    done: 'Browser sign-in cleared', back: 'Return to MCPEmails',
    retry: 'Return to the app to open a fresh link. If you’re in a browser sheet, close it and choose the same task again.',
  },
  nb: {
    inbox: 'Koble til en innboks', assistant: 'Koble til en KI-assistent', settings: 'Åpne innstillinger',
    title: 'Sjekk kontoen din', info: 'Lenken er utløpt, eller du bruker en annen konto eller et annet arbeidsområde i nettleseren enn i appen.',
    clear: 'Logg ut i denne nettleseren', note: 'Du logges bare ut av MCPEmails i denne nettleseren. Du er fortsatt logget inn i appen.',
    done: 'Logget ut i nettleseren', back: 'Tilbake til MCPEmails',
    retry: 'Gå tilbake til appen for å åpne en ny lenke. Hvis du er i et nettleservindu i appen, lukker du det og velger samme oppgave på nytt.',
  },
  es: {
    inbox: 'Conectar un buzón', assistant: 'Conectar un asistente de IA', settings: 'Abrir ajustes',
    title: 'Comprueba tu cuenta', info: 'El enlace ha caducado o la cuenta o el espacio de trabajo del navegador no coincide con el de la aplicación.',
    clear: 'Cerrar sesión en este navegador', note: 'Solo se cerrará tu sesión de MCPEmails en este navegador. La sesión de la aplicación seguirá abierta.',
    done: 'Sesión del navegador cerrada', back: 'Volver a MCPEmails',
    retry: 'Vuelve a la aplicación para abrir un enlace nuevo. Si estás en una ventana del navegador dentro de la aplicación, ciérrala y vuelve a elegir la misma tarea.',
  },
  fr: {
    inbox: 'Connecter une boîte mail', assistant: 'Connecter un assistant IA', settings: 'Ouvrir les réglages',
    title: 'Vérifiez votre compte', info: 'Ce lien a expiré ou le compte ou l’espace de travail du navigateur diffère de celui de l’application.',
    clear: 'Se déconnecter dans ce navigateur', note: 'Seule la session MCPEmails de ce navigateur sera fermée. Votre session dans l’application reste ouverte.',
    done: 'Session du navigateur fermée', back: 'Retour à MCPEmails',
    retry: 'Revenez dans l’application pour ouvrir un nouveau lien. Si le navigateur est intégré à l’application, fermez-le et choisissez à nouveau la même tâche.',
  },
  de: {
    inbox: 'Postfach verbinden', assistant: 'KI-Assistenten verbinden', settings: 'Einstellungen öffnen',
    title: 'Konto prüfen', info: 'Der Link ist abgelaufen oder das Konto oder der Arbeitsbereich im Browser stimmt nicht mit der App überein.',
    clear: 'In diesem Browser abmelden', note: 'Du wirst nur in diesem Browser von MCPEmails abgemeldet. In der App bleibst du angemeldet.',
    done: 'Im Browser abgemeldet', back: 'Zurück zu MCPEmails',
    retry: 'Öffne in der App einen neuen Link. Wenn der Browser in der App geöffnet ist, schließe ihn und wähle die Aufgabe erneut aus.',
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
  const effective = (full.length ? full : cookies).sort((a,b) => a.name.localeCompare(b.name));
  return createHash('sha256').update(JSON.stringify([state, secret, effective])).digest('hex');
}

// Never echo an incoming URL, ticket or account identifier. The salt only
// lets a still-mounted app match a retry request to its own presentation.
export function recovery(req: NextRequest, target: Target, state: string, cleared = false) {
  const tag = req.headers.get('accept-language')?.slice(0, 2).toLowerCase() ?? '';
  const lang = (['nb','fr','es','de'] as const).find(k => k === tag) ?? 'en';
  const t = messages[lang];
  const label = target === 'assistant' || target === 'inbox' ? t[target] : t.settings;
  const secret = !cleared && sessions(req).length && code.test(state) ? randomBytes(32).toString('hex') : '';
  const reset = secret ? `<form action="/api/mobile/handoff?recover=1" method="post">
<input type="hidden" name="state" value="${state}"><input type="hidden" name="proof" value="${binding(req,state,secret)}">
<small>${t.note}</small><button type="submit">${t.clear}</button></form>` : '';
  const retry = code.test(state) ? '?retry=' + state : '';
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>MCPEmails</title><style>${css}</style></head>
<body><main><header>MCPEmails</header>${cleared ? '' : '<small>' + label + '</small>'}
<h1>${cleared ? t.done : t.title}</h1>${cleared ? '' : '<p>' + t.info + '</p>'}
<p>${t.retry}</p><a href="${mobileScheme()}://browser/complete${retry}">${t.back}</a>${reset}</main></body></html>`;
  const result = new NextResponse(html, { status: cleared ? 200 : 403, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy, 'Cache-Control': 'private, no-store',
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin', 'X-Robots-Tag': 'noindex',
  } });
  if (secret) result.cookies.set(nonce, secret, { ...local, maxAge: 300 });
  return result;
}

export async function clearBrowser(request: Request) {
  const deny = () => new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  if (!(request instanceof NextRequest) || !managedMobileReady() || request.nextUrl.origin !== mobileOrigin() ||
      request.headers.get('origin') !== mobileOrigin() || request.headers.has('authorization') ||
      request.headers.get('content-type') !== 'application/x-www-form-urlencoded' ||
      !/^\d{1,3}$/.test(request.headers.get('content-length') ?? '') ||
      (request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin') return deny();
  const form = new URLSearchParams(await request.text());
  const state = form.get('state') ?? '';
  const proof = form.get('proof') ?? '';
  const secret = request.cookies.get(nonce)?.value ?? '';
  if (form.size !== 2 || !code.test(state) || !/^[a-f0-9]{64}$/.test(secret) || !/^[a-f0-9]{64}$/.test(proof) ||
      !timingSafeEqual(Buffer.from(proof), Buffer.from(binding(request,state,secret)))) return deny();
  const reply = recovery(request, 'attention', state, true);
  for (const name of new Set([...sessions(request).map(c => c.name), pairCookie, nonce, markerCookie,
    '__Host-mcpe-inbox', '__Host-mcpe-consent', 'mcpe_active_ws'])) {
    reply.cookies.set(name, '', { ...local, maxAge: 0 });
  }
  return reply;
}
