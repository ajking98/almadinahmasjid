# Website manager: one-time setup

Admins use **https://almadinahmasjid.org/admin/**. They enter one shared access code, update the forms, preview, and publish. They do not need GitHub accounts or email accounts.

The editor is implemented, but **publishing is disabled until the service below is deployed and `admin/config.json` is configured**. No live site or account has been changed by adding these files. The public website remains a static GitHub Pages site. A small Cloudflare Worker verifies the code and writes only `data/site.json` to the repository.

## For the person setting up the website

You need permission to deploy the website repository, a Cloudflare account with Workers access, and Node.js 20+ with npm on your computer. This does not require moving the domain or changing DNS. Review the provider’s current Workers pricing and limits before deploying.

1. In GitHub, create a **fine-grained personal access token**. Select only `ajking98/almadinahmasjid`, with **Contents: Read and write** and the automatic Metadata permission. Organization approval may be required. Give it an expiry date and arrange to renew it. Do not put this token in a website file, Git commit, screenshot, or chat. The token owner must be allowed to write to `master`; branch protection can block direct updates.
2. In `auth/wrangler.jsonc`, check the repository and publishing branch. `ALLOWED_ORIGIN` must exactly match the website’s canonical origin, including `https://`, with no trailing slash or path. It is currently `https://almadinahmasjid.org`.
3. In a terminal, run:

   ```sh
   cd auth
   npm ci
   npx wrangler login
   npm run check
   npm run deploy
   npx wrangler secret put GITHUB_TOKEN
   ```

   Paste the GitHub token into the last command’s secret prompt. Wrangler displays the Worker’s HTTPS address after deployment. Keep the configured per-IP and overall rate-limit bindings in place; the service refuses login if they are missing. Cloudflare’s rate-limit counters operate per Cloudflare location, rather than as a single global counter.

4. Generate the access code and install its secrets:

   ```sh
   npm run set-code
   ```

   This prints a new random access code **once** in your terminal, and uploads only its SHA-256 hash and a separate random session-signing secret to Cloudflare. Save the code in a password manager and share it privately with trusted admins. Anyone who sees the terminal output can use the code. Do not run this in shared CI logs. The code is intentionally long; admins can paste it or use a password manager.
5. Change `admin/config.json` to the actual HTTPS Worker URL (without a trailing slash):

   ```json
   { "apiUrl": "https://almadinah-admin.YOUR-SUBDOMAIN.workers.dev" }
   ```

6. Deploy these project changes through the existing GitHub Pages workflow. Confirm the Pages publishing source includes the root directory and `data/site.json`. Do not copy `node_modules`, `.dev.vars`, or local build output into the website. GitHub Pages can serve the Worker source publicly; it contains no credentials. All credentials belong exclusively in Cloudflare secrets.
7. Visit `/admin/` on the real site. Sign in, preview a small change, publish it, and check GitHub Pages finishes deploying. Confirm the public site shows it, including on a second device. Refresh open pages after a deployment. Offline visitors continue seeing their last cached copy until they reconnect.

## For admins

1. Open the website and choose **Admin** in the footer.
2. Enter the shared access code. **Show code** makes pasted codes easier to check.
3. **Prayer times:** choose a date in Current schedule, select Edit times for this date, and adjust the prefilled Adhan/Iqamah table. Use From and Through for a date range. Only cells you edit are saved; untouched cells continue following the timetable. Changed cells have an Undo action. Use the same date for a single day. Blank fields keep the original timetable or an earlier matching change. The last matching change wins for each filled-in time. All entered times are Norcross local time. Date ranges are specific to the year and expire automatically; they do not repeat next year.
4. **Friday prayers:** set the khutbah, announcements, and iqamah times. These apply every Friday and take priority over Dhuhr changes in the daily timetable.
5. **Page content:** use Website title & welcome for the heading and footer. Each section has a short preview, a visibility switch, and an Edit button. Edit one section at a time; optional image, button, details, and menu settings expand below the text. Menu & section options includes moving and removing sections. A section can have paragraphs, detail rows, buttons, and an image address. Text is plain text for safety. Use an existing image filename or an HTTPS image address; uploading image files is not included.
6. Choose **Preview website**. The preview shows unpublished content and current-day prayer times. Future changes become visible on their scheduled date; the Current schedule table includes saved and unpublished changes, Friday prayers, and daylight-saving corrections.
7. Choose **Publish changes**, review the summary, then **Yes, publish changes**. Wait for the confirmation. The save creates a Git commit; the public site updates after Pages deploys, usually in a few minutes.
8. Choose **Lock editor** when finished. Sessions expire after 30 minutes. Reloading/closing the tab clears the login. Unpublished changes remain only in that tab; download a backup before leaving if needed. A backup is a JSON file a maintainer can restore to `data/site.json`; there is no automatic backup import button.

## Access, recovery, and maintenance

- **Change or revoke the code:** run `npm run set-code` inside `auth/` again. It generates a new random code and rotates both secrets. Existing sessions stop working. Share the new code privately.
- **Recover a mistaken publication:** use GitHub’s file history to restore an earlier `data/site.json`, then let Pages redeploy. Backups can also be restored to that file by a maintainer. No changes are made to `times.csv` by the editor.
- **Another admin published first:** publishing stops with a conflict message rather than overwriting their update. Download a backup, reload, and apply your edits to the latest version.
- **All admins share access:** a shared code cannot identify who made each change. GitHub records the service token’s account as the publisher. For individual accountability or access revocation, use individual accounts in a future version.
- **Protect the code:** this is a password, not a short numeric PIN. Login attempts are rate-limited (5 per IP per minute and 30 per Cloudflare location per minute). Sessions are signed, expire after 30 minutes, and live only in browser memory. The GitHub token never goes to a browser. Requests only affect the fixed content file, repository and branch configured in the Worker.
- **Renew the GitHub token:** use `npx wrangler secret put GITHUB_TOKEN` when its expiry approaches or repository permissions change. If the token is compromised, revoke it in GitHub and replace the Worker secret.
- **No secret backups in Git:** keep `.dev.vars`, `.env`, access codes and API tokens out of the repository. Do not add them to `admin/config.json`; that file is public.

## Local verification

From the repository root:

```sh
node --test tests/model.test.cjs tests/worker.test.mjs
python3 -m http.server 3000 --bind 0.0.0.0
```

Open `http://localhost:3000/admin/` to explore the editor with publishing disabled. The browser checks can be run with `node tests/browser.cjs` when Playwright and its Chromium browser are installed. They use a local API mock and do not write to GitHub. Run `npm run check` in `auth/` to validate the real Worker bundle and configuration.
