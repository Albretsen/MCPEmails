import { useEffect, useRef } from 'react';
import { GMAIL_AGENT_SUBJECT, GMAIL_AGENT_BODY, GMAIL_AGENT_PROMPTS } from '@/lib/gmail-agent/constants';
import styles from './review.module.css';

const tools = { unread: 'search_threads', threads: 'search_threads', labels: 'list_labels', search: 'list_drafts', create: 'create_draft' } as const;
type Operation = keyof typeof tools;
type Choice = { value: string; label: string };
export type Decision = 'ALLOW_ONCE' | 'DENY_ONCE';
export type Challenge = {
  action: Operation;
  ticket: string;
  expiresAt: number;
  form: { tool: string; title: string; message: string; choices: Choice[] };
};

function once(value: string): value is Decision {
  return value === 'ALLOW_ONCE' || value === 'DENY_ONCE';
}

export function parseChallenge(action: Operation, data: Pick<Challenge, 'ticket' | 'form'>): Challenge | null {
  const { ticket, form } = data;
  if (typeof ticket !== 'string' || ticket.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(ticket) ||
      form?.tool !== tools[action] || typeof form.title !== 'string' || !form.title.trim() ||
      typeof form.message !== 'string' || !form.message.trim() ||
      !Array.isArray(form.choices) || form.choices.length > 6 || !form.choices.every(choice =>
        typeof choice?.value === 'string' && choice.value && typeof choice.label === 'string' && choice.label.trim())) return null;
  const values = new Set(form.choices.map(choice => choice.value));
  const labels = new Set(form.choices.map(choice => choice.label.trim()));
  if (labels.size !== form.choices.length || values.size !== form.choices.length || !values.has('ALLOW_ONCE') || !values.has('DENY_ONCE')) return null;
  return { action, ticket, form, expiresAt: Date.now() + 110_000 };
}

// Only inline emphasis and code. React escapes all other text, including
// embedded HTML and Markdown links or images. Never load remote content.
function message(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    return <samp key={index}>{part.slice(1, -1)}</samp>;
  });
}

export function DraftDetails() {
  return <dl>
    <dt>To</dt><dd>No recipients</dd>
    <dt>Subject</dt><dd>{GMAIL_AGENT_SUBJECT}</dd>
    <dt>Message</dt><dd>{GMAIL_AGENT_BODY}</dd>
  </dl>;
}

export default function Approval({ challenge, decide, cancel }: {
  challenge: Challenge;
  decide: (choice: Decision) => void;
  cancel: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [challenge]);
  const { form, action } = challenge;
  return <section className={styles.approval} aria-labelledby="google-confirmation">
    <strong>Google Gmail · {form.tool}</strong>
    <p>{GMAIL_AGENT_PROMPTS[action]}</p>
    <h2 id="google-confirmation" ref={heading} tabIndex={-1}>{form.title}</h2>
    {action === 'create' && <DraftDetails />}
    <div className={styles.message}>{message(form.message)}</div>
    <p>Choose once within 110 seconds. Staging disables persistent choices.</p>
    <div className={styles.choices}>
      {form.choices.map(({ value, label }) =>
        <button type="button" key={value} disabled={!once(value)}
          onClick={() => { if (once(value)) decide(value); }}>{label}</button>)}
    </div>
    <button type="button" onClick={cancel}>Cancel locally</button>
  </section>;
}
