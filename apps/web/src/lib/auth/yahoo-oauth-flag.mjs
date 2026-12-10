// ---------------------------------------------------------------------------
// Release flag for "Sign in with Yahoo" on the Yahoo connect panel (MCPE-20).
//
// /auth/mail-oauth and its callback are built, but Yahoo grants the mail
// scopes (mail-r, mail-w) only after reviewing our application (submitted
// 2026-12-02). Until then a sign-in cannot open the mailbox. The button stays
// hidden until NEXT_PUBLIC_YAHOO_OAUTH_ENABLED=true is set on Vercel (and the
// app redeployed: NEXT_PUBLIC_ values are inlined at build time). The routes
// read the same variable and answer 404 while it is off.
//
// Read as a literal process.env.NEXT_PUBLIC_* access so Next inlines it in
// client bundles.
// ---------------------------------------------------------------------------

export function yahooOAuthEnabled() {
  return process.env.NEXT_PUBLIC_YAHOO_OAUTH_ENABLED === 'true';
}
