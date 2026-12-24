import { handle } from '../handler.ts';

export const maxDuration = 60;

export function PATCH(request: Request) {
  return handle(request, 'approvals');
}
