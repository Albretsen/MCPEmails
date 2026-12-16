"""Check public EU staging can receive a long Outlook redirect with session cookies."""
from http.client import HTTPSConnection
from urllib.parse import urljoin, urlsplit

host = "staging.mcpemails.com"
conn = HTTPSConnection(host, timeout=15)
# Synthetic only. Never follow the redirect or send a real authorization code.
path = "/auth/outlook/callback?error=access_denied&state=contacts." + "x" * 2200
conn.request("GET", path, headers={"Cookie": "qa=" + "a" * 15000})
response = conn.getresponse()
target = urlsplit(urljoin("https://" + host, response.getheader("Location", "")))
conn.close()
if response.status not in (302, 303, 307) or target.scheme != "https" or target.netloc != host:
    raise SystemExit(f"Unexpected Outlook callback response {response.status}")
print("Long Outlook denial returned a staging redirect")
