import { setupAssociation } from '../setup-association.ts';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return setupAssociation(request, 'android');
}
