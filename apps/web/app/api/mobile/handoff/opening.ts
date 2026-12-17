import { createHash } from 'node:crypto';

// Render the same envelope as public/logo-mark.svg without fetching any
// resource from a URL carrying a short-lived browser challenge.
const style = `
:root { color-scheme:light dark; --paper:#fff; --ink:#0b2445; --blue:#2547e5; --sky:#c1e6ff }
@media (prefers-color-scheme:dark) {
  :root { --paper:#0b1020; --ink:#eff5ff; --blue:#8eaaff; --sky:#19365c }
}
body {
  margin:0; min-height:100vh; min-height:100svh; display:grid; place-items:center;
  background:linear-gradient(var(--sky),var(--paper) 45%); color:var(--ink);
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
}
main { text-align:center; padding:24px }
h1 { display:flex; align-items:center; gap:.3em; margin:0; font-size:1.65rem; font-weight:700; letter-spacing:-.045em }
svg { width:1.55em; height:1.55em; color:var(--blue); flex:none }
circle { stroke:var(--paper) }
p { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }
.bar { margin:1rem auto 0; width:6rem; height:3px; border-radius:4px; overflow:hidden;
  background:color-mix(in srgb,var(--blue) 12%,transparent); opacity:0; animation:reveal .18s .45s forwards }
.bar::after { content:""; display:block; width:36%; height:100%; border-radius:inherit; background:var(--blue) }
@keyframes reveal { to { opacity:1 } }
@media (prefers-reduced-motion:no-preference) {
  .bar::after { animation:glide 1.4s .45s ease-in-out infinite alternate }
  @keyframes glide { to { transform:translateX(178%) } }
}
@media (prefers-reduced-motion:reduce) {
  .bar { animation-duration:0s }
  .bar::after { width:100%; opacity:.55 }
}
`;
export const stylePolicy = "style-src 'sha256-" + createHash('sha256').update(style).digest('base64') + "'";

export function openingPage(launch: string) {
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="refresh" content="0;url=/api/mobile/handoff?wait=${encodeURIComponent(launch)}">
<title>MCPEmails</title><style>${style}</style>
</head><body><main>
<h1><svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
<rect x="4" y="11" width="40" height="28" rx="5" stroke="currentColor" stroke-width="2.6"/>
<path d="M5.5 13.5 L24 27 L42.5 13.5" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
<circle cx="39" cy="12" r="5.5" fill="#1FCB8B" stroke-width="2.2"/>
</svg>MCPEmails</h1>
<div class="bar" aria-hidden="true"></div><p role="status">Opening your account…</p>
</main></body></html>`;
}
