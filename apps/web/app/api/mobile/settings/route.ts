import { handle } from './handler.ts';

export function GET(request: Request) {
  return handle(request, 'snapshot');
}
