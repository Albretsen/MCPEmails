# German staging monitoring

Install the reviewed directory as root on each German staging host with
`./install`. Both hosts check TLS, DNS, certificate expiry, anonymous
homepage and login, client, API authentication and admin denial each minute.
The private server is an independent observer of the public endpoint.
Neither probe follows redirects, authenticates or reads any mailbox.
Both require the encrypted volume and 8 GiB free. The public host also
checks Docker health, active web slot, restart policy, release, certificate
renewal, backup and prune timer/service results, verified backup age (27 hours),
and missed hourly prune execution (110 minutes including runtime and warm-up).

## Responding

Inspect `systemctl status eu-direct-monitor.timer eu-direct-monitor.service`
and `journalctl -u eu-direct-monitor.service -n 20` on each host. The monitor
writes an error-level journal event for every failed run and a notice on
recovery. The encrypted file `/srv/eu/monitor/status.json` contains only
the latest Unix timestamp and alert codes. Treat an absent report or a
timestamp more than three minutes old as unavailable. This is on-host
alerting only. No pager or outbound notification has been configured.

* For `https-*` compare both hosts, inspect certificate validity (14 days of
  headroom), host address, TLS listener and active web slot. Pause releases
  if serving an unexpected response. Inspect the last release and use
  the verified previous web slot if necessary.
* For `container-*` or `containers` check service status and health before
  restarting. Docker restarts exited processes. Do not blindly retry
  scheduled mail, roll back data or restart unhealthy stateful components.
* For `timer-*` inspect the corresponding eu-direct unit result, service and
  timer. Check rejection markers and CI for release failures. For
  `backup-age` verify the separate archive and decryption path before
  declaring recovery. Do not manually advance the timestamp.
* For storage failures verify the encrypted mount and capacity. Do not
  prune live bind mounts, previous releases or unverified archives.

Run `python3 -IB exercise.py` from the reviewed directory to exercise the
negative response and recovery using separate temporary state. No deployed
endpoint is changed. A full host outage still needs operator escalation.

Run `./restart-drill` as deploy on German public staging to verify the
restart policy with a disposable, offline container that exits with code 42.
This tests recovery from an exited process, not a wedged application.

## Calendar and Contacts on public staging

Run `/usr/local/libexec/eu-direct-reviews health` as deploy. It prints the live
revision, rollout flags, connection and overdue counts, then one row per tool
with calls, successes, last successful UTC timestamp and p95 milliseconds
over 24 hours. Mail-only contact searches do not prove address book access.
Zero connections means provider testing is still needed.

The reviews timer runs every five minutes independently of disabled pg_cron.
A failed service, missed run or reviews ten minutes past expiry trigger the
monitor. Inspect systemctl status for eu-direct-reviews.timer and its service.
After recovery run the service once and verify the overdue counts are zero.
Do not enable database cron. Stopping this timer does not extend approval validity.
