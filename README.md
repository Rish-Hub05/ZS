# Zone Scope on Vercel (private, password protected)

The server checks your password before it sends the page, so nobody without the password can open Zone Scope or call its API. The page itself sits in `app/`, not `public/`, so there is no back door to it.

## What's in this folder

| Path | Purpose |
|---|---|
| `app/index.html` | The Zone Scope page (served only after login) |
| `api/login.js` | Login page and password check (wrong attempts wait 1.5 s) |
| `api/logout.js` | Logs you out |
| `api/app.js` | Sends the page only to a logged-in browser |
| `lib/auth.js` | Signed, HttpOnly session cookie (12 hours). Reuse `requireAuth` in every future API route |
| `vercel.json` | Routes `/`, `/login`, `/logout` and security headers |
| `public/robots.txt` | Tells search engines not to index the site |

## Deploy (about 10 minutes)

1. **Create a private GitHub repo.** On github.com, click New repository, name it `zonescope`, choose **Private**, and create it.
2. **Upload this folder's contents.** In the repo, choose Add file, then Upload files, and drag in everything inside `D:\Projects\ZoneScope\web` (the `api`, `app`, `lib` and `public` folders plus `vercel.json`, `package.json`, `README.md` and `.gitignore`). Commit.
3. **Import into Vercel.** On vercel.com, choose Add New, then Project, and import `zonescope`. Framework preset: **Other**. Leave the build settings empty.
4. **Add two environment variables** (Settings, then Environment Variables, for Production and Preview):
   - `ZS_PASSWORD`: your login password. Use 12+ characters and don't reuse your Angel One or email password.
   - `ZS_SECRET`: a long random string. To make one, open PowerShell and run:
     ```powershell
     [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
     ```
     Copy the 64-character result.
5. **Deploy.** Open your `*.vercel.app` URL and you should see the login page.

## Everyday use

- **Log out:** press Log out in the header. Sessions also end after 12 hours.
- **Change the password:** edit `ZS_PASSWORD` in Vercel and redeploy.
- **Log out every device at once:** change `ZS_SECRET` and redeploy.
- **Your data:** stocks, holdings, settings and the journal are saved in each browser. Use Backup on one device and Restore on another to move them.

## Rules that keep it private

- Keep the GitHub repo **private**.
- Never put passwords or API keys in any file. They go only in Vercel's environment variables.
- Don't share the URL. Live exchange data from Angel One is for your personal use.

## Live Angel One data

Add these in Vercel (Settings, then Environment Variables), then redeploy:

| Key | Value |
|---|---|
| `ANGEL_API_KEY` | API key from your SmartAPI app |
| `ANGEL_CLIENT_ID` | Your Angel One client ID |
| `ANGEL_PIN` | Your Angel One login PIN |
| `ANGEL_TOTP_SECRET` | The text key shown under the TOTP QR code |

Check it in the site's **Setup** tab. "Angel One login: working" means you're done.

## Optional add-ons (all free)

### 1. Sync and server alerts: Upstash Redis
1. In Vercel, open your project, then **Storage** (or Marketplace), then **Upstash for Redis**, and **Create**. Connect it to this project. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you. If you create the database on upstash.com instead, add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` yourself.
2. Redeploy. This turns on syncing your watchlist, holdings, journal and settings across phone and laptop, server-side alerts, the login lockout (5 wrong tries lock an IP for 15 minutes) and one shared Angel One session.

### 2. Telegram alerts
1. In Telegram, message **@BotFather**, send `/newbot`, follow the steps and copy the **bot token**.
2. Open your new bot and send it any message (for example "hi").
3. In a browser, open `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` and find `"chat":{"id": 123456789`. That number is your **chat ID**.
4. Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in Vercel and redeploy. Then press **Send test to Telegram** in the Alerts tab.

### 3. Scheduler (checks alerts every 5 minutes, even with the page closed)
1. Make a secret key: in PowerShell run `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')` and add it in Vercel as `ZS_CRON_KEY`. Redeploy.
2. On **cron-job.org** (free), create a job:
   - URL: `https://zs-ten-sepia.vercel.app/api/cron?key=YOUR_ZS_CRON_KEY`
   - Schedule: every 5 minutes, Monday to Friday, 09:00 to 15:45 (time zone Asia/Kolkata).
3. The job runs only during market hours, makes **one** quotes call for all alert symbols, and messages you on Telegram when an alert is crossed. Each alert fires once; re-arm it in the Alerts tab.

Keep the cron URL private: the key in it is what lets the scheduler in.

## What each tab does

| Tab | Use it for |
|---|---|
| Desk | Watchlist, chart in any timeframe, zones, levels, your position, trade plans (long/short, delivery/intraday) |
| Scanner | Find setups across many symbols (paced for Angel One), then View or + Watch |
| Portfolio | Value, P&L, the loss if every stop hits, concentration, Angel One holdings import, stop alerts for all holdings |
| Alerts | Price alerts: on screen, browser notification, and Telegram when set up |
| Journal | Every trade; Exit at the current price with one click |
| Setup | Capital, risk %, leverage, daily loss limit, connection checks, sync |
| Help | Daily routine and how the rules work |

## Trade ticket
Every plan has **Trade ticket**: entry, stop, target, product (CNC or MIS), leverage and F&O lot size, all editable. It works out quantity from your ₹ risk and runs a checklist: reward:risk, risk limit, daily and weekly trend, news gaps, this stock's backtest, margin, concentration, the 14:45 cutoff and your daily loss limit. Then **Copy order**, **Set alerts** (entry, stop and target) or **Log in journal**.

## How Zone Scope stays inside Angel One's limits
- It only reads data and never places, changes or cancels orders.
- The server queues every Angel One call: candles at least 0.6 s apart and at most 90 a minute; quotes at least 1.1 s apart and at most 40 a minute; logins at least 5 s apart.
- One login session is reused for 6 hours and shared through Redis.
- Candles are cached for 15 to 120 s and symbol lookups for 24 h. The scanner fetches one stock at a time. Nothing refreshes while the tab is hidden or the market is closed.

## Vercel free-plan note
The Hobby plan allows up to 12 server functions per deployment. This project uses 11 (`api/*.js`), so check with me before adding more.
