'use client';

import { useEffect, useRef } from 'react';

export function MailboxChargeDialog({ quote, onCancel, onApprove }) {
  const copy = quote.copy;
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="mailbox-charge-title"
      onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
      onCancel={onCancel}
      style={{ maxWidth: 'min(440px, 92vw)', padding: 24, border: 0, borderRadius: 16,
        background: 'var(--bg-surface, white)', color: 'var(--fg-1)', lineHeight: 1.5 }}>
      <h2 id="mailbox-charge-title" style={{ marginTop: 0 }}>{copy.title}</h2>
      <p>{copy.detail}</p>
      <p>{quote.rate}<br />{copy.renews} {quote.renewal}</p>
      <strong>{copy.today} · {quote.due}</strong>
      <p>{copy.notice}</p>
      <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>{copy.cancel}</button>
        <button type="button" className="btn btn-primary" onClick={onApprove}>{copy.pay} {quote.due}</button>
      </div>
    </dialog>
  );
}
