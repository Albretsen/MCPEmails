#!/usr/bin/env bash
# One-shot probes on the dedicated German host only. Do not attach to Compose.
set -euo pipefail
umask 077
[[ $(hostname) == eu-core-staging && $(id -un) == deploy && $HOME == /srv/eu/deploy ]]
[[ -z ${DOCKER_HOST:-} && $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix:* ]]
here=$(cd "$(dirname "$0")" && pwd)
src=$(cd "$here/../../.." && pwd)/supabase/functions
cache=$HOME/eu-proof-cache
model=ghcr.io/ggml-org/llama.cpp@sha256:7b242620b123cbc1e23550cef5479533e33e11b23dd48eeda4c2af892f1f6ddc
digest=74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db
limits=(--rm --log-driver=none --read-only --cap-drop ALL --security-opt no-new-privileges:true --user "$(id -u):$(id -g)" --pids-limit 128 --cpus=2)
run() {
  local network=$1 targets=$2 probe=$3
  shift 3
  timeout 180 docker run "${limits[@]}" -i --memory=512m --network "$network" \
    -v "$src:/code/supabase/functions:ro" -v "$here/$probe.ts:/code/self-host/eu-stack/proofs/$probe.ts:ro" \
    --pull never -e DENO_NO_UPDATE_CHECK=1 --entrypoint deno denoland/deno:2.6.10 run --cached-only --no-config --allow-env \
    --allow-net="$targets" "/code/self-host/eu-stack/proofs/$probe.ts" "$@"
}
case "${1:-}" in
  prepare)
    mkdir -p "$cache"
    file=$(mktemp "$cache/.download.XXXXXXXX")
    trap 'rm -f "$file"' EXIT
    curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-redirs 3 \
      --max-time 180 --max-filesize 491400032 \
      https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf -o "$file"
    echo "$digest  $file" | sha256sum -c --status
    mv "$file" "$cache/model.gguf"
    docker pull "$model"
    ;;
  inference|invoice)
    ref=""
    if [[ $1 == invoice ]]; then
      ref=$(bash "$here/run.sh" migadu invoice)
      [[ $ref == 2026-0841 ]] || exit 1
    fi
    echo "$digest  $cache/model.gguf" | sha256sum -c --status
    id=$(docker run "${limits[@]}" -d --pull never --network none --memory=2g --tmpfs /tmp:size=64m,noexec,nosuid \
      -v "$cache/model.gguf:/model.gguf:ro" "$model" --host 127.0.0.1 --port 8080 --alias fixture \
      --model /model.gguf --threads 2 --ctx-size 1024 --parallel 1)
    trap 'docker rm -f "$id" >/dev/null 2>&1 || true' EXIT
    [[ $(docker inspect -f '{{.HostConfig.NetworkMode}}' "$id") == none ]]
    printf %s "$ref" | run "container:$id" 127.0.0.1:8080 inference
    ;;
  migadu|smtp|provider|deliver|schedule|durable)
    # Refuse unreviewed DNS changes. Only reviewed provider IPs and DNS are
    # allowed by Deno. The shared host guard pins one IP and validates its peer.
    servers=(imap.migadu.com)
    if [[ $1 == smtp ]]; then servers=(smtp.migadu.com); fi
    if [[ $1 == deliver || $1 == schedule || $1 == durable ]]; then servers+=(smtp.migadu.com); fi
    targets=""
    for server in "${servers[@]}"; do
      before=$targets
      for addr in $(getent ahostsv4 "$server" | awk '{print $1}' | sort -u); do
        case "$server:$addr" in
          smtp.migadu.com:141.94.97.118|smtp.migadu.com:51.210.223.36|smtp.migadu.com:57.128.22.240) targets="${targets:+$targets,}$addr:465" ;;
          imap.migadu.com:51.210.3.20|imap.migadu.com:51.210.3.23|imap.migadu.com:54.38.178.38) targets="${targets:+$targets,}$addr:993" ;;
          *) echo "Recheck provider IPs before running" >&2; exit 1 ;;
        esac
      done
      [[ $targets != "$before" ]]
    done
    targets="$targets,185.12.64.1:53,185.12.64.2:53"
    if [[ $1 =~ ^(provider|deliver|schedule|durable)$ ]]; then
      script=read
      opts=()
      if [[ $1 != provider ]]; then
        script=$1
        opts=(-e STAGING_DELIVERY=staging-b-self -e OUTBOUND_RECIPIENT_ALLOWLIST=staging-b@mcpemails.com)
      fi
      # Reuse only the pinned container image's cached dependencies. Neither
      # its fixture-only import map nor the running app's state is mounted.
      project=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$HOME/eu-state/compose.env")
      [[ $project =~ ^eustack[0-9a-f]{12}$ ]]
      mail=$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=mail)
      [[ $mail =~ ^[a-f0-9]{12}$ ]]
      image=$(docker inspect -f '{{.Image}}' "$mail")
      [[ $image =~ ^sha256:[0-9a-f]{64}$ ]]
      if [[ $1 == durable ]]; then
        export PATH="$HOME/bin:$PATH"
        exec timeout 600 bash "$here/../provider/durable.sh" "$image" "$targets"
      fi
      timeout 180 docker run "${limits[@]}" -i --memory=768m --network bridge \
        -v "$src:/code/supabase/functions:ro" -v "$here/../provider:/code/self-host/eu-stack/provider:ro" "${opts[@]}" \
        --pull never -e DENO_NO_UPDATE_CHECK=1 --entrypoint deno "$image" run --cached-only --no-config --allow-env \
        --allow-net="$targets" "/code/self-host/eu-stack/provider/$script.ts"
    else
      run bridge "$targets" "$@"
    fi
    ;;
  *) echo "Expected prepare, inference, invoice, smtp, provider or migadu" >&2; exit 2 ;;
esac
