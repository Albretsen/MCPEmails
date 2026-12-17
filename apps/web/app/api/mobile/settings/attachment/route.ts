import { handle } from '../handler.ts';

export function POST(request: Request) {
  return handle(request, 'attachment');
}
