import { type ComponentProps, type ComponentRef, useImperativeHandle, useRef } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView } from 'react-native';
import { placeIn } from './bars.ts';

type Own = 'onScrollEndDrag' | 'onMomentumScrollEnd' | 'onScrollToTop' | 'onContentSizeChange';

/** The scroll view of a page with a long text. It keeps its place when the phone is turned, though the text then has other lines. */
export function PageScroll({ ref, ...props }: Omit<ComponentProps<typeof ScrollView>, Own>) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useImperativeHandle(ref, () => scroll.current!, []);
  // Where a finger or a jump left it. What the phone reports while it turns is of neither page.
  const last = useRef({ y: props.contentOffset?.y ?? 0, width: 0, height: 0 });
  const rest = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => { last.current.y = nativeEvent.contentOffset.y; };
  return <ScrollView {...props} ref={scroll} onScrollEndDrag={rest} onMomentumScrollEnd={rest} onScrollToTop={rest}
    onContentSizeChange={(width, height) => {
      const y = placeIn(last.current, width, height);
      last.current = { y: y ?? last.current.y, width, height };
      if (y !== undefined) scroll.current?.scrollTo({ y, animated: false });
    }} />;
}
