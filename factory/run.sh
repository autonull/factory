#!/usr/bin/env bash
# Pilot launcher (TODO.factory.5 B3+B7; decision R4: terminal script only,
# no systemd/pm2). Builds the dashboard only when it is missing or stale,
# then runs the server in THIS terminal. Ctrl-C once = clean stop (README
# "Stopping and restarting"); restart = run ./run.sh again.
set -euo pipefail
cd "$(dirname "$0")"

check_only=0
for arg in "$@"; do
  case "$arg" in
    --check) check_only=1 ;;
    *) echo "run.sh: unknown argument: $arg (usage: ./run.sh [--check])" >&2; exit 2 ;;
  esac
done

fail() { echo "run.sh: $*" >&2; exit 1; }
command -v node >/dev/null 2>&1 || fail "node not found (Node 22+ required, tested on 26)"
command -v pnpm >/dev/null 2>&1 || fail "pnpm not found (pnpm 10.33 required: corepack enable)"
command -v git >/dev/null 2>&1 || fail "git not found"
[ -f .env ] || fail "no .env found - pilot: cp .env.pilot.example .env (then edit it)"

port=$(grep -E '^PORT=' .env | tail -n 1 | cut -d= -f2- || true)
[ -n "$port" ] || port=8091
if ! grep -qE '^DISABLE_PORTFOLIO_SYNC=true' .env; then
  echo "run.sh: warning: DISABLE_PORTFOLIO_SYNC is not true in .env -" >&2
  echo "run.sh: portfolio projects in ../projects/ will auto-register at boot." >&2
fi

needs_install=0
[ -d node_modules ] || needs_install=1
dist=apps/dashboard/dist/index.html
needs_build=0
if [ ! -f "$dist" ]; then
  needs_build=1
elif [ -n "$(find apps/dashboard/src packages/shared/src apps/dashboard/index.html apps/dashboard/vite.config.ts apps/dashboard/package.json apps/dashboard/tsconfig.json -newer "$dist" -print 2>/dev/null | head -n 1)" ]; then
  needs_build=1
fi

if [ "$check_only" = 1 ]; then
  echo "run.sh --check: node $(node --version), pnpm $(pnpm --version)"
  echo "run.sh --check: .env present (port $port)"
  echo "run.sh --check: node_modules $([ "$needs_install" = 1 ] && echo MISSING || echo present)"
  echo "run.sh --check: dashboard $([ "$needs_build" = 1 ] && echo 'stale/missing - will build' || echo fresh)"
  echo "run.sh --check: would run: $([ "$needs_build" = 1 ] && echo 'pnpm factory' || echo 'pnpm factory:server')"
  exit 0
fi

if [ "$needs_install" = 1 ]; then
  echo "run.sh: installing dependencies (pnpm install)..."
  pnpm install
fi
lan_ip=$(hostname -I 2>/dev/null | awk '{print $1}')
url="http://${lan_ip:-localhost}:$port/"
if grep -qE '^FACTORY_TOKEN=.+' .env; then url="$url?token=<token from .env>"; fi
echo "run.sh: starting factory at $url - Ctrl-C once to stop cleanly."
if [ "$needs_build" = 1 ]; then
  exec pnpm factory
else
  exec pnpm factory:server
fi
