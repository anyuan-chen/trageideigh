#!/usr/bin/env bash
# Reset the app on a subreddit (uninstall + reinstall)
# Usage: ./tools/reset.sh <subreddit>
# Example: ./tools/reset.sh nba_tdh

set -e

SUB="${1:?Usage: ./tools/reset.sh <subreddit>}"

echo "Uninstalling from r/$SUB..."
npx devvit uninstall "$SUB"

echo "Installing on r/$SUB..."
npx devvit install "$SUB"

echo "Done! r/$SUB has been reset."
