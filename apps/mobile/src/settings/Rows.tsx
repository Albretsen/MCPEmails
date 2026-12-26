import { SymbolView, type SymbolViewProps } from '../ui/Symbol';
import { Children, type ComponentProps, Fragment, type ReactNode } from 'react';
import { Platform, RefreshControl, StyleSheet, Text, type TextStyle, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { Touch, space } from '../ui/Touch';
import { ErrorText, Working } from '../ui/Air';
import { Chevron, rowStyles } from '../ui/JoinedCard';
import { margin, PAGE } from '../ui/bars.ts';
import type { MailStatus } from '../ui/MailRow';
import { PageScroll } from '../ui/PageScroll';
import { growth, iconScale } from '../ui/scale.ts';
import { Sentence, useEvenLines, Words } from '../ui/Words';
import { usePullRefresh } from './usePullRefresh';

type Symbol = SymbolViewProps['name'];
/** A plain line icon at the start of a row. Amber and red say that something needs a look. */
export function Mark({ name, tone = 'blue' }: { name: Symbol; tone?: 'blue' | 'green' | 'amber' | 'error' }) {
  const air = useAttention();
  return <View style={s.mark}><SymbolView name={name} size={24} tintColor={air[tone]} /></View>;
}

export const unlinked = { ios: 'link', android: 'link_off' } as const;
/** A mailbox that is disconnected. */
export const Unlinked = () => <Mark name={unlinked} tone="amber" />;

type Pulled = {
  refresh: () => void; refreshing: boolean;
  /** The last read did not get through. Only somebody who pulls is told. */
  failed: boolean;
};
// The rest is what the scroll view puts on it on Android, where it lies around the page.
function Pull({ refresh, refreshing, failed, ...rest }: Pulled & Omit<ComponentProps<typeof RefreshControl>, keyof Pulled>) {
  const air = useAttention();
  const pull = usePullRefresh(refresh, refreshing, failed);
  return <RefreshControl {...rest} refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={air.blue} />;
}

export function Page({ children, id, ...pull }: { children: ReactNode; id?: string } & (Pulled | { [Key in keyof Pulled]?: undefined })) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  return (
    <PageScroll testID={id} style={{ backgroundColor: air.page }} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled"
      refreshControl={pull.refresh && <Pull {...pull} />}
      contentContainerStyle={[s.page, { paddingHorizontal: margin(width, inset),
        // iOS adds the safe area itself, the tab bar included.
        paddingBottom: (Platform.OS === 'ios' ? 0 : inset.bottom) + 28 }]}>
      {children}
    </PageScroll>
  );
}

/** The last part of a section whose setting couldn't be saved or isn't right. */
export function RowError({ message }: { message: string }) {
  return <View style={{ paddingHorizontal: space[16], paddingVertical: space[12] }}><ErrorText field message={message} /></View>;
}

// Beyond this a title pushes the page it names out of sight.
export const titleGrows = 1.6;
/** For the line above a title, so it stays the smaller one. */
export const aboveTitle = 2;

/** The title of a pushed page, when it is in the page itself. */
export function PageTitle({ title, selectable, style }: { title: string; selectable?: boolean; style?: TextStyle }) {
  const air = useAttention();
  const { width } = useWindowDimensions();
  return <Text accessibilityRole="header" selectable={selectable} maxFontSizeMultiplier={Math.min(titleGrows, growth(title, s.title.fontSize, Math.min(width, PAGE) - 48))}
    style={[s.title, { color: air.ink }, style]}>{title}</Text>;
}

/** `apart`: in a list, where nothing else keeps it away from what is above. A page has its own gap. */
export function SectionHeading({ title, action, apart }: { title: string; action?: ReactNode; apart?: boolean }) {
  const air = useAttention();
  return <View style={[s.heading, apart && { marginTop: space[24] }]}>
    <Words beside={48} accessibilityRole="header" style={[s.label, { color: air.body }]}>{title}</Words>
    {action}
  </View>;
}

/** The 44 points of a button in a heading. They reach into the room above and below, so the heading sits like one without a button. */
export const headingAction = { minHeight: 44, justifyContent: 'center', marginVertical: -12 } as const;

export function Section({ children, label, note, action }: { action?: ReactNode; children: ReactNode; label?: string; note?: string }) {
  const air = useAttention();
  return <View>
    {label && <SectionHeading title={label} action={action} />}
    <View style={[panel, { backgroundColor: air.paper }]}>
      {Children.toArray(children).map((node, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={[s.divider, { backgroundColor: air.line }]} />}
          {node}
        </Fragment>
      ))}
    </View>
    {note && <Sentence style={[s.note, { color: air.muted }]}>{note}</Sentence>}
  </View>;
}

type RowProps = {
  // lines keeps room for that many lines of detail. clip shows only one, with the end of a file's name.
  title: string; detail?: string; lines?: number; clip?: boolean; id?: string; icon?: ReactNode; end?: ReactNode;
  onPress?: () => void; selected?: boolean; disabled?: boolean; tone?: 'ink' | 'blue' | 'error';
  /** How a setting is now, in a word or two at the right, or what shows and changes it. */
  value?: ReactNode;
  /** What this needs. Looks like the status of an email. */
  status?: MailStatus;
};

export function Row({ title, detail, value, status, lines, clip, icon, onPress, selected, end, id, disabled, tone = 'ink' }: RowProps) {
  const air = useAttention();
  const { fontScale } = useWindowDimensions();
  const even = useEvenLines();
  // The margins, the icon, and at the end an arrow, or a switch at the widest.
  const beside = 72 + (icon ? 28 * iconScale(fontScale) + 12 : 0) + (end || selected ? 76 : 36);
  // Beside large text there is no room for it.
  const below = fontScale > 1.3;
  const text = typeof value === 'string' ? value : undefined;
  const now = text ? <Words beside={beside} style={[rowStyles.detail, { color: air.muted }, !below && s.value]}>{text}</Words>
    : !!value && <View style={below && s.below}>{value}</View>;
  const content = <>
    {icon}
    <View style={rowStyles.copy}>
      <Words beside={beside} style={[rowStyles.name, { color: disabled ? air.muted : air[tone] }]}>{title}</Words>
      {detail && <Words beside={beside} numberOfLines={clip ? 1 : undefined} ellipsizeMode="middle"
        style={[rowStyles.detail, { color: air.muted }, lines ? { minHeight: Math.ceil(lines * rowStyles.detail.lineHeight * fontScale) + 1 } : undefined]}>{clip ? detail : even(detail, rowStyles.detail.fontSize)}</Words>}
      {status && <Words beside={beside} style={[rowStyles.detail, s.status, { color: air[status.tone] }]}>{status.text}</Words>}
      {below && now}
    </View>
    {!below && now}
    {end ?? (selected ? <SymbolView name={{ ios: 'checkmark', android: 'check' }} size={19} tintColor={air.blue} />
      : onPress && selected === undefined ? <Chevron />
        : null)}
  </>;
  return onPress ? (
    <Touch testID={id} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected, disabled }}
      onPress={() => { feedback(); onPress(); }} style={s.row}>{content}</Touch>
  ) : <View testID={id} style={s.row} accessible={!end && value === text}>{content}</View>;
}

export function Finish({ id, label, action, danger, busy }: {
  id: string; label: string; action: () => void; danger?: boolean; busy?: boolean;
}) {
  const air = useAttention();
  const color = danger ? air.error : air.blue;
  return <Touch testID={id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy, disabled: busy }}
    disabled={busy} onPress={action} style={[panel, s.row, { justifyContent: 'center', backgroundColor: air.paper }]}>
    <Words beside={72} style={[rowStyles.name, { color, opacity: busy ? 0 : 1 }]}>{label}</Words>
    {busy && <Working color={color} />}
  </Touch>;
}

const s = StyleSheet.create({
  page: { flexGrow: 1, paddingTop: space[20], gap: space[24] },
  mark: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -.8 },
  // At the largest text a button goes below the title.
  heading: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[16], rowGap: space[8], alignItems: 'center', justifyContent: 'space-between',
    marginHorizontal: space[4], marginBottom: space[8] },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600', flexShrink: 1 },
  note: { fontSize: 14, lineHeight: 20, marginHorizontal: space[4], marginTop: space[8] },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space[16] },
  row: { ...rowStyles.row, minHeight: 54 },
  value: { flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  below: { marginTop: 5, alignItems: 'flex-start' },
  status: { fontWeight: '600' },
});

/** Also for a title that can be changed in place. */
export const pageTitle = s.title;
