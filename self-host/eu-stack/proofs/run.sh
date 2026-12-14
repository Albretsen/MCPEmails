#!/usr/bin/env bash
# One-shot probes on the dedicated German host only. Do not attach to Compose.
set -euo pipefail
umask 077
[[ $(hostname) == eu-core-staging && $(id -un) == deploy && $HOME == /srv/eu/deploy ]]
[[ -z ${DOCKER_HOST:-} && $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix:* ]]
here=$(cd "$(dirname "$0")" && pwd)
src=$HOME/eu-release/supabase/functions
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
  migadu|smtp)
    # Refuse unreviewed DNS changes. Only reviewed provider IPs and DNS are
    # allowed by Deno. The shared host guard pins one IP and validates its peer.
    server=imap.migadu.com
    if [[ $1 == smtp ]]; then server=smtp.migadu.com; fi
    targets=""
    for addr in $(getent ahostsv4 "$server" | awk '{print $1}' | sort -u); do
      case "$1:$addr" in
        smtp:141.94.97.118|smtp:51.210.223.36|smtp:57.128.22.240) targets="${targets:+$targets,}$addr:465" ;;
        migadu:51.210.3.20|migadu:51.210.3.23|migadu:54.38.178.38) targets="${targets:+$targets,}$addr:993" ;;
        *) echo "Recheck provider IPs before running" >&2; exit 1 ;;
      esac
    done
    [[ -n $targets ]]
    run bridge "$targets,185.12.64.1:53,185.12.64.2:53" "$@"
    ;;
  *) echo "Expected prepare, inference, invoice, smtp or migadu" >&2; exit 2 ;;
esac
