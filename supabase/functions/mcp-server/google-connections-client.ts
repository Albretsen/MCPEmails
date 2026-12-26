// Shared by the dashboard and the edge function. Never read secrets here
// except through the caller's environment.
//
// Google Calendar and Contacts have their own Google Cloud project and OAuth
// client, so their review and user limit are independent of Gmail's. Refresh
// tokens belong to the client that issued them: both runtimes need the same pair.
type Env = (name: string) => string | undefined;

export function googleConnectionsClient(env: Env) {
  const id = env("GOOGLE_CONNECTIONS_CLIENT_ID")?.trim();
  const secret = env("GOOGLE_CONNECTIONS_CLIENT_SECRET")?.trim();
  if (id && secret) return { id, secret };
  // Half a pair is a mistake. Never combine it with another client.
  if (id || secret) return null;
  // Production must not send these permissions through the Gmail project.
  const url = env("NEXT_PUBLIC_APP_URL") ?? env("APP_URL");
  if (url === "https://mcpemails.com") return null;
  const mail = env("GMAIL_CLIENT_ID"), key = env("GMAIL_CLIENT_SECRET");
  return mail && key ? { id: mail, secret: key } : null;
}
