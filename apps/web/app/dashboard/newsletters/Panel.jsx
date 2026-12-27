'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { Btn, Icon } from '../../../components/Primitives';
import { cancelScheduled } from './actions';
import { canCancel, formatNumber, formatWhen, isError, results, sortRows, statusMessage, usedBy } from './access.mjs';
import { fill, newsletterCopy } from './copy.mjs';
import ConnectDialog from './ConnectDialog';
import Dialog from './Dialog';
import Mark from './Mark';
import SettingsDialog from './SettingsDialog';

const STATUS = {
  draft: ['statusDraft', 'neutral'],
  waiting_for_approval: ['statusWaiting', 'waiting'],
  scheduled: ['statusScheduled', 'info'],
  sending: ['statusSending', 'info'],
  sent: ['statusSent', 'good'],
  rejected: ['statusRejected', 'bad'],
  expired: ['statusExpiredRequest', 'neutral'],
  cancelled: ['statusCancelled', 'neutral'],
  unknown: ['statusUnknown', 'waiting'],
  gone: ['statusGone', 'neutral'],
};

const TAGS = { signin: 'tagSignin', key: 'tagKey', token: 'tagToken', key_and_secret: 'tagKey' };

function Picker({ t, data, onPick, inDialog = false }) {
  const can = data.canManage && data.planAllows === true;
  return (
    <>
      {data.platforms.length === 0 ? <p>{t.noPlatforms}</p> : <ul className="nl-platforms">
        {data.platforms.map((platform) => (
          <li key={platform.id}>
            <button type="button" disabled={!can} onClick={() => onPick(platform)}>
              <Mark platform={platform.id} />
              <span><strong>{platform.name}</strong><span>{t[TAGS[platform.method]]}</span></span>
            </button>
          </li>
        ))}
      </ul>}
      {!inDialog && <a className="nl-other" href="/dashboard/help?topic=feature#contact">
        <Icon name="plus" size={16} />
        <strong>{t.otherTitle}</strong>
        <span>{t.otherBody}</span>
      </a>}
    </>
  );
}

function Prompt({ t }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="nl-empty">
      <h3>{t.emptyTitle}</h3>
      <p>{t.emptyBody}</p>
      <blockquote>{t.emptyPrompt}</blockquote>
      <Btn variant="secondary" size="sm" icon={copied ? 'check' : 'copy'} onClick={() => {
        navigator.clipboard?.writeText(t.emptyPrompt).then(() => setCopied(true), () => {});
      }}><span aria-live="polite">{copied ? t.copied : t.copyPrompt}</span></Btn>
      <p className="nl-hint">{t.refreshTools}</p>
    </div>
  );
}

function Row({ t, locale, row, canManage, now, onCancel }) {
  const when = (iso) => formatWhen(iso, row.timeZone, locale);
  const waiting = row.status === 'waiting_for_approval';
  const [statusKey, tone] = row.stopped ? ['statusStopped', 'bad'] : waiting && canManage ? ['statusWaitingYou', 'waiting'] : STATUS[row.status] ?? STATUS.unknown;
  const href = row.madeHere ? `/newsletters/${row.id}` : row.editUrl;
  const listName = row.listName || t.audienceUnknown;
  const list = row.partName ? fill(t.listWithPart, { list: listName, part: row.partName }) : listName;
  const line = row.audienceUnknown && row.listName ? `${list} · ${t.audienceUnknown}` : row.people === null ? list
    : fill(row.people === 1 ? t.listPeopleOne : t.listPeople, { list, count: formatNumber(row.people, locale) });
  const done = row.status === 'sent' || row.status === 'sending';
  const date = done ? row.sentAt ?? row.sendAt : row.status === 'scheduled' || row.status === 'unknown' ? row.sendAt : null;
  const totals = row.status === 'sent' ? results(t, locale, row.totals) : '';
  return (
    <tr className={waiting ? 'is-waiting' : ''}>
      <td className="nl-subject">
        {href
          ? <a href={href} {...(row.madeHere ? {} : { target: '_blank', rel: 'noreferrer' })}><bdi>{row.subject}</bdi></a>
          : <strong><bdi>{row.subject}</bdi></strong>}
        <small data-label={t.tableList}><bdi>{line}</bdi></small>
        <small>{row.madeHere ? row.platform.name : fill(t.madeThere, { platform: row.platform.name })}</small>
      </td>
      <td className="nl-status">
        <span className={`nl-badge nl-${tone}`}><span aria-hidden="true" />{t[statusKey]}</span>
        {row.status === 'rejected' && row.note && <small>{fill(t.rejectedNote, { note: row.note })}</small>}
      </td>
      <td className="nl-when">
        {waiting && row.sendAt ? <>
          <span>{fill(t.planned, { date: when(row.sendAt) })}</span>
          {row.decideBy && <small>{fill(t.approveBy, { date: when(row.decideBy) })}</small>}
        </> : <span>{date ? when(date) : t.notScheduled}</span>}
        {row.madeHere && row.updatedAt && !date && !waiting && <small>{fill(t.updated, { date: when(row.updatedAt) })}</small>}
        {row.testAt && <small>{fill(t.lastTest, { date: when(row.testAt) })}</small>}
        {totals && <small>{totals}</small>}
        {canManage && canCancel(row, now) && <small>{fill(t.cancelUntil, { date: when(row.cancelUntil) })}</small>}
      </td>
      <td className="nl-act">
        {waiting && canManage && row.requestId && <a className="btn btn-primary btn-sm" href={`/approvals/${row.requestId}`}>{t.review}</a>}
        {canManage && canCancel(row, now) && <Btn variant="secondary" size="sm" aria-label={fill(t.cancelSendLabel, { subject: row.subject })} onClick={() => onCancel(row)}>{t.cancelSend}</Btn>}
      </td>
    </tr>
  );
}

export default function NewsletterPanel({ data, refresh, initialStatus = '' }) {
  const locale = useAppLocale()?.locale ?? 'en';
  const t = newsletterCopy(locale);
  const cancelId = useId();
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState({ status: initialStatus });
  const [cancelling, setCancelling] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const noticeRef = useRef(null);
  const { accounts, rows, apps, canManage, planAllows, workspaceId } = data;
  const connected = accounts.length > 0;
  const mayConnect = canManage && planAllows === true;
  const message = [notice.stillOn && t.mayStillGoOut, statusMessage(t, notice.status, notice.detail)].filter(Boolean).join(' ');

  // The result of an action (or of the sign-in) is where the person looks next.
  useEffect(() => {
    if (message) noticeRef.current?.focus();
  }, [message, notice]);
  // Cancel buttons go away when their time passes.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  async function finish(status) {
    setDialog(null);
    await refresh();
    setNotice({ status });
  }

  const connect = (platform, current) => setDialog({ kind: 'connect', platform, current });
  const reconnect = (account) => {
    const platform = data.platforms.find((p) => p.id === account.platform.key);
    if (platform) connect(platform, account);
    else setNotice({ status: 'errGone' });
  };
  async function confirmCancel(row) {
    if (cancelling) return;
    setCancelling(true);
    let answer;
    try {
      answer = await cancelScheduled(workspaceId, row.id);
    } catch {
      answer = { status: 'errUnknownOutcome' };
    }
    await finish(answer.status);
    setNotice({ ...answer, stillOn: ['errBeingChanged', 'errHalfSaved', 'errFailed', 'errBusy', 'errUnavailable', 'errUnknownOutcome', 'errRefused', 'errKey'].includes(answer.status) });
    setCancelling(false);
  }

  const table = rows.length === 0
    ? (data.rowsFailed ? <p className="nl-pad" role="alert">{t.rowsFailed}</p> : <Prompt t={t} />)
    : (
      <table className="nl-table">
        <thead><tr>
          <th scope="col">{t.tableNewsletter}</th>
          <th scope="col">{t.tableStatus}</th>
          <th scope="col">{t.tableWhen}</th>
          <th scope="col"><span className="nl-sr">{t.tableActions}</span></th>
        </tr></thead>
        <tbody>
          {sortRows(rows).map((row) => <Row key={row.id} t={t} locale={locale} row={row} canManage={canManage} now={now}
            onCancel={(target) => setDialog({ kind: 'cancel', row: target })} />)}
        </tbody>
      </table>
    );

  const accountHead = (account) => {
    const mode = account.schedulingBlockedBy
      ? fill(account.schedulingBlockedBy === 'platform_plan' ? t.blockedPlan : t.blockedOff, { platform: account.platform.name })
      : account.canSchedule ? t.modeSchedule : t.modeDrafts;
    const expired = account.status === 'expired';
    return (
      <div className="nl-account">
        <Mark platform={account.platform.key} />
        <div className="nl-account-name">
          <h2>{account.platform.name} · <bdi>{account.accountName}</bdi></h2>
          <p>{mode} · {usedBy(t, locale, account, apps)}</p>
        </div>
        <span className={`nl-badge nl-${expired ? 'bad' : 'good'}`}><span aria-hidden="true" />{expired ? t.statusExpired : t.statusConnected}</span>
        {canManage && <Btn variant="secondary" onClick={() => setDialog({ kind: 'settings', id: account.id })}
          aria-label={`${t.manage}: ${account.platform.name} ${account.accountName}`}>{t.manage}</Btn>}
      </div>
    );
  };

  const settingsAccount = dialog?.kind === 'settings' ? accounts.find((a) => a.id === dialog.id) : null;

  return (
    <main className="page nl-page">
      <header className="page-header">
        <div className="grow">
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{connected ? t.homeSub : t.pickSub}</p>
        </div>
        {!connected && <a className="btn btn-secondary" href="/dashboard/help">{t.help}</a>}
        {connected && mayConnect && data.platforms.length > 0 &&
          <Btn variant="secondary" icon="plus" onClick={() => setDialog({ kind: 'pick' })}>{t.connectAnother}</Btn>}
      </header>

      <div className={message ? `nl-notice ${isError(notice.status) ? 'is-error' : ''}` : 'nl-sr'} ref={noticeRef} tabIndex={-1} role="status">{message}</div>

      {planAllows === false && <div className="nl-notice is-plan">
        <strong>{t.upsellTitle}</strong>
        <span>{connected ? t.upsellBodyConnected : t.upsellBody}</span>
        <a className="btn btn-primary btn-sm" href="/pricing#compare">{t.plansLink}</a>
      </div>}
      {planAllows === null && canManage && <div className="nl-notice">
        <span>{t.planUnknown}</span>
        <Btn variant="secondary" size="sm" onClick={() => refresh()}>{t.tryAgain}</Btn>
      </div>}
      {!canManage && <p className="nl-viewer">{t.viewerNote}</p>}

      {accounts.filter((a) => a.status === 'expired').map((account) => (
        <div className="nl-notice is-error" key={account.id}>
          <span>{fill(t.expiredBanner, { platform: account.platform.name, account: account.accountName })}</span>
          {mayConnect && <Btn size="sm" onClick={() => reconnect(account)}>{t.reconnect}</Btn>}
        </div>
      ))}
      {accounts.filter((a) => a.status === 'active' && (!a.look.postalAddress || !a.look.businessName)).map((account) => (
        <div className="nl-notice is-warning" key={account.id}>
          <span><strong>{account.platform.name}:</strong> {canManage ? t.detailsMissing : t.detailsMissingViewer}</span>
          {canManage && planAllows !== false && <Btn size="sm" variant="secondary" onClick={() => setDialog({ kind: 'settings', id: account.id, focus: 'details' })}>{t.addDetails}</Btn>}
        </div>
      ))}

      {data.leaving?.map((ask) => (
        <div className="nl-notice is-warning" key={ask.requestId}>
          <span>{fill(ask.count === 1 ? t.leavingOne : t.leaving, { count: formatNumber(ask.count, locale), list: ask.listName })}</span>
          <a className="btn btn-secondary btn-sm" href={`/approvals/${ask.requestId}`}>{t.review}</a>
        </div>
      ))}

      {!connected ? <>
        <section className="nl-card nl-pad">
          <h2>{t.pickHeading}</h2>
          <p className="nl-hint">{t.pickHeadingSub}</p>
          <Picker t={t} data={data} onPick={connect} />
        </section>
        <ul className="nl-facts">
          {[['mail', t.fact1Title, t.fact1Body], ['users', t.fact2Title, t.fact2Body], ['check', t.fact3Title, t.fact3Body]].map(([icon, title, body]) => (
            <li key={title}><Icon name={icon} size={18} /><div><h3>{title}</h3><p>{body}</p></div></li>
          ))}
        </ul>
      </> : <>
        {accounts.length === 1
          ? <section className="nl-card">{accountHead(accounts[0])}{table}</section>
          : <>
            {accounts.map((account) => <section className="nl-card" key={account.id}>{accountHead(account)}</section>)}
            <section className="nl-card">{table}</section>
          </>}
        {accounts.map((account) => (
          <section className="nl-card nl-pad" key={account.id}>
            <div className="nl-lists-head">
              <h2>{t.listsHeading}</h2>
              <p className="nl-hint">{accounts.length > 1 && <><bdi>{account.accountName}</bdi>. </>}{fill(t.listsNote, { platform: account.platform.name })}
                {account.overviewAt && ` ${fill(t.counted, { date: formatWhen(account.overviewAt, account.timeZone, locale) })}`}</p>
            </div>
            {account.lists.length === 0 && <p>{fill(t.listsNone, { platform: account.platform.name })}</p>}
            <ul className="nl-lists">
              {account.lists.map((list) => (
                <li key={list.id}>
                  <div><bdi>{list.name}</bdi><strong>{list.people === null ? '' : formatNumber(list.people, locale)}</strong></div>
                  {list.parts.length > 0 && <details>
                    <summary>{fill(t.partsOf, { list: list.name })}</summary>
                    <ul>{list.parts.map((part) => <li key={part.kind + part.id}>
                      <span><bdi>{part.name}</bdi> <small>{part.kind === 'tag' ? t.partTag : t.partSegment}</small></span>
                      <span>{part.people === null ? '' : formatNumber(part.people, locale)}</span>
                    </li>)}</ul>
                    {list.partsCut && <p className="nl-hint">{fill(t.partsMore, { platform: account.platform.name })}</p>}
                  </details>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </>}

      {dialog?.kind === 'pick' && <Dialog labelledBy={cancelId} onClose={() => setDialog(null)}>
        <div className="modal-h"><h2 id={cancelId}>{t.pickHeading}</h2><div className="sub">{t.pickHeadingSub}</div></div>
        <div className="modal-body"><Picker t={t} data={data} onPick={connect} inDialog /></div>
        <div className="modal-foot"><Btn variant="ghost" onClick={() => setDialog(null)}>{t.cancel}</Btn></div>
      </Dialog>}
      {dialog?.kind === 'connect' && <ConnectDialog key={dialog.platform.id} t={t} workspaceId={workspaceId} platform={dialog.platform}
        scheduling={data.scheduling} removals={data.removals} current={dialog.current} onClose={() => setDialog(null)} onDone={finish} />}
      {settingsAccount && <SettingsDialog key={settingsAccount.id} t={t} workspaceId={workspaceId} account={settingsAccount} apps={apps}
        scheduling={data.scheduling} planAllows={planAllows} focus={dialog.focus} refresh={refresh}
        onClose={() => setDialog(null)} onSaved={() => finish('saved')} onDisconnected={() => finish('msgDisconnected')} onReconnect={reconnect} />}
      {dialog?.kind === 'cancel' && <Dialog labelledBy={cancelId} busy={cancelling} onClose={() => setDialog(null)}>
        <div className="modal-h"><h2 id={cancelId}>{t.cancelTitle}</h2></div>
        <div className="modal-body"><p>{fill(t.cancelBody, { subject: dialog.row.subject, date: formatWhen(dialog.row.sendAt, dialog.row.timeZone, locale) })}</p></div>
        <div className="modal-foot">
          <Btn variant="ghost" disabled={cancelling} onClick={() => setDialog(null)}>{t.keepScheduled}</Btn>
          <Btn variant="destructive" busy={cancelling} onClick={() => confirmCancel(dialog.row)}>{t.cancelNewsletter}</Btn>
        </div>
      </Dialog>}
    </main>
  );
}
