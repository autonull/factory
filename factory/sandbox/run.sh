#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
portfolio="$(cd "$root/.." && pwd)"
image="${FACTORY_IMAGE:-software-factory:local}"
data="${FACTORY_CONTAINER_DATA:-$root/data/container}"
engine="${FACTORY_ENGINE:-}"

if [ -z "$engine" ]; then
  echo "container run is optional and disabled by default" >&2
  echo "set FACTORY_ENGINE=docker or FACTORY_ENGINE=podman to enable it" >&2
  exit 1
fi
if ! command -v "$engine" >/dev/null 2>&1; then
  echo "FACTORY_ENGINE=$engine is not installed" >&2
  exit 1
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
  -p 127.0.0.1:8091:8091 \
  -v "$portfolio/projects:/projects:ro" \
  -v "$portfolio/repos:/repos:rw" \
  -v "$data:/app/data:rw" \
  -e HOST=0.0.0.0 \
  -e PORT=8091 \
  -e HOME=/app/data/home \
  -e START_PAUSED=true \
  -e FACTORY_CONTAINER=true \
  -e FACTORY_EGRESS_POLICY="${FACTORY_EGRESS_POLICY:-open}" \
  -e FACTORY_MODELS="${FACTORY_MODELS:-kilo/~deepseek/deepseek-v4-flash-latest}" \
  -e FACTORY_TOKEN="${FACTORY_TOKEN:-}" \
  -e OPENCODE_BIN="${OPENCODE_BIN:-opencode}" \
  "$image"
