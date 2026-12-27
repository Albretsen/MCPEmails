# Standard DPA signing

The DPA applies automatically under the terms. The optional signing page is at `/dpa/sign` in each locale. A verified customer account may sign once per edition. The customer enters legal details, types the representative’s name and confirms both authority and acceptance. Only the standard English PDF is offered. Albretsen AS automatically countersigns that unchanged agreement. Send requests for alternate paperwork, corrections or a different signature method to privacy@mcpemails.com.

## Evidence and access

The signer’s authenticated account and confirmed email establish account control. The representative declares identity and authority. The service does not verify their identity document, independently check corporate authority or issue a qualified electronic signature. It does not send customer information to an external signing provider.

The server checks the origin, active session, verified email, one-hour challenge, agreement version and exact PDF digest. A unique account/version constraint arbitrates concurrent requests. A duplicate or interrupted request can be resolved by reopening the page. Never retry on a customer's behalf.

Only the service can insert or read a record through the database API. We encrypt the details, attestation and keyed integrity seal. The service validates both the saved record and the original document before regenerating each copy. The seal authenticates the stored record to our service. It cannot independently validate an arbitrary PDF. To check a copy, the customer can download a fresh one from the same account and compare it to the file in question. Never collect mail credentials for this purpose.

The account closure trigger deletes the live record, including in the soft deletion period. Download before closing the account. Retain the prior encryption key securely through any key rotation until both encryption and seals are migrated and verified. Keep all prior source PDFs and rendering dependencies available when changing editions. Before releasing a new edition add explicit retrieval for earlier versions and separately authorize the new version and SHA-256 in the signing configuration. A version or digest mismatch blocks issuance.

## Privacy assessment

The record exists to provide the requested agreement and preserve evidence of acceptance by both parties. When a customer contracts personally, the details are needed to identify that party and deliver the signed copy. For a representative, the company and the customer share an interest in being able to establish which representative accepted which edition and when. A generic company receipt or anonymous checkbox cannot provide that evidence.

The representative initiates the optional request, sees the exact details and can decline without losing access to the service. Exposure of business details and disputed authority are the main risks. Limit collection to business contact and signature details, encrypt the evidence, exclude IP addresses from the record, isolate access by account and delete the record on closure. Handle objections and disputed signatures through the privacy contact. Reassess if the purpose, retention or access changes.

## Verification and emergency stop

Run `npm run test:dpa-native`, `npm run test:trust` and `npm run test:function-regions` from `apps/web`. Staging requires both app environment flags set to staging and the staging origin. It produces nonbinding samples only. Use fictitious details and a registered test login. Confirm the preview notice on every page, duplicate handling, identical repeat downloads and account isolation. On production verify public links and an anonymous 401 only. Do not generate test signatures there.

The live endpoint requires a production Vercel deployment, the canonical MCPEmails origin and no conflicting deployment flags. Set `DPA_SIGNING_DISABLED=1` and redeploy to remove the page and disable the endpoint, including downloads, without deleting records. Keep the public DPA and the privacy contact available. Restore access by removing the flag and redeploying after verification.

## Follow-up

OWED: 2027-01-04 Review aggregate signatures by version, API failure rates, duplicate submissions, PDF download failures and requests for manual assistance. Exclude staging and never log the form or signer identity.

OWED: 2027-01-25 Review the first four full weeks of Trust Center inquiries in `/admin/growth/security-reviews`. Record distinct external contacts, prior checkouts and subsequent first subscription checkouts. The report covers tagged contact forms only. Direct email and anonymous downloads are outside these counts.
