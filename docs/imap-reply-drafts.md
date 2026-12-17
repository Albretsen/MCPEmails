# IMAP reply draft verification

For a mailbox using STARTTLS on port 143, create a reply draft from a test
message with a Message-ID. Check that the reply is unsent in Drafts and
that In-Reply-To and References include the original Message-ID. Repeat
with implicit TLS on port 993. Discard only the test drafts.

OWED: 2026-12-17 — Compare draft_reply successes and provider_error counts
by IMAP security mode and distinct inbox count against the week before
release. Check schedule_create errors for replies that read an original
message. Report a lack of traffic separately from successful calls.
