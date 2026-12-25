import { SectionList, type SectionListProps } from 'react-native';
import { SkyScrollView } from '../attention/SkyScrollView';
import { usePullRefresh } from '../settings/usePullRefresh';

/** The list on the first page of a tab: the sky, the title that scrolls away, and the paper plane pull to refresh. */
export function TabList<Item, Group>({ refresh, refreshing, failed, paused, ...props }: Omit<SectionListProps<Item, Group>,
  'refreshControl' | 'onRefresh' | 'refreshing' | 'renderScrollComponent' | 'stickySectionHeadersEnabled'> & {
  refresh: () => void; refreshing: boolean;
  /** The last check did not get through. */
  failed: boolean;
  /** No pull to refresh for now, while rows are being selected. */
  paused?: boolean;
}) {
  const pull = usePullRefresh(refresh, refreshing);
  return <SectionList {...props} stickySectionHeadersEnabled={false} contentContainerStyle={[{ gap: 0 }, props.contentContainerStyle]}
    renderScrollComponent={scroll => <SkyScrollView {...scroll} page refresh={{ ...pull, failed, paused }} />} />;
}
