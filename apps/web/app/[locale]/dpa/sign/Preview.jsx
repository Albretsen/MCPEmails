'use client';

import { useEffect, useRef, useState } from 'react';

const limits = { company: 90, address: 180, name: 70, role: 70 };
const normalize = (text) => text.normalize('NFC').trim().replace(/\s+/gu, ' ');

export default function Preview({ copy, version, pdf }) {
  const [details, setDetails] = useState({});
  const [review, setReview] = useState(false);
  const [signedName, setSignedName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const heading = useRef(null);
  const step = url ? 2 : review ? 1 : 0;
  const mismatch = signedName && normalize(signedName) !== details.name;

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  function move(forward) {
    setError('');
    setSignedName('');
    setReview(forward);
    setUrl('');
    heading.current?.focus();
  }

  function checkDetails(event) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    // Use IDs rather than form names. An unhydrated form has no successful
    // controls that could put customer data into a URL.
    setDetails(Object.fromEntries(Object.keys(limits).map((key) =>
      [key, normalize(fields.namedItem('dpa-' + key).value)])));
    move(true);
  }

  async function generate(event) {
    event.preventDefault();
    if (busy || mismatch) return;
    setBusy(true);
    setError('');
    try {
      const [{ previewPdf }, response] = await Promise.all([
        import('./preview-pdf.mjs'),
        fetch(pdf, { credentials: 'omit', redirect: 'error' }),
      ]);
      if (!response.ok || !response.headers.get('content-type')?.startsWith('application/pdf')) {
        throw new Error('DPA unavailable');
      }
      const bytes = await previewPdf(await response.arrayBuffer(), version, details);
      setUrl(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })));
      heading.current?.focus();
    } catch {
      setError(copy.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dpa-sign-panel ph-no-capture">
      <p className="dpa-sign-warning">{copy.warning}</p>
      <h2 ref={heading} tabIndex={-1} aria-live="polite">
        <span>{step + 1} / 3</span>{copy.steps[step]}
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
        <form autoComplete="off" onSubmit={generate}>
          <dl>
            {Object.keys(limits).map((key) => (
              <div key={key}><dt>{copy[key]}</dt><dd dir="auto">{details[key]}</dd></div>
            ))}
          </dl>
          <label>
            {copy.type}
            <input required type="text" value={signedName} maxLength={limits.name} disabled={busy}
              aria-invalid={Boolean(mismatch)} aria-describedby={mismatch ? 'name-hint' : undefined}
              onChange={(event) => setSignedName(event.target.value)} />
            {mismatch && <small id="name-hint">{copy.match}</small>}
          </label>
          <label className="dpa-sign-check">
            <input type="checkbox" required disabled={busy} />{copy.confirm}
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="dpa-sign-actions">
            <button className="dpa-sign-primary" type="submit" disabled={busy || Boolean(mismatch)}>
              {busy ? copy.wait : copy.create}
            </button>
            <button type="button" disabled={busy} onClick={() => move(false)}>{copy.edit}</button>
          </div>
        </form>
      )}
      {step === 2 && (
        <div className="dpa-sign-actions">
          <a className="dpa-sign-primary" href={url} download={'mcpemails-dpa-preview-' + version + '.pdf'}>
            {copy.download}
          </a>
          <button type="button" onClick={() => { setDetails({}); move(false); }}>{copy.reset}</button>
        </div>
      )}
    </section>
  );
}
