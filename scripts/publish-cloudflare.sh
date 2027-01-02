#!/usr/bin/env bash
# Publishes the password protected report to Cloudflare Pages. Run by the refresh workflow.
# Usage: scripts/publish-cloudflare.sh <pages-project-name>
# Needs four repo secrets: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, REPORT_USER, REPORT_PASSWORD.
set -euo pipefail
PROJECT="$1"
WRANGLER="npx --yes wrangler@4.177.0"
trim() { printf '%s' "$1" | tr -d '\r\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'; }

set_count=0
for v in CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN REPORT_USER REPORT_PASSWORD; do
  val="$(trim "${!v:-}")"; export "$v=$val"
  if [ -n "$val" ]; then set_count=$((set_count + 1)); else echo "$v is not set."; fi
done
if [ "$set_count" -eq 0 ]; then
  echo "::warning::Cloudflare login version not set up yet, skipping."
  exit 0
fi
if [ "$set_count" -lt 4 ]; then echo "::error::Some Cloudflare secrets are missing (see above)."; exit 1; fi
if [ "${#REPORT_PASSWORD}" -lt 12 ]; then echo "::error::REPORT_PASSWORD must be at least 12 characters."; exit 1; fi

API="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects"
cf() { curl -sS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" "$@"; }

# Create the project on the first run.
if [ "$(cf "$API/$PROJECT" | jq -r .success)" != "true" ]; then
  cf -X POST "$API" -d "{\"name\":\"$PROJECT\",\"production_branch\":\"main\"}" |
    jq -e .success >/dev/null || { echo "::error::Could not create the Cloudflare project. Check the account ID, and that the token has Cloudflare Pages: Edit."; exit 1; }
fi

# Fail closed: if the login code can't run (for example the free daily limit is hit), serve an
# error instead of the report.
cf -X PATCH "$API/$PROJECT" -d '{"deployment_configs":{"production":{"fail_open":false},"preview":{"fail_open":false}}}' |
  jq -e '.success and .result.deployment_configs.production.fail_open == false' >/dev/null ||
  { echo "::error::Could not confirm the login fails closed, so nothing was published."; exit 1; }

printf '%s' "$REPORT_USER" | $WRANGLER pages secret put REPORT_USER --project-name "$PROJECT"
printf '%s' "$REPORT_PASSWORD" | $WRANGLER pages secret put REPORT_PASSWORD --project-name "$PROJECT"

# Publish only what the page needs. functions/ is picked up from the repo root.
rm -rf .site && mkdir .site
cp -r index.html app.js styles.css assets data .site/
$WRANGLER pages deploy .site --project-name "$PROJECT" --branch main --commit-dirty=true

# Check the live site really does ask for a login before calling this a success.
HOST="$(cf "$API/$PROJECT" | jq -r .result.subdomain)"
for path in / /data/$(ls data | head -1); do
  code=000
  for _ in $(seq 1 12); do
    code="$(curl -s -o /dev/null -w '%{http_code}' "https://$HOST$path" || true)"
    [ "$code" = 401 ] && break
    sleep 10
  done
  if [ "$code" != 401 ]; then echo "::error::https://$HOST$path returned $code, expected the login page (401)."; exit 1; fi
done
echo "Live with login: https://$HOST"
echo "Live with login: https://$HOST" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
