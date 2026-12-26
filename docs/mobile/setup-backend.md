# Mobile setup and staging account boundaries

Checked against `origin/staging` at `a6989c20b` on 2026-12-16. The native guide remembers only local progress for a signed-in account. The session exposes its stable user ID only while signed in. The progress key scopes that ID to the auth environment. Completing the guide or answering a practice request makes no assertion about mailbox health, assistant authorization or live approval preferences.

## Browser actions

Development builds configured for staging expose browser actions in [services.ts](../../apps/mobile/src/onboarding/services.ts). Each requires a deliberate tap. Anonymous GET checks used no cookies or credentials.

| Eligible action | Exact target | Anonymous response |
| --- | --- | --- |
| Signed out, create an account | [Signup](https://staging.mcpemails.com/signup) | 200 |
| Signed in, manage mailboxes | [Inboxes](https://staging.mcpemails.com/dashboard/inboxes) | 307 to staging login with a return path, then 200 |
| Signed in, review the account | [Dashboard](https://staging.mcpemails.com/dashboard) | Redirects to staging login when signed out |
| Signed in, choose provider | Inboxes with `provider=gmail`, `outlook`, `icloud` or `imap` | Provider preselection still requires authorization |
| Signed in, Claude | Prefilled Claude connector with the public staging MCP endpoint | User must review and authorize |
| Signed in, ChatGPT | ChatGPT Plugins | Custom server availability depends on plan and workspace |

The system browser has independent cookies. Verify the browser account and workspace before making changes. No account identifier, address, token, cookie or redirect parameter leaves the app in these links. The app does not read the browser's response. The OS accepting a link means only that the handoff started. Guest, local fixture and release flows cannot invoke authenticated staging actions. The Claude test button renders an in-app preview of the connector fields. The share sheet receives only public setup instructions, a server URL, configuration or a fixed test question.

Web signup offers password and provider signup under the site's own staging admission and confirmation rules. A browser already signed in can redirect to its dashboard. The app keeps its existing Google, GitHub and supported iOS Apple flows and password sign-in. Browser signup never signs in the app automatically. No signup or authenticated browser action was performed in the reachability check.

For staging, use `https://staging.mcpemails.com/api/mcp`. The published Any Mailbox listing and public assistant guides point at production and must not be used to validate staging. Claude can prefill the connector details in a browser. For desktop clients, the phone shows commands or client-specific steps. It never runs commands, sends a link or attempts to install desktop software.

## Account status

- `supabase/functions/client-api/app.ts` authenticates the bearer and checks workspace and inbox scope, but its session path calls `ensureWebClientKey` in `store.ts`. This can insert a workspace API key. The route also requires web-client eligibility.
- `apps/web/app/api/onboarding/status/route.ts` uses a web session and cookie-selected workspace with a fallback. Its response includes addresses, credentials metadata and activity details. In `apps/web/src/lib/onboarding/status.ts`, a failed inbox read becomes a zero count. The list excludes deleted records but can include parked mailboxes. This cannot establish the current mobile workspace or prove a working connection.
- Inbox proof contacts a mailbox and reads subject lines. Neither proof requests nor direct database reads are part of setup.

## Mobile account summary

The local [read-only route](../../apps/web/app/api/mobile/attention/route.ts) checks the bearer identity, workspace membership and inbox visibility. It chooses the oldest non-deleted workspace the user belongs to, matching the dashboard default. A separate browser may have a different workspace selected. The summary contains the authenticated user ID, whether a visible inbox is active, and counts of actionable approvals, failed sends and disconnected inboxes. It contains no message text or addresses. Truncated reads and query failures must not produce an all-clear screen.

The staging development client checks availability without credentials first. Only a nonredirected JSON 401 with the expected version header at the exact endpoint can proceed to a bearer request after the session is rechecked. Set `EXPO_PUBLIC_MOBILE_ATTENTION=disabled` to opt out. The endpoint checks staging admission and current session membership. When unavailable, the phone offers setup and retry without inferring a disconnected inbox or zero requests. The staging URL returned 404 on 2026-12-16. Deployment, real membership and revocation checks, live delivery and physical notifications remain separate verification items.

The guide never equates opening a connector with assistant authorization. An OAuth grant alone does not prove which client is working. The read-only check asks the assistant which inboxes it can access. Inspect its answer for the intended account. A parked inbox can appear in the list without being usable.
