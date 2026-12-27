import { type ComponentProps, type ComponentRef, createContext, useCallback, useContext, useImperativeHandle, useRef } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, type View } from 'react-native';
import { type Left, placeOf, sized } from './bars.ts';

type Own = 'onScrollBeginDrag' | 'onScrollEndDrag' | 'onMomentumScrollEnd' | 'onScrollToTop' | 'onContentSizeChange';

type Place = (part: ComponentRef<typeof View> | null) => number | undefined;
const PagePlace = createContext<Place>(() => undefined);
/** Says how far down its page something stands. Undefined once somebody has scrolled: while a finger is on the page, the phone doesn't say how far. */
export const usePlaceOnPage = () => useContext(PagePlace);

/** The scroll view of a page with a long text. It keeps its place when the phone is turned, though the text then has other lines. */
export function PageScroll({ ref, ...props }: Omit<ComponentProps<typeof ScrollView>, Own>) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useImperativeHandle(ref, () => scroll.current!, []);
  // Where a finger, a jump or a turn left it. What the phone reports while it turns is of neither page.
  const page = useRef<Left>({ y: props.contentOffset?.y ?? 0, width: 0, height: 0 });
  const rest = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => { page.current = { ...page.current, y: nativeEvent.contentOffset.y }; };
  const moved = useRef(page.current.y > 0);
  const place = useCallback<Place>(part => part && scroll.current && !moved.current
    ? placeOf(part.getBoundingClientRect(), scroll.current.getBoundingClientRect()) : undefined, []);
  return <PagePlace value={place}><ScrollView {...props} ref={scroll} onScrollEndDrag={rest} onMomentumScrollEnd={rest} onScrollToTop={rest}
    onScrollBeginDrag={() => { moved.current = true; page.current = { ...page.current, turn: undefined }; }}
    onContentSizeChange={(width, height) => {
      const { y } = page.current;
      page.current = sized(page.current, width, height, Date.now());
      if (page.current.y !== y) scroll.current?.scrollTo({ y: page.current.y, animated: false });
    }} /></PagePlace>;
}
