// Public proof of host ownership for the MCPEmails submission only.
// Never echo arbitrary request paths as proof for other applications.
export function GET() {
  return new Response('muse-challenge=fa9f79c62b6d5c493ec06939eda417ab5d6ab1452e10b81019a83ef8ffd81635', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'max-age=300' },
  });
}
