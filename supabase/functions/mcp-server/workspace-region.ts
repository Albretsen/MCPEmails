// Some mail servers refuse the same login from both US cloud addresses and
// our fixed relay, but accept it from Frankfurt. Only route verified workspaces
// with that diagnosis. OAuth access tokens rotate, so a key list won't work.
export function needsFrankfurt(
  workspace: string,
  configured: string | undefined,
  region: string | undefined,
) {
  return !!workspace && !!region && region !== "eu-central-1" &&
    !!configured?.split(",").some((id) => id.trim() === workspace);
}

// One hop to the same project's ordinary MCP endpoint. The destination runs
// authentication, visibility, metering and dispatch itself. Never replay a
// request on failure: a write could already have reached the provider.
export async function dispatchFrankfurt(
  project: string,
  incoming: Headers,
  body: string,
  send: (url: URL, init: RequestInit) => Promise<Response> = fetch,
): Promise<Response> {
  if (
    incoming.has("x-mcp-region-hop") ||
    !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(project)
  ) {
    return new Response(null, { status: 503 });
  }
  const headers = new Headers({
    "x-mcp-region-hop": "1",
    "content-type": "application/json",
  });
  for (
    const name of [
      "authorization",
      "accept",
      "user-agent",
      "mcp-session-id",
      "mcp-protocol-version",
      "mcp-method",
      "mcp-name",
    ]
  ) {
    const value = incoming.get(name);
    if (value !== null) headers.set(name, value);
  }
  try {
    const url = new URL(
      "/functions/v1/mcp-server?forceFunctionRegion=eu-central-1",
      project,
    );
    const response = await send(url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
    });
    const out = new Headers();
    for (const [name, value] of response.headers) {
      if (
        /^(content-type|www-authenticate|retry-after|cache-control|mcp-.*|access-control-.*)$/i
          .test(name)
      ) out.set(name, value);
    }
    return new Response(response.body, {
      status: response.status,
      headers: out,
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
