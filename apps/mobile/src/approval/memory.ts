/** Values by name, for as long as somebody keeps them. What happens to them after that is up to whoever made it. */
export type Memory = {
  get: <T>(key: string) => T | undefined;
  /** `undefined` takes it away. */
  set: (key: string, value: unknown) => void;
  /** Every value whose key starts with this, newest last. */
  all: <T>(prefix: string) => T[];
};

/** The part of these values whose names start with `place`. */
export function within({ get, set, all }: Memory, place: string): Memory {
  return { get: key => get(place + key), set: (key, value) => set(place + key, value), all: prefix => all(place + prefix) };
}
