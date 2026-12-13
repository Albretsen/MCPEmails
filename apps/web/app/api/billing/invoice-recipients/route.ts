import { NextRequest, NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import { parseInvoiceRecipients } from '@/lib/billing/invoice-recipients';

/**
 * GET /api/billing/invoice-recipients -> { emails: string[] }
 * PUT /api/billing/invoice-recipients { emails: string[] | string } -> { emails }
 *
 * "Send invoices to" under Settings > Billing: up to 3 extra addresses that
 * receive a copy of every paid invoice (src/lib/email/invoice-copy.ts). An
 * empty list stops the copies.
 *
 * Both run as the signed-in user, so RLS on billing_invoice_recipients
 * (owner reads and writes their own row only) is the guard, and the CHECKs in
 * 20261130180000_invoice_recipients.sql back up the validation here.
 * Errors carry an `error_code` the dashboard translates.
 */
export async function GET(): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data, error } = await supabase
    .from('billing_invoice_recipients')
    .select('emails')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) {
    console.error('[invoice-recipients] read failed:', error.message);
    return NextResponse.json({ error: 'Could not load invoice addresses.' }, { status: 500 });
  }
  return NextResponse.json({ emails: data?.emails ?? [] });
}

export async function PUT(request: NextRequest): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.', error_code: 'bad_input' }, { status: 400 });
  }
  const parsed = parseInvoiceRecipients((body as { emails?: unknown } | null)?.emails);
  if (!parsed.ok) {
    return NextResponse.json(
      {
        error: parsed.error === 'too_many'
          ? 'At most 3 addresses.'
          : parsed.error === 'invalid'
            ? 'That is not a valid email address.'
            : 'Send { emails: [...] }.',
        error_code: parsed.error,
        ...(parsed.error === 'invalid' ? { address: parsed.address } : {}),
      },
      { status: 400 },
    );
  }

  const { error } = await supabase
    .from('billing_invoice_recipients')
    .upsert(
      { user_id: user.id, emails: parsed.emails, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
  if (error) {
    console.error('[invoice-recipients] write failed:', error.message);
    return NextResponse.json({ error: 'Could not save invoice addresses.' }, { status: 500 });
  }
  return NextResponse.json({ emails: parsed.emails });
}
