# Staging release process

The public German host polls the public staging branch every five minutes.
It needs no repository credentials and does not accept incoming deployment
commands. Install the reviewed release script as root-owned
/usr/local/libexec/eu-direct-release (0755) and both units under
/etc/systemd/system. The script runs as deploy. Docker access is privileged.
Only trusted maintainers should be able to update staging or its CI workflow.

Run the reviewed install script from a root-owned directory to install both
the builder helper and release service. The dedicated BuildKit container caps
builds at 5 GiB of memory, zero swap and 1.5 CPU cores. Build the web,
client and Deno worker sequentially. Keep manual runs out of the timer window.

Keep swap files off the loop-backed encrypted volume, including after recovery.
During a December 16 build, encrypted writes blocked for over two minutes
while both memory and I/O pressure approached 100%. The exact cause remains
unconfirmed. Check the builder cgroup memory.events and memory.swap.max,
host pressure and public login latency before retrying a stalled build.
Prefer moving compilation to an isolated builder as demand grows.

First provision the encrypted host, TLS, database, object storage and job
fixtures separately. Keep secrets outside the checkout in ~/eu-direct/state.
Test the candidate with the following commands as deploy.

```sh
/usr/local/libexec/eu-direct-release plan
/usr/local/libexec/eu-direct-release apply
```

Enable eu-direct-release.timer after the first successful release. The
operator-installed script pins the server identity, checks the active branch
and exact CI commit, and refuses database or infrastructure drift. A clean
release uses the same web, client and worker builds as a manual deployment.
No SQL migrations run automatically. The gateway, attachment cleanup and
synthetic job worker are updated while the database stays in place.
The previous tags and source remain available for failed health checks.
Web releases use a ready second instance and graceful TLS reload. See the [front end guide](../front) for migration and API restart limits.

Inspect state/live-revision, state/rejected and state/release.log privately.
Create state/pause-deploy to pause new runs. A rejected revision requires
inspection of the service status and health probes before retrying. Fix the
cause and push a new commit or clear the rejected marker after verification.
A waiting CI result causes no change. For an approved schema change, pause
the timer, back up and rehearse the migration separately, then verify the new
schema and installed scripts before updating the baseline. Monitor disk use
and remove unused older releases only after checking all mounted paths.

Production needs a separate host identity, approved release source, independent
secrets, migrations, provider policies, billing configuration and real job
routing. Never copy this test database or the synthetic scheduler to production.
