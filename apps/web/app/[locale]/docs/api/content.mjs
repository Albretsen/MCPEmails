// Copy for /docs/api, the developer guide, in every locale.
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here
// (apps/web/CLAUDE.md). Same pattern as docs/read-only-access/content.mjs.
//
// TRANSLATION: en, nb, es, fr, de, pt, ja, it, ko and zh each have their own object of
// the same shape. A copy change goes into all ten. The code samples in CODE are
// shared by every locale and are not translated.
//
// Every claim is traced to code. If one of these changes, change the page:
//   key format             apps/web/src/lib/api-keys/generate.ts (mcpe_ + 64 hex)
//   scopes                 apps/web/src/lib/api-keys/scopes.ts (VALID_SCOPES)
//   inbox access           components/dashboard/Pages.jsx EditConnectionModal,
//                          app/api/api-keys/[id]/route.ts (inbox_ids, null = all)
//   dashboard labels       messages/en/dashboard.json apiKeys.*,
//                          messages/en/dashboardChrome.json sidebar.navKeys
//   auth errors            supabase/functions/mcp-server/index.ts
//                          RPC_INVALID_API_KEY (-32001, HTTP 401)
//   scope errors           RPC_INSUFFICIENT_SCOPE (-32004, HTTP 403,
//                          data.error_code, data.required_scopes)
//   rate limit errors      buildRateLimitResponse / buildQuotaExceededResponse
//                          (-32003, HTTP 429, Retry-After, data.retry_after,
//                          data.window)
//   per-plan ceilings      apps/web/src/lib/stripe/plans.ts maxRequestsPerMinute
//                          (the page reads the numbers from there)
//   RateLimit-* headers    PR claude/dev-api-limits
//   unknown tool           -32602 with data.available_tools
//   invalid arguments      invalidArgumentsResult: isError result,
//                          _meta["com.mcpemails/invalid_arguments"]
//   usage limit            usageLimitResult: _meta["com.mcpemails/usage_limit"]
//   pagination             mcp-server/pagination-envelope.ts
//   idempotency            claimOutboundIdempotency, completeOutboundIdempotency,
//                          IDEMPOTENCY_KEY_PROPERTY (200 chars, 24h),
//                          mcp-server/idempotency-replay.ts
//   stateless, JSON reply  index.ts (no session; SSE only when Accept asks)
//   webhooks               PR claude/dev-api-webhooks
//   Claude Code flag       https://code.claude.com/docs/en/mcp
//                          (claude mcp add --transport http ... --header)
//   OpenClaw               /docs/openclaw (PR #239), headers map, not auth oauth
//
// Inline markup: `code`, **bold** and [label](/path), rendered by the page.

export const MCP_URL = 'https://mcpemails.com/api/mcp';

/** Code samples. Shared by every locale; never translated. */
export const CODE = {
  initialize: `curl -s https://mcpemails.com/api/mcp \\
  -H "Authorization: Bearer $MCPEMAILS_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
      "protocolVersion": "2025-06-18",
      "clientInfo": { "name": "my-agent", "version": "1.0" },
      "capabilities": {}
    }
  }'`,
  toolsList: `curl -s https://mcpemails.com/api/mcp \\
  -H "Authorization: Bearer $MCPEMAILS_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -d '{ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }'`,
  toolsCall: `curl -s https://mcpemails.com/api/mcp \\
  -H "Authorization: Bearer $MCPEMAILS_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 3,
    "method": "tools/call",
    "params": {
      "name": "email_read",
      "arguments": { "action": "list", "inbox": "you@example.com", "unread": true, "limit": 20 }
    }
  }'`,
  result: `{
  "jsonrpc": "2.0",
  "id": 3,
  "result": {
    "content": [{ "type": "text", "text": "{\\"messages\\":[...],\\"total\\":42, ...}" }],
    "structuredContent": {
      "messages": [{ "id": "...", "subject": "...", "from": { "name": "...", "email": "..." } }],
      "total": 42,
      "total_is_estimate": false,
      "has_more": true,
      "next_offset": 20
    }
  }
}`,
  scopeError: `HTTP/1.1 403 Forbidden
WWW-Authenticate: Bearer error="insufficient_scope", ...

{
  "jsonrpc": "2.0",
  "id": 4,
  "error": {
    "code": -32004,
    "message": "Insufficient scope: the 'send:email' scope is required to call email_compose.",
    "data": { "error_code": "insufficient_scope", "required_scopes": ["send:email"], ... }
  }
}`,
  rateError: `HTTP/1.1 429 Too Many Requests
Retry-After: 12

{
  "jsonrpc": "2.0",
  "id": 5,
  "error": {
    "code": -32003,
    "message": "Rate limit exceeded",
    "data": { "error_code": "rate_limit_exceeded", "window": "per_minute", "retry_after": 12, ... }
  }
}`,
  invalidArgs: `{
  "jsonrpc": "2.0",
  "id": 6,
  "result": {
    "isError": true,
    "content": [{ "type": "text", "text": "Invalid arguments for email_read. The call was rejected before it ran, ..." }],
    "_meta": {
      "com.mcpemails/invalid_arguments": {
        "error_code": "invalid_arguments",
        "retryable": false,
        "errors": [{ "path": "arguments.since", "message": "..." }]
      }
    }
  }
}`,
  send: `curl -s https://mcpemails.com/api/mcp \\
  -H "Authorization: Bearer $MCPEMAILS_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 7,
    "method": "tools/call",
    "params": {
      "name": "email_compose",
      "arguments": {
        "action": "send",
        "inbox": "you@example.com",
        "to": ["customer@example.com"],
        "subject": "Your order has shipped",
        "body": "Hi, your order is on its way.",
        "idempotency_key": "order-1042-shipped"
      }
    }
  }'`,
  replay: `{
  "idempotency_key": "order-1042-shipped",
  "idempotent_replay": true,
  "status": "succeeded",
  "result": { "message_id": "...", "inbox_id": "...", "status": "sent" },
  "message": "This logical request was already processed. ..."
}`,
  webhookPayload: `POST /your/webhook HTTP/1.1
Content-Type: application/json
MCPEmails-Event-Id: evt_...
MCPEmails-Event-Type: message.received
MCPEmails-Signature: t=1792843200,v1=5f2b...

{
  "id": "evt_...",
  "type": "message.received",
  "created_at": "2026-10-24T09:20:00.000Z",
  "workspace_id": "...",
  "inbox_id": "...",
  "folder": "INBOX",
  "count": 1,
  "message_ids": ["..."]
}`,
  webhookVerify: `import crypto from 'node:crypto';

// rawBody: the request body exactly as received, before JSON.parse.
export function verifyMcpemailsSignature(rawBody, header, secret, toleranceSeconds = 300) {
  const parts = Object.fromEntries(
    String(header ?? '').split(',').map((part) => part.trim().split('=')),
  );
  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(\`\${parts.t}.\${rawBody}\`)
    .digest();
  const received = Buffer.from(parts.v1 ?? '', 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}`,
  claudeCode: `claude mcp add --transport http mcpemails https://mcpemails.com/api/mcp \\
  --header "Authorization: Bearer $MCPEMAILS_KEY"`,
  node: `// node agent.mjs  (Node 18 or later, MCPEMAILS_KEY in the environment)
const ENDPOINT = 'https://mcpemails.com/api/mcp';
let nextId = 1;

async function callTool(name, args) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: \`Bearer \${process.env.MCPEMAILS_KEY}\`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (res.status === 429) {
    const wait = Number(res.headers.get('Retry-After') ?? 1);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    return callTool(name, args);
  }
  const reply = await res.json();
  if (reply.error) throw new Error(\`\${reply.error.code}: \${reply.error.message}\`);
  if (reply.result.isError) throw new Error(reply.result.content[0].text);
  return reply.result.structuredContent;
}

const inbox = 'you@example.com';
let offset = 0;
do {
  const page = await callTool('email_read', { action: 'list', inbox, unread: true, limit: 50, offset });
  for (const m of page.messages) console.log(m.id, m.from?.email, m.subject);
  offset = page.has_more ? page.next_offset : null;
} while (offset !== null);`,
  n8nBody: `{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "email_read",
    "arguments": {
      "action": "read",
      "inbox_id": "{{ $json.body.inbox_id }}",
      "message_id": "{{ $json.body.message_ids[0] }}"
    }
  }
}`,
  openclaw: `{
  "mcp": {
    "servers": {
      "mcpemails": {
        "url": "https://mcpemails.com/api/mcp",
        "transport": "streamable-http",
        "headers": { "Authorization": "Bearer mcpe_YOUR_KEY_HERE" }
      }
    }
  }
}`,
};

const en = {
  meta: {
    title: 'Email API for developers: MCPEmails HTTP guide',
    description:
      'Call MCPEmails from scripts, n8n and your own agents: API keys and scopes, JSON-RPC calls with curl, pagination, idempotency, rate limits and signed webhooks.',
  },
  breadcrumb: 'Developer guide',
  eyebrow: 'Docs',
  title: 'Build on MCPEmails',
  lead:
    'Everything an MCP client does, a script can do with plain HTTPS. One endpoint, one API key, JSON in and JSON out. This guide covers authentication, the three calls you need, errors, retries, limits and webhooks for new mail.',
  toc: 'On this page',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'The endpoint',
      blocks: [
        { p: 'Every request is a JSON-RPC 2.0 `POST` to `https://mcpemails.com/api/mcp`. This is the same endpoint claude.ai, ChatGPT and other MCP clients use, with the same tools and the same permissions, so a script and a chat assistant see one product.' },
        {
          items: [
            'Send `Content-Type: application/json` and `Accept: application/json`. The answer is one JSON object.',
            'The server keeps no session. There is nothing to open or close, and every request carries its own `Authorization` header.',
            'Successful tool results carry a typed `structuredContent` object, so you never have to parse prose. The same data is in `content[0].text` as a JSON string.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: 'Authentication',
      blocks: [
        { h3: 'API keys' },
        {
          items: [
            'Create a key in the dashboard under **API keys** → **New key**. Name it after the script or workflow that will use it.',
            'A key is `mcpe_` followed by 64 hex characters. It is shown once, when you create it, and only a hash is stored. Copy it then; a lost key cannot be recovered, only replaced.',
            'Send it on every request as `Authorization: Bearer mcpe_...`. Never put a key in a URL or a query string.',
            'Every plan can create as many keys as it needs. Use one key per script or workflow, so you can revoke one without touching the others.',
            'Revoking a key on the **API keys** page ends access immediately.',
          ],
        },
        { h3: 'Scopes' },
        { p: 'Each key holds only the permissions you tick when you create it. You can change them later with **Edit access**, and the change applies to the next call without reconnecting.' },
        {
          table: {
            head: ['Scope', 'Allows'],
            rows: [
              ['`read:email`', 'List, read and search messages, download attachments, list inboxes and folders.'],
              ['`search:email`', 'Kept for older keys. Search is covered by `read:email`.'],
              ['`send:email`', 'Send, reply and forward.'],
              ['`manage:drafts`', 'Create, update and delete drafts. Sending a draft also needs `send:email`.'],
              ['`manage:folders`', 'Move, copy, flag and archive messages; create, rename and delete folders; save files to Google Drive or OneDrive.'],
              ['`delete:email`', 'Delete and bulk-delete messages. Also needed to move mail to Trash or delete a folder that still holds mail.'],
              ['`manage:contacts`', 'Search contacts from your recent mail and connected address books.'],
              ['`schedule:email`', 'Schedule sends and manage scheduled emails.'],
              ['`manage:automations`', 'Create rules that run on a schedule with nobody watching.'],
            ],
          },
        },
        { p: 'Start with `read:email` and add a write scope only when the workflow needs it. A call outside the key\'s scopes is refused before we contact your mail server. A key never reaches past its owner\'s access: on a company mailbox where they have Can read, it cannot send.' },
        { h3: 'Inbox access' },
        { p: 'By default a key reaches every inbox its creator can use: company mailboxes and their own personal ones. To pin it to some of them, open **Edit access** on the key and choose the inboxes under **Inbox access**. The limit is checked on every call, so a key pinned to the support inbox cannot read the finance one, whatever the request says.' },
        { h3: 'OAuth for connector apps' },
        { p: 'Apps that people connect themselves, such as claude.ai, ChatGPT and other MCP clients, sign in with OAuth instead of a key: dynamic client registration, authorization code with PKCE, and a consent screen where the user picks the scopes and inboxes. See [OAuth connection](/docs#oauth). For your own scripts, servers and workflows, an API key is simpler.' },
      ],
    },
    {
      id: 'calls',
      h: 'The three calls',
      blocks: [
        { h3: '1. initialize (optional)' },
        { p: 'MCP clients start with `initialize`. A script can skip it, because the server keeps no session, but it is a cheap way to check that the key works and to read the server\'s instructions.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` returns every tool this key may call, with its description, its input schema and its output schema. Read it at startup instead of hardcoding tool names or arguments: the list is filtered by the key\'s scopes, and tools gain arguments over time.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'Call a tool by name with its arguments. Most tools take an `action` that picks what they do, such as `list`, `read` or `search` on `email_read`. Name the mailbox with `inbox` (its address) or `inbox_id`; `inbox_list` returns both.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: 'A successful result:' },
        { code: 'result', lang: 'json' },
        { p: 'The [tool reference](/docs#tools) describes each tool, and the [curl guide](/docs/curl) has more examples.' },
      ],
    },
    {
      id: 'errors',
      h: 'Errors',
      blocks: [
        { p: 'There are two kinds. A request that could not run at all comes back as a JSON-RPC `error` with an HTTP status. A request that reached a tool and was refused by it comes back as a normal `result` with `isError: true`, so an AI model reads the reason. Branch on `data.error_code` or the `_meta` code, not on the message text.' },
        {
          table: {
            head: ['Response', 'When', 'What to do'],
            rows: [
              ['HTTP 401, `-32001`', 'Missing, malformed, revoked or expired key.', 'Fix the `Authorization` header or create a new key. Retrying will not help.'],
              ['HTTP 403, `-32004`, `insufficient_scope`', 'The key lacks a scope this tool action needs. `data.required_scopes` lists what would allow it.', 'Add the scope with **Edit access**, or use another key.'],
              ['HTTP 429, `-32003`, `rate_limit_exceeded`', 'Too many requests. `data.window` says which window filled up.', 'Wait `Retry-After` seconds (also in `data.retry_after`), then retry the same request.'],
              ['`-32602`', 'Unknown tool name. `data.available_tools` lists the names this key can call.', 'Use a name from `tools/list`.'],
              ['`isError: true`, `invalid_arguments`', 'The arguments failed the tool\'s schema. Nothing ran. The text names each bad argument, and when an argument name was guessed, it names the one that exists.', 'Fix the arguments. The same arguments are rejected the same way.'],
              ['`isError: true`, `usage_limit_reached`', 'A Free workspace used its monthly email actions.', 'Wait for the reset date in `_meta`, or upgrade. Paid plans have unlimited email actions.'],
              ['`isError: true`, `chat_confirmation_required`', 'The inbox is set to **Confirm in chat**. Nothing was sent.', 'Repeat the identical call with the `confirmation` code from `_meta`, 5 seconds to 30 minutes later. See [Send approval](/docs/api#approval).'],
              ['`isError: true`, `reply_collision`', 'On a shared mailbox, a teammate answered the same conversation in the last 24 hours. Nothing was sent.', 'Repeat the same call with `send_anyway: true` if the reply should still go out.'],
              ['`isError: true`, other', 'The tool ran and failed: message not found, provider refused, invalid recipient and so on.', 'Read `content[0].text`. It says what happened and whether anything was sent.'],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'Pagination',
      blocks: [
        { p: 'Every list and search result ends with the same four fields:' },
        {
          items: [
            '`has_more`: true when another page exists. Only `has_more: false` means you have seen everything.',
            '`next_offset`: pass it back as `offset`, with every other argument unchanged, to get the next page. It is `null` when `has_more` is false.',
            '`total`: the number of matches, or `null` when the provider cannot count them. It never contradicts the page you are holding.',
            '`total_is_estimate`: true when `total` is an estimate or a floor rather than an exact count.',
          ],
        },
        { p: 'Long message bodies are windowed the same way: when `body_truncated` is true, read again with `body_next_offset` as `body_offset`.' },
      ],
    },
    {
      id: 'idempotency',
      h: 'Retries and idempotency keys',
      blocks: [
        { p: 'A dropped connection after a send leaves you not knowing whether the mail went out. Pass an `idempotency_key` and retry with the same key: the work runs once.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            'Accepted on sends, replies, forwards, scheduled sends, draft writes and mailbox changes such as move, flag and delete. `tools/list` shows `idempotency_key` in the input schema of every tool that takes it.',
            'Up to 200 characters. Use something from your own system, such as an order number and an event name.',
            'Keys are scoped to the API key that sent them, and remembered for 24 hours.',
            'A retry with the same key and the same arguments does not run again. It returns `idempotent_replay: true`, the original `status`, and the original outcome in `result`, including the `message_id` you may have lost.',
            'The same key with different arguments is refused with `idempotency_key_conflict`. Use a new key for a new operation.',
            'A retry while the first call is still running returns `status: "processing"`. Retry shortly.',
            'When the mail provider refused a send before accepting it, nothing was sent and the key is released, so the identical retry really sends.',
            'When the outcome is uncertain, the replay says `status: "unknown"`. Check Sent before sending again under a new key.',
            'To ask whether a send went out, call `email_read` with `action: "send_status"` and the `idempotency_key` you used, or the `send_id` from the send\'s result. It reads our records only and never sends. The answer has a `status` such as `sent`, `held`, `scheduled`, `failed` or `not_found`, and `safe_to_send_again`.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: 'Send approval',
      blocks: [
        { p: 'Each inbox has a sending rule, set in the dashboard under **Inboxes** → the inbox → **Sending rule**. It decides what a send from your script returns.' },
        {
          items: [
            '**Send automatically**: the send goes out and the result carries its `message_id`.',
            '**Review before sending**: the send returns `status: "pending_approval"` with an `approval_id` and a `review_url`. Nothing has left. It goes out when a signed-in person approves it: on the **Approvals** page, from the approval email, or in the MCPEmails phone app. An API key can never approve.',
            '**Confirm in chat**: the first call is refused with `isError: true` and `chat_confirmation_required`, and nothing is sent. `_meta["com.mcpemails/chat_confirmation"]` carries a `confirmation` code. Repeat the identical call with that code as `confirmation`, at least 5 seconds and at most 30 minutes later. A changed message needs a new code. This rule is meant for chat assistants; an unattended script should use one of the other two.',
          ],
        },
        { p: 'A send can also come back as `pending_approval` from an inbox set to **Send automatically**: when the same message has gone to many recipients within an hour, or when a Business workspace only allows certain recipient domains. The result then carries `hold_reason`. Do not send a held message again; a retry with the same `idempotency_key` reports the same approval instead of creating a second one.' },
        { p: 'A held send expires after 1 day unless the workspace chose 3, 7 or 14 days, and then nothing is sent. Sending rules work on every plan. On a shared mailbox, a reply to a conversation a teammate answered in the last 24 hours is refused with `reply_collision`; repeat it with `send_anyway: true` to send it.' },
      ],
    },
    {
      id: 'rate-limits',
      h: 'Rate limits',
      blocks: [
        { p: 'Each plan has a per-minute ceiling for the whole workspace. A single key can use the plan\'s full per-minute limit; several keys share it.' },
        { planTable: true },
        {
          items: [
            '`tools/call` responses carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (in seconds) for whichever window is closer to full, so a client can pace itself before it hits the limit.',
            'Each key also has hourly and daily windows. A 429 names the window that filled up in `data.window`.',
            'A 429 carries `Retry-After` in seconds. Wait that long, then retry the same request.',
            'Free includes a monthly allowance of email actions. Paid plans have unlimited email actions and no per-call charge.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: 'Webhooks for new mail',
      blocks: [
        { p: 'On Pro and Business, MCPEmails can POST to your URL when mail arrives in an inbox, so a workflow starts on new mail instead of polling. Create an endpoint on the **API keys** page under **Webhooks** → **Add webhook**, choose its inboxes, and copy the signing secret, which is shown once. A workspace can have up to 10 endpoints, watching up to 25 inboxes between them. The URL must be HTTPS, on port 443 or 8443. Use the test button to send a signed `ping` event.' },
        { h3: 'The event' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` is `message.received`. `message_ids` lists the new messages in that inbox\'s `INBOX` folder, up to 10 per event; `count` is how many arrived, which can be more.',
            'By default the payload carries ids only, no content. An endpoint set to include headers also gets a `messages` list with the `id`, `from` and `subject` of each message. When the headers could not be read, the event carries ids only and `headers_omitted: true`.',
            'Fetch the message with `email_read` (`action: "read"`, the `inbox_id` and a `message_id`) using an API key. That key\'s scopes and inbox access apply as usual.',
            'Delivery is usually within about two minutes of the message arriving. Inboxes are checked on a schedule, so this is not instant.',
          ],
        },
        { h3: 'Verify the signature' },
        { p: 'Every delivery carries `MCPEmails-Signature: t=<unix seconds>,v1=<hex>`, where `v1` is the HMAC-SHA256 of the timestamp, a dot and the raw request body, keyed with the endpoint\'s secret. The key is the whole secret as shown, `whsec_` prefix included. Recompute the signature over the raw body, compare in constant time, and reject a timestamp more than five minutes old.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: 'Retries' },
        {
          items: [
            'Answer with any 2xx status within 10 seconds. Anything else counts as a failure, including a redirect, which is not followed.',
            'A failed delivery is retried after 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours and 24 hours. Each retry is signed again with a fresh timestamp.',
            'An endpoint that has failed for 24 hours, or 50 times in a row, is disabled and the workspace owner is told by email. You can turn it back on from the dashboard.',
            'Use `MCPEmails-Event-Id` to ignore a delivery you have already processed. A retry carries the same event id.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'Recipes',
      blocks: [
        { h3: 'n8n: run a workflow on new mail' },
        {
          items: [
            'Add a **Webhook** trigger node with HTTP method `POST`, and register its production URL as a webhook endpoint in the MCPEmails dashboard.',
            'Add an **HTTP Request** node: method `POST`, URL `https://mcpemails.com/api/mcp`, authentication **Generic Credential Type** → **Header Auth** with name `Authorization` and value `Bearer mcpe_...`.',
            'Turn on **Send Body**, choose **JSON**, and use the body below to read the new message. The next nodes get the message in `result.structuredContent`.',
            'To check the signature in n8n, enable **Raw Body** on the Webhook node and run the verification above in a **Code** node. On self-hosted n8n, allow the crypto module with `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'For an AI Agent node that reads and sends mail itself, see the [n8n guide](/docs/n8n).' },
        { h3: 'Claude Code' },
        { p: 'Add the server with a key in a header. This suits headless machines and CI, where there is no browser for the OAuth sign-in:' },
        { code: 'claudeCode', lang: 'bash' },
        { p: 'The [Claude Code guide](/docs/claude-code) covers the OAuth sign-in and the scope choices.' },
        { h3: 'A short Node script' },
        { p: 'Lists every unread message in one inbox, page by page, and waits out a 429:' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw signs in with OAuth by default; the [OpenClaw guide](/docs/openclaw) walks through it. To use a scoped key instead, put it in the server entry\'s `headers` map and leave `auth` unset, because OpenClaw ignores a static `Authorization` header on an entry set to OAuth.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['Plan', 'Requests per minute', 'Webhooks'],
    yes: 'Yes',
    no: 'No',
  },
  cta: {
    title: 'Start with one inbox, free',
    sub: 'Create a key, call tools/list, and see your own mail come back as JSON.',
    button: 'Get started',
    pricing: 'See pricing',
    developers: 'Why developers use MCPEmails',
  },
};

const nb = {
  meta: {
    title: 'E-post-API for utviklere: MCPEmails HTTP-guide',
    description:
      'Kall MCPEmails fra skript, n8n og egne agenter: API-nøkler og omfang, JSON-RPC med curl, feil, paginering, hastighetsgrenser og signerte webhooks.',
  },
  breadcrumb: 'Utviklerguide',
  eyebrow: 'Dokumentasjon',
  title: 'Bygg på MCPEmails',
  lead:
    'Alt en MCP-klient gjør, kan et skript gjøre over vanlig HTTPS. Ett endepunkt, én API-nøkkel, JSON inn og JSON ut. Denne guiden dekker autentisering, de tre kallene du trenger, feil, nye forsøk, grenser og webhooks for ny e-post.',
  toc: 'På denne siden',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'Endepunktet',
      blocks: [
        { p: 'Hver forespørsel er en JSON-RPC 2.0 `POST` til `https://mcpemails.com/api/mcp`. Dette er samme endepunkt som claude.ai, ChatGPT og andre MCP-klienter bruker, med de samme verktøyene og de samme tillatelsene, så et skript og en chatassistent ser ett og samme produkt.' },
        {
          items: [
            'Send `Content-Type: application/json` og `Accept: application/json`. Svaret er ett JSON-objekt.',
            'Serveren holder ingen sesjon. Det er ingenting å åpne eller lukke, og hver forespørsel bærer sin egen `Authorization`-header.',
            'Vellykkede verktøyresultater har et typet `structuredContent`-objekt, så du slipper å tolke prosa. De samme dataene ligger i `content[0].text` som en JSON-streng.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: 'Autentisering',
      blocks: [
        { h3: 'API-nøkler' },
        {
          items: [
            'Opprett en nøkkel i dashbordet under **API-nøkler** → **Ny nøkkel**. Gi den navn etter skriptet eller arbeidsflyten som skal bruke den.',
            'En nøkkel er `mcpe_` etterfulgt av 64 heksadesimale tegn. Den vises én gang, når du oppretter den, og bare en hash lagres. Kopier den da; en mistet nøkkel kan ikke gjenopprettes, bare erstattes.',
            'Send den med hver forespørsel som `Authorization: Bearer mcpe_...`. Legg aldri en nøkkel i en URL eller en query-streng.',
            'Alle planer kan opprette så mange nøkler de trenger. Bruk én nøkkel per skript eller arbeidsflyt, så kan du trekke tilbake én uten å røre de andre.',
            'Å trekke tilbake en nøkkel på siden **API-nøkler** avslutter tilgangen umiddelbart.',
          ],
        },
        { h3: 'Omfang' },
        { p: 'Hver nøkkel har bare de tillatelsene du huker av når du oppretter den. Du kan endre dem senere med **Rediger tilgang**, og endringen gjelder fra neste kall uten å koble til på nytt.' },
        {
          table: {
            head: ['Omfang', 'Tillater'],
            rows: [
              ['`read:email`', 'Liste, lese og søke i meldinger, laste ned vedlegg, liste innbokser og mapper.'],
              ['`search:email`', 'Beholdt for eldre nøkler. Søk dekkes av `read:email`.'],
              ['`send:email`', 'Sende, svare og videresende.'],
              ['`manage:drafts`', 'Opprette, oppdatere og slette utkast. Å sende et utkast krever også `send:email`.'],
              ['`manage:folders`', 'Flytte, kopiere, flagge og arkivere meldinger; opprette, gi nytt navn til og slette mapper; lagre filer i Google Drive eller OneDrive.'],
              ['`delete:email`', 'Slette og masseslette meldinger. Trengs også for å flytte e-post til papirkurven eller slette en mappe som fortsatt inneholder e-post.'],
              ['`manage:contacts`', 'Søke etter kontakter i nylig e-post og tilkoblede adressebøker.'],
              ['`schedule:email`', 'Planlegge sendinger og håndtere planlagte e-poster.'],
              ['`manage:automations`', 'Opprette regler som kjører etter en tidsplan uten at noen følger med.'],
            ],
          },
        },
        { p: 'Start med `read:email` og legg til et skriveomfang bare når arbeidsflyten trenger det. Et kall utenfor nøkkelens omfang avvises før vi kontakter e-postserveren din. En nøkkel når aldri lenger enn eierens tilgang: på en firmapostkasse der eieren har Kan lese, kan den ikke sende.' },
        { h3: 'Innbokstilgang' },
        { p: 'En nøkkel når som standard alle innbokser den som opprettet den, kan bruke: firmapostkasser og egne personlige postkasser. For å låse den til noen av dem, åpne **Rediger tilgang** på nøkkelen og velg innboksene under **Innbokstilgang**. Begrensningen sjekkes på hvert kall, så en nøkkel låst til support-innboksen kan ikke lese økonomi-innboksen, uansett hva forespørselen sier.' },
        { h3: 'OAuth for koblingsapper' },
        { p: 'Apper som folk kobler til selv, som claude.ai, ChatGPT og andre MCP-klienter, logger inn med OAuth i stedet for en nøkkel: dynamisk klientregistrering, autorisasjonskode med PKCE og en samtykkeskjerm der brukeren velger omfang og innbokser. Se [OAuth-tilkobling](/docs#oauth). For dine egne skript, servere og arbeidsflyter er en API-nøkkel enklere.' },
      ],
    },
    {
      id: 'calls',
      h: 'De tre kallene',
      blocks: [
        { h3: '1. initialize (valgfritt)' },
        { p: 'MCP-klienter starter med `initialize`. Et skript kan hoppe over det, siden serveren ikke holder noen sesjon, men det er en billig måte å sjekke at nøkkelen virker og lese serverens instruksjoner.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` returnerer alle verktøyene denne nøkkelen kan kalle, med beskrivelse, inndataskjema og utdataskjema. Les den ved oppstart i stedet for å hardkode verktøynavn eller argumenter: listen filtreres etter nøkkelens omfang, og verktøy får nye argumenter over tid.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'Kall et verktøy ved navn med argumentene. De fleste verktøy tar en `action` som bestemmer hva de gjør, som `list`, `read` eller `search` på `email_read`. Oppgi postboksen med `inbox` (adressen) eller `inbox_id`; `inbox_list` returnerer begge.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: 'Et vellykket resultat:' },
        { code: 'result', lang: 'json' },
        { p: '[Verktøyreferansen](/docs#tools) beskriver hvert verktøy, og [curl-guiden](/docs/curl) har flere eksempler.' },
      ],
    },
    {
      id: 'errors',
      h: 'Feil',
      blocks: [
        { p: 'Det finnes to typer. En forespørsel som ikke kunne kjøre i det hele tatt kommer tilbake som en JSON-RPC `error` med en HTTP-status. En forespørsel som nådde et verktøy og ble avvist av det kommer tilbake som et vanlig `result` med `isError: true`, slik at en AI-modell kan lese årsaken. Forgren på `data.error_code` eller `_meta`-koden, ikke på meldingsteksten.' },
        {
          table: {
            head: ['Svar', 'Når', 'Hva du gjør'],
            rows: [
              [
                'HTTP 401, `-32001`',
                'Manglende, feilformet, tilbakekalt eller utløpt nøkkel.',
                'Rett `Authorization`-headeren eller opprett en ny nøkkel. Nye forsøk hjelper ikke.',
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                'Nøkkelen mangler et omfang denne verktøyhandlingen krever. `data.required_scopes` lister hva som ville tillatt den.',
                'Legg til omfanget med **Rediger tilgang**, eller bruk en annen nøkkel.',
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                'For mange forespørsler. `data.window` sier hvilket vindu som ble fullt.',
                'Vent `Retry-After` sekunder (også i `data.retry_after`), og send så samme forespørsel på nytt.',
              ],
              [
                '`-32602`',
                'Ukjent verktøynavn. `data.available_tools` lister navnene denne nøkkelen kan kalle.',
                'Bruk et navn fra `tools/list`.',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                'Argumentene besto ikke verktøyets skjema. Ingenting kjørte. Teksten navngir hvert ugyldige argument, og når et argumentnavn var gjettet, navngir den det som finnes.',
                'Rett argumentene. De samme argumentene avvises på samme måte.',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                'Et Gratis-arbeidsområde har brukt opp månedens e-posthandlinger.',
                'Vent til tilbakestillingsdatoen i `_meta`, eller oppgrader. Betalte planer har ubegrensede e-posthandlinger.',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                'Innboksen er satt til **Bekreft i chatten**. Ingenting ble sendt.',
                'Gjenta det identiske kallet med `confirmation`-koden fra `_meta`, 5 sekunder til 30 minutter senere. Se [Godkjenning av sending](/docs/api#approval).',
              ],
              [
                '`isError: true`, `reply_collision`',
                'I en delt postkasse svarte en kollega på den samme samtalen i løpet av de siste 24 timene. Ingenting ble sendt.',
                'Gjenta det samme kallet med `send_anyway: true` hvis svaret likevel skal sendes.',
              ],
              [
                '`isError: true`, annet',
                'Verktøyet kjørte og feilet: melding ikke funnet, leverandøren avviste, ugyldig mottaker og så videre.',
                'Les `content[0].text`. Den sier hva som skjedde og om noe ble sendt.',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'Paginering',
      blocks: [
        { p: 'Hvert liste- og søkeresultat slutter med de samme fire feltene:' },
        {
          items: [
            '`has_more`: true når det finnes en side til. Bare `has_more: false` betyr at du har sett alt.',
            '`next_offset`: send den tilbake som `offset`, med alle andre argumenter uendret, for å få neste side. Den er `null` når `has_more` er false.',
            '`total`: antall treff, eller `null` når leverandøren ikke kan telle dem. Den motsier aldri siden du holder.',
            '`total_is_estimate`: true når `total` er et estimat eller et minimum og ikke et nøyaktig antall.',
          ],
        },
        { p: 'Lange meldingstekster deles opp på samme måte: når `body_truncated` er true, les igjen med `body_next_offset` som `body_offset`.' },
      ],
    },
    {
      id: 'idempotency',
      h: 'Nye forsøk og idempotensnøkler',
      blocks: [
        { p: 'En tilkobling som brytes etter en sending lar deg ikke vite om e-posten gikk ut. Send med en `idempotency_key` og prøv igjen med samme nøkkel: arbeidet kjører én gang.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            'Godtas på sendinger, svar, videresendinger, planlagte sendinger, utkastskriving og postboksendringer som flytting, flagging og sletting. `tools/list` viser `idempotency_key` i inndataskjemaet til hvert verktøy som tar den.',
            'Opptil 200 tegn. Bruk noe fra ditt eget system, som et ordrenummer og et hendelsesnavn.',
            'Nøklene er knyttet til API-nøkkelen som sendte dem, og huskes i 24 timer.',
            'Et nytt forsøk med samme nøkkel og samme argumenter kjører ikke igjen. Det returnerer `idempotent_replay: true`, den opprinnelige `status` og det opprinnelige utfallet i `result`, inkludert `message_id` du kan ha mistet.',
            'Samme nøkkel med andre argumenter avvises med `idempotency_key_conflict`. Bruk en ny nøkkel for en ny operasjon.',
            'Et nytt forsøk mens det første kallet fortsatt kjører returnerer `status: "processing"`. Prøv igjen om kort tid.',
            'Når e-postleverandøren avviste en sending før den ble godtatt, ble ingenting sendt og nøkkelen frigis, så det identiske nye forsøket sender faktisk.',
            'Når utfallet er usikkert, sier gjentakelsen `status: "unknown"`. Sjekk Sendt før du sender igjen under en ny nøkkel.',
            'For å spørre om en sending gikk ut, kaller du `email_read` med `action: "send_status"` og den `idempotency_key` du brukte, eller `send_id` fra resultatet av sendingen. Kallet leser bare våre egne registreringer og sender aldri noe. Svaret har en `status`, for eksempel `sent`, `held`, `scheduled`, `failed` eller `not_found`, og `safe_to_send_again`.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: 'Godkjenning av sending',
      blocks: [
        {
          p: 'Hver innboks har en senderegel, som du angir i dashbordet under **Innbokser** → innboksen → **Senderegel**. Den avgjør hva en sending fra skriptet ditt returnerer.',
        },
        {
          items: [
            '**Send automatisk**: sendingen går ut, og resultatet inneholder `message_id`.',
            '**Se gjennom før sending**: sendingen returnerer `status: "pending_approval"` med en `approval_id` og en `review_url`. Ingenting har gått ut. Den sendes når en innlogget person godkjenner den: på siden **Godkjenninger**, fra godkjennings-e-posten eller i MCPEmails-appen på mobilen. En API-nøkkel kan aldri godkjenne.',
            '**Bekreft i chatten**: det første kallet avvises med `isError: true` og `chat_confirmation_required`, og ingenting sendes. `_meta["com.mcpemails/chat_confirmation"]` inneholder en `confirmation`-kode. Gjenta det identiske kallet med den koden som `confirmation`, minst 5 sekunder og høyst 30 minutter senere. En endret melding trenger en ny kode. Denne regelen er laget for chat-assistenter; et skript uten tilsyn bør bruke en av de to andre.',
          ],
        },
        {
          p: 'En sending kan også komme tilbake som `pending_approval` fra en innboks satt til **Send automatisk**: når den samme meldingen har gått til mange mottakere i løpet av en time, eller når et Business-arbeidsområde bare tillater visse mottakerdomener. Resultatet inneholder da `hold_reason`. Ikke send en tilbakeholdt melding på nytt; et nytt forsøk med samme `idempotency_key` melder den samme godkjenningen i stedet for å opprette en ny.',
        },
        {
          p: 'En tilbakeholdt sending utløper etter 1 dag, med mindre arbeidsområdet har valgt 3, 7 eller 14 dager, og da sendes ingenting. Senderegler virker på alle planer. I en delt postkasse avvises et svar på en samtale en kollega har svart på de siste 24 timene, med `reply_collision`; gjenta det med `send_anyway: true` for å sende det.',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: 'Hastighetsgrenser',
      blocks: [
        { p: 'Hver plan har et tak per minutt for hele arbeidsområdet. En enkelt nøkkel kan bruke hele planens grense per minutt; flere nøkler deler den.' },
        { planTable: true },
        {
          items: [
            '`tools/call`-svar har `RateLimit-Limit`, `RateLimit-Remaining` og `RateLimit-Reset` (i sekunder) for det vinduet som er nærmest fullt, så en klient kan regulere tempoet før den treffer grensen.',
            'Hver nøkkel har også time- og døgnvinduer. En 429 navngir vinduet som ble fullt i `data.window`.',
            'En 429 har `Retry-After` i sekunder. Vent så lenge, og send så samme forespørsel på nytt.',
            'Gratis inkluderer en månedlig kvote med e-posthandlinger. Betalte planer har ubegrensede e-posthandlinger og ingen kostnad per kall.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: 'Webhooks for ny e-post',
      blocks: [
        { p: 'På Pro og Business kan MCPEmails sende en POST til din URL når e-post kommer inn i en innboks, så en arbeidsflyt starter på ny e-post i stedet for å polle. Opprett et endepunkt på siden **API-nøkler** under **Webhooks** → **Legg til webhook**, velg innboksene og kopier signeringsnøkkelen, som vises én gang. Et arbeidsområde kan ha opptil 10 endepunkter, som til sammen følger med på opptil 25 innbokser. URL-en må være HTTPS, på port 443 eller 8443. Bruk testknappen til å sende en signert `ping`-hendelse.' },
        { h3: 'Hendelsen' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` er `message.received`. `message_ids` lister de nye meldingene i innboksens `INBOX`-mappe, opptil 10 per hendelse; `count` er hvor mange som kom, og kan være flere.',
            'Som standard inneholder nyttelasten bare id-er, ikke innhold. Et endepunkt satt til å inkludere headere får også en `messages`-liste med `id`, `from` og `subject` for hver melding. Når headerne ikke kunne leses, inneholder hendelsen bare id-er og `headers_omitted: true`.',
            'Hent meldingen med `email_read` (`action: "read"`, `inbox_id` og en `message_id`) med en API-nøkkel. Nøkkelens omfang og innbokstilgang gjelder som vanlig.',
            'Levering skjer vanligvis innen rundt to minutter etter at meldingen kom. Innbokser sjekkes etter en tidsplan, så dette er ikke umiddelbart.',
          ],
        },
        { h3: 'Verifiser signaturen' },
        { p: 'Hver levering har `MCPEmails-Signature: t=<unix-sekunder>,v1=<hex>`, der `v1` er HMAC-SHA256 av tidsstempelet, et punktum og den rå forespørselskroppen, med endepunktets hemmelighet som nøkkel. Nøkkelen er hele hemmeligheten slik den vises, `whsec_`-prefikset inkludert. Beregn signaturen på nytt over den rå kroppen, sammenlign i konstant tid, og avvis et tidsstempel som er mer enn fem minutter gammelt.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: 'Nye forsøk' },
        {
          items: [
            'Svar med en hvilken som helst 2xx-status innen 10 sekunder. Alt annet regnes som en feil, inkludert en omdirigering, som ikke følges.',
            'En mislykket levering prøves igjen etter 1 minutt, 5 minutter, 30 minutter, 2 timer, 6 timer og 24 timer. Hvert nytt forsøk signeres på nytt med et ferskt tidsstempel.',
            'Et endepunkt som har feilet i 24 timer, eller 50 ganger på rad, deaktiveres, og eieren av arbeidsområdet får beskjed på e-post. Du kan slå det på igjen fra dashbordet.',
            'Bruk `MCPEmails-Event-Id` til å ignorere en levering du allerede har behandlet. Et nytt forsøk har samme hendelses-id.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'Oppskrifter',
      blocks: [
        { h3: 'n8n: kjør en arbeidsflyt på ny e-post' },
        {
          items: [
            'Legg til en **Webhook**-triggernode med HTTP-metode `POST`, og registrer produksjons-URL-en som et webhook-endepunkt i MCPEmails-dashbordet.',
            'Legg til en **HTTP Request**-node: metode `POST`, URL `https://mcpemails.com/api/mcp`, autentisering **Generic Credential Type** → **Header Auth** med navn `Authorization` og verdi `Bearer mcpe_...`.',
            'Slå på **Send Body**, velg **JSON**, og bruk kroppen nedenfor til å lese den nye meldingen. De neste nodene får meldingen i `result.structuredContent`.',
            'For å sjekke signaturen i n8n, aktiver **Raw Body** på Webhook-noden og kjør verifiseringen over i en **Code**-node. På selvdriftet n8n, tillat crypto-modulen med `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'For en AI Agent-node som leser og sender e-post selv, se [n8n-guiden](/docs/n8n).' },
        { h3: 'Claude Code' },
        { p: 'Legg til serveren med en nøkkel i en header. Det passer for hodeløse maskiner og CI, der det ikke finnes noen nettleser for OAuth-innloggingen:' },
        { code: 'claudeCode', lang: 'bash' },
        { p: '[Claude Code-guiden](/docs/claude-code) dekker OAuth-innloggingen og valget av omfang.' },
        { h3: 'Et kort Node-skript' },
        { p: 'Lister alle uleste meldinger i én innboks, side for side, og venter ut en 429:' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw logger inn med OAuth som standard; [OpenClaw-guiden](/docs/openclaw) går gjennom det. For å bruke en avgrenset nøkkel i stedet, legg den i serveroppføringens `headers`-map og la `auth` stå tom, fordi OpenClaw ignorerer en statisk `Authorization`-header på en oppføring satt til OAuth.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['Plan', 'Forespørsler per minutt', 'Webhooks'],
    yes: 'Ja',
    no: 'Nei',
  },
  cta: {
    title: 'Start med én innboks, gratis',
    sub: 'Opprett en nøkkel, kall tools/list, og se din egen e-post komme tilbake som JSON.',
    button: 'Kom i gang',
    pricing: 'Se priser',
    developers: 'Hvorfor utviklere bruker MCPEmails',
  },
};

const es = {
  meta: {
    title: 'API de correo para desarrolladores: guía HTTP de MCPEmails',
    description:
      'Llama a MCPEmails desde scripts, n8n y tus agentes: claves de API con ámbitos, JSON-RPC con curl, errores, paginación, idempotencia y webhooks firmados.',
  },
  breadcrumb: 'Guía para desarrolladores',
  eyebrow: 'Documentación',
  title: 'Construye sobre MCPEmails',
  lead:
    'Todo lo que hace un cliente MCP, un script puede hacerlo con HTTPS normal. Un endpoint, una clave de API, JSON de entrada y JSON de salida. Esta guía cubre la autenticación, las tres llamadas que necesitas, los errores, los reintentos, los límites y los webhooks para el correo nuevo.',
  toc: 'En esta página',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'El endpoint',
      blocks: [
        { p: 'Cada solicitud es un `POST` JSON-RPC 2.0 a `https://mcpemails.com/api/mcp`. Es el mismo endpoint que usan claude.ai, ChatGPT y otros clientes MCP, con las mismas herramientas y los mismos permisos, así que un script y un asistente de chat ven un único producto.' },
        {
          items: [
            'Envía `Content-Type: application/json` y `Accept: application/json`. La respuesta es un único objeto JSON.',
            'El servidor no mantiene sesión. No hay nada que abrir ni cerrar, y cada solicitud lleva su propia cabecera `Authorization`.',
            'Los resultados correctos de las herramientas llevan un objeto `structuredContent` tipado, así que nunca tienes que interpretar prosa. Los mismos datos están en `content[0].text` como cadena JSON.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: 'Autenticación',
      blocks: [
        { h3: 'Claves de API' },
        {
          items: [
            'Crea una clave en el panel, en **Claves de API** → **Nueva clave**. Ponle el nombre del script o flujo de trabajo que la usará.',
            'Una clave es `mcpe_` seguido de 64 caracteres hexadecimales. Se muestra una sola vez, al crearla, y solo se guarda un hash. Cópiala entonces; una clave perdida no se puede recuperar, solo sustituir.',
            'Envíala en cada solicitud como `Authorization: Bearer mcpe_...`. Nunca pongas una clave en una URL ni en una query string.',
            'Todos los planes pueden crear tantas claves como necesiten. Usa una clave por script o flujo de trabajo, para poder revocar una sin tocar las demás.',
            'Revocar una clave en la página **Claves de API** corta el acceso de inmediato.',
          ],
        },
        { h3: 'Ámbitos' },
        { p: 'Cada clave tiene solo los permisos que marcas al crearla. Puedes cambiarlos después con **Editar acceso**, y el cambio se aplica en la siguiente llamada sin volver a conectar.' },
        {
          table: {
            head: ['Ámbito', 'Permite'],
            rows: [
              ['`read:email`', 'Listar, leer y buscar mensajes, descargar adjuntos, listar buzones y carpetas.'],
              ['`search:email`', 'Se conserva para claves antiguas. La búsqueda está cubierta por `read:email`.'],
              ['`send:email`', 'Enviar, responder y reenviar.'],
              ['`manage:drafts`', 'Crear, actualizar y eliminar borradores. Enviar un borrador también necesita `send:email`.'],
              ['`manage:folders`', 'Mover, copiar, marcar y archivar mensajes; crear, renombrar y eliminar carpetas; guardar archivos en Google Drive o OneDrive.'],
              ['`delete:email`', 'Eliminar mensajes, uno a uno o en bloque. También hace falta para mover correo a la papelera o eliminar una carpeta que aún tiene correo.'],
              ['`manage:contacts`', 'Buscar contactos en tu correo reciente y en las libretas de direcciones conectadas.'],
              ['`schedule:email`', 'Programar envíos y gestionar los correos programados.'],
              ['`manage:automations`', 'Crear reglas que se ejecutan según un horario sin que nadie las vigile.'],
            ],
          },
        },
        { p: 'Empieza con `read:email` y añade un ámbito de escritura solo cuando el flujo de trabajo lo necesite. Una llamada fuera de los ámbitos de la clave se rechaza antes de contactar con tu servidor de correo. Una clave nunca va más allá del acceso de su dueño: en un buzón de empresa donde tiene Puede leer, no puede enviar.' },
        { h3: 'Acceso a buzones' },
        { p: 'Por defecto una clave llega a todos los buzones que puede usar quien la creó: los buzones de empresa y sus propios buzones personales. Para fijarla a algunos, abre **Editar acceso** en la clave y elige los buzones en **Acceso a buzones**. El límite se comprueba en cada llamada, así que una clave fijada al buzón de soporte no puede leer el de finanzas, diga lo que diga la solicitud.' },
        { h3: 'OAuth para apps conectoras' },
        { p: 'Las apps que la gente conecta por su cuenta, como claude.ai, ChatGPT y otros clientes MCP, inician sesión con OAuth en lugar de con una clave: registro dinámico de cliente, código de autorización con PKCE y una pantalla de consentimiento donde el usuario elige los ámbitos y los buzones. Consulta [Conexión OAuth](/docs#oauth). Para tus propios scripts, servidores y flujos de trabajo, una clave de API es más sencilla.' },
      ],
    },
    {
      id: 'calls',
      h: 'Las tres llamadas',
      blocks: [
        { h3: '1. initialize (opcional)' },
        { p: 'Los clientes MCP empiezan con `initialize`. Un script puede saltárselo, porque el servidor no mantiene sesión, pero es una forma barata de comprobar que la clave funciona y de leer las instrucciones del servidor.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` devuelve todas las herramientas que esta clave puede llamar, con su descripción, su esquema de entrada y su esquema de salida. Léelo al arrancar en lugar de fijar nombres de herramientas o argumentos en el código: la lista se filtra por los ámbitos de la clave, y las herramientas ganan argumentos con el tiempo.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'Llama a una herramienta por su nombre con sus argumentos. La mayoría aceptan una `action` que decide qué hacen, como `list`, `read` o `search` en `email_read`. Indica el buzón con `inbox` (su dirección) o `inbox_id`; `inbox_list` devuelve ambos.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: 'Un resultado correcto:' },
        { code: 'result', lang: 'json' },
        { p: 'La [referencia de herramientas](/docs#tools) describe cada herramienta, y la [guía de curl](/docs/curl) tiene más ejemplos.' },
      ],
    },
    {
      id: 'errors',
      h: 'Errores',
      blocks: [
        { p: 'Hay dos tipos. Una solicitud que no pudo ejecutarse en absoluto vuelve como un `error` JSON-RPC con un estado HTTP. Una solicitud que llegó a una herramienta y fue rechazada por ella vuelve como un `result` normal con `isError: true`, para que un modelo de IA lea el motivo. Ramifica según `data.error_code` o el código de `_meta`, no según el texto del mensaje.' },
        {
          table: {
            head: ['Respuesta', 'Cuándo', 'Qué hacer'],
            rows: [
              [
                'HTTP 401, `-32001`',
                'Clave ausente, mal formada, revocada o caducada.',
                'Corrige la cabecera `Authorization` o crea una clave nueva. Reintentar no ayudará.',
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                'A la clave le falta un ámbito que esta acción de la herramienta necesita. `data.required_scopes` lista lo que la permitiría.',
                'Añade el ámbito con **Editar acceso**, o usa otra clave.',
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                'Demasiadas solicitudes. `data.window` indica qué ventana se llenó.',
                'Espera `Retry-After` segundos (también en `data.retry_after`) y repite la misma solicitud.',
              ],
              [
                '`-32602`',
                'Nombre de herramienta desconocido. `data.available_tools` lista los nombres que esta clave puede llamar.',
                'Usa un nombre de `tools/list`.',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                'Los argumentos no pasaron el esquema de la herramienta. No se ejecutó nada. El texto nombra cada argumento incorrecto y, cuando un nombre de argumento fue adivinado, indica el que existe.',
                'Corrige los argumentos. Los mismos argumentos se rechazan de la misma forma.',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                'Un espacio de trabajo Gratis ha agotado sus acciones de correo del mes.',
                'Espera a la fecha de reinicio en `_meta`, o mejora de plan. Los planes de pago tienen acciones de correo ilimitadas.',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                'El buzón está en **Confirmar en el chat**. No se envió nada.',
                'Repite la misma llamada con el código `confirmation` de `_meta`, entre 5 segundos y 30 minutos después. Consulta [Aprobación de envíos](/docs/api#approval).',
              ],
              [
                '`isError: true`, `reply_collision`',
                'En un buzón compartido, un compañero respondió a la misma conversación en las últimas 24 horas. No se envió nada.',
                'Repite la misma llamada con `send_anyway: true` si la respuesta debe salir igualmente.',
              ],
              [
                '`isError: true`, otro',
                'La herramienta se ejecutó y falló: mensaje no encontrado, el proveedor lo rechazó, destinatario inválido, etcétera.',
                'Lee `content[0].text`. Dice qué pasó y si se envió algo.',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'Paginación',
      blocks: [
        { p: 'Todo resultado de lista o búsqueda termina con los mismos cuatro campos:' },
        {
          items: [
            '`has_more`: true cuando existe otra página. Solo `has_more: false` significa que lo has visto todo.',
            '`next_offset`: pásalo de vuelta como `offset`, con todos los demás argumentos sin cambios, para obtener la página siguiente. Es `null` cuando `has_more` es false.',
            '`total`: el número de coincidencias, o `null` cuando el proveedor no puede contarlas. Nunca contradice la página que tienes.',
            '`total_is_estimate`: true cuando `total` es una estimación o un mínimo y no un recuento exacto.',
          ],
        },
        { p: 'Los cuerpos de mensaje largos se trocean de la misma manera: cuando `body_truncated` es true, vuelve a leer con `body_next_offset` como `body_offset`.' },
      ],
    },
    {
      id: 'idempotency',
      h: 'Reintentos y claves de idempotencia',
      blocks: [
        { p: 'Una conexión que se corta tras un envío te deja sin saber si el correo salió. Pasa una `idempotency_key` y reintenta con la misma clave: el trabajo se ejecuta una sola vez.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            'Se acepta en envíos, respuestas, reenvíos, envíos programados, escritura de borradores y cambios en el buzón como mover, marcar y eliminar. `tools/list` muestra `idempotency_key` en el esquema de entrada de cada herramienta que la acepta.',
            'Hasta 200 caracteres. Usa algo de tu propio sistema, como un número de pedido y un nombre de evento.',
            'Las claves están ligadas a la clave de API que las envió y se recuerdan durante 24 horas.',
            'Un reintento con la misma clave y los mismos argumentos no se ejecuta de nuevo. Devuelve `idempotent_replay: true`, el `status` original y el resultado original en `result`, incluido el `message_id` que quizá perdiste.',
            'La misma clave con argumentos distintos se rechaza con `idempotency_key_conflict`. Usa una clave nueva para una operación nueva.',
            'Un reintento mientras la primera llamada aún se ejecuta devuelve `status: "processing"`. Reintenta en breve.',
            'Cuando el proveedor de correo rechazó un envío antes de aceptarlo, no se envió nada y la clave se libera, así que el reintento idéntico sí envía.',
            'Cuando el resultado es incierto, la repetición dice `status: "unknown"`. Revisa Enviados antes de enviar otra vez con una clave nueva.',
            'Para saber si un envío salió, llama a `email_read` con `action: "send_status"` y la `idempotency_key` que usaste, o el `send_id` del resultado del envío. Solo lee nuestros registros y nunca envía. La respuesta trae un `status` como `sent`, `held`, `scheduled`, `failed` o `not_found`, y `safe_to_send_again`.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: 'Aprobación de envíos',
      blocks: [
        {
          p: 'Cada buzón tiene una regla de envío, que se ajusta en el panel en **Bandejas de entrada** → el buzón → **Regla de envío**. Decide qué devuelve un envío hecho desde tu script.',
        },
        {
          items: [
            '**Enviar automáticamente**: el envío sale y el resultado trae su `message_id`.',
            '**Revisar antes de enviar**: el envío devuelve `status: "pending_approval"` con un `approval_id` y una `review_url`. No ha salido nada. Sale cuando lo aprueba una persona con la sesión iniciada: en la página **Aprobaciones**, desde el correo de aprobación o en la app de MCPEmails para el teléfono. Una clave de API nunca puede aprobar.',
            '**Confirmar en el chat**: la primera llamada se rechaza con `isError: true` y `chat_confirmation_required`, y no se envía nada. `_meta["com.mcpemails/chat_confirmation"]` trae un código `confirmation`. Repite la misma llamada con ese código como `confirmation`, como mínimo 5 segundos y como máximo 30 minutos después. Un mensaje modificado necesita un código nuevo. Esta regla está pensada para asistentes de chat; un script desatendido debería usar una de las otras dos.',
          ],
        },
        {
          p: 'Un envío también puede volver como `pending_approval` desde un buzón en **Enviar automáticamente**: cuando el mismo mensaje ha ido a muchos destinatarios en una hora, o cuando un espacio de trabajo Business solo permite ciertos dominios de destinatario. El resultado trae entonces `hold_reason`. No vuelvas a enviar un mensaje retenido; un reintento con la misma `idempotency_key` informa de la misma aprobación en lugar de crear una segunda.',
        },
        {
          p: 'Un envío retenido caduca tras 1 día, salvo que el espacio de trabajo haya elegido 3, 7 o 14 días, y entonces no se envía nada. Las reglas de envío funcionan en todos los planes. En un buzón compartido, una respuesta a una conversación que un compañero respondió en las últimas 24 horas se rechaza con `reply_collision`; repítela con `send_anyway: true` para enviarla.',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: 'Límites de tasa',
      blocks: [
        { p: 'Cada plan tiene un tope por minuto para todo el espacio de trabajo. Una sola clave puede usar el límite por minuto completo del plan; varias claves lo comparten.' },
        { planTable: true },
        {
          items: [
            'Las respuestas de `tools/call` llevan `RateLimit-Limit`, `RateLimit-Remaining` y `RateLimit-Reset` (en segundos) para la ventana más cercana a llenarse, de modo que un cliente puede regular su ritmo antes de alcanzar el límite.',
            'Cada clave tiene además ventanas por hora y por día. Un 429 indica en `data.window` qué ventana se llenó.',
            'Un 429 lleva `Retry-After` en segundos. Espera ese tiempo y repite la misma solicitud.',
            'Gratis incluye una asignación mensual de acciones de correo. Los planes de pago tienen acciones de correo ilimitadas y ningún cargo por llamada.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: 'Webhooks para el correo nuevo',
      blocks: [
        { p: 'En Pro y Business, MCPEmails puede hacer un POST a tu URL cuando llega correo a un buzón, para que un flujo de trabajo arranque con el correo nuevo en lugar de consultar periódicamente. Crea un endpoint en la página **Claves de API**, en **Webhooks** → **Añadir webhook**, elige sus buzones y copia el secreto de firma, que se muestra una sola vez. Un espacio de trabajo puede tener hasta 10 endpoints, que vigilen hasta 25 buzones entre todos. La URL debe ser HTTPS, en el puerto 443 u 8443. Usa el botón de prueba para enviar un evento `ping` firmado.' },
        { h3: 'El evento' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` es `message.received`. `message_ids` lista los mensajes nuevos de la carpeta `INBOX` de ese buzón, hasta 10 por evento; `count` es cuántos llegaron, que pueden ser más.',
            'Por defecto la carga lleva solo ids, sin contenido. Un endpoint configurado para incluir cabeceras recibe además una lista `messages` con el `id`, `from` y `subject` de cada mensaje. Cuando no se pudieron leer las cabeceras, el evento lleva solo ids y `headers_omitted: true`.',
            'Obtén el mensaje con `email_read` (`action: "read"`, el `inbox_id` y un `message_id`) usando una clave de API. Los ámbitos y el acceso a buzones de esa clave se aplican como siempre.',
            'La entrega suele producirse unos dos minutos después de llegar el mensaje. Los buzones se revisan según un horario, así que no es instantánea.',
          ],
        },
        { h3: 'Verifica la firma' },
        { p: 'Cada entrega lleva `MCPEmails-Signature: t=<segundos unix>,v1=<hex>`, donde `v1` es el HMAC-SHA256 de la marca de tiempo, un punto y el cuerpo crudo de la solicitud, con el secreto del endpoint como clave. La clave es el secreto completo tal como se muestra, prefijo `whsec_` incluido. Recalcula la firma sobre el cuerpo crudo, compara en tiempo constante y rechaza una marca de tiempo de más de cinco minutos.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: 'Reintentos' },
        {
          items: [
            'Responde con cualquier estado 2xx en 10 segundos. Cualquier otra cosa cuenta como fallo, incluida una redirección, que no se sigue.',
            'Una entrega fallida se reintenta tras 1 minuto, 5 minutos, 30 minutos, 2 horas, 6 horas y 24 horas. Cada reintento se firma de nuevo con una marca de tiempo nueva.',
            'Un endpoint que ha fallado durante 24 horas, o 50 veces seguidas, se desactiva y se avisa por correo al propietario del espacio de trabajo. Puedes volver a activarlo desde el panel.',
            'Usa `MCPEmails-Event-Id` para ignorar una entrega que ya has procesado. Un reintento lleva el mismo id de evento.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'Recetas',
      blocks: [
        { h3: 'n8n: ejecutar un flujo de trabajo con el correo nuevo' },
        {
          items: [
            'Añade un nodo disparador **Webhook** con método HTTP `POST`, y registra su URL de producción como endpoint de webhook en el panel de MCPEmails.',
            'Añade un nodo **HTTP Request**: método `POST`, URL `https://mcpemails.com/api/mcp`, autenticación **Generic Credential Type** → **Header Auth** con nombre `Authorization` y valor `Bearer mcpe_...`.',
            'Activa **Send Body**, elige **JSON** y usa el cuerpo de abajo para leer el mensaje nuevo. Los nodos siguientes reciben el mensaje en `result.structuredContent`.',
            'Para comprobar la firma en n8n, activa **Raw Body** en el nodo Webhook y ejecuta la verificación de arriba en un nodo **Code**. En n8n autoalojado, permite el módulo crypto con `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'Para un nodo AI Agent que lea y envíe correo por sí mismo, consulta la [guía de n8n](/docs/n8n).' },
        { h3: 'Claude Code' },
        { p: 'Añade el servidor con una clave en una cabecera. Es lo adecuado para máquinas sin interfaz y CI, donde no hay navegador para el inicio de sesión OAuth:' },
        { code: 'claudeCode', lang: 'bash' },
        { p: 'La [guía de Claude Code](/docs/claude-code) cubre el inicio de sesión OAuth y la elección de ámbitos.' },
        { h3: 'Un script corto en Node' },
        { p: 'Lista todos los mensajes no leídos de un buzón, página a página, y espera a que pase un 429:' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw inicia sesión con OAuth por defecto; la [guía de OpenClaw](/docs/openclaw) lo explica paso a paso. Para usar en su lugar una clave con ámbitos, ponla en el mapa `headers` de la entrada del servidor y deja `auth` sin definir, porque OpenClaw ignora una cabecera `Authorization` estática en una entrada configurada con OAuth.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['Plan', 'Solicitudes por minuto', 'Webhooks'],
    yes: 'Sí',
    no: 'No',
  },
  cta: {
    title: 'Empieza con un buzón, gratis',
    sub: 'Crea una clave, llama a tools/list y mira cómo tu propio correo vuelve como JSON.',
    button: 'Empezar',
    pricing: 'Ver precios',
    developers: 'Por qué los desarrolladores usan MCPEmails',
  },
};

const fr = {
  meta: {
    title: 'API e-mail pour développeurs : guide HTTP de MCPEmails',
    description:
      'Appelez MCPEmails depuis des scripts, n8n et vos agents : clés API, appels JSON-RPC avec curl, erreurs, pagination, limites de débit et webhooks signés.',
  },
  breadcrumb: 'Guide développeur',
  eyebrow: 'Documentation',
  title: 'Construire sur MCPEmails',
  lead:
    'Tout ce qu\'un client MCP fait, un script peut le faire en HTTPS ordinaire. Un endpoint, une clé API, du JSON en entrée et du JSON en sortie. Ce guide couvre l\'authentification, les trois appels dont vous avez besoin, les erreurs, les nouvelles tentatives, les limites et les webhooks pour le nouveau courrier.',
  toc: 'Sur cette page',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'L\'endpoint',
      blocks: [
        { p: 'Chaque requête est un `POST` JSON-RPC 2.0 vers `https://mcpemails.com/api/mcp`. C\'est le même endpoint que celui qu\'utilisent claude.ai, ChatGPT et les autres clients MCP, avec les mêmes outils et les mêmes permissions : un script et un assistant de chat voient un seul et même produit.' },
        {
          items: [
            'Envoyez `Content-Type: application/json` et `Accept: application/json`. La réponse est un seul objet JSON.',
            'Le serveur ne garde aucune session. Il n\'y a rien à ouvrir ni à fermer, et chaque requête porte son propre en-tête `Authorization`.',
            'Les résultats d\'outil réussis portent un objet `structuredContent` typé, vous n\'avez donc jamais à analyser de la prose. Les mêmes données sont dans `content[0].text` sous forme de chaîne JSON.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: 'Authentification',
      blocks: [
        { h3: 'Clés API' },
        {
          items: [
            'Créez une clé dans le tableau de bord sous **Clés API** → **Nouvelle clé**. Nommez-la d\'après le script ou le workflow qui l\'utilisera.',
            'Une clé est `mcpe_` suivi de 64 caractères hexadécimaux. Elle est affichée une seule fois, à sa création, et seul un hachage est conservé. Copiez-la à ce moment-là ; une clé perdue ne se récupère pas, elle se remplace.',
            'Envoyez-la à chaque requête sous la forme `Authorization: Bearer mcpe_...`. Ne mettez jamais une clé dans une URL ou une query string.',
            'Chaque formule peut créer autant de clés que nécessaire. Utilisez une clé par script ou workflow, pour pouvoir en révoquer une sans toucher aux autres.',
            'Révoquer une clé sur la page **Clés API** coupe l\'accès immédiatement.',
          ],
        },
        { h3: 'Portées' },
        { p: 'Chaque clé ne détient que les permissions que vous cochez à sa création. Vous pouvez les modifier plus tard avec **Modifier l\'accès**, et le changement s\'applique dès l\'appel suivant, sans reconnexion.' },
        {
          table: {
            head: ['Portée', 'Autorise'],
            rows: [
              ['`read:email`', 'Lister, lire et rechercher des messages, télécharger des pièces jointes, lister les boîtes et les dossiers.'],
              ['`search:email`', 'Conservée pour les anciennes clés. La recherche est couverte par `read:email`.'],
              ['`send:email`', 'Envoyer, répondre et transférer.'],
              ['`manage:drafts`', 'Créer, modifier et supprimer des brouillons. Envoyer un brouillon demande aussi `send:email`.'],
              ['`manage:folders`', 'Déplacer, copier, marquer et archiver des messages ; créer, renommer et supprimer des dossiers ; enregistrer des fichiers dans Google Drive ou OneDrive.'],
              ['`delete:email`', 'Supprimer des messages, un par un ou en masse. Également nécessaire pour déplacer des e-mails vers la corbeille ou supprimer un dossier qui en contient encore.'],
              ['`manage:contacts`', "Rechercher des contacts dans votre courrier récent et vos carnets d'adresses connectés."],
              ['`schedule:email`', 'Programmer des envois et gérer les e-mails programmés.'],
              ['`manage:automations`', 'Créer des règles qui s\'exécutent selon un calendrier sans que personne ne surveille.'],
            ],
          },
        },
        { p: 'Commencez avec `read:email` et n\'ajoutez une portée d\'écriture que lorsque le workflow en a besoin. Un appel hors des portées de la clé est refusé avant que nous contactions votre serveur de messagerie. Une clé ne dépasse jamais l\'accès de son propriétaire : sur une boîte d\'entreprise où il a Peut lire, elle ne peut pas envoyer.' },
        { h3: 'Accès aux boîtes' },
        { p: "Par défaut, une clé atteint toutes les boîtes que son créateur peut utiliser : les boîtes de l'entreprise et ses propres boîtes personnelles. Pour la restreindre à certaines d'entre elles, ouvrez **Modifier l'accès** sur la clé et choisissez les boîtes sous **Accès aux boîtes**. La restriction est vérifiée à chaque appel : une clé limitée à la boîte support ne peut pas lire celle de la comptabilité, quoi que dise la requête." },
        { h3: 'OAuth pour les applications connecteurs' },
        { p: 'Les applications que les gens connectent eux-mêmes, comme claude.ai, ChatGPT et les autres clients MCP, se connectent avec OAuth plutôt qu\'avec une clé : enregistrement dynamique du client, code d\'autorisation avec PKCE et un écran de consentement où l\'utilisateur choisit les portées et les boîtes. Voir [Connexion OAuth](/docs#oauth). Pour vos propres scripts, serveurs et workflows, une clé API est plus simple.' },
      ],
    },
    {
      id: 'calls',
      h: 'Les trois appels',
      blocks: [
        { h3: '1. initialize (facultatif)' },
        { p: 'Les clients MCP commencent par `initialize`. Un script peut s\'en passer, puisque le serveur ne garde aucune session, mais c\'est un moyen peu coûteux de vérifier que la clé fonctionne et de lire les instructions du serveur.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` renvoie chaque outil que cette clé peut appeler, avec sa description, son schéma d\'entrée et son schéma de sortie. Lisez-le au démarrage plutôt que de coder en dur des noms d\'outils ou des arguments : la liste est filtrée selon les portées de la clé, et les outils gagnent des arguments au fil du temps.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'Appelez un outil par son nom avec ses arguments. La plupart des outils prennent une `action` qui choisit ce qu\'ils font, comme `list`, `read` ou `search` sur `email_read`. Désignez la boîte avec `inbox` (son adresse) ou `inbox_id` ; `inbox_list` renvoie les deux.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: 'Un résultat réussi :' },
        { code: 'result', lang: 'json' },
        { p: 'La [référence des outils](/docs#tools) décrit chaque outil, et le [guide curl](/docs/curl) contient d\'autres exemples.' },
      ],
    },
    {
      id: 'errors',
      h: 'Erreurs',
      blocks: [
        { p: 'Il en existe deux sortes. Une requête qui n\'a pas pu s\'exécuter du tout revient comme une `error` JSON-RPC avec un statut HTTP. Une requête qui a atteint un outil et a été refusée par lui revient comme un `result` normal avec `isError: true`, pour qu\'un modèle d\'IA lise la raison. Branchez sur `data.error_code` ou sur le code `_meta`, pas sur le texte du message.' },
        {
          table: {
            head: ['Réponse', 'Quand', 'Que faire'],
            rows: [
              [
                'HTTP 401, `-32001`',
                'Clé absente, malformée, révoquée ou expirée.',
                "Corrigez l'en-tête `Authorization` ou créez une nouvelle clé. Réessayer ne servira à rien.",
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                "La clé n'a pas une portée dont cette action d'outil a besoin. `data.required_scopes` liste ce qui l'autoriserait.",
                "Ajoutez la portée avec **Modifier l'accès**, ou utilisez une autre clé.",
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                'Trop de requêtes. `data.window` indique quelle fenêtre est saturée.',
                'Attendez `Retry-After` secondes (aussi dans `data.retry_after`), puis renvoyez la même requête.',
              ],
              [
                '`-32602`',
                "Nom d'outil inconnu. `data.available_tools` liste les noms que cette clé peut appeler.",
                'Utilisez un nom tiré de `tools/list`.',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                "Les arguments n'ont pas passé le schéma de l'outil. Rien n'a été exécuté. Le texte nomme chaque argument fautif et, quand un nom d'argument a été deviné, indique celui qui existe.",
                'Corrigez les arguments. Les mêmes arguments sont refusés de la même manière.',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                'Un espace de travail Gratuit a épuisé ses actions e-mail du mois.',
                'Attendez la date de réinitialisation dans `_meta`, ou passez à une formule supérieure. Les formules payantes offrent des actions e-mail illimitées.',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                "La boîte est réglée sur **Confirmer dans le chat**. Rien n'a été envoyé.",
                "Répétez l'appel à l'identique avec le code `confirmation` de `_meta`, de 5 secondes à 30 minutes plus tard. Voir [Approbation des envois](/docs/api#approval).",
              ],
              [
                '`isError: true`, `reply_collision`',
                "Sur une boîte partagée, un collègue a répondu à la même conversation au cours des dernières 24 heures. Rien n'a été envoyé.",
                'Répétez le même appel avec `send_anyway: true` si la réponse doit quand même partir.',
              ],
              [
                '`isError: true`, autre',
                "L'outil s'est exécuté et a échoué : message introuvable, refus du fournisseur, destinataire invalide, etc.",
                "Lisez `content[0].text`. Il dit ce qui s'est passé et si quelque chose a été envoyé.",
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'Pagination',
      blocks: [
        { p: 'Chaque résultat de liste ou de recherche se termine par les mêmes quatre champs :' },
        {
          items: [
            '`has_more` : true quand une autre page existe. Seul `has_more: false` signifie que vous avez tout vu.',
            '`next_offset` : renvoyez-le comme `offset`, avec tous les autres arguments inchangés, pour obtenir la page suivante. Il vaut `null` quand `has_more` est false.',
            '`total` : le nombre de correspondances, ou `null` quand le fournisseur ne peut pas les compter. Il ne contredit jamais la page que vous tenez.',
            '`total_is_estimate` : true quand `total` est une estimation ou un minimum plutôt qu\'un décompte exact.',
          ],
        },
        { p: 'Les corps de message longs sont découpés de la même façon : quand `body_truncated` est true, relisez avec `body_next_offset` comme `body_offset`.' },
      ],
    },
    {
      id: 'idempotency',
      h: 'Nouvelles tentatives et clés d\'idempotence',
      blocks: [
        { p: 'Une connexion coupée après un envoi vous laisse sans savoir si le courrier est parti. Passez une `idempotency_key` et réessayez avec la même clé : le travail ne s\'exécute qu\'une fois.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            "Acceptée sur les envois, réponses, transferts, envois programmés, écritures de brouillons et modifications de boîte comme déplacer, marquer et supprimer. `tools/list` affiche `idempotency_key` dans le schéma d'entrée de chaque outil qui l'accepte.",
            "Jusqu'à 200 caractères. Utilisez quelque chose de votre propre système, comme un numéro de commande et un nom d'événement.",
            'Les clés sont rattachées à la clé API qui les a envoyées et mémorisées pendant 24 heures.',
            "Une nouvelle tentative avec la même clé et les mêmes arguments ne s'exécute pas à nouveau. Elle renvoie `idempotent_replay: true`, le `status` d'origine et le résultat d'origine dans `result`, y compris le `message_id` que vous avez peut-être perdu.",
            'La même clé avec des arguments différents est refusée avec `idempotency_key_conflict`. Utilisez une nouvelle clé pour une nouvelle opération.',
            'Une nouvelle tentative pendant que le premier appel s\'exécute encore renvoie `status: "processing"`. Réessayez peu après.',
            "Quand le fournisseur de messagerie a refusé un envoi avant de l'accepter, rien n'a été envoyé et la clé est libérée, de sorte que la nouvelle tentative identique envoie réellement.",
            'Quand l\'issue est incertaine, la relecture indique `status: "unknown"`. Vérifiez les éléments envoyés avant de renvoyer sous une nouvelle clé.',
            'Pour savoir si un envoi est parti, appelez `email_read` avec `action: "send_status"` et l\'`idempotency_key` que vous avez utilisée, ou le `send_id` du résultat de l\'envoi. Cet appel lit uniquement nos enregistrements et n\'envoie jamais rien. La réponse contient un `status` tel que `sent`, `held`, `scheduled`, `failed` ou `not_found`, ainsi que `safe_to_send_again`.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: 'Approbation des envois',
      blocks: [
        {
          p: "Chaque boîte a une règle d'envoi, définie dans le tableau de bord sous **Boîtes** → la boîte → **Règle d’envoi**. Elle détermine ce que renvoie un envoi fait par votre script.",
        },
        {
          items: [
            "**Envoyer automatiquement** : l'envoi part et le résultat contient son `message_id`.",
            '**Vérifier avant l’envoi** : l\'envoi renvoie `status: "pending_approval"` avec un `approval_id` et une `review_url`. Rien n\'est parti. Il part quand une personne connectée l\'approuve : sur la page **Approbations**, depuis l\'e-mail d\'approbation ou dans l\'application mobile MCPEmails. Une clé API ne peut jamais approuver.',
            '**Confirmer dans le chat** : le premier appel est refusé avec `isError: true` et `chat_confirmation_required`, et rien n\'est envoyé. `_meta["com.mcpemails/chat_confirmation"]` contient un code `confirmation`. Répétez l\'appel à l\'identique avec ce code comme `confirmation`, au moins 5 secondes et au plus 30 minutes plus tard. Un message modifié demande un nouveau code. Cette règle est pensée pour les assistants de chat ; un script sans surveillance doit utiliser l\'une des deux autres.',
          ],
        },
        {
          p: "Un envoi peut aussi revenir en `pending_approval` depuis une boîte réglée sur **Envoyer automatiquement** : quand le même message est parti vers de nombreux destinataires en une heure, ou quand un espace de travail Business n'autorise que certains domaines de destinataires. Le résultat contient alors `hold_reason`. Ne renvoyez pas un message retenu ; une nouvelle tentative avec la même `idempotency_key` signale la même approbation au lieu d'en créer une seconde.",
        },
        {
          p: "Un envoi retenu expire après 1 jour, sauf si l'espace de travail a choisi 3, 7 ou 14 jours, et rien n'est alors envoyé. Les règles d'envoi fonctionnent sur toutes les formules. Sur une boîte partagée, une réponse à une conversation à laquelle un collègue a répondu au cours des dernières 24 heures est refusée avec `reply_collision` ; répétez-la avec `send_anyway: true` pour l'envoyer.",
        },
      ],
    },
    {
      id: 'rate-limits',
      h: 'Limites de débit',
      blocks: [
        { p: 'Chaque formule a un plafond par minute pour l\'ensemble de l\'espace de travail. Une seule clé peut utiliser toute la limite par minute de la formule ; plusieurs clés la partagent.' },
        { planTable: true },
        {
          items: [
            'Les réponses de `tools/call` portent `RateLimit-Limit`, `RateLimit-Remaining` et `RateLimit-Reset` (en secondes) pour la fenêtre la plus proche de la saturation, afin qu\'un client puisse régler son rythme avant d\'atteindre la limite.',
            'Chaque clé a aussi des fenêtres horaire et quotidienne. Un 429 nomme la fenêtre saturée dans `data.window`.',
            'Un 429 porte `Retry-After` en secondes. Attendez ce délai, puis renvoyez la même requête.',
            'Gratuit inclut une allocation mensuelle d\'actions e-mail. Les formules payantes offrent des actions e-mail illimitées, sans facturation à l\'appel.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: 'Webhooks pour le nouveau courrier',
      blocks: [
        { p: "Sur Pro et Business, MCPEmails peut envoyer un POST à votre URL quand du courrier arrive dans une boîte, pour qu'un workflow démarre sur le nouveau courrier au lieu d'interroger le serveur. Créez un endpoint sur la page **Clés API**, sous **Webhooks** → **Ajouter un webhook**, choisissez ses boîtes et copiez le secret de signature, affiché une seule fois. Un espace de travail peut avoir jusqu'à 10 endpoints, qui surveillent jusqu'à 25 boîtes au total. L'URL doit être en HTTPS, sur le port 443 ou 8443. Utilisez le bouton de test pour envoyer un événement `ping` signé." },
        { h3: 'L\'événement' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` vaut `message.received`. `message_ids` liste les nouveaux messages du dossier `INBOX` de cette boîte, jusqu\'à 10 par événement ; `count` indique combien sont arrivés, ce qui peut être plus.',
            "Par défaut, la charge utile ne contient que des identifiants, aucun contenu. Un endpoint réglé pour inclure les en-têtes reçoit aussi une liste `messages` avec `id`, `from` et `subject` de chaque message. Quand les en-têtes n'ont pas pu être lus, l'événement ne contient que des identifiants et `headers_omitted: true`.",
            'Récupérez le message avec `email_read` (`action: "read"`, l\'`inbox_id` et un `message_id`) en utilisant une clé API. Les portées et l\'accès aux boîtes de cette clé s\'appliquent comme d\'habitude.',
            'La livraison intervient généralement dans les deux minutes environ après l\'arrivée du message. Les boîtes sont vérifiées selon un calendrier, ce n\'est donc pas instantané.',
          ],
        },
        { h3: 'Vérifier la signature' },
        { p: 'Chaque livraison porte `MCPEmails-Signature: t=<secondes unix>,v1=<hex>`, où `v1` est le HMAC-SHA256 de l\'horodatage, d\'un point et du corps brut de la requête, avec le secret de l\'endpoint comme clé. La clé est le secret entier tel qu\'affiché, préfixe `whsec_` inclus. Recalculez la signature sur le corps brut, comparez en temps constant et rejetez tout horodatage de plus de cinq minutes.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: 'Nouvelles tentatives' },
        {
          items: [
            'Répondez avec n\'importe quel statut 2xx en moins de 10 secondes. Tout le reste compte comme un échec, y compris une redirection, qui n\'est pas suivie.',
            'Une livraison échouée est retentée après 1 minute, 5 minutes, 30 minutes, 2 heures, 6 heures et 24 heures. Chaque nouvelle tentative est signée à nouveau avec un horodatage frais.',
            'Un endpoint qui échoue depuis 24 heures, ou 50 fois de suite, est désactivé et le propriétaire de l\'espace de travail en est informé par e-mail. Vous pouvez le réactiver depuis le tableau de bord.',
            'Utilisez `MCPEmails-Event-Id` pour ignorer une livraison déjà traitée. Une nouvelle tentative porte le même identifiant d\'événement.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'Recettes',
      blocks: [
        { h3: 'n8n : lancer un workflow sur le nouveau courrier' },
        {
          items: [
            'Ajoutez un nœud déclencheur **Webhook** avec la méthode HTTP `POST`, et enregistrez son URL de production comme endpoint de webhook dans le tableau de bord MCPEmails.',
            'Ajoutez un nœud **HTTP Request** : méthode `POST`, URL `https://mcpemails.com/api/mcp`, authentification **Generic Credential Type** → **Header Auth** avec le nom `Authorization` et la valeur `Bearer mcpe_...`.',
            'Activez **Send Body**, choisissez **JSON** et utilisez le corps ci-dessous pour lire le nouveau message. Les nœuds suivants reçoivent le message dans `result.structuredContent`.',
            'Pour vérifier la signature dans n8n, activez **Raw Body** sur le nœud Webhook et exécutez la vérification ci-dessus dans un nœud **Code**. Sur un n8n auto-hébergé, autorisez le module crypto avec `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'Pour un nœud AI Agent qui lit et envoie lui-même du courrier, voir le [guide n8n](/docs/n8n).' },
        { h3: 'Claude Code' },
        { p: 'Ajoutez le serveur avec une clé dans un en-tête. Cela convient aux machines sans interface et à la CI, où il n\'y a pas de navigateur pour la connexion OAuth :' },
        { code: 'claudeCode', lang: 'bash' },
        { p: 'Le [guide Claude Code](/docs/claude-code) couvre la connexion OAuth et le choix des portées.' },
        { h3: 'Un court script Node' },
        { p: 'Liste chaque message non lu d\'une boîte, page par page, et patiente le temps d\'un 429 :' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw se connecte avec OAuth par défaut ; le [guide OpenClaw](/docs/openclaw) le détaille. Pour utiliser plutôt une clé à portées limitées, placez-la dans la map `headers` de l\'entrée du serveur et laissez `auth` non défini, car OpenClaw ignore un en-tête `Authorization` statique sur une entrée réglée en OAuth.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['Formule', 'Requêtes par minute', 'Webhooks'],
    yes: 'Oui',
    no: 'Non',
  },
  cta: {
    title: 'Commencez avec une boîte, gratuitement',
    sub: 'Créez une clé, appelez tools/list et regardez votre propre courrier revenir en JSON.',
    button: 'Commencer',
    pricing: 'Voir les tarifs',
    developers: 'Pourquoi les développeurs utilisent MCPEmails',
  },
};

const de = {
  meta: {
    title: 'E-Mail-API für Entwickler: der HTTP-Leitfaden von MCPEmails',
    description:
      'MCPEmails aus Skripten, n8n und eigenen Agenten aufrufen: API-Schlüssel und Scopes, JSON-RPC mit curl, Fehler, Paginierung, Ratenlimits und signierte Webhooks.',
  },
  breadcrumb: 'Entwicklerleitfaden',
  eyebrow: 'Dokumentation',
  title: 'Auf MCPEmails aufbauen',
  lead:
    'Alles, was ein MCP-Client kann, kann ein Skript über gewöhnliches HTTPS. Ein Endpunkt, ein API-Schlüssel, JSON rein und JSON raus. Dieser Leitfaden behandelt Authentifizierung, die drei Aufrufe, die Sie brauchen, Fehler, Wiederholungen, Limits und Webhooks für neue E-Mails.',
  toc: 'Auf dieser Seite',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'Der Endpunkt',
      blocks: [
        { p: 'Jede Anfrage ist ein JSON-RPC-2.0-`POST` an `https://mcpemails.com/api/mcp`. Das ist derselbe Endpunkt, den claude.ai, ChatGPT und andere MCP-Clients verwenden, mit denselben Tools und denselben Berechtigungen. Ein Skript und ein Chat-Assistent sehen also ein und dasselbe Produkt.' },
        {
          items: [
            'Senden Sie `Content-Type: application/json` und `Accept: application/json`. Die Antwort ist ein einzelnes JSON-Objekt.',
            'Der Server hält keine Sitzung. Es gibt nichts zu öffnen oder zu schließen, und jede Anfrage trägt ihren eigenen `Authorization`-Header.',
            'Erfolgreiche Tool-Ergebnisse enthalten ein typisiertes `structuredContent`-Objekt, sodass Sie nie Fließtext parsen müssen. Dieselben Daten stehen als JSON-String in `content[0].text`.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: 'Authentifizierung',
      blocks: [
        { h3: 'API-Schlüssel' },
        {
          items: [
            'Erstellen Sie einen Schlüssel im Dashboard unter **API-Schlüssel** → **Neuer Schlüssel**. Benennen Sie ihn nach dem Skript oder Workflow, der ihn verwenden wird.',
            'Ein Schlüssel besteht aus `mcpe_` und 64 Hexadezimalzeichen. Er wird einmal angezeigt, beim Erstellen, und nur ein Hash wird gespeichert. Kopieren Sie ihn dann; ein verlorener Schlüssel lässt sich nicht wiederherstellen, nur ersetzen.',
            'Senden Sie ihn bei jeder Anfrage als `Authorization: Bearer mcpe_...`. Setzen Sie einen Schlüssel nie in eine URL oder einen Query-String.',
            'Jeder Tarif kann so viele Schlüssel erstellen, wie er braucht. Verwenden Sie einen Schlüssel pro Skript oder Workflow, damit Sie einen widerrufen können, ohne die anderen anzutasten.',
            'Das Widerrufen eines Schlüssels auf der Seite **API-Schlüssel** beendet den Zugriff sofort.',
          ],
        },
        { h3: 'Scopes' },
        { p: 'Jeder Schlüssel hat nur die Berechtigungen, die Sie beim Erstellen ankreuzen. Sie können sie später unter **Zugriff bearbeiten** ändern; die Änderung gilt ab dem nächsten Aufruf, ohne neu zu verbinden.' },
        {
          table: {
            head: ['Scope', 'Erlaubt'],
            rows: [
              ['`read:email`', 'Nachrichten auflisten, lesen und durchsuchen, Anhänge herunterladen, Postfächer und Ordner auflisten.'],
              ['`search:email`', 'Für ältere Schlüssel beibehalten. Die Suche ist durch `read:email` abgedeckt.'],
              ['`send:email`', 'Senden, antworten und weiterleiten.'],
              ['`manage:drafts`', 'Entwürfe erstellen, aktualisieren und löschen. Einen Entwurf zu senden braucht zusätzlich `send:email`.'],
              ['`manage:folders`', 'Nachrichten verschieben, kopieren, markieren und archivieren; Ordner erstellen, umbenennen und löschen; Dateien in Google Drive oder OneDrive speichern.'],
              ['`delete:email`', 'Nachrichten einzeln oder gesammelt löschen. Auch nötig, um E-Mails in den Papierkorb zu verschieben oder einen Ordner zu löschen, der noch E-Mails enthält.'],
              ['`manage:contacts`', 'Kontakte in Ihren letzten E-Mails und verbundenen Adressbüchern suchen.'],
              ['`schedule:email`', 'Sendungen planen und geplante E-Mails verwalten.'],
              ['`manage:automations`', 'Regeln erstellen, die nach Zeitplan laufen, ohne dass jemand zusieht.'],
            ],
          },
        },
        { p: 'Beginnen Sie mit `read:email` und ergänzen Sie einen Schreib-Scope erst, wenn der Workflow ihn braucht. Ein Aufruf außerhalb der Scopes des Schlüssels wird abgelehnt, bevor wir Ihren Mailserver kontaktieren. Ein Schlüssel reicht nie weiter als der Zugriff seines Inhabers: Bei einem Firmenpostfach mit Kann lesen kann er nicht senden.' },
        { h3: 'Postfachzugriff' },
        { p: 'Ein Schlüssel erreicht standardmäßig jedes Postfach, das sein Ersteller nutzen kann: Firmenpostfächer und die eigenen persönlichen. Um ihn auf einige davon festzulegen, öffnen Sie **Zugriff bearbeiten** am Schlüssel und wählen die Postfächer unter **Postfachzugriff**. Die Einschränkung wird bei jedem Aufruf geprüft: Ein Schlüssel, der auf das Support-Postfach festgelegt ist, kann das Finanz-Postfach nicht lesen, egal was die Anfrage sagt.' },
        { h3: 'OAuth für Konnektor-Apps' },
        { p: 'Apps, die Nutzer selbst verbinden, etwa claude.ai, ChatGPT und andere MCP-Clients, melden sich mit OAuth statt mit einem Schlüssel an: dynamische Client-Registrierung, Authorization Code mit PKCE und ein Zustimmungsbildschirm, auf dem der Nutzer Scopes und Postfächer wählt. Siehe [OAuth-Verbindung](/docs#oauth). Für Ihre eigenen Skripte, Server und Workflows ist ein API-Schlüssel einfacher.' },
      ],
    },
    {
      id: 'calls',
      h: 'Die drei Aufrufe',
      blocks: [
        { h3: '1. initialize (optional)' },
        { p: 'MCP-Clients beginnen mit `initialize`. Ein Skript kann es überspringen, weil der Server keine Sitzung hält, aber es ist ein günstiger Weg, um zu prüfen, ob der Schlüssel funktioniert, und die Anweisungen des Servers zu lesen.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` liefert jedes Tool, das dieser Schlüssel aufrufen darf, mit Beschreibung, Eingabeschema und Ausgabeschema. Lesen Sie es beim Start, statt Tool-Namen oder Argumente fest zu verdrahten: Die Liste ist nach den Scopes des Schlüssels gefiltert, und Tools bekommen mit der Zeit neue Argumente.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'Rufen Sie ein Tool über seinen Namen mit seinen Argumenten auf. Die meisten Tools nehmen eine `action`, die bestimmt, was sie tun, etwa `list`, `read` oder `search` bei `email_read`. Benennen Sie das Postfach mit `inbox` (seiner Adresse) oder `inbox_id`; `inbox_list` liefert beides.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: 'Ein erfolgreiches Ergebnis:' },
        { code: 'result', lang: 'json' },
        { p: 'Die [Tool-Referenz](/docs#tools) beschreibt jedes Tool, und der [curl-Leitfaden](/docs/curl) enthält weitere Beispiele.' },
      ],
    },
    {
      id: 'errors',
      h: 'Fehler',
      blocks: [
        { p: 'Es gibt zwei Arten. Eine Anfrage, die gar nicht ausgeführt werden konnte, kommt als JSON-RPC-`error` mit einem HTTP-Status zurück. Eine Anfrage, die ein Tool erreicht hat und von ihm abgelehnt wurde, kommt als normales `result` mit `isError: true` zurück, damit ein KI-Modell den Grund liest. Verzweigen Sie anhand von `data.error_code` oder dem `_meta`-Code, nicht anhand des Meldungstexts.' },
        {
          table: {
            head: ['Antwort', 'Wann', 'Was zu tun ist'],
            rows: [
              [
                'HTTP 401, `-32001`',
                'Fehlender, fehlerhafter, widerrufener oder abgelaufener Schlüssel.',
                'Korrigieren Sie den `Authorization`-Header oder erstellen Sie einen neuen Schlüssel. Ein erneuter Versuch hilft nicht.',
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                'Dem Schlüssel fehlt ein Scope, den diese Tool-Aktion braucht. `data.required_scopes` listet, was sie erlauben würde.',
                'Ergänzen Sie den Scope unter **Zugriff bearbeiten** oder verwenden Sie einen anderen Schlüssel.',
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                'Zu viele Anfragen. `data.window` sagt, welches Zeitfenster voll ist.',
                'Warten Sie `Retry-After` Sekunden (auch in `data.retry_after`) und senden Sie dann dieselbe Anfrage erneut.',
              ],
              [
                '`-32602`',
                'Unbekannter Tool-Name. `data.available_tools` listet die Namen, die dieser Schlüssel aufrufen kann.',
                'Verwenden Sie einen Namen aus `tools/list`.',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                'Die Argumente haben das Schema des Tools nicht bestanden. Nichts wurde ausgeführt. Der Text nennt jedes fehlerhafte Argument und, wenn ein Argumentname geraten wurde, den, der existiert.',
                'Korrigieren Sie die Argumente. Dieselben Argumente werden auf dieselbe Weise abgelehnt.',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                'Ein Free-Workspace hat seine E-Mail-Aktionen für den Monat verbraucht.',
                'Warten Sie auf das Rücksetzdatum in `_meta` oder führen Sie ein Upgrade durch. Bezahlte Tarife haben unbegrenzte E-Mail-Aktionen.',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                'Das Postfach steht auf **Im Chat bestätigen**. Nichts wurde gesendet.',
                'Wiederholen Sie den identischen Aufruf mit dem `confirmation`-Code aus `_meta`, 5 Sekunden bis 30 Minuten später. Siehe [Sendefreigabe](/docs/api#approval).',
              ],
              [
                '`isError: true`, `reply_collision`',
                'In einem gemeinsamen Postfach hat ein Teammitglied in den letzten 24 Stunden auf dieselbe Unterhaltung geantwortet. Nichts wurde gesendet.',
                'Wiederholen Sie denselben Aufruf mit `send_anyway: true`, wenn die Antwort trotzdem rausgehen soll.',
              ],
              [
                '`isError: true`, sonstige',
                'Das Tool lief und ist gescheitert: Nachricht nicht gefunden, Anbieter hat abgelehnt, ungültiger Empfänger und so weiter.',
                'Lesen Sie `content[0].text`. Dort steht, was passiert ist und ob etwas gesendet wurde.',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'Paginierung',
      blocks: [
        { p: 'Jedes Listen- und Suchergebnis endet mit denselben vier Feldern:' },
        {
          items: [
            '`has_more`: true, wenn eine weitere Seite existiert. Nur `has_more: false` bedeutet, dass Sie alles gesehen haben.',
            '`next_offset`: Geben Sie ihn als `offset` zurück, mit allen anderen Argumenten unverändert, um die nächste Seite zu erhalten. Er ist `null`, wenn `has_more` false ist.',
            '`total`: die Zahl der Treffer, oder `null`, wenn der Anbieter sie nicht zählen kann. Sie widerspricht nie der Seite, die Sie gerade halten.',
            '`total_is_estimate`: true, wenn `total` eine Schätzung oder eine Untergrenze ist und keine exakte Zählung.',
          ],
        },
        { p: 'Lange Nachrichtentexte werden auf dieselbe Weise in Abschnitte geteilt: Wenn `body_truncated` true ist, lesen Sie erneut mit `body_next_offset` als `body_offset`.' },
      ],
    },
    {
      id: 'idempotency',
      h: 'Wiederholungen und Idempotenzschlüssel',
      blocks: [
        { p: 'Eine abgebrochene Verbindung nach einem Versand lässt Sie im Unklaren, ob die E-Mail rausgegangen ist. Übergeben Sie einen `idempotency_key` und wiederholen Sie mit demselben Schlüssel: Die Arbeit läuft genau einmal.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            'Akzeptiert bei Sendungen, Antworten, Weiterleitungen, geplanten Sendungen, Entwurfsänderungen und Postfachänderungen wie Verschieben, Markieren und Löschen. `tools/list` zeigt `idempotency_key` im Eingabeschema jedes Tools, das ihn annimmt.',
            'Bis zu 200 Zeichen. Verwenden Sie etwas aus Ihrem eigenen System, etwa eine Bestellnummer und einen Ereignisnamen.',
            'Schlüssel sind an den API-Schlüssel gebunden, der sie gesendet hat, und werden 24 Stunden lang gemerkt.',
            'Eine Wiederholung mit demselben Schlüssel und denselben Argumenten läuft nicht erneut. Sie liefert `idempotent_replay: true`, den ursprünglichen `status` und das ursprüngliche Ergebnis in `result`, einschließlich der `message_id`, die Ihnen vielleicht verloren ging.',
            'Derselbe Schlüssel mit anderen Argumenten wird mit `idempotency_key_conflict` abgelehnt. Verwenden Sie für eine neue Operation einen neuen Schlüssel.',
            'Eine Wiederholung, während der erste Aufruf noch läuft, liefert `status: "processing"`. Versuchen Sie es kurz darauf erneut.',
            'Wenn der Mailanbieter einen Versand abgelehnt hat, bevor er ihn angenommen hat, wurde nichts gesendet und der Schlüssel wird freigegeben, sodass die identische Wiederholung tatsächlich sendet.',
            'Wenn der Ausgang ungewiss ist, meldet die Wiedergabe `status: "unknown"`. Prüfen Sie den Ordner Gesendet, bevor Sie unter einem neuen Schlüssel erneut senden.',
            'Um zu fragen, ob eine Sendung rausgegangen ist, rufen Sie `email_read` mit `action: "send_status"` und dem `idempotency_key` auf, den Sie verwendet haben, oder mit der `send_id` aus dem Ergebnis der Sendung. Der Aufruf liest nur unsere Aufzeichnungen und sendet nie. Die Antwort enthält einen `status` wie `sent`, `held`, `scheduled`, `failed` oder `not_found` sowie `safe_to_send_again`.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: 'Sendefreigabe',
      blocks: [
        {
          p: 'Jedes Postfach hat eine Versandregel, die Sie im Dashboard unter **Postfächer** → das Postfach → **Versandregel** festlegen. Sie bestimmt, was eine Sendung aus Ihrem Skript zurückgibt.',
        },
        {
          items: [
            '**Automatisch senden**: Die Sendung geht raus, und das Ergebnis enthält ihre `message_id`.',
            '**Vor dem Senden prüfen**: Die Sendung liefert `status: "pending_approval"` mit einer `approval_id` und einer `review_url`. Nichts hat das Postfach verlassen. Sie geht raus, wenn eine angemeldete Person sie freigibt: auf der Seite **Freigaben**, über die Freigabe-E-Mail oder in der MCPEmails-App auf dem Handy. Ein API-Schlüssel kann nie freigeben.',
            '**Im Chat bestätigen**: Der erste Aufruf wird mit `isError: true` und `chat_confirmation_required` abgelehnt, und nichts wird gesendet. `_meta["com.mcpemails/chat_confirmation"]` enthält einen `confirmation`-Code. Wiederholen Sie den identischen Aufruf mit diesem Code als `confirmation`, frühestens 5 Sekunden und spätestens 30 Minuten später. Eine geänderte Nachricht braucht einen neuen Code. Diese Regel ist für Chat-Assistenten gedacht; ein unbeaufsichtigtes Skript sollte eine der beiden anderen nutzen.',
          ],
        },
        {
          p: 'Eine Sendung kann auch aus einem Postfach mit **Automatisch senden** als `pending_approval` zurückkommen: wenn dieselbe Nachricht innerhalb einer Stunde an viele Empfänger gegangen ist oder wenn ein Business-Workspace nur bestimmte Empfängerdomains erlaubt. Das Ergebnis enthält dann `hold_reason`. Senden Sie eine zurückgehaltene Nachricht nicht erneut; eine Wiederholung mit demselben `idempotency_key` meldet dieselbe Freigabe, statt eine zweite anzulegen.',
        },
        {
          p: 'Eine zurückgehaltene Sendung läuft nach 1 Tag ab, sofern der Workspace nicht 3, 7 oder 14 Tage gewählt hat, und dann wird nichts gesendet. Versandregeln funktionieren in jedem Tarif. In einem gemeinsamen Postfach wird eine Antwort auf eine Unterhaltung, die ein Teammitglied in den letzten 24 Stunden beantwortet hat, mit `reply_collision` abgelehnt; wiederholen Sie sie mit `send_anyway: true`, um sie zu senden.',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: 'Ratenlimits',
      blocks: [
        { p: 'Jeder Tarif hat eine Obergrenze pro Minute für den gesamten Workspace. Ein einzelner Schlüssel kann das volle Minutenlimit des Tarifs nutzen; mehrere Schlüssel teilen es sich.' },
        { planTable: true },
        {
          items: [
            '`tools/call`-Antworten tragen `RateLimit-Limit`, `RateLimit-Remaining` und `RateLimit-Reset` (in Sekunden) für das Zeitfenster, das am nächsten an seiner Grenze ist, damit ein Client sein Tempo anpassen kann, bevor er das Limit erreicht.',
            'Jeder Schlüssel hat außerdem Stunden- und Tagesfenster. Ein 429 nennt in `data.window` das Fenster, das voll ist.',
            'Ein 429 trägt `Retry-After` in Sekunden. Warten Sie so lange und senden Sie dann dieselbe Anfrage erneut.',
            'Free enthält ein monatliches Kontingent an E-Mail-Aktionen. Bezahlte Tarife haben unbegrenzte E-Mail-Aktionen und keine Kosten pro Aufruf.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: 'Webhooks für neue E-Mails',
      blocks: [
        { p: 'In Pro und Business kann MCPEmails einen POST an Ihre URL senden, wenn E-Mails in einem Postfach eintreffen, sodass ein Workflow bei neuer Post startet, statt abzufragen. Erstellen Sie auf der Seite **API-Schlüssel** unter **Webhooks** → **Webhook hinzufügen** einen Endpunkt, wählen Sie seine Postfächer und kopieren Sie den Signaturschlüssel, der einmal angezeigt wird. Ein Workspace kann bis zu 10 Endpunkte haben, die zusammen bis zu 25 Postfächer beobachten. Die URL muss HTTPS sein, auf Port 443 oder 8443. Mit der Testschaltfläche senden Sie ein signiertes `ping`-Ereignis.' },
        { h3: 'Das Ereignis' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` ist `message.received`. `message_ids` listet die neuen Nachrichten im Ordner `INBOX` dieses Postfachs, bis zu 10 pro Ereignis; `count` ist die Zahl der eingetroffenen Nachrichten und kann höher sein.',
            'Standardmäßig enthält die Nutzlast nur IDs, keinen Inhalt. Ein Endpunkt, der auf Header einschließen gestellt ist, erhält zusätzlich eine `messages`-Liste mit `id`, `from` und `subject` jeder Nachricht. Konnten die Header nicht gelesen werden, enthält das Ereignis nur IDs und `headers_omitted: true`.',
            'Holen Sie die Nachricht mit `email_read` (`action: "read"`, der `inbox_id` und einer `message_id`) über einen API-Schlüssel. Die Scopes und der Postfachzugriff dieses Schlüssels gelten wie gewohnt.',
            'Die Zustellung erfolgt in der Regel innerhalb von etwa zwei Minuten nach Eintreffen der Nachricht. Postfächer werden nach Zeitplan geprüft, es geschieht also nicht sofort.',
          ],
        },
        { h3: 'Signatur prüfen' },
        { p: 'Jede Zustellung trägt `MCPEmails-Signature: t=<Unix-Sekunden>,v1=<hex>`, wobei `v1` der HMAC-SHA256 über den Zeitstempel, einen Punkt und den rohen Anfragekörper ist, mit dem Geheimnis des Endpunkts als Schlüssel. Der Schlüssel ist das ganze Geheimnis wie angezeigt, einschließlich des Präfixes `whsec_`. Berechnen Sie die Signatur über den rohen Körper neu, vergleichen Sie in konstanter Zeit und lehnen Sie einen Zeitstempel ab, der älter als fünf Minuten ist.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: 'Wiederholungen' },
        {
          items: [
            'Antworten Sie innerhalb von 10 Sekunden mit einem beliebigen 2xx-Status. Alles andere zählt als Fehlschlag, auch eine Weiterleitung, der nicht gefolgt wird.',
            'Eine fehlgeschlagene Zustellung wird nach 1 Minute, 5 Minuten, 30 Minuten, 2 Stunden, 6 Stunden und 24 Stunden wiederholt. Jede Wiederholung wird mit einem frischen Zeitstempel neu signiert.',
            'Ein Endpunkt, der 24 Stunden lang oder 50-mal in Folge fehlgeschlagen ist, wird deaktiviert, und der Workspace-Inhaber wird per E-Mail informiert. Sie können ihn im Dashboard wieder einschalten.',
            'Verwenden Sie `MCPEmails-Event-Id`, um eine bereits verarbeitete Zustellung zu ignorieren. Eine Wiederholung trägt dieselbe Ereignis-ID.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'Rezepte',
      blocks: [
        { h3: 'n8n: einen Workflow bei neuer E-Mail starten' },
        {
          items: [
            'Fügen Sie einen **Webhook**-Trigger-Node mit der HTTP-Methode `POST` hinzu und registrieren Sie seine Produktions-URL als Webhook-Endpunkt im MCPEmails-Dashboard.',
            'Fügen Sie einen **HTTP Request**-Node hinzu: Methode `POST`, URL `https://mcpemails.com/api/mcp`, Authentifizierung **Generic Credential Type** → **Header Auth** mit dem Namen `Authorization` und dem Wert `Bearer mcpe_...`.',
            'Aktivieren Sie **Send Body**, wählen Sie **JSON** und verwenden Sie den Body unten, um die neue Nachricht zu lesen. Die folgenden Nodes erhalten die Nachricht in `result.structuredContent`.',
            'Um die Signatur in n8n zu prüfen, aktivieren Sie **Raw Body** am Webhook-Node und führen die obige Prüfung in einem **Code**-Node aus. Auf selbst gehostetem n8n erlauben Sie das crypto-Modul mit `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'Für einen AI-Agent-Node, der selbst E-Mails liest und sendet, siehe den [n8n-Leitfaden](/docs/n8n).' },
        { h3: 'Claude Code' },
        { p: 'Fügen Sie den Server mit einem Schlüssel in einem Header hinzu. Das passt zu Headless-Maschinen und CI, wo es keinen Browser für die OAuth-Anmeldung gibt:' },
        { code: 'claudeCode', lang: 'bash' },
        { p: 'Der [Claude-Code-Leitfaden](/docs/claude-code) behandelt die OAuth-Anmeldung und die Wahl der Scopes.' },
        { h3: 'Ein kurzes Node-Skript' },
        { p: 'Listet jede ungelesene Nachricht in einem Postfach, Seite für Seite, und wartet einen 429 ab:' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw meldet sich standardmäßig mit OAuth an; der [OpenClaw-Leitfaden](/docs/openclaw) führt Sie hindurch. Um stattdessen einen eingeschränkten Schlüssel zu verwenden, tragen Sie ihn in die `headers`-Map des Servereintrags ein und lassen `auth` leer, denn OpenClaw ignoriert einen statischen `Authorization`-Header bei einem Eintrag, der auf OAuth steht.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['Tarif', 'Anfragen pro Minute', 'Webhooks'],
    yes: 'Ja',
    no: 'Nein',
  },
  cta: {
    title: 'Mit einem Postfach starten, kostenlos',
    sub: 'Erstellen Sie einen Schlüssel, rufen Sie tools/list auf und sehen Sie Ihre eigenen E-Mails als JSON zurückkommen.',
    button: 'Loslegen',
    pricing: 'Preise ansehen',
    developers: 'Warum Entwickler MCPEmails nutzen',
  },
};

const pt = {
  meta: {
    title: 'API de e-mail para desenvolvedores: guia HTTP do MCPEmails',
    description:
      'Chame o MCPEmails de scripts, do n8n e dos seus agentes: chaves de API e escopos, JSON-RPC com curl, erros, paginação, idempotência e webhooks assinados.',
  },
  breadcrumb: 'Guia para desenvolvedores',
  eyebrow: 'Documentação',
  title: 'Construa sobre o MCPEmails',
  lead:
    'Tudo o que um cliente MCP faz, um script pode fazer com HTTPS comum. Um endpoint, uma chave de API, JSON na entrada e JSON na saída. Este guia cobre autenticação, as três chamadas de que você precisa, erros, novas tentativas, limites e webhooks para e-mails novos.',
  toc: 'Nesta página',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'O endpoint',
      blocks: [
        { p: 'Toda requisição é um `POST` JSON-RPC 2.0 para `https://mcpemails.com/api/mcp`. É o mesmo endpoint que o claude.ai, o ChatGPT e outros clientes MCP usam, com as mesmas ferramentas e as mesmas permissões, então um script e um assistente de chat enxergam um único produto.' },
        {
          items: [
            'Envie `Content-Type: application/json` e `Accept: application/json`. A resposta é um único objeto JSON.',
            'O servidor não mantém sessão. Não há nada para abrir ou fechar, e cada requisição leva seu próprio cabeçalho `Authorization`.',
            'Os resultados bem-sucedidos das ferramentas trazem um objeto tipado `structuredContent`, então você nunca precisa interpretar texto corrido. Os mesmos dados estão em `content[0].text` como uma string JSON.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: 'Autenticação',
      blocks: [
        { h3: 'Chaves de API' },
        {
          items: [
            'Crie uma chave no painel em **Chaves de API** → **Nova chave**. Dê a ela o nome do script ou fluxo de trabalho que vai usá-la.',
            'Uma chave é `mcpe_` seguido de 64 caracteres hexadecimais. Ela aparece uma única vez, quando você a cria, e só um hash fica armazenado. Copie-a nesse momento; uma chave perdida não pode ser recuperada, só substituída.',
            'Envie-a em toda requisição como `Authorization: Bearer mcpe_...`. Nunca coloque uma chave em uma URL ou em uma query string.',
            'Todos os planos podem criar quantas chaves precisarem. Use uma chave por script ou fluxo de trabalho, para poder revogar uma sem mexer nas outras.',
            'Revogar uma chave na página **Chaves de API** encerra o acesso na hora.',
          ],
        },
        { h3: 'Escopos' },
        { p: 'Cada chave tem só as permissões que você marca ao criá-la. Você pode alterá-las depois em **Editar acesso**, e a mudança vale a partir da próxima chamada, sem reconectar.' },
        {
          table: {
            head: ['Escopo', 'Permite'],
            rows: [
              ['`read:email`', 'Listar, ler e pesquisar mensagens, baixar anexos, listar caixas de entrada e pastas.'],
              ['`search:email`', 'Mantido para chaves antigas. A pesquisa já está coberta por `read:email`.'],
              ['`send:email`', 'Enviar, responder e encaminhar.'],
              ['`manage:drafts`', 'Criar, atualizar e excluir rascunhos. Enviar um rascunho também exige `send:email`.'],
              ['`manage:folders`', 'Mover, copiar, sinalizar e arquivar mensagens; criar, renomear e excluir pastas; salvar arquivos no Google Drive ou no OneDrive.'],
              ['`delete:email`', 'Excluir mensagens, uma a uma ou em massa. Também é necessário para mover e-mails para a Lixeira ou excluir uma pasta que ainda tem e-mails.'],
              ['`manage:contacts`', 'Pesquisar contatos nos seus e-mails recentes e nos catálogos de endereços conectados.'],
              ['`schedule:email`', 'Agendar envios e gerenciar e-mails agendados.'],
              ['`manage:automations`', 'Criar regras que rodam em um horário programado sem ninguém acompanhando.'],
            ],
          },
        },
        { p: 'Comece com `read:email` e adicione um escopo de escrita só quando o fluxo de trabalho precisar. Uma chamada fora dos escopos da chave é recusada antes de entrarmos em contato com o seu servidor de e-mail. Uma chave nunca vai além do acesso de quem é dono dela: em uma caixa da empresa em que essa pessoa tem Pode ler, a chave não consegue enviar.' },
        { h3: 'Acesso às caixas de entrada' },
        { p: 'Por padrão, uma chave alcança todas as caixas de entrada que quem a criou pode usar: as caixas da empresa e as pessoais dessa pessoa. Para restringi-la a algumas delas, abra **Editar acesso** na chave e escolha as caixas em **Acesso às caixas de entrada**. O limite é verificado em toda chamada, então uma chave restrita à caixa de suporte não consegue ler a do financeiro, diga o que disser a requisição.' },
        { h3: 'OAuth para apps de conector' },
        { p: 'Apps que as próprias pessoas conectam, como o claude.ai, o ChatGPT e outros clientes MCP, entram com OAuth em vez de uma chave: registro dinâmico de cliente, código de autorização com PKCE e uma tela de consentimento onde o usuário escolhe os escopos e as caixas de entrada. Veja [Conexão OAuth](/docs#oauth). Para os seus próprios scripts, servidores e fluxos de trabalho, uma chave de API é mais simples.' },
      ],
    },
    {
      id: 'calls',
      h: 'As três chamadas',
      blocks: [
        { h3: '1. initialize (opcional)' },
        { p: 'Clientes MCP começam com `initialize`. Um script pode pular essa etapa, porque o servidor não mantém sessão, mas ela é uma forma barata de conferir se a chave funciona e de ler as instruções do servidor.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` retorna todas as ferramentas que essa chave pode chamar, com a descrição, o schema de entrada e o schema de saída de cada uma. Leia a lista na inicialização em vez de fixar nomes de ferramentas ou argumentos no código: ela é filtrada pelos escopos da chave, e as ferramentas ganham argumentos com o tempo.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'Chame uma ferramenta pelo nome com seus argumentos. A maioria das ferramentas recebe uma `action` que define o que ela faz, como `list`, `read` ou `search` em `email_read`. Indique a caixa de correio com `inbox` (o endereço) ou `inbox_id`; `inbox_list` retorna os dois.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: 'Um resultado bem-sucedido:' },
        { code: 'result', lang: 'json' },
        { p: 'A [referência de ferramentas](/docs#tools) descreve cada ferramenta, e o [guia de curl](/docs/curl) tem mais exemplos.' },
      ],
    },
    {
      id: 'errors',
      h: 'Erros',
      blocks: [
        { p: 'Há dois tipos. Uma requisição que nem chegou a rodar volta como um `error` JSON-RPC com um status HTTP. Uma requisição que chegou a uma ferramenta e foi recusada por ela volta como um `result` normal com `isError: true`, para que um modelo de IA leia o motivo. Tome decisões com base em `data.error_code` ou no código em `_meta`, não no texto da mensagem.' },
        {
          table: {
            head: ['Resposta', 'Quando', 'O que fazer'],
            rows: [
              [
                'HTTP 401, `-32001`',
                'Chave ausente, malformada, revogada ou expirada.',
                'Corrija o cabeçalho `Authorization` ou crie uma chave nova. Tentar de novo não resolve.',
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                'Falta à chave um escopo de que essa ação da ferramenta precisa. `data.required_scopes` lista o que a permitiria.',
                'Adicione o escopo em **Editar acesso** ou use outra chave.',
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                'Requisições demais. `data.window` diz qual janela encheu.',
                'Espere os segundos de `Retry-After` (também em `data.retry_after`) e repita a mesma requisição.',
              ],
              [
                '`-32602`',
                'Nome de ferramenta desconhecido. `data.available_tools` lista os nomes que essa chave pode chamar.',
                'Use um nome de `tools/list`.',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                'Os argumentos não passaram no schema da ferramenta. Nada foi executado. O texto aponta cada argumento inválido e, quando o nome de um argumento foi chutado, indica o que existe.',
                'Corrija os argumentos. Os mesmos argumentos são rejeitados do mesmo jeito.',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                'Um espaço de trabalho Free usou suas ações de e-mail do mês.',
                'Espere a data de renovação em `_meta` ou faça upgrade. Os planos pagos têm ações de e-mail ilimitadas.',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                'A caixa de entrada está definida como **Confirmar no chat**. Nada foi enviado.',
                'Repita a chamada idêntica com o código `confirmation` de `_meta`, de 5 segundos a 30 minutos depois. Veja [Aprovação de envio](/docs/api#approval).',
              ],
              [
                '`isError: true`, `reply_collision`',
                'Em uma caixa compartilhada, um colega respondeu à mesma conversa nas últimas 24 horas. Nada foi enviado.',
                'Repita a mesma chamada com `send_anyway: true` se a resposta ainda precisar sair.',
              ],
              [
                '`isError: true`, outro',
                'A ferramenta rodou e falhou: mensagem não encontrada, provedor recusou, destinatário inválido e assim por diante.',
                'Leia `content[0].text`. Ele diz o que aconteceu e se algo foi enviado.',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'Paginação',
      blocks: [
        { p: 'Todo resultado de listagem e de pesquisa termina com os mesmos quatro campos:' },
        {
          items: [
            '`has_more`: true quando existe outra página. Só `has_more: false` significa que você viu tudo.',
            '`next_offset`: devolva-o como `offset`, com todos os outros argumentos iguais, para obter a próxima página. É `null` quando `has_more` é false.',
            '`total`: o número de resultados, ou `null` quando o provedor não consegue contá-los. Nunca contradiz a página que você tem em mãos.',
            '`total_is_estimate`: true quando `total` é uma estimativa ou um valor mínimo, e não uma contagem exata.',
          ],
        },
        { p: 'Corpos de mensagem longos são divididos em janelas da mesma forma: quando `body_truncated` é true, leia de novo passando `body_next_offset` como `body_offset`.' },
      ],
    },
    {
      id: 'idempotency',
      h: 'Novas tentativas e chaves de idempotência',
      blocks: [
        { p: 'Uma conexão que cai depois de um envio deixa você sem saber se o e-mail saiu. Passe uma `idempotency_key` e tente de novo com a mesma chave: o trabalho é executado uma única vez.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            'Aceita em envios, respostas, encaminhamentos, envios agendados, gravação de rascunhos e alterações na caixa de correio, como mover, sinalizar e excluir. `tools/list` mostra `idempotency_key` no schema de entrada de toda ferramenta que a aceita.',
            'Até 200 caracteres. Use algo do seu próprio sistema, como um número de pedido e um nome de evento.',
            'As chaves valem só para a chave de API que as enviou e ficam guardadas por 24 horas.',
            'Uma nova tentativa com a mesma chave e os mesmos argumentos não é executada de novo. Ela retorna `idempotent_replay: true`, o `status` original e o resultado original em `result`, incluindo o `message_id` que você pode ter perdido.',
            'A mesma chave com argumentos diferentes é recusada com `idempotency_key_conflict`. Use uma chave nova para uma operação nova.',
            'Uma nova tentativa enquanto a primeira chamada ainda está rodando retorna `status: "processing"`. Tente de novo em instantes.',
            'Quando o provedor de e-mail recusou um envio antes de aceitá-lo, nada foi enviado e a chave é liberada, então a nova tentativa idêntica envia de fato.',
            'Quando o resultado é incerto, a resposta repetida diz `status: "unknown"`. Confira os Enviados antes de enviar de novo com uma chave nova.',
            'Para saber se um envio saiu, chame `email_read` com `action: "send_status"` e a `idempotency_key` que você usou, ou o `send_id` do resultado do envio. Ela só lê os nossos registros e nunca envia. A resposta traz um `status`, como `sent`, `held`, `scheduled`, `failed` ou `not_found`, e `safe_to_send_again`.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: 'Aprovação de envios',
      blocks: [
        {
          p: 'Cada caixa de entrada tem uma regra de envio, definida no painel em **Caixas de entrada** → a caixa → **Regra de envio**. Ela decide o que um envio do seu script retorna.',
        },
        {
          items: [
            '**Enviar automaticamente**: a mensagem é enviada e o resultado traz o `message_id` dela.',
            '**Revisar antes de enviar**: o envio retorna `status: "pending_approval"` com um `approval_id` e uma `review_url`. Nada saiu. A mensagem é enviada quando alguém com login feito aprova: na página **Aprovações**, pelo e-mail de aprovação ou no app do MCPEmails para celular. Uma chave de API nunca pode aprovar.',
            '**Confirmar no chat**: a primeira chamada é recusada com `isError: true` e `chat_confirmation_required`, e nada é enviado. `_meta["com.mcpemails/chat_confirmation"]` traz um código `confirmation`. Repita a chamada idêntica com esse código em `confirmation`, no mínimo 5 segundos e no máximo 30 minutos depois. Uma mensagem alterada precisa de um novo código. Essa regra foi pensada para assistentes de chat; um script sem supervisão deve usar uma das outras duas.',
          ],
        },
        {
          p: 'Um envio também pode voltar como `pending_approval` de uma caixa de entrada definida como **Enviar automaticamente**: quando a mesma mensagem foi para muitos destinatários em uma hora ou quando um espaço de trabalho Business só permite certos domínios de destinatário. Nesse caso, o resultado traz `hold_reason`. Não envie de novo uma mensagem retida; uma nova tentativa com a mesma `idempotency_key` informa a mesma aprovação em vez de criar outra.',
        },
        {
          p: 'Um envio retido expira após 1 dia, a menos que o espaço de trabalho tenha escolhido 3, 7 ou 14 dias, e então nada é enviado. As regras de envio funcionam em todos os planos. Em uma caixa compartilhada, uma resposta a uma conversa que um colega respondeu nas últimas 24 horas é recusada com `reply_collision`; repita com `send_anyway: true` para enviá-la.',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: 'Limites de taxa',
      blocks: [
        { p: 'Cada plano tem um teto por minuto para o espaço de trabalho inteiro. Uma única chave pode usar todo o limite por minuto do plano; várias chaves o compartilham.' },
        { planTable: true },
        {
          items: [
            'As respostas de `tools/call` trazem `RateLimit-Limit`, `RateLimit-Remaining` e `RateLimit-Reset` (em segundos) para a janela que estiver mais perto de encher, para que o cliente possa regular o ritmo antes de atingir o limite.',
            'Cada chave também tem janelas por hora e por dia. Um 429 indica em `data.window` a janela que encheu.',
            'Um 429 traz `Retry-After` em segundos. Espere esse tempo e repita a mesma requisição.',
            'O Free inclui uma cota mensal de ações de e-mail. Os planos pagos têm ações de e-mail ilimitadas e nenhuma cobrança por chamada.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: 'Webhooks para e-mails novos',
      blocks: [
        { p: 'No Pro e no Business, o MCPEmails pode fazer um POST na sua URL quando chega e-mail em uma caixa de entrada, para que um fluxo de trabalho comece com o e-mail novo em vez de fazer polling. Crie um endpoint na página **Chaves de API**, em **Webhooks** → **Adicionar webhook**, escolha as caixas de entrada dele e copie o segredo de assinatura, que aparece uma única vez. Um espaço de trabalho pode ter até 10 endpoints, que acompanham no máximo 25 caixas de entrada no total. A URL precisa ser HTTPS, na porta 443 ou 8443. Use o botão de teste para enviar um evento `ping` assinado.' },
        { h3: 'O evento' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` é `message.received`. `message_ids` lista as mensagens novas na pasta `INBOX` daquela caixa de entrada, até 10 por evento; `count` é quantas chegaram, o que pode ser mais.',
            'Por padrão, o payload traz só ids, sem conteúdo. Um endpoint configurado para incluir cabeçalhos também recebe uma lista `messages` com o `id`, o `from` e o `subject` de cada mensagem. Quando não é possível ler os cabeçalhos, o evento traz só ids e `headers_omitted: true`.',
            'Busque a mensagem com `email_read` (`action: "read"`, o `inbox_id` e um `message_id`) usando uma chave de API. Os escopos e o acesso às caixas de entrada dessa chave valem normalmente.',
            'A entrega costuma acontecer em cerca de dois minutos depois que a mensagem chega. As caixas de entrada são verificadas em intervalos programados, então não é instantâneo.',
          ],
        },
        { h3: 'Verifique a assinatura' },
        { p: 'Cada entrega traz `MCPEmails-Signature: t=<unix seconds>,v1=<hex>`, em que `v1` é o HMAC-SHA256 do timestamp, um ponto e o corpo bruto da requisição, com o segredo do endpoint como chave. A chave é o segredo inteiro como aparece, prefixo `whsec_` incluído. Recalcule a assinatura sobre o corpo bruto, compare em tempo constante e rejeite um timestamp com mais de cinco minutos.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: 'Novas tentativas' },
        {
          items: [
            'Responda com qualquer status 2xx em até 10 segundos. Qualquer outra coisa conta como falha, inclusive um redirecionamento, que não é seguido.',
            'Uma entrega que falhou é reenviada depois de 1 minuto, 5 minutos, 30 minutos, 2 horas, 6 horas e 24 horas. Cada nova tentativa é assinada de novo com um timestamp novo.',
            'Um endpoint que falhou por 24 horas, ou 50 vezes seguidas, é desativado e o dono do espaço de trabalho é avisado por e-mail. Você pode reativá-lo pelo painel.',
            'Use `MCPEmails-Event-Id` para ignorar uma entrega que você já processou. Uma nova tentativa traz o mesmo id de evento.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'Receitas',
      blocks: [
        { h3: 'n8n: rode um fluxo de trabalho quando chegar e-mail novo' },
        {
          items: [
            'Adicione um nó de gatilho **Webhook** com o método HTTP `POST` e registre a URL de produção dele como endpoint de webhook no painel do MCPEmails.',
            'Adicione um nó **HTTP Request**: método `POST`, URL `https://mcpemails.com/api/mcp`, autenticação **Generic Credential Type** → **Header Auth** com nome `Authorization` e valor `Bearer mcpe_...`.',
            'Ative **Send Body**, escolha **JSON** e use o corpo abaixo para ler a mensagem nova. Os nós seguintes recebem a mensagem em `result.structuredContent`.',
            'Para verificar a assinatura no n8n, ative **Raw Body** no nó Webhook e rode a verificação acima em um nó **Code**. No n8n auto-hospedado, libere o módulo crypto com `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'Para um nó AI Agent que lê e envia e-mails por conta própria, veja o [guia do n8n](/docs/n8n).' },
        { h3: 'Claude Code' },
        { p: 'Adicione o servidor com uma chave em um cabeçalho. Isso serve para máquinas sem interface e para CI, onde não há navegador para o login OAuth:' },
        { code: 'claudeCode', lang: 'bash' },
        { p: 'O [guia do Claude Code](/docs/claude-code) cobre o login OAuth e a escolha de escopos.' },
        { h3: 'Um script curto em Node' },
        { p: 'Lista todas as mensagens não lidas de uma caixa de entrada, página por página, e espera passar um 429:' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'O OpenClaw entra com OAuth por padrão; o [guia do OpenClaw](/docs/openclaw) mostra o passo a passo. Para usar uma chave com escopos, coloque-a no mapa `headers` da entrada do servidor e deixe `auth` sem valor, porque o OpenClaw ignora um cabeçalho `Authorization` estático em uma entrada configurada para OAuth.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['Plano', 'Requisições por minuto', 'Webhooks'],
    yes: 'Sim',
    no: 'Não',
  },
  cta: {
    title: 'Comece com uma caixa de entrada, grátis',
    sub: 'Crie uma chave, chame tools/list e veja seus próprios e-mails voltarem como JSON.',
    button: 'Começar',
    pricing: 'Ver preços',
    developers: 'Por que desenvolvedores usam o MCPEmails',
  },
};

const ja = {
  meta: {
    title: '開発者向けメールAPI: MCPEmails HTTPガイド',
    description:
      'スクリプト、n8n、自作のエージェントからMCPEmailsを呼び出す方法です。APIキーとスコープ、curlによるJSON-RPC呼び出し、エラー、ページネーション、冪等性キー、レート制限、新着メール向けの署名付きWebhookを解説します。',
  },
  breadcrumb: '開発者ガイド',
  eyebrow: 'ドキュメント',
  title: 'MCPEmailsで開発する',
  lead:
    'MCPクライアントにできることは、すべて通常のHTTPSを使ってスクリプトからも実行できます。エンドポイントは1つ、APIキーも1つ、入力も出力もJSONです。このガイドでは、認証、必要な3つの呼び出し、エラー、再試行、制限、新着メール向けのWebhookを説明します。',
  toc: 'このページの内容',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'エンドポイント',
      blocks: [
        { p: 'すべてのリクエストは、`https://mcpemails.com/api/mcp`へのJSON-RPC 2.0の`POST`です。claude.ai、ChatGPT、その他のMCPクライアントが使うのと同じエンドポイントで、ツールも権限も同じです。スクリプトとチャットアシスタントは同じ1つの製品を扱うことになります。' },
        {
          items: [
            '`Content-Type: application/json`と`Accept: application/json`を送信してください。応答は1つのJSONオブジェクトです。',
            'サーバーはセッションを保持しません。開いたり閉じたりするものはなく、各リクエストがそれぞれ`Authorization`ヘッダーを持ちます。',
            'ツールの実行に成功すると、型付きの`structuredContent`オブジェクトが返されるため、文章を解析する必要はありません。同じデータがJSON文字列として`content[0].text`にも入っています。',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: '認証',
      blocks: [
        { h3: 'APIキー' },
        {
          items: [
            'ダッシュボードの**APIキー** → **新しいキー**でキーを作成します。使用するスクリプトやワークフローにちなんだ名前を付けてください。',
            'キーは`mcpe_`に続く64文字の16進数です。表示されるのは作成時の1回だけで、保存されるのはハッシュのみです。その場でコピーしてください。紛失したキーは復元できず、新しいキーに置き換えるしかありません。',
            'すべてのリクエストで`Authorization: Bearer mcpe_...`として送信します。キーをURLやクエリ文字列に含めないでください。',
            'どのプランでも必要な数だけキーを作成できます。スクリプトやワークフローごとに1つのキーを使えば、他に影響を与えずに1つだけ取り消せます。',
            '**APIキー**ページでキーを取り消すと、アクセスは即座に終了します。',
          ],
        },
        { h3: 'スコープ' },
        { p: '各キーが持つのは、作成時にチェックを入れた権限だけです。後から**アクセスを編集**で変更でき、変更は再接続なしで次の呼び出しから適用されます。' },
        {
          table: {
            head: ['スコープ', '許可される操作'],
            rows: [
              ['`read:email`', 'メッセージの一覧表示、読み取り、検索、添付ファイルのダウンロード、受信トレイとフォルダーの一覧表示。'],
              ['`search:email`', '古いキーのために残しています。検索は`read:email`に含まれます。'],
              ['`send:email`', '送信、返信、転送。'],
              ['`manage:drafts`', '下書きの作成、更新、削除。下書きを送信するには`send:email`も必要です。'],
              ['`manage:folders`', 'メッセージの移動、コピー、フラグ設定、アーカイブ。フォルダーの作成、名前の変更、削除。Google DriveまたはOneDriveへのファイル保存。'],
              ['`delete:email`', 'メッセージの削除と一括削除。メールをゴミ箱に移動する場合や、メールが残っているフォルダーを削除する場合にも必要です。'],
              ['`manage:contacts`', '最近のメールと接続済みのアドレス帳から連絡先を検索。'],
              ['`schedule:email`', '予約送信の設定と、予約済みメールの管理。'],
              ['`manage:automations`', '誰も見ていなくてもスケジュールどおりに実行されるルールの作成。'],
            ],
          },
        },
        { p: 'まずは`read:email`から始め、ワークフローに必要になった時点で書き込み系のスコープを追加してください。キーのスコープ外の呼び出しは、メールサーバーに接続する前に拒否されます。キーが所有者のアクセス権を超えることはありません。所有者の権限が閲覧可である会社のメールボックスからは、キーで送信できません。' },
        { h3: '受信トレイへのアクセス' },
        { p: '既定では、キーは作成者が使えるすべての受信トレイ（会社のメールボックスと、作成者自身の個人用メールボックス）にアクセスできます。一部に限定するには、キーの**アクセスを編集**を開き、**受信トレイへのアクセス**で受信トレイを選びます。この制限は呼び出しのたびに確認されるため、サポート用の受信トレイに限定したキーは、リクエストの内容にかかわらず経理用の受信トレイを読めません。' },
        { h3: 'コネクタアプリのOAuth' },
        { p: 'claude.ai、ChatGPT、その他のMCPクライアントなど、ユーザーが自分で接続するアプリは、キーではなくOAuthでログインします。動的クライアント登録、PKCE付きの認可コード、そしてユーザーがスコープと受信トレイを選ぶ同意画面を使います。詳しくは[OAuth接続](/docs#oauth)をご覧ください。自分のスクリプト、サーバー、ワークフローには、APIキーのほうが簡単です。' },
      ],
    },
    {
      id: 'calls',
      h: '3つの呼び出し',
      blocks: [
        { h3: '1. initialize (省略可)' },
        { p: 'MCPクライアントは`initialize`から始めます。サーバーはセッションを保持しないため、スクリプトでは省略できますが、キーが有効か確認し、サーバーの説明を読む手軽な方法として使えます。' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list`は、このキーで呼び出せるすべてのツールを、説明、入力スキーマ、出力スキーマとともに返します。ツール名や引数をハードコードせず、起動時にこの一覧を読み込んでください。一覧はキーのスコープで絞り込まれ、ツールの引数は今後も追加されていきます。' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'ツールを名前と引数で呼び出します。多くのツールは、動作を指定する`action`を受け取ります。たとえば`email_read`の`list`、`read`、`search`です。メールボックスは`inbox` (アドレス) または`inbox_id`で指定します。`inbox_list`は両方を返します。' },
        { code: 'toolsCall', lang: 'bash' },
        { p: '成功した場合の結果:' },
        { code: 'result', lang: 'json' },
        { p: '各ツールの説明は[ツールリファレンス](/docs#tools)に、その他の例は[curlガイド](/docs/curl)にあります。' },
      ],
    },
    {
      id: 'errors',
      h: 'エラー',
      blocks: [
        { p: 'エラーには2種類あります。まったく実行できなかったリクエストは、HTTPステータス付きのJSON-RPC `error`として返ります。ツールまで届いたものの、ツールに拒否されたリクエストは、AIモデルが理由を読めるように、`isError: true`付きの通常の`result`として返ります。分岐はメッセージの文面ではなく、`data.error_code`または`_meta`のコードで行ってください。' },
        {
          table: {
            head: ['レスポンス', '発生する状況', '対処'],
            rows: [
              [
                'HTTP 401、`-32001`',
                'キーがない、形式が不正、取り消し済み、または期限切れ。',
                '`Authorization`ヘッダーを修正するか、新しいキーを作成します。再試行しても解決しません。',
              ],
              [
                'HTTP 403、`-32004`、`insufficient_scope`',
                'このツール操作に必要なスコープがキーにない。許可に必要なスコープは`data.required_scopes`に一覧されます。',
                '**アクセスを編集**でスコープを追加するか、別のキーを使います。',
              ],
              [
                'HTTP 429、`-32003`、`rate_limit_exceeded`',
                'リクエストが多すぎる。どの時間枠が上限に達したかは`data.window`に示されます。',
                '`Retry-After`の秒数 (`data.retry_after`にも記載) だけ待ってから、同じリクエストを再試行します。',
              ],
              [
                '`-32602`',
                '不明なツール名。このキーで呼び出せる名前は`data.available_tools`に一覧されます。',
                '`tools/list`にある名前を使います。',
              ],
              [
                '`isError: true`、`invalid_arguments`',
                '引数がツールのスキーマに合わない。何も実行されていません。テキストに問題のある引数がそれぞれ示され、引数名が推測で付けられていた場合は、実在する引数名も示されます。',
                '引数を修正します。同じ引数は同じように拒否されます。',
              ],
              [
                '`isError: true`、`usage_limit_reached`',
                'Freeのワークスペースが月間のメール操作回数を使い切った。',
                '`_meta`にあるリセット日まで待つか、アップグレードします。有料プランではメール操作は無制限です。',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                '受信トレイは**チャットで確認**に設定されています。何も送信されていません。',
                '`_meta`の`confirmation`コードを付けて、5秒後から30分後までの間に同じ呼び出しを繰り返してください。[送信の承認](/docs/api#approval)をご覧ください。',
              ],
              [
                '`isError: true`, `reply_collision`',
                '共有メールボックスで、過去24時間以内にチームメイトが同じ会話に返信しています。何も送信されていません。',
                'それでも返信を送る場合は、`send_anyway: true`を付けて同じ呼び出しを繰り返してください。',
              ],
              [
                '`isError: true`、その他',
                'ツールは実行されたが失敗した。メッセージが見つからない、プロバイダーに拒否された、宛先が無効、など。',
                '`content[0].text`を読んでください。何が起きたか、何かが送信されたかどうかが書かれています。',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'ページネーション',
      blocks: [
        { p: '一覧と検索の結果は、すべて同じ4つのフィールドで終わります。' },
        {
          items: [
            '`has_more`: 次のページがあるときはtrue。すべて確認したことを意味するのは`has_more: false`だけです。',
            '`next_offset`: 他の引数はすべてそのままで、この値を`offset`として渡すと次のページを取得できます。`has_more`がfalseのときは`null`です。',
            '`total`: 一致した件数。プロバイダーが件数を数えられない場合は`null`です。手元のページと矛盾することはありません。',
            '`total_is_estimate`: `total`が正確な件数ではなく、推定値または下限値のときにtrue。',
          ],
        },
        { p: '長いメッセージ本文も同じように分割されます。`body_truncated`がtrueの場合は、`body_next_offset`を`body_offset`として渡して再度読み取ってください。' },
      ],
    },
    {
      id: 'idempotency',
      h: '再試行と冪等性キー',
      blocks: [
        { p: '送信後に接続が切れると、メールが送られたかどうかわからなくなります。`idempotency_key`を渡し、同じキーで再試行すれば、処理は1回だけ実行されます。' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            '送信、返信、転送、予約送信、下書きの書き込み、そして移動、フラグ設定、削除などのメールボックスの変更で使えます。`tools/list`では、対応するすべてのツールの入力スキーマに`idempotency_key`が表示されます。',
            '最大200文字です。注文番号とイベント名など、自分のシステムにある値を使ってください。',
            'キーは送信元のAPIキーごとに区別され、24時間保持されます。',
            '同じキーと同じ引数で再試行しても、処理は再実行されません。`idempotent_replay: true`、元の`status`、そして`result`に元の結果が返されます。失われたかもしれない`message_id`もここに含まれます。',
            '同じキーで引数が異なる場合は、`idempotency_key_conflict`で拒否されます。新しい操作には新しいキーを使ってください。',
            '最初の呼び出しがまだ実行中のときに再試行すると、`status: "processing"`が返ります。少し待ってから再試行してください。',
            'メールプロバイダーが受け付ける前に送信を拒否した場合は、何も送信されずキーが解放されるため、同じ内容で再試行すると実際に送信されます。',
            '結果が不確かな場合、再実行の応答は`status: "unknown"`になります。新しいキーで送り直す前に、送信済みフォルダーを確認してください。',
            '送信されたかどうかを確認するには、`action: "send_status"`と、使用した`idempotency_key`または送信結果の`send_id`を指定して`email_read`を呼び出します。当社の記録を読むだけで、何かを送信することはありません。回答には、`sent`、`held`、`scheduled`、`failed`、`not_found`などの`status`と、`safe_to_send_again`が含まれます。',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: '送信の承認',
      blocks: [
        {
          p: '各受信トレイには送信ルールがあり、ダッシュボードの**受信トレイ** → 対象の受信トレイ → **送信ルール**で設定します。スクリプトからの送信に何が返るかは、このルールで決まります。',
        },
        {
          items: [
            '**自動送信**：メールは送信され、結果に`message_id`が含まれます。',
            '**送信前に確認**：`status: "pending_approval"`が、`approval_id`と`review_url`とともに返ります。この時点では何も送信されていません。サインインした人が承認すると送信されます。承認は**承認**ページ、承認依頼のメール、MCPEmailsのスマートフォンアプリで行えます。APIキーが承認することはできません。',
            '**チャットで確認**：最初の呼び出しは`isError: true`と`chat_confirmation_required`で拒否され、何も送信されません。`_meta["com.mcpemails/chat_confirmation"]`に`confirmation`コードが入っています。そのコードを`confirmation`に指定して、5秒以上30分以内に同じ呼び出しを繰り返してください。メッセージを変更した場合は、新しいコードが必要です。このルールはチャットアシスタント向けです。無人で動くスクリプトには、ほかの2つのいずれかを使ってください。',
          ],
        },
        {
          p: '**自動送信**に設定した受信トレイからの送信でも、`pending_approval`が返ることがあります。同じメッセージが1時間以内に多数の宛先に送られた場合や、Businessのワークスペースで宛先ドメインが制限されている場合です。このとき結果には`hold_reason`が含まれます。保留されたメッセージを送り直さないでください。同じ`idempotency_key`で再試行した場合は、2件目を作らず、同じ承認リクエストが返ります。',
        },
        {
          p: '保留中の送信は、ワークスペースで3日、7日、14日を選んでいなければ1日で期限切れになり、何も送信されません。送信ルールはすべてのプランで使えます。共有メールボックスでは、過去24時間以内にチームメイトが返信した会話への返信は`reply_collision`で拒否されます。それでも送る場合は、`send_anyway: true`を付けて繰り返してください。',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: 'レート制限',
      blocks: [
        { p: '各プランには、ワークスペース全体での1分あたりの上限があります。1つのキーでプランの1分あたりの上限をすべて使うことができ、複数のキーがある場合はその上限を共有します。' },
        { planTable: true },
        {
          items: [
            '`tools/call`のレスポンスには、上限に近いほうの時間枠について`RateLimit-Limit`、`RateLimit-Remaining`、`RateLimit-Reset` (秒単位) が含まれるため、クライアントは上限に達する前にペースを調整できます。',
            '各キーには1時間ごとと1日ごとの時間枠もあります。429では、上限に達した時間枠が`data.window`に示されます。',
            '429には秒単位の`Retry-After`が含まれます。その時間だけ待ってから、同じリクエストを再試行してください。',
            'Freeには月間のメール操作回数の枠があります。有料プランではメール操作は無制限で、呼び出しごとの課金はありません。',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: '新着メール向けのWebhook',
      blocks: [
        { p: 'ProとBusinessでは、受信トレイにメールが届いたときにMCPEmailsから指定のURLへPOSTできます。ワークフローはポーリングせずに新着メールで起動します。**APIキー**ページの**Webhook** → **Webhookを追加**でエンドポイントを作成し、対象の受信トレイを選んで、署名シークレットをコピーしてください。シークレットが表示されるのは1回だけです。ワークスペースには最大10個のエンドポイントを作成でき、監視できる受信トレイは全体で25個までです。URLはHTTPSで、ポートは443または8443である必要があります。テストボタンを使うと、署名付きの`ping`イベントを送信できます。' },
        { h3: 'イベント' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type`は`message.received`です。`message_ids`には、その受信トレイの`INBOX`フォルダーに届いた新しいメッセージが、1イベントあたり最大10件まで含まれます。`count`は届いた件数で、それより多いこともあります。',
            '既定では、ペイロードに含まれるのはIDだけで、内容は含まれません。ヘッダーを含めるよう設定したエンドポイントには、各メッセージの`id`、`from`、`subject`を含む`messages`リストも届きます。ヘッダーを読み取れなかった場合、イベントにはIDと`headers_omitted: true`だけが含まれます。',
            'メッセージはAPIキーを使い、`email_read` (`action: "read"`、`inbox_id`、`message_id`) で取得します。そのキーのスコープと受信トレイへのアクセスは通常どおり適用されます。',
            '配信は通常、メッセージの到着から約2分以内です。受信トレイは一定の間隔で確認されるため、即時ではありません。',
          ],
        },
        { h3: '署名を検証する' },
        { p: 'すべての配信には`MCPEmails-Signature: t=<unix seconds>,v1=<hex>`が含まれます。`v1`は、タイムスタンプ、ドット、生のリクエスト本文をつなげたものに対する、エンドポイントのシークレットをキーとしたHMAC-SHA256です。キーには表示されたとおりのシークレット全体を、`whsec_`の接頭辞も含めて使います。生の本文から署名を再計算し、定数時間で比較して、5分より古いタイムスタンプは拒否してください。' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: '再試行' },
        {
          items: [
            '10秒以内に任意の2xxステータスで応答してください。それ以外はすべて失敗とみなされます。リダイレクトも失敗扱いで、追跡されません。',
            '失敗した配信は、1分後、5分後、30分後、2時間後、6時間後、24時間後に再試行されます。再試行のたびに新しいタイムスタンプで署名し直されます。',
            '24時間にわたって失敗し続けた、または50回連続で失敗したエンドポイントは無効になり、ワークスペースのオーナーにメールで通知されます。ダッシュボードから再び有効にできます。',
            '処理済みの配信を無視するには`MCPEmails-Event-Id`を使います。再試行では同じイベントIDが送られます。',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'レシピ',
      blocks: [
        { h3: 'n8n: 新着メールでワークフローを実行する' },
        {
          items: [
            'HTTPメソッドを`POST`にした**Webhook**トリガーノードを追加し、その本番URLをMCPEmailsのダッシュボードでWebhookエンドポイントとして登録します。',
            '**HTTP Request**ノードを追加します。メソッドは`POST`、URLは`https://mcpemails.com/api/mcp`、認証は**Generic Credential Type** → **Header Auth**で、名前を`Authorization`、値を`Bearer mcpe_...`にします。',
            '**Send Body**をオンにして**JSON**を選び、下の本文を使って新しいメッセージを読み取ります。後続のノードは`result.structuredContent`でメッセージを受け取ります。',
            'n8nで署名を確認するには、Webhookノードで**Raw Body**を有効にし、**Code**ノードで上記の検証を実行します。セルフホストのn8nでは、`NODE_FUNCTION_ALLOW_BUILTIN=crypto`でcryptoモジュールを許可してください。',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'メールの読み取りと送信を自分で行うAI Agentノードについては、[n8nガイド](/docs/n8n)をご覧ください。' },
        { h3: 'Claude Code' },
        { p: 'ヘッダーにキーを入れてサーバーを追加します。OAuthログイン用のブラウザーがないヘッドレス環境やCIに適しています。' },
        { code: 'claudeCode', lang: 'bash' },
        { p: 'OAuthログインとスコープの選び方は[Claude Codeガイド](/docs/claude-code)で説明しています。' },
        { h3: '短いNodeスクリプト' },
        { p: '1つの受信トレイの未読メッセージをページごとにすべて一覧表示し、429が返ったら待機します。' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClawは既定でOAuthを使ってログインします。手順は[OpenClawガイド](/docs/openclaw)で説明しています。代わりにスコープ付きキーを使うには、サーバーエントリの`headers`マップにキーを入れ、`auth`は設定しないでください。OpenClawは、OAuthに設定されたエントリでは静的な`Authorization`ヘッダーを無視するためです。' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['プラン', '1分あたりのリクエスト数', 'Webhook'],
    yes: 'あり',
    no: 'なし',
  },
  cta: {
    title: '受信トレイ1つから、無料で始めましょう',
    sub: 'キーを作成してtools/listを呼び出し、自分のメールがJSONで返ってくるのを確かめてください。',
    button: '始める',
    pricing: '料金を見る',
    developers: '開発者がMCPEmailsを選ぶ理由',
  },
};

const it = {
  meta: {
    title: 'API email per sviluppatori: guida HTTP di MCPEmails',
    description:
      'Usa MCPEmails da script, n8n e dai tuoi agenti: chiavi API, scope, chiamate JSON-RPC con curl, paginazione, idempotenza, limiti di frequenza e webhook firmati.',
  },
  breadcrumb: 'Guida per sviluppatori',
  eyebrow: 'Documentazione',
  title: 'Sviluppa con MCPEmails',
  lead:
    'Tutto ciò che fa un client MCP, uno script può farlo con semplici richieste HTTPS. Un endpoint, una chiave API, JSON in ingresso e JSON in uscita. Questa guida copre l\'autenticazione, le tre chiamate che ti servono, gli errori, i nuovi tentativi, i limiti e i webhook per la nuova posta.',
  toc: 'In questa pagina',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: 'L\'endpoint',
      blocks: [
        { p: 'Ogni richiesta è una `POST` JSON-RPC 2.0 a `https://mcpemails.com/api/mcp`. È lo stesso endpoint usato da claude.ai, ChatGPT e dagli altri client MCP, con gli stessi strumenti e gli stessi permessi: uno script e un assistente in chat vedono lo stesso prodotto.' },
        {
          items: [
            'Invia `Content-Type: application/json` e `Accept: application/json`. La risposta è un singolo oggetto JSON.',
            'Il server non mantiene sessioni. Non c\'è niente da aprire o chiudere, e ogni richiesta porta con sé la propria intestazione `Authorization`.',
            'I risultati degli strumenti andati a buon fine contengono un oggetto tipizzato `structuredContent`, quindi non devi mai analizzare testo libero. Gli stessi dati si trovano in `content[0].text` come stringa JSON.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: 'Autenticazione',
      blocks: [
        { h3: 'Chiavi API' },
        {
          items: [
            'Crea una chiave nella dashboard in **Chiavi API** → **Nuova chiave**. Dalle il nome dello script o del workflow che la userà.',
            'Una chiave è `mcpe_` seguito da 64 caratteri esadecimali. Viene mostrata una sola volta, quando la crei, e ne viene salvato solo l\'hash. Copiala in quel momento: una chiave persa non si può recuperare, solo sostituire.',
            'Inviala a ogni richiesta come `Authorization: Bearer mcpe_...`. Non mettere mai una chiave in un URL o in una query string.',
            'Ogni piano può creare tutte le chiavi che servono. Usa una chiave per ogni script o workflow, così puoi revocarne una senza toccare le altre.',
            'Revocare una chiave nella pagina **Chiavi API** interrompe subito l\'accesso.',
          ],
        },
        { h3: 'Scope' },
        { p: 'Ogni chiave ha solo i permessi che selezioni quando la crei. Puoi cambiarli in seguito con **Modifica accesso**, e la modifica vale dalla chiamata successiva, senza ricollegare nulla.' },
        {
          table: {
            head: ['Scope', 'Consente'],
            rows: [
              ['`read:email`', 'Elencare, leggere e cercare messaggi, scaricare allegati, elencare caselle e cartelle.'],
              ['`search:email`', 'Mantenuto per le chiavi meno recenti. La ricerca è coperta da `read:email`.'],
              ['`send:email`', 'Inviare, rispondere e inoltrare.'],
              ['`manage:drafts`', 'Creare, aggiornare ed eliminare bozze. Per inviare una bozza serve anche `send:email`.'],
              ['`manage:folders`', 'Spostare, copiare, contrassegnare e archiviare messaggi; creare, rinominare ed eliminare cartelle; salvare file su Google Drive o OneDrive.'],
              ['`delete:email`', 'Eliminare messaggi, anche in blocco. Serve anche per spostare la posta nel Cestino o eliminare una cartella che contiene ancora posta.'],
              ['`manage:contacts`', 'Cercare contatti nella tua posta recente e nelle rubriche collegate.'],
              ['`schedule:email`', 'Programmare invii e gestire le email programmate.'],
              ['`manage:automations`', 'Creare regole che vengono eseguite a orari programmati senza che nessuno le sorvegli.'],
            ],
          },
        },
        { p: 'Parti da `read:email` e aggiungi uno scope di scrittura solo quando il workflow ne ha bisogno. Una chiamata fuori dagli scope della chiave viene rifiutata prima che contattiamo il tuo server di posta. Una chiave non va mai oltre l\'accesso del suo proprietario: su una casella aziendale in cui ha Può leggere, non può inviare.' },
        { h3: 'Accesso alle caselle' },
        { p: "Per impostazione predefinita una chiave raggiunge tutte le caselle che chi l'ha creata può usare: le caselle aziendali e le proprie caselle personali. Per limitarla ad alcune, apri **Modifica accesso** sulla chiave e scegli le caselle in **Accesso alle caselle**. Il limite viene verificato a ogni chiamata: una chiave limitata alla casella dell'assistenza non può leggere quella dell'amministrazione, qualunque cosa dica la richiesta." },
        { h3: 'OAuth per le app con connettore' },
        { p: 'Le app che le persone collegano da sole, come claude.ai, ChatGPT e altri client MCP, accedono con OAuth invece che con una chiave: registrazione dinamica del client, authorization code con PKCE e una schermata di consenso in cui l\'utente sceglie scope e caselle. Vedi [Collegamento OAuth](/docs#oauth). Per i tuoi script, server e workflow, una chiave API è più semplice.' },
      ],
    },
    {
      id: 'calls',
      h: 'Le tre chiamate',
      blocks: [
        { h3: '1. initialize (facoltativa)' },
        { p: 'I client MCP iniziano con `initialize`. Uno script può saltarla, perché il server non mantiene sessioni, ma è un modo poco costoso per verificare che la chiave funzioni e per leggere le istruzioni del server.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` restituisce tutti gli strumenti che questa chiave può chiamare, ciascuno con descrizione, schema di input e schema di output. Leggila all\'avvio invece di scrivere nel codice nomi di strumenti o argomenti: l\'elenco è filtrato in base agli scope della chiave, e col tempo gli strumenti acquisiscono nuovi argomenti.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: 'Chiama uno strumento per nome con i suoi argomenti. La maggior parte degli strumenti accetta una `action` che sceglie cosa fare, come `list`, `read` o `search` su `email_read`. Indica la casella con `inbox` (il suo indirizzo) o `inbox_id`; `inbox_list` restituisce entrambi.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: 'Un risultato andato a buon fine:' },
        { code: 'result', lang: 'json' },
        { p: 'Il [riferimento degli strumenti](/docs#tools) descrive ogni strumento, e la [guida a curl](/docs/curl) contiene altri esempi.' },
      ],
    },
    {
      id: 'errors',
      h: 'Errori',
      blocks: [
        { p: 'Ce ne sono di due tipi. Una richiesta che non è stato possibile eseguire torna come `error` JSON-RPC con uno stato HTTP. Una richiesta che ha raggiunto uno strumento ed è stata rifiutata da quello strumento torna come un normale `result` con `isError: true`, così un modello AI può leggerne il motivo. Basa la logica su `data.error_code` o sul codice in `_meta`, non sul testo del messaggio.' },
        {
          table: {
            head: ['Risposta', 'Quando', 'Cosa fare'],
            rows: [
              [
                'HTTP 401, `-32001`',
                'Chiave mancante, malformata, revocata o scaduta.',
                "Correggi l'intestazione `Authorization` o crea una nuova chiave. Riprovare non serve.",
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                'Alla chiave manca uno scope richiesto da questa azione dello strumento. `data.required_scopes` elenca quelli che la consentirebbero.',
                "Aggiungi lo scope con **Modifica accesso** o usa un'altra chiave.",
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                'Troppe richieste. `data.window` indica quale finestra si è riempita.',
                'Attendi `Retry-After` secondi (presenti anche in `data.retry_after`), poi ripeti la stessa richiesta.',
              ],
              [
                '`-32602`',
                'Nome di strumento sconosciuto. `data.available_tools` elenca i nomi che questa chiave può chiamare.',
                'Usa un nome restituito da `tools/list`.',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                'Gli argomenti non rispettano lo schema dello strumento. Non è stato eseguito nulla. Il testo indica ogni argomento errato e, quando il nome di un argomento è stato tirato a indovinare, indica quello che esiste.',
                'Correggi gli argomenti. Gli stessi argomenti vengono rifiutati allo stesso modo.',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                'Un workspace Free ha esaurito le azioni email del mese.',
                'Attendi la data di azzeramento indicata in `_meta` o passa a un piano a pagamento. I piani a pagamento hanno azioni email illimitate.',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                'La casella è impostata su **Conferma in chat**. Non è stato inviato nulla.',
                'Ripeti la chiamata identica con il codice `confirmation` preso da `_meta`, da 5 secondi a 30 minuti dopo. Vedi [Approvazione degli invii](/docs/api#approval).',
              ],
              [
                '`isError: true`, `reply_collision`',
                'In una casella condivisa, un collega ha risposto alla stessa conversazione nelle ultime 24 ore. Non è stato inviato nulla.',
                'Ripeti la stessa chiamata con `send_anyway: true` se la risposta deve partire comunque.',
              ],
              [
                '`isError: true`, altro',
                'Lo strumento è stato eseguito ed è fallito: messaggio non trovato, rifiuto del provider, destinatario non valido e così via.',
                'Leggi `content[0].text`. Dice cosa è successo e se è stato inviato qualcosa.',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: 'Paginazione',
      blocks: [
        { p: 'Ogni risultato di elenco e di ricerca termina con gli stessi quattro campi:' },
        {
          items: [
            '`has_more`: true quando esiste un\'altra pagina. Solo `has_more: false` significa che hai visto tutto.',
            '`next_offset`: ripassalo come `offset`, lasciando invariati tutti gli altri argomenti, per ottenere la pagina successiva. È `null` quando `has_more` è false.',
            '`total`: il numero di corrispondenze, oppure `null` quando il provider non è in grado di contarle. Non contraddice mai la pagina che hai in mano.',
            '`total_is_estimate`: true quando `total` è una stima o un valore minimo e non un conteggio esatto.',
          ],
        },
        { p: 'I corpi dei messaggi lunghi vengono suddivisi in finestre allo stesso modo: quando `body_truncated` è true, leggi di nuovo passando `body_next_offset` come `body_offset`.' },
      ],
    },
    {
      id: 'idempotency',
      h: 'Nuovi tentativi e chiavi di idempotenza',
      blocks: [
        { p: 'Una connessione che cade dopo un invio ti lascia senza sapere se l\'email è partita. Passa una `idempotency_key` e riprova con la stessa chiave: l\'operazione viene eseguita una volta sola.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            'Accettata su invii, risposte, inoltri, invii programmati, scritture di bozze e modifiche alla casella come spostamento, contrassegno ed eliminazione. `tools/list` mostra `idempotency_key` nello schema di input di ogni strumento che la accetta.',
            "Fino a 200 caratteri. Usa qualcosa che viene dal tuo sistema, come un numero d'ordine e il nome di un evento.",
            'Le chiavi valgono solo per la chiave API che le ha inviate e vengono ricordate per 24 ore.',
            "Un nuovo tentativo con la stessa chiave e gli stessi argomenti non viene eseguito di nuovo. Restituisce `idempotent_replay: true`, lo `status` originale e l'esito originale in `result`, compreso il `message_id` che potresti aver perso.",
            'La stessa chiave con argomenti diversi viene rifiutata con `idempotency_key_conflict`. Usa una chiave nuova per una nuova operazione.',
            'Un nuovo tentativo mentre la prima chiamata è ancora in corso restituisce `status: "processing"`. Riprova poco dopo.',
            'Quando il provider di posta ha rifiutato un invio prima di accettarlo, non è stato inviato nulla e la chiave viene liberata: il nuovo tentativo identico invia davvero.',
            'Quando l\'esito è incerto, la risposta ripetuta riporta `status: "unknown"`. Controlla la Posta inviata prima di inviare di nuovo con una chiave nuova.',
            'Per chiedere se un invio è partito, chiama `email_read` con `action: "send_status"` e la `idempotency_key` che hai usato, oppure il `send_id` del risultato dell\'invio. Legge solo i nostri registri e non invia mai nulla. La risposta contiene uno `status` come `sent`, `held`, `scheduled`, `failed` o `not_found`, e `safe_to_send_again`.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: 'Approvazione degli invii',
      blocks: [
        {
          p: 'Ogni casella ha una regola di invio, impostata nella dashboard in **Caselle** → la casella → **Regola di invio**. Decide che cosa restituisce un invio fatto dal tuo script.',
        },
        {
          items: [
            "**Invia automaticamente**: l'invio parte e il risultato contiene il suo `message_id`.",
            '**Controlla prima di inviare**: l\'invio restituisce `status: "pending_approval"` con un `approval_id` e un `review_url`. Non è partito nulla. Parte quando lo approva una persona che ha effettuato l\'accesso: nella pagina **Approvazioni**, dall\'email di approvazione o nell\'app MCPEmails per telefono. Una chiave API non può mai approvare.',
            '**Conferma in chat**: la prima chiamata viene rifiutata con `isError: true` e `chat_confirmation_required`, e non viene inviato nulla. `_meta["com.mcpemails/chat_confirmation"]` contiene un codice `confirmation`. Ripeti la chiamata identica con quel codice come `confirmation`, almeno 5 secondi e al massimo 30 minuti dopo. Un messaggio modificato richiede un nuovo codice. Questa regola è pensata per gli assistenti in chat; uno script non presidiato dovrebbe usare una delle altre due.',
          ],
        },
        {
          p: "Un invio può tornare come `pending_approval` anche da una casella impostata su **Invia automaticamente**: quando lo stesso messaggio è andato a molti destinatari nel giro di un'ora, o quando un workspace Business consente solo certi domini dei destinatari. Il risultato contiene allora `hold_reason`. Non inviare di nuovo un messaggio trattenuto; un nuovo tentativo con la stessa `idempotency_key` riporta la stessa approvazione invece di crearne una seconda.",
        },
        {
          p: 'Un invio trattenuto scade dopo 1 giorno, a meno che il workspace non abbia scelto 3, 7 o 14 giorni, e a quel punto non viene inviato nulla. Le regole di invio funzionano con tutti i piani. In una casella condivisa, una risposta a una conversazione a cui un collega ha risposto nelle ultime 24 ore viene rifiutata con `reply_collision`; ripetila con `send_anyway: true` per inviarla.',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: 'Limiti di frequenza',
      blocks: [
        { p: 'Ogni piano ha un tetto al minuto per l\'intero workspace. Una singola chiave può usare tutto il limite al minuto del piano; più chiavi lo condividono.' },
        { planTable: true },
        {
          items: [
            'Le risposte a `tools/call` includono `RateLimit-Limit`, `RateLimit-Remaining` e `RateLimit-Reset` (in secondi) per la finestra più vicina a riempirsi, così un client può regolare il proprio ritmo prima di raggiungere il limite.',
            'Ogni chiave ha anche finestre orarie e giornaliere. Un 429 indica in `data.window` la finestra che si è riempita.',
            'Un 429 include `Retry-After` in secondi. Attendi quel tempo, poi ripeti la stessa richiesta.',
            'Free include una quota mensile di azioni email. I piani a pagamento hanno azioni email illimitate e nessun costo per chiamata.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: 'Webhook per la nuova posta',
      blocks: [
        { p: "Con Pro e Business, MCPEmails può inviare una POST al tuo URL quando arriva posta in una casella, così un workflow parte all'arrivo di nuova posta invece di fare polling. Crea un endpoint nella pagina **Chiavi API** in **Webhook** → **Aggiungi webhook**, scegli le sue caselle e copia il segreto di firma, che viene mostrato una sola volta. Un workspace può avere fino a 10 endpoint, che insieme monitorano fino a 25 caselle. L'URL deve essere HTTPS, sulla porta 443 o 8443. Usa il pulsante di test per inviare un evento `ping` firmato." },
        { h3: 'L\'evento' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` è `message.received`. `message_ids` elenca i nuovi messaggi nella cartella `INBOX` di quella casella, fino a 10 per evento; `count` indica quanti ne sono arrivati, e possono essere di più.',
            "Per impostazione predefinita il payload contiene solo gli ID, nessun contenuto. Un endpoint impostato per includere le intestazioni riceve anche un elenco `messages` con `id`, `from` e `subject` di ogni messaggio. Quando non è stato possibile leggere le intestazioni, l'evento contiene solo gli ID e `headers_omitted: true`.",
            'Recupera il messaggio con `email_read` (`action: "read"`, l\'`inbox_id` e un `message_id`) usando una chiave API. Gli scope e l\'accesso alle caselle di quella chiave si applicano come sempre.',
            'La consegna avviene di solito entro due minuti circa dall\'arrivo del messaggio. Le caselle vengono controllate a intervalli programmati, quindi non è istantanea.',
          ],
        },
        { h3: 'Verifica la firma' },
        { p: 'Ogni consegna include `MCPEmails-Signature: t=<unix seconds>,v1=<hex>`, dove `v1` è l\'HMAC-SHA256 del timestamp, di un punto e del corpo grezzo della richiesta, calcolato usando come chiave il segreto dell\'endpoint. La chiave è l\'intero segreto così come viene mostrato, prefisso `whsec_` compreso. Ricalcola la firma sul corpo grezzo, confrontala in tempo costante e rifiuta un timestamp più vecchio di cinque minuti.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: 'Nuovi tentativi' },
        {
          items: [
            'Rispondi con un qualsiasi stato 2xx entro 10 secondi. Tutto il resto conta come errore, compreso un reindirizzamento, che non viene seguito.',
            'Una consegna fallita viene ritentata dopo 1 minuto, 5 minuti, 30 minuti, 2 ore, 6 ore e 24 ore. Ogni nuovo tentativo viene firmato di nuovo con un timestamp aggiornato.',
            'Un endpoint che fallisce da 24 ore, o per 50 volte di fila, viene disattivato e il proprietario del workspace viene avvisato via email. Puoi riattivarlo dalla dashboard.',
            'Usa `MCPEmails-Event-Id` per ignorare una consegna che hai già elaborato. Un nuovo tentativo porta lo stesso ID evento.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: 'Ricette',
      blocks: [
        { h3: 'n8n: avvia un workflow all\'arrivo di nuova posta' },
        {
          items: [
            'Aggiungi un nodo trigger **Webhook** con metodo HTTP `POST` e registra il suo URL di produzione come endpoint webhook nella dashboard di MCPEmails.',
            'Aggiungi un nodo **HTTP Request**: metodo `POST`, URL `https://mcpemails.com/api/mcp`, autenticazione **Generic Credential Type** → **Header Auth** con nome `Authorization` e valore `Bearer mcpe_...`.',
            'Attiva **Send Body**, scegli **JSON** e usa il corpo qui sotto per leggere il nuovo messaggio. I nodi successivi ricevono il messaggio in `result.structuredContent`.',
            'Per verificare la firma in n8n, attiva **Raw Body** sul nodo Webhook ed esegui la verifica qui sopra in un nodo **Code**. Su n8n in self-hosting, consenti il modulo crypto con `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: 'Per un nodo AI Agent che legge e invia posta da solo, vedi la [guida a n8n](/docs/n8n).' },
        { h3: 'Claude Code' },
        { p: 'Aggiungi il server con una chiave in un\'intestazione. È la soluzione adatta alle macchine headless e alla CI, dove non c\'è un browser per l\'accesso OAuth:' },
        { code: 'claudeCode', lang: 'bash' },
        { p: 'La [guida a Claude Code](/docs/claude-code) copre l\'accesso OAuth e la scelta degli scope.' },
        { h3: 'Un breve script Node' },
        { p: 'Elenca tutti i messaggi non letti di una casella, pagina per pagina, e in caso di 429 attende prima di riprovare:' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw accede con OAuth per impostazione predefinita; la [guida a OpenClaw](/docs/openclaw) spiega i passaggi. Per usare invece una chiave con scope limitati, inseriscila nella mappa `headers` della voce del server e lascia `auth` non impostato, perché OpenClaw ignora un\'intestazione `Authorization` statica su una voce impostata su OAuth.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['Piano', 'Richieste al minuto', 'Webhook'],
    yes: 'Sì',
    no: 'No',
  },
  cta: {
    title: 'Inizia con una casella, gratis',
    sub: 'Crea una chiave, chiama tools/list e guarda la tua posta tornare in formato JSON.',
    button: 'Inizia',
    pricing: 'Vedi i prezzi',
    developers: 'Perché gli sviluppatori usano MCPEmails',
  },
};

const ko = {
  meta: {
    title: '개발자를 위한 이메일 API: MCPEmails HTTP 가이드',
    description:
      '스크립트, n8n, 직접 만든 에이전트에서 MCPEmails를 호출하세요. API 키와 권한, curl로 보내는 JSON-RPC 호출, 페이지네이션, 멱등성, 요청 한도, 서명된 웹훅을 다룹니다.',
  },
  breadcrumb: '개발자 가이드',
  eyebrow: '문서',
  title: 'MCPEmails로 개발하기',
  lead:
    'MCP 클라이언트가 하는 모든 일을 스크립트는 일반 HTTPS로 할 수 있습니다. 엔드포인트 하나, API 키 하나, 요청도 응답도 JSON입니다. 이 가이드는 인증, 꼭 필요한 세 가지 호출, 오류, 재시도, 한도, 새 메일 웹훅을 다룹니다.',
  toc: '이 페이지의 내용',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: '엔드포인트',
      blocks: [
        { p: '모든 요청은 `https://mcpemails.com/api/mcp`로 보내는 JSON-RPC 2.0 `POST`입니다. claude.ai, ChatGPT를 비롯한 MCP 클라이언트가 쓰는 것과 같은 엔드포인트이고 도구와 권한도 같으므로, 스크립트와 채팅 어시스턴트가 하나의 제품을 봅니다.' },
        {
          items: [
            '`Content-Type: application/json`과 `Accept: application/json`을 보내세요. 응답은 JSON 객체 하나입니다.',
            '서버는 세션을 유지하지 않습니다. 열거나 닫을 것이 없고, 모든 요청에 `Authorization` 헤더를 직접 담아 보냅니다.',
            '성공한 도구 결과에는 타입이 정해진 `structuredContent` 객체가 들어 있어 문장을 파싱할 필요가 없습니다. 같은 데이터가 `content[0].text`에 JSON 문자열로도 들어 있습니다.',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: '인증',
      blocks: [
        { h3: 'API 키' },
        {
          items: [
            '대시보드의 **API 키** → **새 키**에서 키를 만드세요. 키를 사용할 스크립트나 워크플로의 이름을 붙이세요.',
            '키는 `mcpe_` 뒤에 16진수 64자가 붙은 형태입니다. 만들 때 한 번만 표시되며 해시만 저장됩니다. 그때 복사해 두세요. 분실한 키는 복구할 수 없고 새 키로 교체해야 합니다.',
            '모든 요청에 `Authorization: Bearer mcpe_...`로 보내세요. 키를 URL이나 쿼리 문자열에 넣지 마세요.',
            '모든 요금제에서 필요한 만큼 키를 만들 수 있습니다. 스크립트나 워크플로마다 키를 하나씩 쓰면 다른 키에 영향을 주지 않고 하나만 폐기할 수 있습니다.',
            '**API 키** 페이지에서 키를 폐기하면 접근 권한이 즉시 사라집니다.',
          ],
        },
        { h3: '권한' },
        { p: '각 키에는 만들 때 선택한 권한만 부여됩니다. 나중에 **접근 권한 편집**에서 바꿀 수 있고, 변경 내용은 다시 연결하지 않아도 다음 호출부터 적용됩니다.' },
        {
          table: {
            head: ['권한', '허용하는 작업'],
            rows: [
              ['`read:email`', '메일 목록 조회, 읽기, 검색, 첨부 파일 다운로드, 메일함과 폴더 목록 조회.'],
              ['`search:email`', '이전에 만든 키를 위해 남아 있습니다. 검색은 `read:email`에 포함됩니다.'],
              ['`send:email`', '보내기, 답장, 전달.'],
              ['`manage:drafts`', '초안 만들기, 수정, 삭제. 초안을 보내려면 `send:email`도 필요합니다.'],
              ['`manage:folders`', '메일 이동, 복사, 표시, 보관. 폴더 만들기, 이름 변경, 삭제. Google Drive 또는 OneDrive에 파일 저장.'],
              ['`delete:email`', '메일 삭제와 일괄 삭제. 메일을 휴지통으로 옮기거나 메일이 남아 있는 폴더를 삭제할 때도 필요합니다.'],
              ['`manage:contacts`', '최근 메일과 연결한 주소록에서 연락처 검색.'],
              ['`schedule:email`', '예약 발송과 예약 메일 관리.'],
              ['`manage:automations`', '지켜보는 사람 없이 일정에 따라 실행되는 규칙 만들기.'],
            ],
          },
        },
        { p: '`read:email`로 시작하고, 쓰기 권한은 워크플로에 필요할 때만 추가하세요. 키의 권한을 벗어난 호출은 메일 서버에 연결하기 전에 거부됩니다. 키는 소유자의 접근 권한을 넘어서지 못합니다. 소유자가 읽기 가능 권한만 가진 회사 메일함에서는 키로 메일을 보낼 수 없습니다.' },
        { h3: '메일함 접근 권한' },
        { p: '키는 기본적으로 만든 사람이 사용할 수 있는 모든 메일함, 즉 회사 메일함과 본인의 개인 메일함에 접근합니다. 일부 메일함으로 제한하려면 키에서 **접근 권한 편집**을 열고 **메일함 접근 권한**에서 메일함을 선택하세요. 이 제한은 호출할 때마다 확인하므로, 고객 지원 메일함으로 제한한 키는 요청에 무엇이 담겨 있든 재무 메일함을 읽을 수 없습니다.' },
        { h3: '커넥터 앱을 위한 OAuth' },
        { p: 'claude.ai, ChatGPT를 비롯한 MCP 클라이언트처럼 사용자가 직접 연결하는 앱은 키 대신 OAuth로 로그인합니다. 동적 클라이언트 등록, PKCE를 사용하는 인증 코드 방식, 그리고 사용자가 권한과 메일함을 고르는 접근 허용 화면을 거칩니다. [OAuth 연결](/docs#oauth)을 참고하세요. 직접 만든 스크립트, 서버, 워크플로에는 API 키가 더 간단합니다.' },
      ],
    },
    {
      id: 'calls',
      h: '세 가지 호출',
      blocks: [
        { h3: '1. initialize(선택)' },
        { p: 'MCP 클라이언트는 `initialize`로 시작합니다. 서버가 세션을 유지하지 않으므로 스크립트는 건너뛰어도 되지만, 키가 작동하는지 확인하고 서버의 안내문을 읽는 손쉬운 방법입니다.' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list`는 이 키로 호출할 수 있는 모든 도구를 설명, 입력 스키마, 출력 스키마와 함께 반환합니다. 도구 이름이나 인수를 하드코딩하지 말고 시작할 때 이 목록을 읽으세요. 목록은 키의 권한에 따라 걸러지고, 도구에는 시간이 지나면서 인수가 추가됩니다.' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: '도구를 이름과 인수로 호출합니다. 대부분의 도구는 할 일을 고르는 `action`을 받습니다. 예를 들어 `email_read`에는 `list`, `read`, `search`가 있습니다. 메일함은 `inbox`(주소) 또는 `inbox_id`로 지정하세요. `inbox_list`가 둘 다 반환합니다.' },
        { code: 'toolsCall', lang: 'bash' },
        { p: '성공한 결과:' },
        { code: 'result', lang: 'json' },
        { p: '[도구 레퍼런스](/docs#tools)에 각 도구의 설명이 있고, [curl 가이드](/docs/curl)에 더 많은 예시가 있습니다.' },
      ],
    },
    {
      id: 'errors',
      h: '오류',
      blocks: [
        { p: '오류는 두 종류입니다. 아예 실행되지 못한 요청은 HTTP 상태 코드와 함께 JSON-RPC `error`로 돌아옵니다. 도구까지 도달했지만 도구가 거부한 요청은 `isError: true`가 담긴 일반 `result`로 돌아오므로 AI 모델이 이유를 읽을 수 있습니다. 메시지 문구가 아니라 `data.error_code` 또는 `_meta` 코드로 분기하세요.' },
        {
          table: {
            head: ['응답', '발생하는 경우', '해결 방법'],
            rows: [
              [
                'HTTP 401, `-32001`',
                '키가 없거나, 형식이 잘못되었거나, 폐기 또는 만료되었습니다.',
                '`Authorization` 헤더를 고치거나 새 키를 만드세요. 다시 시도해도 해결되지 않습니다.',
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                '이 도구 작업에 필요한 권한이 키에 없습니다. `data.required_scopes`에 필요한 권한이 나열됩니다.',
                '**접근 권한 편집**에서 권한을 추가하거나 다른 키를 사용하세요.',
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                '요청이 너무 많습니다. `data.window`가 어느 구간이 찼는지 알려 줍니다.',
                '`Retry-After`초(`data.retry_after`에도 있음) 동안 기다린 뒤 같은 요청을 다시 보내세요.',
              ],
              [
                '`-32602`',
                '알 수 없는 도구 이름입니다. `data.available_tools`에 이 키로 호출할 수 있는 이름이 나열됩니다.',
                '`tools/list`에 있는 이름을 사용하세요.',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                '인수가 도구의 스키마를 통과하지 못했습니다. 아무것도 실행되지 않았습니다. 응답 텍스트가 잘못된 인수를 하나씩 알려 주고, 인수 이름을 추측해서 쓴 경우에는 실제로 있는 이름을 알려 줍니다.',
                '인수를 고치세요. 같은 인수는 같은 방식으로 거부됩니다.',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                'Free 워크스페이스가 이번 달 이메일 작업을 모두 사용했습니다.',
                '`_meta`에 있는 초기화 날짜까지 기다리거나 업그레이드하세요. 유료 요금제는 이메일 작업이 무제한입니다.',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                '메일함이 **채팅에서 확인**으로 설정되어 있습니다. 아무것도 발송되지 않았습니다.',
                '5초에서 30분 뒤에 `_meta`의 `confirmation` 코드를 넣어 동일한 호출을 반복하세요. [발송 승인](/docs/api#approval)을 참고하세요.',
              ],
              [
                '`isError: true`, `reply_collision`',
                '공유 메일함에서 지난 24시간 안에 팀원이 같은 대화에 답장했습니다. 아무것도 발송되지 않았습니다.',
                '그래도 답장을 보내야 한다면 `send_anyway: true`를 넣어 같은 호출을 반복하세요.',
              ],
              [
                '`isError: true`, 기타',
                '도구가 실행되었지만 실패했습니다. 메일을 찾을 수 없음, 메일 서비스의 거부, 잘못된 수신자 등입니다.',
                '`content[0].text`를 읽으세요. 무슨 일이 있었는지, 발송된 것이 있는지 알려 줍니다.',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: '페이지네이션',
      blocks: [
        { p: '모든 목록과 검색 결과는 같은 네 개의 필드로 끝납니다.' },
        {
          items: [
            '`has_more`: 다음 페이지가 있으면 true입니다. `has_more: false`일 때만 전부 본 것입니다.',
            '`next_offset`: 다른 인수는 그대로 두고 이 값을 `offset`으로 넘기면 다음 페이지를 받습니다. `has_more`가 false이면 `null`입니다.',
            '`total`: 일치하는 항목 수입니다. 메일 서비스가 셀 수 없으면 `null`입니다. 지금 받은 페이지와 어긋나는 일은 없습니다.',
            '`total_is_estimate`: `total`이 정확한 수가 아니라 추정치이거나 최솟값이면 true입니다.',
          ],
        },
        { p: '긴 메일 본문도 같은 방식으로 나누어 받습니다. `body_truncated`가 true이면 `body_next_offset` 값을 `body_offset`으로 넣어 다시 읽으세요.' },
      ],
    },
    {
      id: 'idempotency',
      h: '재시도와 멱등성 키',
      blocks: [
        { p: '발송 직후 연결이 끊기면 메일이 나갔는지 알 수 없습니다. `idempotency_key`를 넘기고 같은 키로 재시도하세요. 작업은 한 번만 실행됩니다.' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            '보내기, 답장, 전달, 예약 발송, 초안 쓰기, 그리고 이동, 표시, 삭제 같은 메일함 변경에 사용할 수 있습니다. `tools/list`는 이 키를 받는 모든 도구의 입력 스키마에 `idempotency_key`를 표시합니다.',
            '최대 200자입니다. 주문 번호와 이벤트 이름처럼 자체 시스템에 있는 값을 사용하세요.',
            '키는 그 키를 보낸 API 키 범위 안에서만 유효하며 24시간 동안 기억됩니다.',
            '같은 키와 같은 인수로 재시도하면 다시 실행되지 않습니다. `idempotent_replay: true`, 원래의 `status`, 그리고 `result`에 원래 결과를 반환하며, 놓쳤을 수 있는 `message_id`도 포함됩니다.',
            '같은 키에 다른 인수를 쓰면 `idempotency_key_conflict`로 거부됩니다. 새 작업에는 새 키를 사용하세요.',
            '첫 호출이 아직 실행 중일 때 재시도하면 `status: "processing"`을 반환합니다. 잠시 후 다시 시도하세요.',
            '메일 서비스가 발송을 접수하기 전에 거부한 경우에는 아무것도 발송되지 않았고 키가 해제되므로, 똑같은 재시도가 실제로 발송됩니다.',
            '결과가 불확실하면 재실행 응답에 `status: "unknown"`이 표시됩니다. 새 키로 다시 보내기 전에 보낸편지함을 확인하세요.',
            '발송이 나갔는지 확인하려면 `action: "send_status"`와 사용한 `idempotency_key`, 또는 발송 결과의 `send_id`를 넣어 `email_read`를 호출하세요. 저희 기록만 읽으며 아무것도 발송하지 않습니다. 응답에는 `sent`, `held`, `scheduled`, `failed`, `not_found` 같은 `status`와 `safe_to_send_again`이 담깁니다.',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: '발송 승인',
      blocks: [
        {
          p: '메일함마다 전송 규칙이 있으며, 대시보드의 **메일함** → 해당 메일함 → **전송 규칙**에서 설정합니다. 스크립트에서 보낸 발송이 무엇을 반환할지는 이 규칙에 따라 정해집니다.',
        },
        {
          items: [
            '**자동 전송**: 메일이 발송되고 결과에 `message_id`가 담깁니다.',
            '**전송 전 검토**: 발송은 `approval_id`와 `review_url`이 담긴 `status: "pending_approval"`을 반환합니다. 아직 아무것도 나가지 않았습니다. 로그인한 사람이 **승인** 페이지, 승인 이메일, MCPEmails 휴대전화 앱 중 한 곳에서 승인하면 발송됩니다. API 키는 절대 승인할 수 없습니다.',
            '**채팅에서 확인**: 첫 호출은 `isError: true`와 `chat_confirmation_required`로 거부되며 아무것도 발송되지 않습니다. `_meta["com.mcpemails/chat_confirmation"]`에 `confirmation` 코드가 담깁니다. 최소 5초, 최대 30분 뒤에 그 코드를 `confirmation`으로 넣어 동일한 호출을 반복하세요. 메일이 바뀌면 새 코드가 필요합니다. 이 규칙은 채팅 어시스턴트용이므로, 무인 스크립트에는 나머지 둘 중 하나를 사용하세요.',
          ],
        },
        {
          p: '**자동 전송**으로 설정된 메일함에서도 발송이 `pending_approval`로 돌아올 수 있습니다. 같은 메일이 1시간 안에 많은 수신자에게 갔거나, Business 워크스페이스에서 특정 수신 도메인만 허용하는 경우입니다. 이때 결과에는 `hold_reason`이 담깁니다. 보류된 메일을 다시 보내지 마세요. 같은 `idempotency_key`로 재시도하면 두 번째 승인 요청을 만들지 않고 같은 승인 요청을 알려 줍니다.',
        },
        {
          p: '보류된 발송은 워크스페이스에서 3일, 7일, 14일을 선택하지 않았다면 1일 뒤에 만료되며, 그 뒤에는 아무것도 발송되지 않습니다. 전송 규칙은 모든 요금제에서 작동합니다. 공유 메일함에서 팀원이 지난 24시간 안에 답장한 대화에 보내는 답장은 `reply_collision`으로 거부됩니다. 보내려면 `send_anyway: true`를 넣어 반복하세요.',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: '요청 한도',
      blocks: [
        { p: '요금제마다 워크스페이스 전체에 적용되는 분당 한도가 있습니다. 키 하나가 요금제의 분당 한도를 전부 쓸 수 있고, 키가 여러 개면 한도를 나누어 씁니다.' },
        { planTable: true },
        {
          items: [
            '`tools/call` 응답에는 한도에 더 가까운 구간을 기준으로 `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`(초 단위)이 담기므로, 클라이언트가 한도에 닿기 전에 속도를 조절할 수 있습니다.',
            '키마다 시간당, 일일 구간도 있습니다. 429 응답은 어느 구간이 찼는지 `data.window`로 알려 줍니다.',
            '429 응답에는 초 단위 `Retry-After`가 담깁니다. 그만큼 기다린 뒤 같은 요청을 다시 보내세요.',
            'Free에는 매월 일정량의 이메일 작업이 포함됩니다. 유료 요금제는 이메일 작업이 무제한이며 호출당 요금이 없습니다.',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: '새 메일 웹훅',
      blocks: [
        { p: 'Pro와 Business에서는 메일함에 메일이 도착하면 MCPEmails가 지정한 URL로 POST 요청을 보내므로, 워크플로가 폴링 없이 새 메일에 맞춰 시작됩니다. **API 키** 페이지의 **웹훅** → **웹훅 추가**에서 엔드포인트를 만들고, 메일함을 선택하고, 한 번만 표시되는 서명 시크릿을 복사하세요. 워크스페이스당 엔드포인트는 최대 10개이며, 모두 합쳐 최대 25개의 메일함을 지켜봅니다. URL은 HTTPS여야 하며 포트는 443 또는 8443이어야 합니다. 테스트 버튼으로 서명된 `ping` 이벤트를 보낼 수 있습니다.' },
        { h3: '이벤트' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type`은 `message.received`입니다. `message_ids`는 해당 메일함의 `INBOX` 폴더에 새로 온 메일을 이벤트당 최대 10개까지 나열하고, `count`는 도착한 메일 수이며 그보다 많을 수 있습니다.',
            '기본적으로 페이로드에는 id만 담기고 내용은 없습니다. 헤더를 포함하도록 설정한 엔드포인트는 각 메일의 `id`, `from`, `subject`가 담긴 `messages` 목록도 받습니다. 헤더를 읽지 못한 경우에는 이벤트에 id와 `headers_omitted: true`만 담깁니다.',
            'API 키를 사용해 `email_read`(`action: "read"`, `inbox_id`, `message_id`)로 메일을 가져오세요. 그 키의 권한과 메일함 접근 권한이 평소처럼 적용됩니다.',
            '전달은 보통 메일이 도착한 뒤 약 2분 안에 이루어집니다. 메일함은 일정에 따라 확인하므로 즉시 전달되지는 않습니다.',
          ],
        },
        { h3: '서명 검증' },
        { p: '모든 전달에는 `MCPEmails-Signature: t=<unix seconds>,v1=<hex>`가 담깁니다. `v1`은 타임스탬프, 점, 원본 요청 본문을 이어 붙인 값을 엔드포인트의 시크릿으로 계산한 HMAC-SHA256입니다. 키는 표시된 시크릿 전체이며 `whsec_` 접두사도 포함합니다. 원본 본문으로 서명을 다시 계산해 상수 시간으로 비교하고, 타임스탬프가 5분 넘게 지났으면 거부하세요.' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: '재시도' },
        {
          items: [
            '10초 안에 2xx 상태 코드로 응답하세요. 그 밖의 응답은 모두 실패로 처리합니다. 리디렉션도 실패이며 따라가지 않습니다.',
            '실패한 전달은 1분, 5분, 30분, 2시간, 6시간, 24시간 뒤에 재시도합니다. 재시도할 때마다 새 타임스탬프로 다시 서명합니다.',
            '24시간 동안 또는 50회 연속으로 실패한 엔드포인트는 비활성화되고, 워크스페이스 소유자에게 이메일로 알립니다. 대시보드에서 다시 켤 수 있습니다.',
            '`MCPEmails-Event-Id`를 사용해 이미 처리한 전달을 무시하세요. 재시도에는 같은 이벤트 id가 담깁니다.',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: '활용 예시',
      blocks: [
        { h3: 'n8n: 새 메일이 오면 워크플로 실행' },
        {
          items: [
            'HTTP 메서드가 `POST`인 **Webhook** 트리거 노드를 추가하고, 그 프로덕션 URL을 MCPEmails 대시보드에 웹훅 엔드포인트로 등록하세요.',
            '**HTTP Request** 노드를 추가하세요. 메서드는 `POST`, URL은 `https://mcpemails.com/api/mcp`, 인증은 **Generic Credential Type** → **Header Auth**이며 이름은 `Authorization`, 값은 `Bearer mcpe_...`입니다.',
            '**Send Body**를 켜고 **JSON**을 선택한 뒤 아래 본문으로 새 메일을 읽으세요. 다음 노드는 `result.structuredContent`에서 메일을 받습니다.',
            'n8n에서 서명을 확인하려면 Webhook 노드에서 **Raw Body**를 켜고 위의 검증 코드를 **Code** 노드에서 실행하세요. 셀프 호스팅 n8n에서는 `NODE_FUNCTION_ALLOW_BUILTIN=crypto`로 crypto 모듈을 허용하세요.',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: '메일을 직접 읽고 보내는 AI Agent 노드는 [n8n 가이드](/docs/n8n)를 참고하세요.' },
        { h3: 'Claude Code' },
        { p: '헤더에 키를 담아 서버를 추가하세요. OAuth 로그인에 쓸 브라우저가 없는 헤드리스 머신과 CI에 적합합니다.' },
        { code: 'claudeCode', lang: 'bash' },
        { p: '[Claude Code 가이드](/docs/claude-code)에서 OAuth 로그인과 권한 선택을 다룹니다.' },
        { h3: '짧은 Node 스크립트' },
        { p: '메일함 하나의 읽지 않은 메일을 페이지 단위로 모두 나열하고, 429가 오면 기다렸다가 계속합니다.' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw는 기본적으로 OAuth로 로그인하며, [OpenClaw 가이드](/docs/openclaw)에서 그 과정을 안내합니다. 권한이 제한된 키를 대신 쓰려면 서버 항목의 `headers` 맵에 키를 넣고 `auth`는 설정하지 마세요. OpenClaw는 OAuth로 설정된 항목의 고정 `Authorization` 헤더를 무시하기 때문입니다.' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['요금제', '분당 요청 수', '웹훅'],
    yes: '지원',
    no: '미지원',
  },
  cta: {
    title: '메일함 하나로 무료로 시작하세요',
    sub: '키를 만들고 tools/list를 호출해, 내 메일이 JSON으로 돌아오는 것을 확인하세요.',
    button: '시작하기',
    pricing: '요금 보기',
    developers: '개발자가 MCPEmails를 쓰는 이유',
  },
};

const zh = {
  meta: {
    title: '面向开发者的邮件 API：MCPEmails HTTP 指南',
    description:
      'MCPEmails 开发者 API 指南：用普通 HTTPS 向同一个端点发送 JSON-RPC 2.0 请求，以 API 密钥验证身份。涵盖权限范围、curl 示例、错误与重试、分页、幂等键、速率限制，以及新邮件的签名 Webhook。',
  },
  breadcrumb: '开发者指南',
  eyebrow: '文档',
  title: '基于 MCPEmails 构建',
  lead:
    'MCP 客户端能做的一切，脚本都能用普通 HTTPS 完成。一个端点，一个 API 密钥，JSON 进，JSON 出。本指南涵盖身份验证、你需要的三个调用、错误、重试、限制，以及新邮件的 webhook。',
  toc: '本页内容',
  codeLabels: {
    bash: 'bash',
    http: 'HTTP',
    json: 'JSON',
    js: 'JavaScript',
  },
  sections: [
    {
      id: 'endpoint',
      h: '端点',
      blocks: [
        { p: '每个请求都是发往 `https://mcpemails.com/api/mcp` 的 JSON-RPC 2.0 `POST`。这与 claude.ai、ChatGPT 和其他 MCP 客户端使用的是同一个端点，工具相同，权限相同，所以脚本和聊天助手看到的是同一个产品。' },
        {
          items: [
            '发送 `Content-Type: application/json` 和 `Accept: application/json`。响应是一个 JSON 对象。',
            '服务器不保存会话。没有需要打开或关闭的东西，每个请求都带自己的 `Authorization` 头。',
            '成功的工具结果带有类型化的 `structuredContent` 对象，你不必解析自然语言。同样的数据也以 JSON 字符串形式放在 `content[0].text` 中。',
          ],
        },
      ],
    },
    {
      id: 'auth',
      h: '身份验证',
      blocks: [
        { h3: 'API 密钥' },
        {
          items: [
            '在控制台的 **API 密钥** → **新建密钥** 中创建密钥。按将要使用它的脚本或工作流命名。',
            '密钥是 `mcpe_` 加 64 个十六进制字符。它只在创建时显示一次，之后只保存哈希。请当场复制；丢失的密钥无法找回，只能替换。',
            '每次请求都以 `Authorization: Bearer mcpe_...` 的形式发送。切勿把密钥放进 URL 或查询字符串。',
            '每个套餐都可以创建任意数量的密钥。每个脚本或工作流用一个密钥，这样撤销一个不会影响其他的。',
            '在 **API 密钥** 页面撤销密钥会立即终止访问。',
          ],
        },
        { h3: '权限范围' },
        { p: '每个密钥只拥有你在创建时勾选的权限。之后可以通过 **修改权限** 调整，改动在下一次调用时生效，无需重新连接。' },
        {
          table: {
            head: ['权限范围', '允许的操作'],
            rows: [
              ['`read:email`', '列出、阅读和搜索邮件，下载附件，列出收件箱和文件夹。'],
              ['`search:email`', '为旧密钥保留。搜索已由 `read:email` 覆盖。'],
              ['`send:email`', '发送、回复和转发。'],
              ['`manage:drafts`', '创建、更新和删除草稿。发送草稿还需要 `send:email`。'],
              ['`manage:folders`', '移动、复制、标记和归档邮件；创建、重命名和删除文件夹；将文件保存到 Google Drive 或 OneDrive。'],
              ['`delete:email`', '删除和批量删除邮件。把邮件移到 Trash 或删除仍有邮件的文件夹时也需要它。'],
              ['`manage:contacts`', '从最近的邮件和已连接的通讯录中搜索联系人。'],
              ['`schedule:email`', '定时发送以及管理已定时的邮件。'],
              ['`manage:automations`', '创建按计划运行、无需有人看管的规则。'],
            ],
          },
        },
        { p: '从 `read:email` 开始，只在工作流确实需要时再添加写入权限。超出密钥权限范围的调用会在我们联系你的邮件服务器之前被拒绝。密钥的权限永远不会超过其所有者的访问权限：在所有者只有 Can read 的公司邮箱上，它无法发送。' },
        { h3: '收件箱访问' },
        { p: '默认情况下，密钥可以访问其创建者可使用的所有收件箱：公司邮箱以及创建者自己的个人邮箱。要把它限定在其中几个，请在密钥上打开 **修改权限**，在 **可用邮箱** 下选择收件箱。这一限制在每次调用时都会检查，所以限定在支持收件箱的密钥读不到财务收件箱，无论请求怎么写。' },
        { h3: '连接器应用的 OAuth' },
        { p: '由用户自行连接的应用，例如 claude.ai、ChatGPT 和其他 MCP 客户端，使用 OAuth 而不是密钥登录：动态客户端注册、带 PKCE 的授权码，以及一个由用户选择权限范围和收件箱的授权页面。参见 [OAuth 连接](/docs#oauth)。对于你自己的脚本、服务器和工作流，API 密钥更简单。' },
      ],
    },
    {
      id: 'calls',
      h: '三个调用',
      blocks: [
        { h3: '1. initialize（可选）' },
        { p: 'MCP 客户端以 `initialize` 开始。脚本可以跳过它，因为服务器不保存会话，但它是检查密钥是否可用、读取服务器说明的低成本方式。' },
        { code: 'initialize', lang: 'bash' },
        { h3: '2. tools/list' },
        { p: '`tools/list` 返回该密钥可以调用的每个工具，包括描述、输入 schema 和输出 schema。请在启动时读取它，而不是硬编码工具名或参数：列表按密钥的权限范围过滤，而且工具会随时间增加参数。' },
        { code: 'toolsList', lang: 'bash' },
        { h3: '3. tools/call' },
        { p: '按名称调用工具并传入参数。大多数工具接受一个 `action` 来决定做什么，例如 `email_read` 上的 `list`、`read` 或 `search`。用 `inbox`（邮箱地址）或 `inbox_id` 指定邮箱；`inbox_list` 会同时返回两者。' },
        { code: 'toolsCall', lang: 'bash' },
        { p: '一个成功的结果：' },
        { code: 'result', lang: 'json' },
        { p: '[工具参考](/docs#tools) 介绍每个工具，[curl 指南](/docs/curl) 有更多示例。' },
      ],
    },
    {
      id: 'errors',
      h: '错误',
      blocks: [
        { p: '错误有两类。完全无法执行的请求以带 HTTP 状态码的 JSON-RPC `error` 返回。到达了工具但被工具拒绝的请求以普通 `result` 返回，并带 `isError: true`，这样 AI 模型可以读到原因。请根据 `data.error_code` 或 `_meta` 中的代码分支，不要依赖消息文本。' },
        {
          table: {
            head: ['响应', '何时出现', '如何处理'],
            rows: [
              [
                'HTTP 401, `-32001`',
                '密钥缺失、格式错误、已撤销或已过期。',
                '修正 `Authorization` 头或创建新密钥。重试没有用。',
              ],
              [
                'HTTP 403, `-32004`, `insufficient_scope`',
                '密钥缺少此工具操作所需的权限范围。`data.required_scopes` 列出了可以放行的权限。',
                '通过 **修改权限** 添加该权限范围，或换用另一个密钥。',
              ],
              [
                'HTTP 429, `-32003`, `rate_limit_exceeded`',
                '请求过多。`data.window` 说明哪个窗口已满。',
                '等待 `Retry-After` 秒（也在 `data.retry_after` 中），然后重试同一请求。',
              ],
              [
                '`-32602`',
                '未知的工具名。`data.available_tools` 列出该密钥可以调用的名称。',
                '使用 `tools/list` 中的名称。',
              ],
              [
                '`isError: true`, `invalid_arguments`',
                '参数未通过工具的 schema 校验。什么都没有执行。文本会指出每个错误的参数，如果参数名是猜的，还会给出实际存在的那个。',
                '修正参数。同样的参数会以同样的方式被拒绝。',
              ],
              [
                '`isError: true`, `usage_limit_reached`',
                '免费工作区已用完当月的邮件操作额度。',
                '等待 `_meta` 中的重置日期，或升级套餐。付费套餐的邮件操作不限量。',
              ],
              [
                '`isError: true`, `chat_confirmation_required`',
                '收件箱设为 **在对话中确认**。没有发送任何内容。',
                '在 5 秒到 30 分钟之后，带上 `_meta` 中的 `confirmation` 代码重复完全相同的调用。参见[发送审批](/docs/api#approval)。',
              ],
              [
                '`isError: true`, `reply_collision`',
                '在共享邮箱上，过去 24 小时内已有同事回复过同一对话。没有发送任何内容。',
                '如果仍应发出回复，请带上 `send_anyway: true` 重复同一调用。',
              ],
              [
                '`isError: true`, 其他',
                '工具已运行但失败：邮件不存在、服务商拒绝、收件人无效等。',
                '阅读 `content[0].text`。它会说明发生了什么，以及是否有邮件被发出。',
              ],
            ],
          },
        },
        { code: 'scopeError', lang: 'http' },
        { code: 'rateError', lang: 'http' },
        { code: 'invalidArgs', lang: 'json' },
      ],
    },
    {
      id: 'pagination',
      h: '分页',
      blocks: [
        { p: '每个列表和搜索结果都以同样的四个字段结尾：' },
        {
          items: [
            '`has_more`：还有下一页时为 true。只有 `has_more: false` 才表示你已看完全部。',
            '`next_offset`：把它作为 `offset` 传回，其他参数保持不变，即可获取下一页。`has_more` 为 false 时它为 `null`。',
            '`total`：匹配数量，服务商无法统计时为 `null`。它永远不会与你手上的这一页矛盾。',
            '`total_is_estimate`：当 `total` 是估计值或下限而非精确计数时为 true。',
          ],
        },
        { p: '过长的邮件正文以同样方式分段：当 `body_truncated` 为 true 时，用 `body_next_offset` 作为 `body_offset` 再读一次。' },
      ],
    },
    {
      id: 'idempotency',
      h: '重试与幂等键',
      blocks: [
        { p: '发送后连接中断，你就无法知道邮件是否已发出。传入 `idempotency_key` 并用同一个键重试：操作只执行一次。' },
        { code: 'send', lang: 'bash' },
        {
          items: [
            '适用于发送、回复、转发、定时发送、草稿写入，以及移动、标记、删除等邮箱更改。`tools/list` 会在每个接受它的工具的输入 schema 中显示 `idempotency_key`。',
            '最长 200 个字符。使用你自己系统里的内容，例如订单号加事件名。',
            '键与发送它的 API 密钥绑定，保留 24 小时。',
            '用同一个键和同样的参数重试不会再次执行。它返回 `idempotent_replay: true`、原始的 `status`，以及 `result` 中的原始结果，包括你可能丢失的 `message_id`。',
            '同一个键配不同的参数会以 `idempotency_key_conflict` 被拒绝。新操作请用新键。',
            '在第一次调用仍在运行时重试会返回 `status: "processing"`。稍后再试。',
            '如果邮件服务商在接受之前就拒绝了发送，则什么都没有发出，键会被释放，这样完全相同的重试会真正发送。',
            '当结果不确定时，重放会返回 `status: "unknown"`。在用新键再次发送之前，请先检查已发送文件夹。',
            '要查询某次发送是否已发出，请用 `action: "send_status"` 以及你用过的 `idempotency_key`，或发送结果中的 `send_id`，调用 `email_read`。它只读取我们的记录，从不发送。返回结果包含一个 `status`（例如 `sent`、`held`、`scheduled`、`failed` 或 `not_found`）以及 `safe_to_send_again`。',
          ],
        },
        { code: 'replay', lang: 'json' },
      ],
    },
    {
      id: 'approval',
      h: '发送审批',
      blocks: [
        {
          p: '每个收件箱都有一条发送规则，在控制台的 **邮箱** → 该收件箱 → **发送规则** 中设置。它决定你的脚本发送邮件后会返回什么。',
        },
        {
          items: [
            '**自动发送**：邮件发出，结果中带有它的 `message_id`。',
            '**发送前审批**：发送返回 `status: "pending_approval"`，附带 `approval_id` 和 `review_url`。此时没有任何内容发出。由已登录的人批准后才会发出：在 **审批** 页面、通过审批邮件，或在 MCPEmails 手机应用中。API 密钥永远不能批准。',
            '**在对话中确认**：首次调用以 `isError: true` 和 `chat_confirmation_required` 被拒绝，不发送任何内容。`_meta["com.mcpemails/chat_confirmation"]` 带有一个 `confirmation` 代码。在至少 5 秒、最多 30 分钟之后，带上该代码作为 `confirmation` 重复完全相同的调用。邮件内容有变动则需要新代码。此规则面向聊天助手；无人值守的脚本应使用另外两种之一。',
          ],
        },
        {
          p: '即使收件箱设为 **自动发送**，发送也可能返回 `pending_approval`：当同一封邮件在一小时内发给了许多收件人，或 Business 工作区只允许某些收件人域名时。此时结果会带有 `hold_reason`。不要重新发送暂缓的邮件；用相同的 `idempotency_key` 重试会返回同一条审批请求，而不会创建第二条。',
        },
        {
          p: '暂缓的发送默认在 1 天后过期（工作区也可选择 3、7 或 14 天），过期后不会发送任何内容。发送规则在所有套餐上都可用。在共享邮箱上，回复过去 24 小时内已被同事回复过的对话会以 `reply_collision` 被拒绝；带上 `send_anyway: true` 重复调用即可发出。',
        },
      ],
    },
    {
      id: 'rate-limits',
      h: '速率限制',
      blocks: [
        { p: '每个套餐对整个工作区都有一个每分钟上限。单个密钥可以用满套餐的每分钟限额；多个密钥则共享它。' },
        { planTable: true },
        {
          items: [
            '`tools/call` 的响应带有 `RateLimit-Limit`、`RateLimit-Remaining` 和 `RateLimit-Reset`（秒），对应最接近满额的那个窗口，客户端可以据此在触发限制前自行控制节奏。',
            '每个密钥还有小时和天窗口。429 会在 `data.window` 中指出哪个窗口已满。',
            '429 带有以秒计的 `Retry-After`。等待这么久，然后重试同一请求。',
            '免费套餐包含每月的邮件操作额度。付费套餐的邮件操作不限量，也不按调用计费。',
          ],
        },
      ],
    },
    {
      id: 'webhooks',
      h: '新邮件 webhook',
      blocks: [
        { p: '在 Pro 和 Business 套餐上，当邮件到达收件箱时，MCPEmails 可以向你的 URL 发送 POST，让工作流由新邮件触发，而不必轮询。在 **API 密钥** 页面的 **Webhook** → **添加 Webhook** 下创建端点，选择它的收件箱，并复制只显示一次的签名密钥。一个工作区最多可有 10 个端点，它们合计最多监听 25 个收件箱。URL 必须是 HTTPS，端口为 443 或 8443。用测试按钮发送一个带签名的 `ping` 事件。' },
        { h3: '事件' },
        { code: 'webhookPayload', lang: 'http' },
        {
          items: [
            '`type` 为 `message.received`。`message_ids` 列出该收件箱 `INBOX` 文件夹中的新邮件，每个事件最多 10 条；`count` 是到达的数量，可能更多。',
            '默认情况下负载只包含 id，不含内容。设置为包含邮件头的端点还会收到一个 `messages` 列表，含每封邮件的 `id`、`from` 和 `subject`。当邮件头无法读取时，事件只携带 id，并带有 `headers_omitted: true`。',
            '用 API 密钥通过 `email_read`（`action: "read"`、`inbox_id` 和 `message_id`）获取邮件。该密钥的权限范围和收件箱访问照常生效。',
            '投递通常在邮件到达后约两分钟内完成。收件箱按计划检查，所以不是即时的。',
          ],
        },
        { h3: '验证签名' },
        { p: '每次投递都带有 `MCPEmails-Signature: t=<unix 秒>,v1=<hex>`，其中 `v1` 是以端点密钥计算的 HMAC-SHA256，输入为时间戳、一个点和原始请求体。密钥是显示的完整 secret，包括 `whsec_` 前缀。对原始请求体重新计算签名，用恒定时间比较，并拒绝超过五分钟的时间戳。' },
        { code: 'webhookVerify', lang: 'js' },
        { h3: '重试' },
        {
          items: [
            '在 10 秒内以任意 2xx 状态响应。其他一切都算失败，包括重定向，我们不会跟随重定向。',
            '失败的投递会在 1 分钟、5 分钟、30 分钟、2 小时、6 小时和 24 小时后重试。每次重试都用新的时间戳重新签名。',
            '连续失败 24 小时或连续失败 50 次的端点会被停用，并通过邮件通知工作区所有者。你可以在控制台重新启用它。',
            '用 `MCPEmails-Event-Id` 忽略已经处理过的投递。重试会带同一个事件 id。',
          ],
        },
      ],
    },
    {
      id: 'recipes',
      h: '实用示例',
      blocks: [
        { h3: 'n8n：由新邮件触发工作流' },
        {
          items: [
            '添加一个 HTTP 方法为 `POST` 的 **Webhook** 触发节点，并把它的生产 URL 注册为 MCPEmails 控制台中的 webhook 端点。',
            '添加一个 **HTTP Request** 节点：方法 `POST`，URL `https://mcpemails.com/api/mcp`，身份验证选 **Generic Credential Type** → **Header Auth**，名称为 `Authorization`，值为 `Bearer mcpe_...`。',
            '开启 **Send Body**，选择 **JSON**，用下面的请求体读取新邮件。后续节点可以在 `result.structuredContent` 中拿到邮件。',
            '要在 n8n 中校验签名，请在 Webhook 节点上启用 **Raw Body**，并在 **Code** 节点中运行上面的验证代码。自托管的 n8n 需要用 `NODE_FUNCTION_ALLOW_BUILTIN=crypto` 放行 crypto 模块。',
          ],
        },
        { code: 'n8nBody', lang: 'json' },
        { p: '若要让 AI Agent 节点自己读取和发送邮件，请参阅 [n8n 指南](~/docs/n8n)。' },
        { h3: 'Claude Code' },
        { p: '通过请求头中的密钥添加服务器。这适合没有浏览器完成 OAuth 登录的无头机器和 CI：' },
        { code: 'claudeCode', lang: 'bash' },
        { p: '[Claude Code 指南](/docs/claude-code) 介绍了 OAuth 登录和权限范围的选择。' },
        { h3: '一段简短的 Node 脚本' },
        { p: '逐页列出一个收件箱中的所有未读邮件，并在遇到 429 时等待：' },
        { code: 'node', lang: 'js' },
        { h3: 'OpenClaw' },
        { p: 'OpenClaw 默认使用 OAuth 登录；[OpenClaw 指南](~/docs/openclaw) 有完整步骤。若要改用限定权限的密钥，请把它放进服务器条目的 `headers` 映射中，并且不要设置 `auth`，因为 OpenClaw 会忽略设为 OAuth 的条目上的静态 `Authorization` 头。' },
        { code: 'openclaw', lang: 'json' },
      ],
    },
  ],
  planTable: {
    head: ['套餐', '每分钟请求数', 'Webhook'],
    yes: '是',
    no: '否',
  },
  cta: {
    title: '从一个收件箱免费开始',
    sub: '创建一个密钥，调用 tools/list，看看你自己的邮件以 JSON 形式返回。',
    button: '开始使用',
    pricing: '查看价格',
    developers: '开发者为什么选择 MCPEmails',
  },
};

export const DEVELOPER_DOCS = { en, nb, es, fr, de, pt, ja, it, ko, zh };

export function developerDocsCopy(locale) {
  return DEVELOPER_DOCS[locale] ?? en;
}
