#!/bin/sh
# Puts files on a throw-away branch (first argument) so a build can be inspected
# without opening the Actions page. The branch holds only the latest run.
BRANCH="$1"
shift
WORK=$(mktemp -d)
for f in "$@"; do
  [ -e "$f" ] && cp -r "$f" "$WORK/"
done
echo "run ${GITHUB_RUN_NUMBER} (${GITHUB_SHA}) $(date -u +%FT%TZ)" > "$WORK/RUN.txt"
cd "$WORK" || exit 0
git init -q -b "$BRANCH"
git add -A
git -c user.name="chorday build" -c user.email="actions@users.noreply.github.com" commit -qm "run ${GITHUB_RUN_NUMBER}"
git push -qf "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "$BRANCH" || echo "could not publish $BRANCH"
