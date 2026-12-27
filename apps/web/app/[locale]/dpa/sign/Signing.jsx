'use client';

import { useEffect, useRef, useState } from 'react';
import { withReadingLang } from '@/i18n/reading-lang.mjs';

const api = '/api/dpa/sign';
const limits = { company: 90, address: 180, name: 70, role: 70 };
const normalize = (text) => text.normalize('NFC').trim().replace(/\s+/gu, ' ');
const options = { cache: 'no-store', credentials: 'same-origin', redirect: 'error' };

async function account(version, signal) {
  try {
    const response = await fetch(api, { ...options, signal });
    if (!response.ok) return { status: response.status };
    const state = await response.json();
    if (state.version !== version) return { status: 409 };
    if (!state.email || !state.digest || (!state.agreement && !state.challenge)) return { status: 503 };
    return { status: 200, ...state };
  } catch {
    return { status: 503 };
  }
}

export default function Signing({ copy, version, mode, path, locale }) {
  const [state, setState] = useState({ status: 0 });
  const [details, setDetails] = useState({});
  const [review, setReview] = useState(false);
  const [signedName, setSignedName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef(null);
  const preview = mode === 'preview';
  const step = state.agreement ? 2 : review ? 1 : 0;
  const mismatch = signedName && normalize(signedName) !== details.name;

  useEffect(() => {
    const controller = new AbortController();
    account(version, controller.signal).then((result) => {
      if (!controller.signal.aborted) setState(result);
    });
    return () => controller.abort();
  }, [version]);

  function move(forward) {
    setError('');
    setSignedName('');
    setReview(forward);
    heading.current?.focus();
  }

  function checkDetails(event) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    setDetails(Object.fromEntries(Object.keys(limits).map((key) =>
      [key, normalize(fields.namedItem('dpa-' + key).value)])));
    move(true);
  }

  async function sign(event) {
    event.preventDefault();
    const { authorized, accept } = event.currentTarget.elements;
    if (busy || !signedName || mismatch || !authorized.checked || !accept.checked) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(api, {
        ...options, method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version, digest: state.digest, challenge: state.challenge, ...details,
          signedName: normalize(signedName), authorized: true, accept: true,
        }),
      });
      if (response.status === 409) {
        // Another tab may have completed the same version. Never retry a signature.
        const current = await account(version);
        setState(current.status === 200 && !current.agreement ? { status: 409 } : current);
      } else if (response.status === 401 || response.status === 403) {
        setState({ status: response.status });
      } else if (!response.ok) {
        setError(response.status === 400 ? copy.invalid : response.status === 429 ? copy.limit : copy.error);
        return;
      } else {
        const { agreement } = await response.json();
        if (!agreement?.id || !agreement.createdAt) throw new Error();
        setState({ status: 200, email: state.email, agreement });
      }
      setDetails({});
      move(false);
    } catch {
      setError(copy.error);
    } finally {
      setBusy(false);
    }
  }

  if (state.status !== 200) {
    const { status } = state;
    return (
      <section className="dpa-sign-panel" aria-live="polite">
        {preview && <p className="dpa-sign-warning">{copy.warning}</p>}
        {status === 0 ? <p>{copy.wait}</p> : status === 401 ? (
          <a className="dpa-sign-primary" href={withReadingLang('/login?redirect=' + encodeURIComponent(path), locale)}>{copy.login}</a>
        ) : (
          <>
            <p role="alert">{status === 403 ? copy.verify : status === 409 ? copy.stale : copy.error}</p>
            <a className="dpa-sign-primary" href={path}>{copy.retry}</a>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="dpa-sign-panel ph-no-capture">
      {preview && <p className="dpa-sign-warning">{copy.warning}</p>}
      <p className="dpa-sign-account"><bdi>{state.email}</bdi> · {version}</p>
      <h2 ref={heading} tabIndex={-1} aria-live="polite">
        <span>{step + 1} / 3</span>{step === 2 && !preview ? copy.ready : copy.steps[step]}
      </h2>
      {step === 0 && (
        <form autoComplete="off" onSubmit={checkDetails}>
          {Object.entries(limits).map(([key, maxLength]) => (
            <label key={key}>
              {copy[key]}
              <input type="text" required pattern=".*\S.*" maxLength={maxLength} id={'dpa-' + key} defaultValue={details[key] || ''} />
            </label>
          ))}
          <button className="dpa-sign-primary" type="submit">{copy.review}</button>
        </form>
      )}
      {step === 1 && (
        <form autoComplete="off" onSubmit={sign}>
          <dl>
            {Object.keys(limits).map((key) => (
              <div key={key}><dt>{copy[key]}</dt><dd dir="auto">{details[key]}</dd></div>
            ))}
          </dl>
          <p>{copy.countersign}</p>
          <label>
            {copy.type}
            <input required type="text" value={signedName} maxLength={limits.name} disabled={busy}
              aria-invalid={Boolean(mismatch)} aria-describedby={mismatch ? 'name-hint' : undefined}
              onChange={(event) => setSignedName(event.target.value)} />
            {mismatch && <small id="name-hint">{copy.match}</small>}
          </label>
          <label className="dpa-sign-check">
            <input type="checkbox" id="authorized" required disabled={busy} />{copy.confirm}
          </label>
          <label className="dpa-sign-check">
            <input type="checkbox" id="accept" required disabled={busy} />{copy.intent}
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="dpa-sign-actions">
            <button className="dpa-sign-primary" type="submit" disabled={busy || Boolean(mismatch)}>
              {busy ? copy.wait : preview ? copy.create : copy.live}
            </button>
            <button type="button" disabled={busy} onClick={() => move(false)}>{copy.edit}</button>
          </div>
        </form>
      )}
      {step === 2 && (
        <>
          <p>
            <time dateTime={state.agreement.createdAt}>{state.agreement.createdAt.slice(0, 10)}</time>
            {' · '}<bdi>{state.agreement.id}</bdi>
          </p>
          <a className="dpa-sign-primary" href={api + '?download=1'} download>
            {preview ? copy.download : copy.signed}
          </a>
        </>
      )}
      <p className="dpa-sign-retention">{copy.retention}</p>
    </section>
  );
}
