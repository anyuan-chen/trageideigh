#!/usr/bin/env bash
# Deploy to all test subreddits.
# Usage: ./scripts/deploy.sh [--reinstall]
#   Uploads a new version, then playtests on all subreddits in parallel.
#   With --reinstall: uninstalls and reinstalls to trigger on-app-install (creates new posts).

set -euo pipefail

SUBREDDITS=("nba_tdh" "leagueoflegends_tdh" "lanadelrey_tdh" "formula1_tdh")
PLAYTEST_SECONDS=60
REINSTALL=false

for arg in "$@"; do
  [[ "$arg" == "--reinstall" ]] && REINSTALL=true
done

echo "==> Uploading new version..."
npx devvit upload

if $REINSTALL; then
  echo ""
  echo "==> Reinstalling on ${#SUBREDDITS[@]} subreddits (triggers new posts)..."
  for sub in "${SUBREDDITS[@]}"; do
    echo "  Uninstalling r/${sub}..."
    npx devvit uninstall "$sub" 2>&1 | tail -1
    echo "  Installing r/${sub}..."
    npx devvit install "$sub" 2>&1 | tail -1
    echo "  ✓ r/${sub} reinstalled"
  done
fi

echo ""
echo "==> Playtesting on ${#SUBREDDITS[@]} subreddits concurrently (${PLAYTEST_SECONDS}s)..."

PIDS=()
for sub in "${SUBREDDITS[@]}"; do
  npx devvit playtest "$sub" &> /tmp/playtest_${sub}.log &
  PIDS+=($!)
  echo "  Started r/${sub} (pid $!)"
done

sleep "$PLAYTEST_SECONDS"

echo ""
for i in "${!SUBREDDITS[@]}"; do
  kill "${PIDS[$i]}" 2>/dev/null || true
done

for i in "${!SUBREDDITS[@]}"; do
  wait "${PIDS[$i]}" 2>/dev/null || true
  sub="${SUBREDDITS[$i]}"
  url=$(grep -o 'https://www.reddit.com/r/[^ ]*' /tmp/playtest_${sub}.log 2>/dev/null | head -1 || echo "")
  if [[ -n "$url" ]]; then
    echo "  ✓ r/${sub} → ${url}"
  else
    echo "  ✓ r/${sub} done"
  fi
done

echo ""
echo "All subreddits deployed!"
