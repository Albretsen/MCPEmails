# Milestone 4 · German staging readiness

The rehearsal on 16 December 2026 used the German public staging release
`625444522`, two disposable migration clusters and a separate private
German monitoring host. No production records, credentials or traffic
were used. This is a staging acceptance record. Production remains on hold.

| Area | Evidence | Repeat |
| --- | --- | --- |
| Offsite backups | A signed, age-encrypted snapshot was uploaded to the Helsinki subaccount, downloaded and compared. Hourly pruning removed synthetic expired complete and interrupted directories and left both current copies intact. The daily backup service ran successfully. | [Offsite operations](offsite) |
| Restore | Wrong keys and altered manifests were rejected. From Helsinki readback, PostgreSQL recovered with WAL, local Auth accepted the fixture, REST returned only its workspace, the web app redirected anonymous requests, accepted the authenticated session and logged out. The five-service isolated run took 11.2 seconds after download. | [Recovery](recovery) |
| Data migration | Two new clusters, 321 migrations each. Six table fingerprints matched. Seven synthetic credentials were re-encrypted and verified in both directions using application code. | [Migration](migration) |
| Monitoring | Minute checks on two servers. A failed probe, missing backup timer, recovery transition and automatic restart of a disconnected failed container were observed. Host journals and encrypted status files receive alerts. | [Monitoring](monitor) |
| Processing locations | The live check verified the German endpoints, encrypted mounts, network boundaries, disabled DB cron and private buckets. The review records outside processors, operator access, telemetry and retention gaps. | [Processing inventory](audit) |
| Switch and rollback | The private proxy fenced traffic for 6.8 seconds forward and 5.0 seconds back. A post-switch workspace edit and a rotated token survived rollback. Wrong-cluster sessions were rejected. | [Cutover gates](migration) |

## Release decision

The next action is a production-specific readiness review. The synthetic
timings exclude host replacement, decryption key retrieval, offsite download,
production-scale data and DNS propagation. A daily backup can miss changes
since the latest successful capture. The monitor flags archives older than
27 hours. Operators still unlock the encrypted host manually after reboot.

Before routing any customers, agree acceptable outage and data loss, protect
keys separately, arrange independent paging, reconcile all production tables,
files and external side effects, and get the processor and retention review
signed off. Live Fastmail is still unverified. The disposable drill excludes
real provider delivery, ephemeral files and third-party recovery. Never
enable two schedulers or two refreshers on the same mailbox grants.
