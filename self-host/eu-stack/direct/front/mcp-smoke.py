"""Read-only deployment check for the two isolated fixture inboxes."""
import http.client
import json
from pathlib import Path

host = "staging.mcpemails.com"
expected = {"staging-a@mcpemails.com", "staging-b@mcpemails.com"}
key = (Path.home() / "eu-direct/state/jobs/mcp.key").read_text().strip()


def rpc(method, params):
    conn = http.client.HTTPSConnection(host, timeout=16)
    headers = {"Authorization": "Bearer " + key, "Content-Type": "application/json",
               "Accept": "application/json, text/event-stream"}
    conn.request("POST", "/api/mcp", json.dumps({
        "jsonrpc": "2.0", "id": 1, "method": method, "params": params
    }), headers)
    response = conn.getresponse()
    if response.status != 200:
        raise RuntimeError(f"{method} returned {response.status}")
    payload = json.loads(response.read())
    conn.close()
    if "result" not in payload or payload["result"].get("isError"):
        raise RuntimeError(f"{method} failed")
    return payload["result"]


names = {item["name"] for item in rpc("tools/list", {})["tools"]}
# The same key may expose consolidated tools or per-operation tools
# depending on the client that last initialized it (isOpenAiClientKey).
draft_operations = {"draft_list", "draft_read", "draft_create", "draft_update",
                    "draft_delete", "draft_reply", "draft_send"}
if not {"inbox_list", "email_read"}.issubset(names) or not (
    "draft" in names or draft_operations.issubset(names)
):
    raise RuntimeError("missing tools")
result = rpc("tools/call", {"name": "inbox_list", "arguments": {}})
data = result.get("structuredContent") or json.loads(result["content"][0]["text"])
if {item["email_address"] for item in data["inboxes"]} != expected:
    raise RuntimeError("unexpected fixture scope")
print(f"Public MCP returned {len(names)} tools and exactly two dedicated inboxes")
