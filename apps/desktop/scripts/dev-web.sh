#!/bin/sh
# Starts the web app for the desktop window, and keeps its files in the app data folder.
set -eu
dir=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
while [ "$dir" != "/" ] && [ ! -f "$dir/pnpm-workspace.yaml" ]; do
  dir=$(dirname "$dir")
done
cd "$dir"

case "$(uname -s)" in
  Darwin)
    export HERMIONE_HOME="$HOME/Library/Application Support/com.ansarbuilds.hermione"
    ;;
  MINGW* | MSYS* | CYGWIN*)
    export HERMIONE_HOME="${APPDATA}/com.ansarbuilds.hermione"
    ;;
  *)
    export HERMIONE_HOME="${XDG_DATA_HOME:-$HOME/.local/share}/com.ansarbuilds.hermione"
    ;;
esac
mkdir -p "$HERMIONE_HOME"
exec pnpm dev
