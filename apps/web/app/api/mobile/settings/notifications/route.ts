import { handle } from '../handler.ts';

export function PATCH(request: Request) {
  return handle(request, 'notifications');
}
