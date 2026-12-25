import { t } from '../i18n/index.ts';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Keyboard, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { present } from '../onboarding/browser';
import { rating } from '../rating/rating';
import { Mark, Page, Row, RowError, Section } from '../settings/Rows';
import { installedVersion } from '../settings/version.ts';
import { Action, ErrorOutline, ErrorText } from '../ui/Air';
import { Field } from '../ui/Field';
import { Touch, space } from '../ui/Touch';
import { findArticle, helpArticles, helpCenter, type Shortcut } from './articles.ts';
import { deviceDetails, messageLimit, supportForms, topics, type FormError, type Send, type Topic } from './form.ts';

const topicNames: Record<Topic, string> = {
  connect: t('Connecting a mailbox'), client: t('Setting up an assistant'), billing: t('Billing and plans'),
  bug: t('Something is broken'), feature: t('Feature request'), other: t('Something else'),
};
const errors: Record<FormError, string> = {
  topic: t('Choose a topic.'),
  message: t('Write a message.'),
  offline: t('Couldn’t reach us. Check your connection and try again. Your message is still here.'),
  limited: t('You’ve sent several messages in a short time. Try again later. Your message is still here.'),
  failed: t('Couldn’t send your message. Try again in a moment. Your message is still here.'),
};
const formFor = supportForms(randomUUID);
const inputHeight = 148;

function WebHelp({ note }: { note?: string }) {
  const [failed, setFailed] = useState(false);
  return <Section note={note}>
    <Row id="help-web" title={t('Open the full help center')} detail={t('More guides, in your browser')}
      icon={<Mark name={{ ios: 'arrow.up.right', android: 'open_in_new' }} />}
      onPress={() => {
        setFailed(false);
        void present(helpCenter, 'external').catch(() => setFailed(true));
      }} />
    {failed && <RowError message={t('Couldn’t open your browser. Try again.')} />}
  </Section>;
}

type HelpProps = {
  article?: string;
  rule?: string;
  open: (article: string) => void;
  // Missing when nobody is signed in or the screen shows sample data.
  contact?: (topic?: Topic) => void;
  signedOut?: boolean;
  shortcuts?: Partial<Record<Shortcut, () => void>>;
};

export function Help({ article: id, rule, open, contact, signedOut, shortcuts }: HelpProps) {
  const air = useAttention();
  const groups = useMemo(() => helpArticles(rule), [rule]);
  const article = id && findArticle(groups, id);
  const write = (topic?: Topic) => contact && <Section label={t('Still need help?')} note={t('We reply by email within one business day.')}>
    <Row id="help-contact" title={t('Send us a message')} tone="blue"
      icon={<Mark name={{ ios: 'bubble.left', android: 'chat_bubble' }} />} onPress={() => contact(topic)} />
  </Section>;
  if (!article) return <Page id="help-home">
    {groups.map(group => <Section key={group.label} label={group.label}>
      {group.articles.map(item => <Row key={item.id} id={'help-' + item.id} title={item.title}
        icon={<Mark name={item.icon} />} onPress={() => open(item.id)} />)}
    </Section>)}
    {write()}
    <WebHelp note={signedOut ? t('You can also write to us from the help center.') : undefined} />
  </Page>;
  const go = article.shortcut && shortcuts?.[article.shortcut];
  const names: Record<Shortcut, string> = {
    Notifications: t('Notifications'), Approvals: t('Approvals'), Mailboxes: t('Mailboxes'),
    inbox: t('Connect an inbox'), assistant: t('Connect an AI assistant'),
  };
  return <Page id="help-article">
    <View style={s.heading}>
      <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{article.title}</Text>
      <Text style={[s.body, { color: air.body }]}>{article.summary}</Text>
    </View>
    <Section note={article.note}>
      {article.steps.map((step, index) => <View key={index} accessible accessibilityLabel={index + 1 + '. ' + step} style={s.step}>
        <Text style={[s.number, { color: air.blue }]}>{index + 1}</Text>
        <Text style={[s.body, s.fill, { color: air.ink }]}>{step}</Text>
      </View>)}
    </Section>
    {go && article.shortcut && <Section>
      <Row id="help-shortcut" title={names[article.shortcut]} tone="blue" onPress={go} />
    </Section>}
    {write(article.topic) || <WebHelp />}
  </Page>;
}

// The button is docked under the scrolling form. Measuring the space the
// keyboard takes works the same with and without a native header, and on
// Android whether or not the window resizes.
function useKeyboardSpace() {
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [space, setSpace] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillChangeFrame' : 'keyboardDidShow', event => {
      if (ios) Keyboard.scheduleLayoutAnimation(event);
      // iOS reports an empty frame while hiding with cross-fade transitions.
      if (!event.endCoordinates.height) return setSpace(0);
      frame.current?.measureInWindow((_x, y, _width, height) => {
        setSpace(Math.max(0, y + height - event.endCoordinates.screenY));
      });
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setSpace(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return { frame, space };
}

export function ContactForm({ owner, email, request, topic, done }: {
  owner: string; email: string; request: Send; topic?: Topic; done: () => void;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const form = formFor(owner);
  const state = useSyncExternalStore(form.subscribe, form.snapshot);
  const [focused, setFocused] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const { frame, space: keyboard } = useKeyboardSpace();
  const { fontScale, height } = useWindowDimensions();
  // Sideways, or with very large text, a docked button would leave no room to write.
  const docked = height >= 480 * fontScale;
  const [room, setRoom] = useState(0);
  const [messageTop, setMessageTop] = useState(0);
  const [fieldTop, setFieldTop] = useState(0);
  // With the keyboard open the field is never taller than what is left of the
  // screen, so its own scrolling keeps the caret in view. The label gives way first.
  const label = room >= fieldTop + inputHeight + 2 * space[8] ? fieldTop : 0;
  const fit = keyboard ? Math.max(24 * fontScale + 28, room - label - 2 * space[8]) : Infinity;
  const top = messageTop + fieldTop - label - space[8];
  // Focus, the keyboard and the new layout arrive in any order. The last one settles it.
  useEffect(() => {
    if (focused && keyboard) scroll.current?.scrollTo({ y: Math.max(0, top) });
  }, [focused, keyboard, room, top, state.message]);
  const [device] = useState(() => deviceDetails(Platform.OS, installedVersion(Constants.expoConfig, Platform.OS),
    Platform.Version, Platform.OS === 'android' ? Platform.constants.Release : undefined));
  useEffect(() => {
    if (topic && !form.snapshot().topic) form.edit({ topic });
    return form.startOver;
  }, [form, topic]);
  const sending = state.status === 'sending';
  const general = state.error === 'topic' || state.error === 'message' ? undefined : state.error;
  useEffect(() => { if (state.error === 'topic') scroll.current?.scrollTo({ y: 0 }); }, [state.error]);
  if (state.status === 'sent') return <Page id="help-sent">
    <View style={s.sent} accessible accessibilityLiveRegion="polite">
      <Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} tone="green" />
      <Text style={[s.title, { color: air.ink, textAlign: 'center' }]}>{t('Message sent')}</Text>
      <Text style={[s.body, { color: air.body, textAlign: 'center' }]}>
        {t('We’ll reply to {email} within one business day.', { email })}
      </Text>
    </View>
    <Section>
      <Row id="help-reference" title={t('Reference')} end={<Text selectable style={[s.body, { color: air.body }]}>{state.reference}</Text>} />
    </Section>
    <Action testID="help-done" label={t('Done')} onPress={done} />
  </Page>;

  const side = Math.max(space[20], inset.left, inset.right);
  const footer = <View style={[s.footer, { paddingHorizontal: docked ? side : 0, paddingBottom: keyboard || !docked ? space[12] : inset.bottom + space[12] }]}>
    <ErrorText message={general && errors[general]} />
    <Action testID="help-send" label={sending ? t('Sending…') : t('Send message')} busy={sending}
      onPress={() => { Keyboard.dismiss(); void form.send(request, device).then(() => {
        if (form.snapshot().status === 'sent') rating.support();
        else rating.hold();
      }); }} />
  </View>;
  return <View ref={frame} collapsable={false} style={[s.fill, { backgroundColor: air.page, paddingBottom: keyboard }]}>
    <ScrollView ref={scroll} testID="help-form" style={s.fill} contentContainerStyle={[s.form, { paddingHorizontal: side }]}
      onLayout={event => setRoom(event.nativeEvent.layout.height)}
      contentInsetAdjustmentBehavior="never" keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
      <Group label={t('Topic')}>
        <View accessibilityRole="radiogroup" style={s.topics}>
          {topics.map(key => {
            const checked = state.topic === key;
            return <Touch key={key} testID={'help-topic-' + key} accessibilityRole="radio" accessibilityState={{ checked, disabled: sending }}
              disabled={sending} onPress={() => { if (!checked) { feedback(); form.edit({ topic: key }); } }}
              style={[s.topic, { backgroundColor: checked ? air.blue : air.paper }]}>
              <Text style={[s.topicText, { color: checked ? air.paper : air.ink }]}>{topicNames[key]}</Text>
            </Touch>;
          })}
        </View>
        <ErrorText field message={state.error === 'topic' ? errors.topic : null} />
      </Group>
      <View onLayout={event => setMessageTop(event.nativeEvent.layout.y)}>
        <Group label={t('Message')}>
          <View onLayout={event => setFieldTop(event.nativeEvent.layout.y)} style={[panel, { backgroundColor: air.paper, borderWidth: 1, borderColor: focused ? air.blue : air.paper }]}>
            <Field testID="help-message" accessibilityLabel={t('Message')} multiline value={state.message}
              maxLength={messageLimit} editable={!sending} selectionColor={air.blue} textAlignVertical="top"
              placeholder={t('What happened, and what did you expect?')} placeholderTextColor={air.muted}
              autoCapitalize="sentences" onChangeText={message => form.edit({ message })}
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              style={[s.input, { color: air.ink, minHeight: Math.min(inputHeight, fit), maxHeight: Math.min(240, fit) }]} />
            {state.error === 'message' && <ErrorOutline />}
          </View>
          <ErrorText field message={state.error === 'message' ? errors.message : null} />
        </Group>
      </View>
      <Section note={t('We only add your app version, phone type and system version: {details}. Nothing from your mailbox is included.', {
        details: [device.version, device.platform === 'ios' ? 'iOS' : 'Android'].filter(Boolean).join(' · ') + ' ' + device.os,
      })}>
        <Row id="help-email" title={t('We reply to')} detail={email} />
      </Section>
      {!docked && footer}
    </ScrollView>
    {docked && footer}
  </View>;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const air = useAttention();
  return <View style={{ gap: space[8] }}>
    <Text accessibilityRole="header" style={[s.label, { color: air.body }]}>{label}</Text>
    {children}
  </View>;
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  heading: { gap: space[8], paddingHorizontal: space[4] },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -.75 },
  body: { fontSize: 17, lineHeight: 24 },
  step: { flexDirection: 'row', gap: space[12], paddingHorizontal: space[16], paddingVertical: 14 },
  number: { fontSize: 17, lineHeight: 24, fontWeight: '700', minWidth: 14, fontVariant: ['tabular-nums'] },
  sent: { alignItems: 'center', gap: space[12], paddingTop: space[32], paddingHorizontal: space[12] },
  form: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingTop: space[20], paddingBottom: space[24], gap: space[24] },
  label: { fontSize: 15, fontWeight: '600', marginHorizontal: space[4] },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  topic: { minHeight: 44, borderRadius: 22, paddingHorizontal: space[16], paddingVertical: 10, justifyContent: 'center' },
  topicText: { fontSize: 16, fontWeight: '500' },
  // Long messages scroll inside the field, so the caret stays in view.
  input: { fontSize: 17, lineHeight: 24, paddingHorizontal: space[16], paddingTop: 14, paddingBottom: 14 },
  footer: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingTop: 10, gap: 10 },
});
