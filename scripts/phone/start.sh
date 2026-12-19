#!/bin/sh
# Starts BSChat on the phone, on the USB network address (172.16.42.1), so a
# computer on the cable can open http://172.16.42.1:8787. Because that is not
# localhost, an API key is required; it is created once in $BSCHAT_HOME/api-key
# and never printed.
#
# Layout expected under BSCHAT_HOME (default /data/bschat):
#   node/         official Node.js 24 linux-arm64, unpacked
#   llama-server  from the H3 Linux inference package
#   llama-guarded this folder's wrapper
#   app/          this repository (apps/server, apps/web/out, models/registry.json)
#   data/models/  model files named as in the registry
set -eu
HOME_DIR="${BSCHAT_HOME:-/data/bschat}"
[ -s "$HOME_DIR/api-key" ] || (umask 077; head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$HOME_DIR/api-key")
cd "$HOME_DIR/app/apps/server"
BSCHAT_HOST="${BSCHAT_HOST:-172.16.42.1}" \
BSCHAT_API_KEY="$(cat "$HOME_DIR/api-key")" \
BSCHAT_DATA_DIR="$HOME_DIR/data" \
BSCHAT_LLAMA_SERVER="$HOME_DIR/llama-guarded" \
BSCHAT_GUARD_STATUS="$HOME_DIR/guard-status.json" \
BSCHAT_WEB_DIR="$HOME_DIR/app/apps/web/out" \
exec "$HOME_DIR/node/bin/node" src/main.ts
