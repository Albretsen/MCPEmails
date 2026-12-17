# Mobile owner register

Only record explicit human decisions. Keep credentials, personal details and local paths out of this file.

| ID | Status | Decision or action |
| --- | --- | --- |
| MOB-00 | Decided 2026-12-15 | Default to iOS unless otherwise specified. |
| MOB-01 | Approved to proceed 2026-12-15 | Sign-in direction accepted for continued development. Device and provider verification remain open. |
| MOB-02 | Approved | Owner approved [Attention](attention.md) on 2026-12-15. Carry the real-time update requirement into Checkpoint 3. |
| MOB-03 | Interaction design approved | Complete approval experience including [live foreground updates](README.md#checkpoint-3--real-time-attention) on iOS and Android. |

MOB-01 feedback, 2026-12-15. Reduce top-heavy sign-in layout. Make the checkmark and Air paper plane a memorable one-time animation with chime and whoosh. Keep the signed-in screen usable during playback.

MOB-01 refinement, 2026-12-15. Carry the web glider sway and looping wake into takeoff. Clouds should drift gently and part without a cut edge. Make the whole page one scene with lower artwork and shimmering stars at night.

MOB-01 background comparison. A Current, B Low clouds, C Alpine horizon, D Postmark from the web editorial design, E Open sky with upper clouds and matching sky at bottom. All five captured on iPhone in light and dark. A remains installed while the owner considers the alternatives. A preference alone does not approve the checkpoint.

MOB-01 refinement. Keep a continuous blue daytime sky, cooler clouds and a clear gap between logo and upper bank. Compare A, B and E in the new layout. Prepare equally sized Apple, Google and GitHub square sign-in controls and retain password access.

MOB-04 · Apple registration completed on 2026-12-15. The owner requested the identifier com.mcpemails.staging and authorized registration. MCPEmails Staging is now registered as a primary App ID with Sign in with Apple enabled. The former development bundle ID is superseded on iOS. Staging Supabase Apple enabled and verified for this bundle ID. Test a full sign-in on a signed device. Keep team identifiers and credentials outside this public repo.

MOB-01 review build. Owner requested Apple-style rounded corners throughout. Three 56pt provider buttons share an 18pt continuous corner. The revised preview uses the MCPEmails wordmark as the welcome title and groups the provider cue with its actions. The password form has a native title and no repeated logo over the clouds. A, B and E remain design options.

Owner decision 2026-12-15 in the orchestration chat. “I am decently happy with sign in. Let us work on the next part of the app now. Before getting started, please let me know what that would be.”

MOB-02 authorization, 2026-12-15. “Lets do it, finish Checkpoint 2. I will give my feedback using the simulator after.”

MOB-02 owner decision, 2026-12-15. “I Approve Checkpoint 2. Please ensure the developer knows that data needs to be updated in real time for the mobile app. So if a user sits with the app open, they will instantly see an approval that it sent from the computer.”

Checkpoint 3 acceptance test. Leave Attention open on the phone. Send an approval request from a computer for the same account. The request must appear immediately without refreshing, navigating away or reopening the app.

MOB-03 owner feedback, 2026-12-15. Changes requested. Start the next checkpoint after the fixes. The orchestrator decides when to build onboarding.

> I want to see improved file handling. We should be able to preview as many file types as possible, and the user should be able to upload additional files. Otherwise it looks good.
>
> Please let the orhcestrator know:
>
> I am planning to have an onboarding flow. He decides when its time to build it.
>
> Sending time should have now or a date + time picker.
>
> Filling out additional recipients or BCC or CC should separate multiple emails, and auto fill using the address book (preferably pre-fetched for ultimate speed, or cached on device if they are super large)
>
> The toast at the bottom needs to have a smooth but quick easing animation when it appears and when it leaves. Tapping dismisses it.
>
> Otherwise, good for now. Ask them what the next checkpoint is. That should be started after fixing these things.


2026-12-15 progress. Verified local file selection and previews, date and time scheduling, recipient suggestions and multi-address input, and toast dismissal on iPhone 17 and Pixel 9. The guest preview uses fictional contacts. Server upload and live staging verification remain outstanding. Onboarding work started after verification as requested. Checkpoint 3 remains unapproved.

MOB-03 owner decision, 2026-12-15. “Checkpoint 3 approved, continue with 4.”

The revised interaction design is approved. Continue Checkpoint 4, Onboarding and first run. Live verification remains open.

2026-12-15 first-run direction. The owner replied “Lets do it.” to the proposed sequence. Welcome comes first. Offer a skippable sample approval before registration and a direct path to sign in. New users then connect a mailbox, choose their assistant, learn about phone approvals and try a first request. Explain separately what signing in and authorizing mailbox access do.

2026-12-16 onboarding decision. The owner requested a single short demonstration selected from several scenarios. Strongly encourage connecting a mailbox but allow skipping. Returning users get no mandatory introduction. Keep all samples within onboarding, remove the sample approval switch and follow-up notification, and go directly to account data on exit. Show assistant-specific instructions in the app and avoid dashboard detours.
