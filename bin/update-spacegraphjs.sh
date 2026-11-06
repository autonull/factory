#!/usr/bin/env bash
# Update spacegraphjs from git and rebuild the dashboard

set -euo pipefail

WORKSPACE_ROOT="/home/claw/agent"
SPACEGRAPHJS_DIR="$WORKSPACE_ROOT/repos/spacegraphjs7"
DASHBOARD_DIR="$WORKSPACE_ROOT/dashboard"

echo "=== Updating spacegraphjs ==="
cd "$SPACEGRAPHJS_DIR"

# Stash any local changes
if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "Stashing local changes..."
    git stash push -m "Auto-stash before update $(date -Iseconds)"
fi

# Pull latest
echo "Pulling latest from origin/main..."
git pull origin main

echo "=== Rebuilding dashboard ==="
cd "$DASHBOARD_DIR"
npm run build

echo "=== Done ==="
echo "Dashboard rebuilt. Restart server with: npm start (from workspace root)"