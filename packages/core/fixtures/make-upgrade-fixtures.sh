#!/bin/sh
# Rebuilds fixtures/upgrade/ by running each old version's own store code.
# Needs only this repo's git history and its installed tsx: nothing is downloaded.
# Usage: sh packages/core/fixtures/make-upgrade-fixtures.sh   (from the repo root)
set -eu
repo=$(pwd)
here="$repo/packages/core/fixtures"
out="$here/upgrade"
work=$(mktemp -d)
tsx() { node --conditions=react-server --import "$repo/node_modules/.pnpm/node_modules/tsx/dist/esm/index.mjs" "$@"; }

# An old version's domain package and store code, with stand-ins for its two imports.
checkout() {
  dir="$work/$1"
  mkdir -p "$dir/node_modules/@hermione" "$dir/node_modules/server-only"
  git -C "$repo" archive "$1" packages/domain apps/web/lib | tar -x -C "$dir"
  ln -s "$dir/packages/domain" "$dir/node_modules/@hermione/domain"
  echo '{"name":"server-only","main":"index.js"}' > "$dir/node_modules/server-only/package.json"
  : > "$dir/node_modules/server-only/index.js"
  echo '{"type":"module"}' > "$dir/package.json"
  echo "$dir"
}

rm -rf "$out"; mkdir -p "$out"
# The first saved data: board moves only, in the folder the app ran from.
mkdir -p "$work/run/a" "$work/run/b"
(cd "$work/run/a" && tsx "$here/old-version.mts" "$(checkout 6cd84d3)" moves)
cp -R "$work/run/a/.hermione" "$out/v0-board-moves"
# Version 1: changes on top of the sample, written over those board moves.
(cd "$work/run/b" && tsx "$here/old-version.mts" "$work/6cd84d3" moves \
  && HERMIONE_HOME="$work/run/b/.hermione" tsx "$here/old-version.mts" "$(checkout dd4539d)" v1)
cp -R "$work/run/b/.hermione" "$out/v1"
# Version 2 as first shipped, with undo, at the v0.2.0 tag, and its last form.
for pair in v2-first:9785def v2-undo:4b738a1 v2-0.2.0:094eb00 v2-last:d9280e8; do
  name=${pair%%:*}; commit=${pair##*:}; step=$name
  [ "$name" = v2-0.2.0 ] && step=v0.2.0
  HERMIONE_HOME="$out/$name" tsx "$here/old-version.mts" "$(checkout "$commit")" "$step"
done
# Version 3: v2-last after one save by the current code.
(cd "$repo/apps/web" && tsx "$here/current-version.mts")
rm -rf "$work"
