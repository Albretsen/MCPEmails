import { handle } from './handler.ts';

export function GET(request: Request) {
  return handle(request, 'snapshot');
}

export function PATCH(request: Request) {
  return handle(request, 'activity');
}
