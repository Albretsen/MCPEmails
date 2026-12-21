'use client';

// Native disclosure and fragment links keep working before hydration. Collapse
// the list on selection so the sticky menu never covers the chosen section.
export default function ReaderIndex({ label, children }) {
  return (
    <nav className="reader-index" aria-label={label}>
      <details
        onClick={event => {
          if (event.target.closest('a[href^="#"]')) event.currentTarget.open = false;
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary').focus();
          }
        }}
      >
        <summary>{label}</summary>
        {children}
      </details>
    </nav>
  );
}
