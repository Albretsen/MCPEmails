'use client';
import { useId, useState } from 'react';
import { Btn, Icon } from '../../../components/Primitives';
import { connectWithKey, startSignIn } from './actions';
import { statusMessage } from './access.mjs';
import { fill } from './copy.mjs';
import Dialog from './Dialog';
import Mark from './Mark';

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export default function ConnectDialog({ t, workspaceId, platform, scheduling, removals, current, onClose, onDone }) {
  const titleId = useId();
  const errorId = useId();
  const signin = platform.method === 'signin';
  const [canSchedule, setCanSchedule] = useState(scheduling && (current?.canSchedule ?? true));
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = platform.name;
  const say = (template) => fill(template, { platform: name });
  const two = platform.method === 'key_and_secret';
  const token = platform.method === 'token';

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!signin && (!key.trim() || (two && !secret.trim()))) {
      setError(t.keyMissing);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const input = { canSchedule, browserZone: browserZone(), ...(current ? { renew: current.id } : {}) };
      const answer = signin
        ? await startSignIn(workspaceId, platform.id, input)
        : await connectWithKey(workspaceId, platform.id, { ...input, key, secret });
      if (answer.url) {
        // Stays busy while the browser leaves for the platform.
        window.location.assign(answer.url);
        return;
      }
      if (answer.status === 'connected' || answer.status === 'reconnected') {
        await onDone(answer.status);
        return;
      }
      // Only a key can get this answer here; a sign-in gets it on the way back.
      setError(answer.status === 'errOtherAccount' && answer.detail
        ? fill(t.errOtherKey, { platform: name, account: answer.detail })
        : statusMessage(t, answer.status, answer.detail) || t.errFailed);
    } catch {
      setError(t.errFailed);
    }
    setBusy(false);
  }

  const uses = canSchedule
    ? (platform.tests ? t.usesSchedule : t.usesScheduleNoTest)
    : (platform.tests ? t.usesDrafts : t.usesDraftsNoTest);
  const access = platform.id === 'practice' ? '' : !signin ? t.fullAccessKey : platform.id === 'mailchimp' ? t.fullAccessSignin : t.contactsAccessSignin;
  const modes = [
    ...(scheduling ? [[true, t.modeScheduleTitle, t.modeScheduleBody]] : []),
    [false, t.modeDraftsTitle, say(t.modeDraftsBody)],
  ];

  return (
    <Dialog labelledBy={titleId} busy={busy} onClose={onClose}>
      <form onSubmit={submit} autoComplete="off" noValidate>
        <div className="modal-h">
          <div className="nl-dialog-title"><Mark platform={platform.id} small /><h2 id={titleId}>{say(t.connectTitle)}</h2></div>
          <div className="sub">{platform.id === 'practice' ? t.practiceSub : say(signin ? t.signinSub : token ? t.tokenSub : t.keySub)}</div>
        </div>
        <div className="modal-body">
          {!signin && <>
            <ol className="nl-steps">{t.steps[platform.id]?.map((step) => <li key={step}>{step}</li>)}</ol>
            {platform.keyUrl && <a className="nl-link" href={platform.keyUrl} target="_blank" rel="noreferrer">
              {say(t.openKeyPage)} <Icon name="external" size={13} />
            </a>}
            <div className="field">
              <label htmlFor={titleId + 'key'}>{token ? t.tokenLabel : t.keyLabel}</label>
              <input id={titleId + 'key'} className="input" type="password" autoComplete="off" spellCheck={false} maxLength={500}
                placeholder={token ? t.tokenPlaceholder : t.keyPlaceholder} value={key} onChange={(e) => setKey(e.target.value)}
                aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
            </div>
            {two && <div className="field">
              <label htmlFor={titleId + 'secret'}>{t.secretLabel}</label>
              <input id={titleId + 'secret'} className="input" type="password" autoComplete="off" spellCheck={false} maxLength={500}
                placeholder={t.secretPlaceholder} value={secret} onChange={(e) => setSecret(e.target.value)}
                aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
            </div>}
          </>}
          {error && <p className="nl-error" role="alert" id={errorId}>{error}</p>}
          <fieldset className="nl-modes" disabled={busy}>
            <legend>{t.modeHeading}</legend>
            {modes.map(([value, title, body]) => (
              <label key={String(value)} className={canSchedule === value ? 'is-on' : ''}>
                <input type="radio" name="mode" checked={canSchedule === value} onChange={() => setCanSchedule(value)} />
                <span><strong>{title}</strong><span>{body}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="nl-uses">
            <Icon name="shield" size={16} />
            <div>
              <h3>{t.usesHeading}</h3>
              <ul>
                <li>{uses}</li>
                <li>{t.separateAccess}</li>
                {removals && <li>{t.usesRemovals}</li>}
                <li>{t.neverBody}{access && ` ${say(access)}`}</li>
                {platform.id === 'brevo' && <li>{t.brevoNotice}</li>}
              </ul>
            </div>
          </div>
          <p className="nl-hint">{!current && `${t.allApps} `}{say(platform.id === 'practice' ? t.modeLater : signin ? t.storedSignin : t.storedKey)}</p>
        </div>
        <div className="modal-foot">
          <Btn variant="ghost" onClick={onClose} disabled={busy}>{t.cancel}</Btn>
          <Btn type="submit" busy={busy}>{signin ? say(t.continueTo) : t.connect}</Btn>
        </div>
      </form>
    </Dialog>
  );
}
