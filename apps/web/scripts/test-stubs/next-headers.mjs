// `next/headers` for a first visit: no cookie, no header.
export async function headers() {
  return new Headers();
}

export async function cookies() {
  return { get: () => undefined, getAll: () => [], has: () => false };
}
