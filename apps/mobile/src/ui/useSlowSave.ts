import { useEffect, useState } from 'react';

/** Keep the existing timestamp in place for ordinary saves. Errors always take precedence. */
export function useSlowSave(saving: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!saving) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 900);
    return () => clearTimeout(timer);
  }, [saving]);
  return saving && slow;
}
