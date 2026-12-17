#!/usr/bin/env bash
# Local schema-only simulation. No deployment, remote DB or real mail.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base=$(git rev-parse --verify "${1:-origin/main}^{commit}")
rc=$(git rev-parse --verify "${2:-HEAD}^{commit}")
git merge-base --is-ancestor "$base" "$rc" || { echo "Reconcile main first" >&2; exit 1; }
git diff --no-renames --exit-code --diff-filter=DM "$base" "$rc" -- supabase/migrations
printf 'Upgrade %s -> %s\n' "$base" "$rc"
git diff --name-only --diff-filter=A "$base" "$rc" -- supabase/migrations
# The random directory name is also the isolated local Supabase project id.
work=$(mktemp -d "${TMPDIR:-/tmp}/mcpeeuXXXXXXXX")
cleanup() {
  supabase stop --no-backup --workdir "$work" || { echo "Inspect local project $work" >&2; return 1; }
  rm -r -- "$work"
}
git archive "$base" supabase/config.toml supabase/.temp/postgres-version supabase/migrations supabase/templates | tar -xf - -C "$work"
if grep -q '^project_id' "$work/supabase/config.toml"; then
  echo "Review explicit project_id before running an isolated rehearsal" >&2
  exit 1
fi
sed 's/5432\([0-9]\)/5822\1/g' "$work/supabase/config.toml" > "$work/config"
mv "$work/config" "$work/supabase/config.toml"
trap cleanup EXIT
supabase db start --workdir "$work"
git archive "$rc" supabase/migrations supabase/tests | tar -xf - -C "$work"
supabase migration up --local --include-all --workdir "$work"
supabase test db --workdir "$work"
