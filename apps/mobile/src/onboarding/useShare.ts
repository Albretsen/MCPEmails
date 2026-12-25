import { useRef, useState } from 'react';
import { Share } from 'react-native';

/** Opens the share sheet, one at a time. `failed` is the text that could not be shared, for the page to show so it can be copied. */
export function useShare() {
  const [failed, setFailed] = useState<string>();
  const open = useRef(false);
  async function share(message: string): Promise<'shared' | 'dismissed' | 'failed' | undefined> {
    if (open.current) return;
    open.current = true;
    setFailed(undefined);
    try {
      const { action } = await Share.share({ message });
      return action === Share.sharedAction ? 'shared' : 'dismissed';
    } catch {
      setFailed(message);
      return 'failed';
    } finally { open.current = false; }
  }
  return { share, failed };
}
