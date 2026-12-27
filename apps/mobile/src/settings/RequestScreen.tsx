import { t } from '../i18n/index.ts';
import type { NativeStackNavigationOptions, NativeStackScreenProps } from '@react-navigation/native-stack';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { needsTime, permitted, scheduleIssue } from '../activity/timeline';
import { fileOf } from '../approval/attachmentProtocol.ts';
import type { Memory } from '../approval/memory';
import { noEdit } from '../approval/noEdit.ts';
import { Review } from '../approval/Review';
import { tomorrowAtNine } from '../approval/scheduleUtils';
import { useAttention } from '../attention/theme';
import { useAccount } from '../auth/Account';
import type { useAuth } from '../auth/useAuth';
import { filesOf, withoutNames } from '../files/server.ts';
import { moment } from '../i18n/dates.ts';
import { loadFormatted } from '../message/formatted.ts';
import { attentionHome } from '../navigation/tabs';
import { RequestBanner } from '../notifications/BannerLayer';
import { Action } from '../ui/Air';
import { PageFrame } from '../ui/Header';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { SymbolView } from '../ui/Symbol';
import { Touch } from '../ui/Touch';
import { addRule, allowClient, approvalKey } from './allow';
import { checkDraft, requestKey, requestShown, reviewDraft, sameEmail, sameRequest, sameVersion, saveEdit, savesTo, type DraftCheck, type Unsaved } from './approval';
import { isOver, otherAddresses } from './batch.ts';
import type { AppData } from './contract';
import type { Routes } from './Dashboard';
import { useDecide } from './decisions';
import type { RequestTyping } from './edits.ts';
import { ItemIcon } from './Feed';
import { attentionSubject } from './feedState';
import { loadOriginal } from './original';
import { Reconnect } from './Reconnect';
import { activityEntry } from './recovery';
import { Mark, Page, Row, Section } from './Rows';
import type { useEdits } from './useEdits';
import { lasting } from './workspace';

type Request = Pick<RequestTyping, 'item' | 'box'>;

type Props = NativeStackScreenProps<Routes, 'Request'> & {
  auth: ReturnType<typeof useAuth>;
  state: ReturnType<typeof useEdits>;
  data: AppData;
  live: boolean;
  drafting?: Memory;
  /** How far the notification view was scrolled, so the request opens at the same place. */
  previewOffset: RefObject<number>;
  allowance?: ReturnType<typeof allowClient>;
  openRules: () => void;
  /** This phone puts a request back up. Nobody needs a banner for their own. */
  renewing: (id: string) => void;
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

export function RequestScreen({ route, navigation, auth, state, data, live, drafting, previewOffset, allowance, openRules, renewing }: Props) {
  const air = useAttention();
  const { request } = useAccount();
  const decide = useDecide();
  const { stale, refresh, refreshing, edits } = state;
  const { workspaceId } = data;
  // Of this screen alone: a notification can open a second request on top of it.
  // Held while the editor is open. The screen moves on to a newer version, and
  // stays when the request is gone, so typed text is not lost. Any other screen
  // shows a newer version and says so.
  const [held, hold] = useState<Request>();
  // While a saved draft is compared with the inbox: the page stays then as well, but says when the email changed.
  const [comparing, compare] = useState<object>();
  // What somebody has read here, or written themselves. Under another number it is still the same email to them.
  const read = useRef<Request['item']>(undefined);
  const base = useRef<Request['item']>(undefined);
  // As it was last on screen. It stays there while the page closes after a decision, and once it has expired.
  const last = useRef<Request>(undefined);
  const closing = useRef(false);
  const checking = useRef<{ id: string; answer: Promise<DraftCheck | undefined> }>(undefined);
  const [saving, setSaving] = useState(false);
  // Its own send time had passed when it was put back up.
  const [retimed, retime] = useState<string>();

  // What was added to typed text is put away while the page is closed. It is back before the form opens.
  const place = requestKey(route.params);
  const page = useMemo(() => edits?.page(route.params), [edits, place]);
  const [ready, setReady] = useState<typeof page>();
  useEffect(() => {
    if (page && !page.ready) void page.bringBack().finally(() => setReady(page));
    return () => { void page?.close(); };
  }, [page]);
  // Another one once it was put back up. The picked files are asked for when the page goes.
  const form = useRef('');
  useLayoutEffect(() => { form.current = place; });
  const typing = drafting?.get<RequestTyping>(place);
  const kept = held && sameRequest(held.item, route.params) ? held : typing;
  const opened = edits?.here(route.params) ?? route.params;
  const { item: now, moved } = requestShown(data.attention, opened, kept?.item, read.current);
  const entry = activityEntry(data, { ...route.params, kind: 'approval' });
  const expired = entry?.status === 'expired' && !data.attention.some(row => sameRequest(row, route.params));
  const before = last.current && sameRequest(last.current.item, route.params) ? last.current : undefined;
  const item = now ?? (expired || closing.current || comparing ? before?.item : undefined);
  const box = data.mailboxes.find(row => row.id === item?.mailboxId) ?? kept?.box ?? before?.box;
  useLayoutEffect(() => {
    if (now && box) last.current = { item: now, box };
    if (now && !kept && now.revision === opened.revision) read.current = base.current = now;
  });
  const changed = moved || !!route.params.changed;
  // Until somebody has answered for this version. The route knows, so a lock changes nothing about it.
  const unseen = moved || route.params.changed === true;
  useEffect(() => {
    if (moved) navigation.setParams({ revision: now!.revision, changed: true, choice: undefined });
  }, [moved, now]);
  // A choice made on a notification was about the version it showed.
  const choice = item && sameVersion(item, route.params, edits?.here) ? route.params.choice : undefined;

  /** What the account says about this request, and the one that replaced it after it expired. */
  function replaced() {
    const data = state.latest();
    const entry = data && activityEntry(data, { ...route.params, kind: 'approval' });
    return { entry, next: entry?.renewedAs ? data!.attention.find(row => row.kind === 'approval' && row.id === entry.renewedAs && row.draft) : undefined };
  }
  const renewable = (entry?: ReturnType<typeof replaced>['entry']) => !!entry && data.canWrite && box?.status === 'active' &&
    (permitted(entry, 'renew') || !!replaced().next);
  /** Puts it back up for approval. Nothing is sent: the new request is looked at and decided like any other. */
  async function renew(sendAt?: string | null) {
    const { entry, next } = replaced();
    if (next || !entry) return next;
    renewing(entry.id);
    const { id, mailboxId, createdAt, version } = entry;
    const time = needsTime(entry) ? sendAt && !scheduleIssue(sendAt, entry.sendAt) ? sendAt : tomorrowAtNine() : undefined;
    if (!await state.recover({ action: 'renew', id, mailboxId, createdAt, version, ...(time ? { sendAt: time } : {}) }, navigation.isFocused)) return;
    const renewed = replaced().next;
    if (time) retime(renewed?.id);
    return renewed;
  }
  const show = (next: Request['item'], unseen = false) => navigation.setParams({ ...approvalKey(next),
    changed: unseen || undefined, edited: undefined, choice: undefined, edit: undefined });
  /** It ran out, and can be put back up. */
  const ranOut = () => { const { entry } = replaced(); return entry?.status === 'expired' && renewable(entry); };
  /** Why a text wasn't saved. One that ran out has a way on. */
  const reason = (why: Unsaved): Unsaved => why === 'gone' && ranOut() ? 'expired' : why;

  if (page && !page.ready && ready !== page) return <View style={{ flex: 1, backgroundColor: air.page }} />;
  if (item?.kind === 'approval' && item.draft && box && typeof data.noDelivery === 'boolean') {
    const { id } = item;
    // Another number for the email that is on the page already is no other page: nothing on it moves.
    const { revision } = read.current && sameEmail(read.current, item) ? read.current : item;
    // What was just edited has a number that only this phone knows. The server is asked by its own.
    const key = edits?.known(approvalKey(item)) ?? approvalKey(item);
    const attachments = item.draft.attachments && [...item.draft.attachments,
      ...typing?.files?.filter(({ name }) => !item.draft!.attachments!.some(file => file.name === name)) ?? []];
    const latest = (of = item) => state.latest()?.attention.find(row => sameRequest(row, of));
    const follow = () => {
      const typing = drafting?.get<RequestTyping>(requestKey(item));
      const mine = { item: typing?.item ?? item, box };
      read.current = mine.item;
      base.current = typing?.base ?? mine.item;
      hold(mine);
      return () => {
        const next = latest();
        if (next && !(read.current && sameEmail(read.current, next)) && navigation.isFocused())
          navigation.setParams({ revision: next.revision, changed: true, choice: undefined });
        hold(old => old === mine ? undefined : old);
      };
    };
    /** Everything typed goes along to the request that replaced this one. */
    const moveTo = (next: Request['item']) => {
      const typing = drafting?.get<RequestTyping>(requestKey(item));
      drafting?.set(requestKey(item), undefined);
      if (typing) drafting?.set(requestKey(next), { ...typing, item: next, base: next } satisfies RequestTyping);
      read.current = next;
      base.current = next;
      show(next);
    };
    return <Review item={{ id, revision, time: moment(item.createdAt), assistant: item.assistant }} choice={choice}
      live={{
        // Other words start at the top, where it says that they are others.
        initialOffset: route.params.notificationTicket && !changed ? previewOffset.current : 0,
        verifyDecisions: auth.verifyDecisions,
        fromNotification: !!route.params.fromNotification,
        changed,
        seen: unseen ? () => navigation.setParams({ changed: 'seen' }) : undefined,
        justSaved: !!route.params.edited && !changed,
        pending: edits?.pending(item),
        expiresAt: item.expiresAt,
        expired: expired ? { renew: renewable(entry) ? async () => {
          const next = await renew();
          if (next) show(next, unseen);
          return !!next;
        } : undefined } : undefined,
        retimed: retimed === id,
        edit: route.params.edit ? { edited: () => navigation.setParams({ edit: undefined }) } : undefined,
        hold: follow,
        form: requestKey(item),
        typed: typing && { draft: reviewDraft(typing.item.draft!, box.email), held: typing.item.edit, next: typing.next, why: typing.why && reason(typing.why), blocked: typing.blocked },
        told: () => {
          base.current = drafting?.get<RequestTyping>(requestKey(item))?.base;
          edits?.told(item);
        },
        keep: (next, blocked) => edits?.keep(item, next && { item: kept?.item ?? item, box, base: base.current ?? item, next, blocked }),
        check: live && now && item.saved && item.canDecide && auth.userId && workspaceId && !data.noDelivery ? () => {
          const scope = { userId: auth.userId!, workspaceId };
          const mine = {};
          compare(mine);
          const answer = checkDraft(request, scope, key, new AbortController().signal).then(async status => {
            if (status === 'changed') await state.reload();
            return status;
          }).finally(() => compare(old => old === mine ? undefined : old));
          checking.current = { id, answer };
          return answer;
        } : undefined,
        readOnly: !data.canWrite || !(item.canDecide ?? data.noDelivery),
        editable: data.canWrite && (item.canDecide ?? data.noDelivery) && (!!item.edit || (item.draft.editable ?? data.noDelivery)),
        held: item.edit,
        remote: attachments && {
          attachments, version: key,
          async fetch(attachmentId, signal, onBytes) {
            const bytes = await edits?.file(attachments.find(file => file.id === attachmentId)!);
            return bytes ? onBytes(bytes, bytes.length) : request('/settings/attachment', { method: 'POST', signal, onBytes, body: { ...key, attachmentId } });
          },
          kept: () => drafting?.get<RequestTyping>(form.current)?.next.files,
        },
        // Files that `remote` has no id for: they are in the mailbox with a saved draft, or the server only lists them.
        files: item.draft.attachments?.length || !item.files ? undefined
          : (item.saved ? filesOf(request, '/original', { ...key, workspaceId }, item.files) : filesOf(request, '/settings/attachment', key, item.files))
            .map((file, i) => ({ ...file, key: fileOf(key, i) })),
        senderWarning: item.senderWarning,
        notes: otherAddresses(item, data),
        draft: reviewDraft(item.draft, box.email), saving,
        // The app can't edit a forward, so an editable draft never has one.
        allow: live && allowance && !data.noDelivery && item.canDecide && item.draft.editable === false
          ? signal => allowance.offer(key, signal) : undefined,
        original: live && item.forward && auth.userId && workspaceId && !data.noDelivery
          ? signal => loadOriginal(request, { userId: auth.userId!, workspaceId }, key, signal) : undefined,
        formatted: live && item.formatted && auth.userId && workspaceId && !data.noDelivery
          ? async signal => {
            const look = await loadFormatted(request, { userId: auth.userId!, workspaceId }, key, signal);
            return look && { ...look, before: withoutNames(item, look.before) };
          } : undefined,
        noEdit: noEdit(item.noEdit, () => navigation.navigate('Settings', { name: 'Mailbox', mailboxId: box.id })),
        noDelivery: data.noDelivery, recipientDomain: data.recipientDomain,
        // The page has the new text at once. The server gets it afterwards (edits.ts), and if it doesn't take it the text comes back.
        save: async (draft, files, again) => {
          // A timer or an app lock must never create a replacement request.
          if (!again && ((!stale && isOver(item)) || (!latest() && ranOut()))) return 'expired';
          const to = await savesTo(item, { again, over: !stale && isOver(item), now: () => latest(), reload: state.reload, ranOut: () => !!again && ranOut(),
            renew: () => { setSaving(true); return renew(draft.scheduled).finally(() => setSaving(false)); } });
          if (!to) return again ? 'unknown' : 'expired';
          if (to !== item) moveTo(to);
          const result = await saveEdit({ opened: kept?.item ?? item, base: base.current ?? item }, draft, files, {
            now: () => latest(to), act: async change => state.edit(change), refusal: () => ({ status: 403 }), reload: async () => {},
          });
          if ('why' in result) {
            base.current = result.base;
            // Also for an editor that a lock takes away after this answer.
            const typing = drafting?.get<RequestTyping>(requestKey(to));
            if (typing) drafting?.set(requestKey(to), { ...typing, base: result.base } satisfies RequestTyping);
            return reason(result.why);
          }
          read.current = result.saved;
          base.current = result.saved;
          if (navigation.isFocused()) navigation.setParams({ ...approvalKey(result.saved), edited: true, changed: undefined, choice: undefined });
          return approvalKey(result.saved);
        },
      }}
      onDecision={async (decision, _edited, always) => {
        if (!navigation.isFocused()) return false;
        const action = decision === 'approved' ? 'approve' : 'reject';
        const scope = { userId: data.user.id, workspaceId };
        closing.current = true;
        const done = await decide([item], action, { opened: true, choice: !!choice,
          check: checking.current?.id === id ? checking.current.answer : undefined,
          // After the approval, and only then. The server checks it again.
          then: always && action === 'approve'
            ? () => addRule(allowClient(lasting(request, scope), scope), key, always, openRules) : undefined });
        if (!done) closing.current = false;
        else if (navigation.isFocused()) navigation.goBack();
        return done;
      }} />;
  }
  if (!item && !stale && route.params.id === route.params.mailboxId &&
      data.mailboxes.some(m => m.id === route.params.mailboxId && m.status === 'active')) {
    return <Page>
      <Section><Row title={t('Inbox reconnected')} icon={<Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} tone="green" />} /></Section>
      <Action testID="request-close" label={t('Done')} onPress={navigation.goBack} />
    </Page>;
  }
  if (item?.kind === 'disconnected' && box) return <Reconnect auth={auth}
    box={box} item={item} data={data} saving={state.saving} {...{ stale, refresh, refreshing }}
    back={navigation.goBack} recover={state.recover} />;
  const leave = { label: t('Back to Attention'), id: 'request-close', press: () => navigation.popTo('Tabs', attentionHome) };
  return <Page>
    {item && box ? <>
      <Section label={item.kind === 'approval' ? t('Waiting for approval') : t('Needs a fix')}>
        <Row title={attentionSubject(item)} icon={<ItemIcon kind={item.kind} subject={item.subject} />} detail={moment(item.createdAt)} />
        <Row title={t('Inbox')} detail={box.email} />
        {!!item.recipients.length && <Row title={t('To')} detail={item.recipients.join(', ')} />}
      </Section>
      {item.kind === 'approval' ? <Text style={[s.caption, { color: air.body }]}>{t('This request is read-only.')}</Text>
        : <Action label={t('Open inbox settings')} testID="request-mailbox"
          onPress={() => navigation.navigate('Settings', { name: 'Mailbox', mailboxId: box.id })} />}
      <Action secondary label={leave.label} testID={leave.id} onPress={leave.press} />
    </> : stale ? <LoadProblem id="request-retry" title={t('Couldn’t open this request')} retry={refresh} />
      : <Centered alert icon={{ ios: 'envelope', android: 'mail' }} title={entry?.status === 'expired' ? t('This request expired')
        : entry?.status === 'approved' ? t('This request was approved') : entry?.status === 'rejected' ? t('This request was rejected')
          : t('This request is no longer waiting')} detail={entry?.subject.trim()} action={entry ? { label: t('Details'), id: 'request-details',
        press: () => navigation.push('History', { id: entry.id, mailboxId: entry.mailboxId, createdAt: entry.createdAt, kind: 'approval' }) } : leave} />}
  </Page>;
}

const s = StyleSheet.create({ caption: { fontSize: 15, lineHeight: 21 } });
