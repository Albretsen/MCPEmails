import { t } from '../i18n/index.ts';
import type { NativeStackNavigationOptions, NativeStackScreenProps } from '@react-navigation/native-stack';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useAllow } from '../approval/Allow';
import type { Memory } from '../approval/memory';
import { noEdit } from '../approval/noEdit.ts';
import { Review, type Typed } from '../approval/Review';
import type { Activity } from '../attention/model';
import { useAttention } from '../attention/theme';
import { useAccount } from '../auth/Account';
import type { useAuth } from '../auth/useAuth';
import { filesOf } from '../files/server.ts';
import { moment } from '../i18n/dates.ts';
import { recordStep } from '../journey/events';
import { loadFormatted } from '../message/formatted.ts';
import { attentionHome } from '../navigation/tabs';
import { RequestBanner } from '../notifications/BannerLayer';
import { rating } from '../rating/rating';
import { Action } from '../ui/Air';
import { PageFrame } from '../ui/Header';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { SymbolView } from '../ui/Symbol';
import { Touch } from '../ui/Touch';
import { type allowClient, approvalKey } from './allow';
import { approvedMessage, checkDraft, requestShown, reviewDraft, sameRequest, saveEdit } from './approval';
import type { AppData } from './contract';
import type { Routes } from './Dashboard';
import { ItemIcon } from './Feed';
import { attentionSubject } from './feedState';
import { loadOriginal } from './original';
import { Reconnect } from './Reconnect';
import { Mark, Page, Row, Section } from './Rows';
import type { useSettings } from './useSettings';

type Request = { item: AppData['attention'][0]; box: AppData['mailboxes'][0] };
/** Text typed for a request that waits for approval. `item` is the version the editor opened with, `base` the one the next save is about. */
export type RequestTyping = Request & { base: Request['item'] } & Pick<Typed, 'next'>;
const requestKey = ({ id, createdAt, mailboxId }: { id: string; createdAt: string; mailboxId: string }) => 'request/' + JSON.stringify([id, createdAt, mailboxId]);

type Props = NativeStackScreenProps<Routes, 'Request'> & {
  auth: ReturnType<typeof useAuth>;
  state: ReturnType<typeof useSettings>;
  data: AppData;
  live: boolean;
  drafting?: Memory;
  /** How far the notification view was scrolled, so the request opens at the same place. */
  previewOffset: RefObject<number>;
  allowance?: ReturnType<typeof allowClient>;
  allow: ReturnType<typeof useAllow>['create'];
  decided: (receipt: Activity) => void;
};

export function requestOptions({ route, navigation }: Pick<Props, 'route' | 'navigation'>, tint: string, kind?: Request['item']['kind']): NativeStackNavigationOptions {
  const { id, mailboxId, fromNotification, sheet } = route.params;
  return {
    // A mailbox to reconnect opens here too, and an email that wasn't sent.
    title: id === mailboxId || kind === 'failed' ? t('Details') : t('Request'),
    ...(fromNotification ? { animation: 'none' as const } : {}),
    ...(sheet ? {
      presentation: 'modal', headerBackVisible: false,
      headerLeft: () => <Touch testID="close-approval-sheet" accessibilityLabel={t('Close')} accessibilityRole="button"
        onPress={navigation.goBack} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
        <SymbolView fixed name={{ ios: 'xmark', android: 'close' }} size={20} tintColor={tint} />
      </Touch>,
    } : {}),
  };
}

/** Around a request: tells the cover of a notification when it can go, and holds the banner over a sheet. */
export function RequestFrame({ route, shown, children }: Pick<Props, 'route'> & {
  shown?: (ticket: number) => void; children: ReactNode;
}) {
  const { sheet, notificationTicket: ticket } = route.params;
  const { height } = useWindowDimensions();
  // Whatever happens to the layout below, nothing keeps a request covered.
  useEffect(() => {
    if (!ticket) return;
    const timer = setTimeout(() => shown?.(ticket), 1000);
    return () => clearTimeout(timer);
  }, [ticket, shown]);
  // iOS first lays a page out as tall as the window, and then moves it below the bar. Nobody should see that.
  return <View style={{ flex: 1 }} onLayout={ticket ? ({ nativeEvent: { layout } }) => {
    if (Platform.OS !== 'ios' || layout.height < height - 20) shown?.(ticket);
  } : undefined}>
    <PageFrame>{children}</PageFrame>
    {sheet && <RequestBanner />}
  </View>;
}

export function RequestScreen({ route, navigation, auth, state, data, live, drafting, previewOffset, allowance, allow, decided }: Props) {
  const air = useAttention();
  const { request } = useAccount();
  const { stale, refresh } = state;
  const { workspaceId } = data;
  // Of this screen alone: a notification can open a second request on top of it.
  // Held while the editor is open, or the draft is being checked. The screen
  // moves on to a newer version, and stays when the request is gone, so typed
  // text is not lost. Any other screen shows a newer version and says so.
  const [held, hold] = useState<Request>();
  const shown = useRef(0);
  const base = useRef<Request['item']>(undefined);

  const typing = drafting?.get<RequestTyping>(requestKey(route.params));
  const kept = held && sameRequest(held.item, route.params) ? held : typing;
  const { item, moved } = requestShown(data.attention, route.params, kept?.item);
  const changed = moved || !!route.params.changed;
  // A choice made on a notification was about the version it showed.
  const choice = item?.revision === route.params.revision ? route.params.choice : undefined;
  const box = data.mailboxes.find(row => row.id === item?.mailboxId) ?? kept?.box;
  if (item?.kind === 'approval' && item.draft && box && typeof data.noDelivery === 'boolean') {
    const key = approvalKey(item);
    const { id, revision } = key;
    const time = moment(item.createdAt);
    const now = () => state.latest()?.attention.find(row => sameRequest(row, item));
    const follow = () => {
      const typing = drafting?.get<RequestTyping>(requestKey(item));
      const mine = { item: typing?.item ?? item, box };
      shown.current = mine.item.revision;
      base.current = typing?.base ?? mine.item;
      hold(mine);
      return () => {
        const next = now();
        if (next && next.revision !== shown.current && navigation.isFocused())
          navigation.setParams({ revision: next.revision, changed: true, choice: undefined });
        hold(old => old === mine ? undefined : old);
      };
    };
    return <Review item={{ id, revision, time, assistant: t('Review') }} simulation={false} choice={choice}
      live={{
        initialOffset: route.params.notificationTicket ? previewOffset.current : 0,
        verifyDecisions: auth.verifyDecisions,
        fromNotification: !!route.params.fromNotification,
        // Words nobody has read on this screen yet are confirmed like an edit.
        edited: !!route.params.edited || changed,
        changed,
        justSaved: !!route.params.edited && !changed,
        hold: follow,
        form: requestKey(item),
        typed: typing && { draft: reviewDraft(typing.item.draft!, box.email), held: typing.item.edit, next: typing.next },
        keep: next => drafting?.set(requestKey(item), next && { ...(kept ?? { item, box }), base: base.current ?? item, next } satisfies RequestTyping | undefined),
        check: live && item.saved && item.canDecide && auth.userId && workspaceId && !data.noDelivery ? async signal => {
          const release = follow();
          try {
            const status = await checkDraft(request, { userId: auth.userId!, workspaceId }, key, signal);
            if (status === 'changed') await state.reload();
            return status;
          } finally { release(); }
        } : undefined,
        revalidating: state.revalidating,
        readOnly: !data.canWrite || !(item.canDecide ?? data.noDelivery),
        editable: data.canWrite && (item.canDecide ?? data.noDelivery) && (!!item.edit || (item.draft.editable ?? data.noDelivery)),
        held: item.edit,
        remote: item.draft.attachments && {
          attachments: item.draft.attachments, version: JSON.stringify(key),
          fetch: (attachmentId, signal, onBytes) => request('/settings/attachment', {
            method: 'POST', signal, onBytes, body: { ...key, attachmentId },
          }),
          kept: () => drafting?.get<RequestTyping>(requestKey(item))?.next.files,
        },
        files: item.saved && item.files ? filesOf(request, '/original', { ...key, workspaceId }, item.files) : undefined,
        senderWarning: item.senderWarning,
        draft: reviewDraft(item.draft, box.email), saving: state.saving, stale,
        // The app can't edit a forward, so an editable draft never has one.
        allow: live && allowance && !data.noDelivery && item.canDecide && item.draft.editable === false
          ? signal => allowance.offer(key, signal) : undefined,
        original: live && item.forward && auth.userId && workspaceId && !data.noDelivery
          ? signal => loadOriginal(request, { userId: auth.userId!, workspaceId }, key, signal) : undefined,
        formatted: live && item.formatted && auth.userId && workspaceId && !data.noDelivery
          ? signal => loadFormatted(request, { userId: auth.userId!, workspaceId }, key, signal) : undefined,
        noEdit: noEdit(item.noEdit, () => navigation.navigate('Settings', { name: 'Mailbox', mailboxId: box.id })),
        noDelivery: data.noDelivery, recipientDomain: data.recipientDomain,
        save: async (draft, files) => {
          const result = await saveEdit({ opened: kept?.item ?? item, base: base.current ?? item }, draft, files, {
            now, refusal: state.refusal, reload: state.reload,
            act: change => navigation.isFocused() ? state.act(change) : Promise.resolve(false),
          });
          if ('why' in result) {
            base.current = result.base;
            // Also for an editor that a lock takes away after this answer.
            const typing = drafting?.get<RequestTyping>(requestKey(item));
            if (typing) drafting?.set(requestKey(item), { ...typing, base: result.base } satisfies RequestTyping);
            return result.why;
          }
          shown.current = result.saved.revision;
          if (navigation.isFocused()) navigation.setParams({ revision: shown.current, edited: true, changed: undefined, choice: undefined });
        },
      }}
      onDecision={async (decision, _edited, always) => {
        const action = decision === 'approved' ? 'approve' : 'reject';
        if (!navigation.isFocused()) return false;
        const receipt = { id, title: item.subject, mailbox: box.email, time };
        if (!await state.act({ ...key, action }, navigation.isFocused)) {
          // The review says so itself while it is open.
          if (!navigation.isFocused())
            decided({ ...receipt, keep: true, outcome: t('Couldn’t confirm this decision. Check Attention for the latest status.') });
          return false;
        }
        if (choice) rating.pass();
        // After the approval, and only then. The server checks it again.
        if (always && action === 'approve') void allow({ key, offer: always });
        if (live) recordStep('review');
        const outcome = action === 'reject' ? t('Draft rejected') : approvedMessage(state.latest(), item);
        decided({ ...receipt, outcome });
        if (navigation.isFocused()) navigation.goBack();
        return true;
      }} />;
  }
  if (!item && !stale && route.params.id === route.params.mailboxId &&
      data.mailboxes.some(m => m.id === route.params.mailboxId && m.status === 'active')) {
    return <Page>
      <Section><Row title={t('Mailbox reconnected')} icon={<Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} tone="green" />} /></Section>
      <Action testID="request-close" label={t('Done')} onPress={navigation.goBack} />
    </Page>;
  }
  if (item?.kind === 'disconnected' && box) return <Reconnect auth={auth}
    box={box} item={item} data={data} stale={stale} saving={state.saving} refresh={refresh}
    back={navigation.goBack} recover={state.recover} />;
  return <Page>
    {!stale && item && box ? <>
      <Section label={item.kind === 'approval' ? t('Awaiting approval') : t('Needs a fix')}>
        <Row title={attentionSubject(item)} icon={<ItemIcon kind={item.kind} subject={item.subject} />} detail={moment(item.createdAt)} />
        <Row title={t('Mailbox')} detail={box.email} />
        {!!item.recipients.length && <Row title={t('To')} detail={item.recipients.join(', ')} />}
      </Section>
      {item.kind === 'approval' ? <Text style={[s.caption, { color: air.body }]}>{t('This request is read-only.')}</Text>
        : <Action label={t('Mailbox settings')} testID="request-mailbox"
          onPress={() => navigation.navigate('Settings', { name: 'Mailbox', mailboxId: box.id })} />}
    </> : stale ? <LoadProblem id="request-retry" title={t('This request couldn’t be verified.')} retry={refresh} />
      : <Centered alert icon={{ ios: 'envelope', android: 'mail' }} title={t('This request changed or is no longer waiting.')} />}
    <Action secondary label={t('Back to Attention')} testID="request-close" onPress={() => navigation.popTo('Tabs', attentionHome)} />
  </Page>;
}

const s = StyleSheet.create({ caption: { fontSize: 15, lineHeight: 21 } });
