'use client';
import { useEffect, useRef } from 'react';
import { isKey } from '@/lib/keyboard.mjs';

/**
 * A native modal <dialog>: the browser keeps focus inside it and makes the rest
 * of the page inert. Escape and a click outside close it, never while something
 * is being saved, and focus goes back to where it was.
 */
export default function Dialog({ labelledBy, busy = false, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  const close = () => { if (!busy) onClose(); };
  return (
    <dialog
      ref={ref}
      className="nl-dialog"
      aria-labelledby={labelledBy}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onKeyDown={(event) => { if (isKey(event, 'Escape')) { event.preventDefault(); close(); } }}
      onMouseDown={(event) => { if (event.target === ref.current) close(); }}
    >
      <div className="nl-dialog-inner">{children}</div>
    </dialog>
  );
}
