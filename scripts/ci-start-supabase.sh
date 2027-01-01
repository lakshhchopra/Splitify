#!/usr/bin/env bash
# Starts Supabase on this machine with the real migrations, and saves its addresses and keys in
# supabase.env. The keys are the same on every machine and protect nothing.
set -euo pipefail

# Tests cannot use a Google account, so this copy of the settings allows passwords instead.
sed -i -e 's/"email": { "enabled": false }/"email": { "enabled": true }/' \
  -e '/"google": {/,/"enabled"/s/"enabled": true/"enabled": false/' supabase/config.jsonc

if ! npx --yes supabase@3.8.0 start -x studio,imgproxy,edge-runtime,logflare,vector,postgres-meta,mailpit > start.log 2>&1; then
  echo "::error title=Supabase did not start::$(tail -c 3000 start.log | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
  exit 1
fi
npx --yes supabase@3.8.0 status -o env 2> /dev/null | grep -E '^[A-Z_]+=' | tr -d '"' > supabase.env
