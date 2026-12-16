# Hosted test account panel

The route at `/admin/growth/test-account` is for the direct EU staging host only. It uses ordinary website sign-in. Access is independent of Growth admin privileges. The operator can change only the isolated mobile fixture. Use **Trigger approval** to insert or replace a synthetic request, **Clear Attention** to exercise the empty state, and **Reset** to restore the starting scenario. Changes affect every test device sharing the fixture.

## Activity and recovery

Leave Activity open on the test device and use the operator panel from a computer. **Add scheduled send** creates a workshop reminder two hours ahead. Reschedule it, cancel it, and trigger it again to replace that example. **Add activity history** replaces five fixed examples covering approved, rejected, expired, sent and cancelled outcomes. The panel shows a scheduled count after refresh.

Use **Disconnect Archive** and **Simulate failed send** to exercise recovery. Reconnect in the app or use **Reconnect Archive** to restore the fourth mailbox. Retry on the device to move the failure to a simulated schedule. The panel targets fixed mailbox positions even when their display names change.

Scheduled examples and approvals with a future send time use a terminal cancelled record marked `mobile-fixture:scheduled`. Simulated failures have a terminal error and no retry time. All examples use an empty encrypted payload with no provider credentials. Only a fresh **Trigger approval** can enqueue a real mobile alert. Repeating it replaces its previous approval and any associated simulated schedule. **Clear Attention** leaves scheduled items and history intact. **Reset account** removes the additional scenarios.

Run `test-panel.sql` with the same `operator_id` on a disposable local fixture database after installing the panel. It tests repeated scenarios, owner and input restrictions, simulated scheduling, clear and reset inside a rolled-back transaction.

## Installation and revocation

This operator script is intentionally outside migrations. Never apply it to a shared release or production database. Provision the synthetic account first. Confirm the destination and the approved operator's verified Google identity in the staging control plane. Supply the approved Auth UUID to psql as the variable `operator_id` when running `install-panel.sql` as the staging database owner. Do not store personal identifiers or credentials here. The transaction verifies the operator and fixture before it commits and refreshes the PostgREST schema cache.

Reinstalling replaces the sole operator. To disable panel access, delete the singleton row from `mobile_fixture_private.operator` as the staging database owner. The web app then denies page loads and all actions. This leaves the mobile account, existing web admins and sign-in allowlist unchanged.

## Verification

Run `npm run test:mobile-panel` and `npm run test:function-regions` in apps/web. Verify signed-out navigation returns through the staging login, signed-out actions fail, and a nonoperator cannot access the panel. With the authorized account, trigger an approval while Attention stays open, verify its arrival, then restore the scenario. The server never needs an SSH key, device grant or fixture password.

## Staging approval push

Run `install-push.sql` as database owner on the authorized direct EU staging database only. It installs two private tables, a service-only RPC and an after-insert trigger on pending approvals. It never calls the mail dispatcher. The panel and ordinary requests enter this queue through the same database transaction. Historical rows older than five minutes are ignored, including reset seeds.

The standalone Node process starts a worker when at least one provider is configured. Keep these server settings private and outside git. Use `MOBILE_APNS_TEAM_ID`, `MOBILE_APNS_KEY_ID`, `MOBILE_APNS_KEY` (PEM) for the Apple sandbox with topic `com.mcpemails.staging`. Use `MOBILE_FCM_PROJECT_ID`, `MOBILE_FCM_EMAIL`, `MOBILE_FCM_KEY` (service account PEM) for FCM HTTP v1 with Android package `com.mcpemails.mobile.dev`. Restart the web server after changes. Without provider configuration, a registration returns `ready: false` and saves no device token. The foreground stream continues to work.

A registration expires after 30 days without renewal and is bound to the Auth session. Sign-out removes the device. Token rotation and session deletion invalidate queued work. Eligible jobs are leased for 30 seconds and attempted at most four times within five minutes. Provider acceptance is not a delivery receipt. Notifications carry generic copy and opaque review references only. Verify actual delivery with an opted-in test device before claiming push coverage.

For an offline PostgreSQL test use a new, empty, disposable database **only**, with no staging credentials or network. Pipe this stub schema followed by `install-push.sql` and then `test-push.sql` to the same psql process.

```sql
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create table public.workspace_members(user_id uuid,workspace_id uuid);
create table public.send_approvals(id uuid primary key,workspace_id uuid,inbox_id uuid,revision integer,status text,created_at timestamptz default now(),expires_at timestamptz);
```
