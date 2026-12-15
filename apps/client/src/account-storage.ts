// The German installation shares a browser origin with its predecessor.
// Never hydrate a hosted session or its cached mail into the new project,
// even if a migrated user and workspace keep their original UUIDs.
export function accountStorageKey(name: string, direct = import.meta.env.VITE_EU_DIRECT === "1"): string {
  return direct ? name + "-eu-direct" : name;
}
