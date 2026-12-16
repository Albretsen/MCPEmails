# Hosted test account panel

The route at `/admin/growth/test-account` is for the direct EU staging host only. It uses ordinary website sign-in. Access is independent of Growth admin privileges. The operator can change only the isolated mobile fixture. Use **Trigger approval** to insert or replace a synthetic request, **Clear Attention** to exercise the empty state, and **Reset** to restore the starting scenario. Changes affect every test device sharing the fixture.

## Installation and revocation

This operator script is intentionally outside migrations. Never apply it to a shared release or production database. Provision the synthetic account first. Confirm the destination and the approved operator's verified Google identity in the staging control plane. Supply the approved Auth UUID to psql as the variable `operator_id` when running `install-panel.sql` as the staging database owner. Do not store personal identifiers or credentials here. The transaction verifies the operator and fixture before it commits and refreshes the PostgREST schema cache.

Reinstalling replaces the sole operator. To disable panel access, delete the singleton row from `mobile_fixture_private.operator` as the staging database owner. The web app then denies page loads and all actions. This leaves the mobile account, existing web admins and sign-in allowlist unchanged.

## Verification

Run `npm run test:mobile-panel` and `npm run test:function-regions` in apps/web. Verify signed-out navigation returns through the staging login, signed-out actions fail, and a nonoperator cannot access the panel. With the authorized account, trigger an approval while Attention stays open, verify its arrival, then restore the scenario. The server never needs an SSH key, device grant or fixture password.
