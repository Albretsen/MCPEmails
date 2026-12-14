import s from './mail.module.css';

const requestIcons = [
  'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  'M14 3H5v18h14V8l-5-5Zm0 0v5h5M9 12h6m-6 4h4',
  'M15 5l4 4M4 20l4-1L21 6l-3-3L5 16l-1 4Zm9 0h7',
  'M6 10a6 6 0 1 1 12 0c0 4 2 5 2 7H4c0-2 2-3 2-7ZM10 20a2.5 2.5 0 0 0 4 0',
];

const letters = [
  [
    'Search across inboxes',
    'Find the latest delivery date in Sales and Support.',
    'Friday, 14 June',
    'The warehouse confirmed Friday in Support. The quote in Sales still says Thursday.',
    'Search every connected inbox at once on Pro.',
  ],
  [
    'Read attachments',
    'What changed between the two PDF quotes?',
    '£80 more for chairs',
    'The new quote adds 20 chairs at £4 each. Delivery stays at £40.',
    'Check an attachment against earlier email in the thread.',
  ],
  [
    'Draft a reply',
    'Tell Nina we can deliver on Friday. Save a draft.',
    'Re: Garden reception',
    'Hi Nina, we can deliver all 80 chairs on Friday. Would a morning delivery work for you?',
    'Review the draft in your usual email app before sending.',
  ],
  [
    'Follow up',
    'Remind me on Monday if Nina hasn’t replied.',
    'Monday, 9 am',
    'I’ll remind you about the garden reception if this thread is still waiting for a reply.',
    'Conditional follow-up reminders are available on Pro.',
  ],
] as const;

export function Mail() {
  return (
    <section id="features" className={s.mail}>
      <h2>
        What can your AI do <em>with email?</em>
      </h2>
      <div className={s.desk}>
        <fieldset className={s.choices}>
          <legend>Try a sample request</legend>
          {letters.map(([title, prompt, subject, body, hint], i) => (
            <div key={title} className={s.choice}>
              <label>
                <input type="radio" name="air-request" defaultChecked={i === 0} />
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d={requestIcons[i]}/>
                </svg>
                {title}
                <span aria-hidden>→</span>
              </label>
              <div className={s.note}>
                <p>“{prompt}”</p>
                <div>
                  <h3>{subject}</h3>
                  <p>{body}</p>
                </div>
                <small>{hint}</small>
              </div>
            </div>
          ))}
        </fieldset>
      </div>
    </section>
  );
}

export function Permissions() {
  return (
    <section className={s.permissions}>
      <div>
        <svg
          viewBox="0 0 160 130"
          aria-hidden="true"
          width="135"
          height="110"
          fill="none"
          stroke="currentColor"
        >
          <g transform="rotate(-10 65 65)">
            <circle cx="65" cy="65" r="54" strokeWidth="6" strokeDasharray="1.7 3.6" />
            <circle cx="65" cy="65" r="47" />
            <circle cx="65" cy="65" r="41" />
            <g strokeWidth="2.5">
              <rect x="45" y="58" width="40" height="30" rx="6" />
              <path d="M53 58v-7a12 12 0 0 1 24 0v7M65 71v7" />
            </g>
            <circle cx="65" cy="71" r="3" fill="currentColor" />
            {[48, 56, 64, 72].map((y) => (
              <path key={y} d={`M96 ${y}q15 -8 30 0t30 0`} />
            ))}
          </g>
        </svg>
        <h2>
          Your inbox,
          <br />
          <em>your rules.</em>
        </h2>
      </div>
      <div className={s.rules}>
        <h3>Start with read-only access</h3>
        <p>
          Let your assistant search and read email while keeping changes and sending switched off. Set
          permissions separately for each inbox.
        </p>
        <h3>Keep the final say on every send</h3>
        <p>
          When you enable sending, turn on approval to hold outgoing messages until you review them. You can
          revoke access from your dashboard.
        </p>
        <h3>Know where your messages go</h3>
        <p>
          MCPEmails fetches mail from your provider on request and passes results to your AI app. Scheduled
          messages and emails awaiting approval are stored encrypted.
        </p>
        <a href="/security">Explore mailbox permissions →</a>
      </div>
    </section>
  );
}
