'use client';
import { useState } from 'react';

export default function ChatPrompt({copy, prompt}) {
  const [result, setResult] = useState('');
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setResult('copied');
    } catch {
      setResult('copyFailed');
    }
  }
  return <details className="contacts-help">
    <summary>{copy.test}</summary>
    <p>{copy.refresh}</p>
    <blockquote>{prompt}</blockquote>
    <div className="contacts-actions">
      <button type="button" onClick={copyPrompt}>{copy.copy}</button>
      <span role="status">{copy[result]}</span>
    </div>
  </details>;
}
