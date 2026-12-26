/** Values by name, for as long as somebody keeps them. What happens to them after that is up to whoever made it. */
export type Memory = {
  get: <T>(key: string) => T | undefined;
  /** `undefined` takes it away. */
  set: (key: string, value: unknown) => void;
  /** Every value whose key starts with this, newest last. */
  all: <T>(prefix: string) => T[];
  /** For whoever reads it only once. When not everything is here yet, `take` gets what comes. What was set since is newer, and stays. */
  late?: (take: (came: Known) => void) => void;
};
export type Known = Pick<Memory, 'get' | 'all'>;

/** The part of these values whose names start with `place`. */
export function within({ get, set, all, late }: Memory, place: string): Memory {
  const part = ({ get, all }: Known): Known => ({ get: key => get(place + key), all: prefix => all(place + prefix) });
  return { ...part({ get, all }), set: (key, value) => set(place + key, value), late: late && (take => late(came => take(part(came)))) };
}
