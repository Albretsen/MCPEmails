'use client';

import { Nav } from './Sections';
import { useSignedInUser } from './useSignedInUser';

/**
 * The marketing Nav with the same signed-in header as /pricing, for a server
 * page that renders the Nav itself. `initialUser` is `{ email }` when the page
 * already knows the session, else null.
 */
export default function SignedInNav({ initialUser = null }) {
  const user = useSignedInUser(initialUser);
  return <Nav user={user} />;
}
