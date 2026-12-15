#!/usr/bin/env bash
# Offline Linux integration of the installer and checks. No Docker socket,
# operator credentials, network or real systemd. Use a local mail image ID.
set -euo pipefail
cd "$(dirname "$0")/../../.."
[[ ${1:-} =~ ^sha256:[a-f0-9]{64}$ ]]
docker run --rm -i --pull never --entrypoint /bin/bash --network none --hostname eu-core-staging --user root \
 -v "$PWD/self-host/eu-stack/health:/sample/self-host/eu-stack/health:ro" \
 -v "$PWD/self-host/eu-stack/proofs/smtp.ts:/sample/self-host/eu-stack/proofs/smtp.ts:ro" \
 -v "$PWD/self-host/eu-stack/provider/read.ts:/sample/self-host/eu-stack/provider/read.ts:ro" \
 -v "$PWD/supabase/functions:/sample/supabase/functions:ro" "$1" -se <<'MOCK'
groupadd -g 2101 deploy; useradd -u 2101 -g deploy deploy
mkdir -p /etc/systemd/system /srv/eu
echo -e '#!/bin/bash\necho /dev/mapper/eu_stage' >/usr/bin/findmnt
echo -e '#!/bin/bash\nexit 0' >/usr/bin/systemctl
cp /usr/bin/systemctl /usr/bin/systemd-analyze
cat >/usr/bin/docker <<'EOF'
#!/bin/bash
set -eu
if [[ "$*" == *"image inspect"* ]];then echo "${!#}"; exit;fi
[[ $(cat) = fake ]]
echo "PRIVATE MARKER"
case "${!#}" in
 */read.ts) echo 'PASS Migadu application search, read and attachment digest';;
 */smtp.ts) echo 'PASS Migadu SMTP TLS, authentication and quit without delivery';;
 *) exit 1;;
esac
EOF
cat >/usr/bin/getent <<'EOF'
#!/bin/bash
case "$2" in
 imap.migadu.com) echo 51.210.3.20;;
 smtp.migadu.com) echo 141.94.97.118;;
esac
EOF
chmod +x /usr/bin/{systemd-analyze,systemctl,findmnt,docker,getent}
sha=$(printf %040d 1); image=sha256:$(printf %064d 2)
tar -C /sample -cf /tmp/src.tar .
digest=$(sha256sum /tmp/src.tar | cut -d' ' -f1)
bash /sample/self-host/eu-stack/health/install.sh "$sha" "$image" "$digest" </tmp/src.tar
cd /srv/eu/mail-health/$sha
mkdir /tmp/credits;printf fake >/tmp/credits/staging-b
check() { runuser -u deploy -- env CREDENTIALS_DIRECTORY=/tmp/credits bash self-host/eu-stack/health/run.sh "$sha"; }
result=$(check)
[[ $result == $'PASS EU staging IMAP read and attachment digest\nPASS EU staging SMTP authentication and QUIT' ]]
echo "$result"
sed -i s/141.94.97.118/8.8.8.8/ /usr/bin/getent
if check; then exit 1; fi
echo 'changed' >> self-host/eu-stack/provider/read.ts
if check; then exit 1; fi
MOCK
