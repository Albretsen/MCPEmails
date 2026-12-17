// Pop on the first connector arrival, even for an unrelated client. Storage
// is only a hint. /authorize independently checks the one-use server record.
export function takeAssistantLaunch(storage: Storage, redirect: string, client: string | undefined, referrer: string) {
  const key = 'mcpe.assistantLaunch';
  const raw = storage.getItem(key);
  if (!raw) return null;
  storage.removeItem(key);
  if (!redirect.startsWith('/authorize?') || (client !== 'claude' && client !== 'chatgpt')) return null;
  // Direct visits, opener copies and unrelated web traffic fail closed.
  if (!referrer) return null;
  const from = new URL(referrer).origin;
  if (client === 'claude' ? !['https://claude.ai', 'https://claude.com'].includes(from) : from !== 'https://chatgpt.com') return null;
  const record = JSON.parse(raw);
  if (record?.client !== client || typeof record.launch !== 'string' || !/^[\w-]{43}$/.test(record.launch)) return null;
  const query = new URLSearchParams(redirect.slice('/authorize?'.length));
  if (query.get('mcpe_entry') !== 'signup') return null;
  query.set('app_launch', record.launch);
  return '/authorize?' + query;
}
