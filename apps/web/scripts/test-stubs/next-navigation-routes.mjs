// `next/navigation` for a whole route: the stub the component tests use, except
// that a redirect or a 404 is an error that says where to, or that it is one.
export * from './next-navigation.mjs';

const answer = (status, location) => Object.assign(new Error(location ? `${status} ${location}` : String(status)), { status, location });

export function permanentRedirect(location) {
  throw answer(308, location);
}

export function redirect(location) {
  throw answer(307, location);
}

export function notFound() {
  throw answer(404);
}
