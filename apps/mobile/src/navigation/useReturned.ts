import { useIsFocused } from '@react-navigation/native';
import { useEffect, useState } from 'react';

/** A page that the app opened again by itself, about something that has `gone` since, closes by itself as well. One that a
 * person opened says what happened. True while it closes. */
export function useReturned(returned: boolean, gone: boolean, back: () => void) {
  const [came] = useState(returned);
  const focused = useIsFocused();
  const leaves = came && gone;
  useEffect(() => { if (leaves && focused) back(); }, [leaves, focused]);
  return leaves;
}
