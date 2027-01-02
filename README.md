# Explore Marlborough Google Ads report

One-page Google Ads report for Explore Marlborough Tours (153-623-0820), published with GitHub Pages.

- `index.html`, `styles.css`, `app.js`: the page. No build step.
- `data/google-daily.json`: one row per ad group per day since launch (15 Oct 2026). Bookings are the GA4 `purchase` conversion only.
- `scripts/fetch_google.py`: read-only Google Ads pull. Run locally, then commit and push `data/`:

      python3 scripts/fetch_google.py

Next: FareHarbor reconciliation (match GA4 transaction IDs to FareHarbor booking numbers).

## Login version (Cloudflare Pages)

The report is published to Cloudflare Pages behind one shared username and password. `functions/_middleware.js` checks the login before any page, data or image is sent. A sign in lasts 30 days on that device.

Repo secrets (Settings, Secrets and variables, Actions):

- `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (token permission: Account, Cloudflare Pages, Edit)
- `REPORT_USER` and `REPORT_PASSWORD` (at least 12 characters, different for every client)

To change the password, update `REPORT_PASSWORD` and run the workflow. Everyone is signed out and needs the new one.
