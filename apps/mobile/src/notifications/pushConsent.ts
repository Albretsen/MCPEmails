type Storage = {
  digest(value: string): Promise<string>;
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
};
type Saved = { owner?: string; scopes: string[] };

// Which workspaces the last signed-out account wanted alerts for. Hashes only.
// Builds before 0.3.0 saved a single hash, without its owner.
export function pushConsent({ digest, get, set, remove }: Storage) {
  const scope = (user: string, workspace: string) => digest(JSON.stringify([user, workspace]));
  async function read(): Promise<Saved> {
    const raw = await get();
    if (!raw) return { scopes: [] };
    if (!raw.startsWith('{')) return { scopes: [raw] };
    try {
      const { owner, scopes } = JSON.parse(raw);
      return typeof owner === 'string' && Array.isArray(scopes) ? { owner, scopes } : { scopes: [] };
    } catch { return { scopes: [] }; }
  }
  return {
    async matches(user: string, workspace: string) {
      return (await read()).scopes.includes(await scope(user, workspace));
    },
    async remember(user: string, workspace: string) {
      const [saved, owner, id] = await Promise.all([read(), digest(user), scope(user, workspace)]);
      const kept = saved.owner === owner ? saved.scopes.filter(item => item !== id) : [];
      await set(JSON.stringify({ owner, scopes: [...kept, id] }));
    },
    // Another account's choice goes entirely, as this phone now follows a new one.
    async clear(user: string, workspace: string) {
      const [saved, owner, id] = await Promise.all([read(), digest(user), scope(user, workspace)]);
      const kept = saved.owner === owner ? saved.scopes.filter(item => item !== id) : [];
      await (kept.length ? set(JSON.stringify({ owner, scopes: kept })) : remove());
    },
  };
}
