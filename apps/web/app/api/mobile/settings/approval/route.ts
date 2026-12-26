import { handle } from '../handler.ts';

// The app gives 4 MB of new files up to four minutes on a slow connection.
export const maxDuration = 300;

export function PATCH(request: Request) {
  return handle(request, 'approval');
}
