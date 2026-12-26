import { type ComponentRef, type Ref, useSyncExternalStore } from 'react';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { Mark } from '../settings/Rows';
import { ErrorText } from '../ui/Air';
import { Chevron, rowStyles } from '../ui/JoinedCard';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { loader } from './folder';
import { iconOf, refusal } from './kind.ts';
import type { FileItem, Trouble } from './loader.ts';
import { fileDetail, fileSize } from './size.ts';
import { useFiles } from './useFiles';

/** Downloads of this size take long enough to want to know how far they are. */
const long = 1024 * 1024;
export const usePhase = ({ key }: FileItem) => useSyncExternalStore(loader.subscribe, () => loader.phase(key));
export const troubleText = (why: Trouble) => why === 'too_large' ? t('Couldn’t open the file because it’s too large. Open it in your mail app.')
  : t('Couldn’t open the file. Try again.');

function Ring({ part }: { part: number }) {
  const air = useAttention();
  const round = 2 * Math.PI * 8.5;
  const circle = { cx: 11, cy: 11, r: 8.5, strokeWidth: 2.5, fill: 'none' };
  return <Svg width={22} height={22} style={{ transform: [{ rotate: '-90deg' }] }}>
    <Circle {...circle} stroke={air.line} />
    <Circle {...circle} stroke={air.blue} strokeLinecap="round" strokeDasharray={round} strokeDashoffset={round * (1 - Math.min(1, part))} />
  </Svg>;
}

function FileRow({ file, id, open, from, remove }: {
  file: FileItem; id: string; open: () => void; from: Ref<ComponentRef<typeof View>>; remove?: () => void;
}) {
  const air = useAttention();
  const { fontScale } = useWindowDimensions();
  const phase = usePhase(file);
  const loading = phase?.state === 'loading' ? phase : undefined;
  const part = loading?.total && loading.total > long ? loading.done / loading.total : undefined;
  const detail = fileDetail(file);
  const trouble = phase?.state === 'failed' ? troubleText(phase.why) : undefined;
  const opens = !!(file.uri || file.load);
  const content = <>
    <View ref={from} collapsable={false}><Mark name={iconOf(file.name)} tone={refusal(file.name) ? 'amber' : 'blue'} /></View>
    <View style={rowStyles.copy}>
      {/* The ending says what a file is, so it is never what gets cut off. */}
      <Text numberOfLines={fontScale > 1.3 ? undefined : 1} ellipsizeMode="middle" style={[rowStyles.name, { color: air.ink }]}>{file.name}</Text>
      {trouble ? <ErrorText field message={trouble} />
        : !!detail && <Text style={[rowStyles.detail, s.figures, { color: air.muted }]}>
          {part === undefined ? detail : fileSize(loading!.done) + ' / ' + fileSize(loading!.total)}
        </Text>}
    </View>
    {part !== undefined ? <Ring part={part} /> : loading ? <ActivityIndicator color={air.blue} /> : opens && !remove && <Chevron />}
  </>;
  const row = opens ? <Touch testID={id} accessibilityRole="button" accessibilityLabel={[t('View attachment,') + ' ' + file.name, trouble ?? detail].filter(Boolean).join(', ')}
    accessibilityState={{ busy: !!loading }} accessibilityValue={part === undefined ? undefined : { min: 0, max: 100, now: Math.round(part * 100) }}
    onPress={open} style={[s.row, !!remove && s.grow]}>{content}</Touch>
    : <View testID={id} accessible style={[s.row, !!remove && s.grow]}>{content}</View>;
  return remove ? <View style={s.line}>
    {row}
    <Touch accessibilityRole="button" testID={'remove-' + id} accessibilityLabel={t('Remove') + ' ' + file.name} style={s.remove} onPress={remove}>
      <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline' }} size={21} tintColor={air.error} />
    </Touch>
  </View> : row;
}

/**
 * The files of an email, wherever they are listed. A tap opens one, and swiping goes on to the others.
 * `id`: the start of the test ids. `remove`: for a list that can be changed.
 * `changed`: the email isn't the one on screen any more.
 */
export function FileRows({ files, id, remove, changed }: {
  files: FileItem[]; id: string; remove?: (file: FileItem) => void; changed?: () => void;
}) {
  const air = useAttention();
  const { open, from } = useFiles(files, changed);
  return files.map((file, index) => <View key={file.key}>
    {index > 0 && <View style={[s.divider, { backgroundColor: air.line }]} />}
    <FileRow file={file} id={id + '-' + index} open={() => void open(file)} from={from(file)} remove={remove && (() => remove(file))} />
  </View>);
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center' },
  row: { ...rowStyles.row, minHeight: 56 },
  figures: { fontVariant: ['tabular-nums'] },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space[16] },
  remove: { width: 52, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
