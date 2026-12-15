#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
portfolio="$(cd "$root/.." && pwd)"
image="${FACTORY_IMAGE:-software-factory:local}"
data="${FACTORY_CONTAINER_DATA:-$root/data/container}"
engine="${FACTORY_ENGINE:-}"
policy="${FACTORY_EGRESS_POLICY:-open}"
proxy="${FACTORY_EGRESS_PROXY:-}"
allowlist="${FACTORY_EGRESS_ALLOWLIST:-}"
network="${FACTORY_EGRESS_NETWORK:-}"
port="${FACTORY_PORT:-8091}"

if [ -z "$engine" ]; then
  echo "container run is optional and disabled by default" >&2
  echo "set FACTORY_ENGINE=docker or FACTORY_ENGINE=podman to enable it" >&2
  exit 1
fi
if ! command -v "$engine" >/dev/null 2>&1; then
  echo "FACTORY_ENGINE=$engine is not installed" >&2
  exit 1
fi

case "$policy" in
  open|allowlist|deny) ;;
  *) echo "FACTORY_EGRESS_POLICY must be open, allowlist, or deny" >&2; exit 1 ;;
esac

run_flags=()
proxy_env=()

if [ "$policy" = "allowlist" ]; then
  if [ -z "$allowlist" ]; then
    echo "FACTORY_EGRESS_POLICY=allowlist requires FACTORY_EGRESS_ALLOWLIST" >&2
    exit 1
  fi
  if [ -z "$proxy" ]; then
    echo "FACTORY_EGRESS_POLICY=allowlist requires FACTORY_EGRESS_PROXY" >&2
    exit 1
  fi
  case "$proxy" in
    http://*) ;;
    *) echo "FACTORY_EGRESS_PROXY must be an http:// URL" >&2; exit 1 ;;
  esac
  run_flags+=(
    --add-host host.docker.internal:host-gateway
    --add-host host.containers.internal:host-gateway
  )
  if [ -n "$network" ]; then
    run_flags+=(--network "$network")
  else
    echo "warning: FACTORY_EGRESS_NETWORK is unset; direct egress is not blocked" >&2
  fi
  proxy_env+=(
    -e "HTTPS_PROXY=$proxy"
    -e "HTTP_PROXY=$proxy"
    -e "https_proxy=$proxy"
    -e "http_proxy=$proxy"
    -e "NO_PROXY=localhost,127.0.0.1,::1"
    -e "NODE_USE_ENV_PROXY=1"
  )
elif [ "$policy" = "deny" ]; then
  if [ -n "$network" ]; then
    echo "FACTORY_EGRESS_NETWORK conflicts with FACTORY_EGRESS_POLICY=deny" >&2
    exit 1
  fi
  run_flags+=(--network none)
elif [ -n "$network" ]; then
  run_flags+=(--network "$network")
fi

mkdir -p "$data" "$data/home"
"$engine" build -t "$image" "$root"

exec "$engine" run --rm -it \
  --name software-factory \
  --user 10001:10001 \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,size=256m \
  --pids-limit 256 \
  --memory 2g \
  --cpus 2 \
  -p "127.0.0.1:${port}:8091" \
  "${run_flags[@]}" \
  -v "$portfolio/projects:/projects:ro" \
  -v "$portfolio/repos:/repos:rw" \
  -v "$data:/app/data:rw" \
  -e HOST=0.0.0.0 \
  -e PORT=8091 \
  -e HOME=/app/data/home \
  -e START_PAUSED=true \
  -e FACTORY_CONTAINER=true \
  -e FACTORY_EGRESS_POLICY="$policy" \
  -e FACTORY_EGRESS_ALLOWLIST="$allowlist" \
  -e FACTORY_EGRESS_PROXY="$proxy" \
  "${proxy_env[@]}" \
  -e FACTORY_MODELS="${FACTORY_MODELS:-kilo/~deepseek/deepseek-v4-flash-latest}" \
  -e FACTORY_TOKEN="${FACTORY_TOKEN:-}" \
  -e OPENCODE_BIN="${OPENCODE_BIN:-opencode}" \
  "$image"
