// The app's own views for the text of an email. A development build that is older
// than they are doesn't have them: then there is plain text and nothing formatted.
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { Platform, type ViewProps } from 'react-native';
import { t } from '../i18n/index.ts';
import { linkCard, type Choice, type Link } from './links.ts';

const native = requireOptionalNativeModule<{
  copy: (text: string) => void;
  /** iOS: starts what draws a formatted email. */
  ready?: () => void;
  /** iOS: how high a text will be, before it is on screen. */
  height: (text: string, width: number, size: number, line: number, right: boolean, lines: number) => number;
}>('Message');

type Place = { start: number; end: number };
type OnLink = { onLink: (event: { nativeEvent: { index: number; action: Choice } }) => void };
type OnHeight<Name extends string> = Record<Name, (event: { nativeEvent: { height: number } }) => void>;

/** What the iPhone's own menu and VoiceOver say about a link. On Android the app says it. */
export function described(link: Link) {
  const { title, opens, copyLabel } = linkCard(link);
  return { title, open: opens ? t('Open') : '', copy: copyLabel, action: t('Open {name}', { name: title }) };
}
type Described = ReturnType<typeof described>;

export const TextView = native && Platform.OS === 'ios' ? requireNativeView<ViewProps & OnLink & OnHeight<'onHeight'> & {
  text: string; label?: string; links: (Place & Described)[]; size: number; line: number; right: boolean; lines: number; ink: string; blue: string;
}>('Message', 'MessageTextView') : null;

/** Android: around React Native's own text, which can be selected word by word there. */
export const TextFrame = native && Platform.OS === 'android' ? requireNativeView<ViewProps & { links: Place[] }>('Message', 'MessageTextView') : null;

export const WebView = native ? requireNativeView<ViewProps & OnLink & OnHeight<'onReady'> & {
  html: string; links?: Described[]; onFail: () => void;
}>('Message', 'MessageWebView') : null;

export const textHeight = native?.height;
export const copy = (text: string) => native?.copy(text);

/** Call it when somebody could open an email with formatting. The iPhone takes a second to start what draws it. */
export const ready = () => native?.ready?.();
