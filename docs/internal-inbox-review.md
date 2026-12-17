# Daily inbox review

This internal pilot lives in the mail client's Assistant panel. The deployment switch and the owner's consent both default to off. The pilot has no billing integration.

## Enabling the pilot

The database migration installs the service-only functions and a five-minute cron check. The client-api deployment needs the existing dispatch secret, storage encryption key and direct OpenAI assistant configuration. Production requires `INTERNAL_INBOX_REVIEW=1` and a direct OpenAI configuration. Custom OpenAI base URLs are excluded.

On managed EU staging the same switch enables a labeled preview for eligible owners. The worker uses local sentence extraction, priority rules and a fixed sample reply. It exercises the same opt-in, cron, mailbox reads, encrypted storage and reply composer without calling an inference service. Chat remains disabled. Isolated rehearsals stay disabled.

Only a verified internal workspace owner with web client access can opt in. The database uses `growth_is_internal_email` on the current auth address and checks the profile, live membership and mailbox access. Select one inbox in **Assistant → Daily inbox review**. Turning it off clears the encrypted review and invalidates any in-flight claim. It cannot recall text already submitted to the provider.

## Execution and review

Starting at 07:00 UTC, each cron tick dispatches at most one due owner. An atomic claim consumes that owner's UTC day even on failure or after toggling. The worker considers the newest three unread messages from the past day. Each model request contains a single subject (180 characters) and up to 3,000 characters of plain text. Output is capped at 600 tokens per message. The existing adapter handles transient retries. No attachments, tools, conversation history or other messages are included.

The worker has read scopes only. It saves one encrypted review with priorities, summaries and suggested replies, replacing the previous review. Reviews expire after 48 hours. Opening a suggestion retrieves the original message and fills the ordinary reply composer. Check the recipient and wording before sending. The worker cannot create a provider draft, schedule a send or send mail.

## Operations

Unset the switch to stop processing and hide the panel. This preserves opt-ins. To end the pilot permanently, clear the service-only inbox_reviews rows as well. Monitor dispatch response codes, attempts, publication times and provider token usage. Keep subjects, prompts, summaries, draft text and secrets out of logs.

OWED: 2026-12-19 Check eligible opt-ins, daily claims, successful reviews, dispatch errors and aggregate token usage. Verify zero external enrollments and zero automated sends.
