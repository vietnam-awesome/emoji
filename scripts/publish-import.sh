#!/usr/bin/env bash
# Run in the verified data checkout. Keep the checkpoint for recovery on failure.
set -euo pipefail
branch=${1:?expected import branch}
source_name=${2:?expected source}
[[ "$branch" == "import/$source_name-"* && $(git branch --show-current) == "$branch" ]] ||
  { echo 'Unexpected import branch' >&2; exit 1; }
head=$(git rev-parse HEAD)
remote=$(git ls-remote --exit-code origin "refs/heads/$branch" | cut -f1)
[[ "$remote" == "$head" ]] || { echo 'Checkpoint moved or was not pushed' >&2; exit 1; }
git fetch origin refs/heads/data
base=$(git rev-parse FETCH_HEAD)
git merge-base --is-ancestor "$base" "$head" ||
  { echo 'data changed. Reconcile and verify again before publishing.' >&2; exit 1; }

case "$source_name" in
  licensed) paths=(public/emojis/{twemoji,openmoji,noto}) ;;
  eplus) paths=(public/emojis/eplus) ;;
  slackmojis|emojigg|discadia|discords) paths=("public/emojis/community/$source_name") ;;
  *) exit 1 ;;
esac
exclude=(':(exclude)src/data/')
for path in "${paths[@]}"; do exclude+=(":(exclude)$path/"); done
git diff --quiet "$base" "$head" -- . "${exclude[@]}" ||
  { echo 'Refusing changes outside catalog and source assets' >&2; exit 1; }
# A normal push rejects concurrent, divergent writes. Never force-update data.
git push origin "$head:refs/heads/data"
echo "Published $head from $branch to data" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
