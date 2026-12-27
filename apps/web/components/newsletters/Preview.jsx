'use client';

import { useState } from 'react';
import { fill } from './copy.mjs';
import { Button } from './parts';

const SHORT = 640;

/**
 * A frame without scripts cannot say how tall its content is, and it must not
 * share our origin so we could measure it. "Show all" therefore guesses from
 * the text and pictures; a longer one still scrolls inside the frame.
 */
export function fullHeight(content) {
  const pictures = (content?.html?.match(/<img\b/gi) ?? []).length;
  return Math.min(12_000, Math.max(1_100, Math.round(500 + (content?.text?.length ?? 0) * 0.55 + pictures * 320)));
}

export function Preview({ view, preview, t }) {
  const [phone, setPhone] = useState(false);
  const [all, setAll] = useState(false);
  const [text, setText] = useState(false);
  const platform = view.platform.name;

  if (!view.content || !preview) {
    return <p className="nlp-note">{fill(t.preview.unreadable, { platform })}</p>;
  }
  return (
    <div>
      <div className="nlp-widths" role="group" aria-label={t.preview.size}>
        <Button aria-pressed={!phone} onClick={() => setPhone(false)}>{t.preview.computer}</Button>
        <Button aria-pressed={phone} onClick={() => setPhone(true)}>{t.preview.phone}</Button>
      </div>
      <div className={`nlp-frame${phone ? ' is-phone' : ''}`}>
        <iframe
          title={fill(t.preview.frame, { subject: view.subject })}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={preview}
          style={{ height: all ? fullHeight(view.content) : SHORT }}
        />
      </div>
      <div className="nlp-row">
        <Button aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? t.preview.showLess : t.preview.showAll}</Button>
        <Button aria-expanded={text} onClick={() => setText((v) => !v)}>{text ? t.preview.hideText : t.preview.showText}</Button>
        {view.editUrl ? (
          <a className="nlp-link" href={view.editUrl} target="_blank" rel="noopener noreferrer nofollow">{fill(t.preview.edit, { platform })}</a>
        ) : null}
      </div>
      {text ? <pre className="nlp-source nlp-text" tabIndex={0} aria-label={t.preview.text}>{view.content.text}</pre> : null}
    </div>
  );
}
