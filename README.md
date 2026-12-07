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

### 3. Scheduler: three jobs on cron-job.org
1. Make a secret key in PowerShell: `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')`. Add it in Vercel as `ZS_CRON_KEY` and redeploy.
2. Sign up at **cron-job.org** (free) and create these three jobs. For each: Common tab → URL; Schedule → Custom; time zone **Asia/Kolkata**; days **Mon–Fri**.

| Job title | URL | When |
|---|---|---|
| ZS alerts | `https://zs-ten-sepia.vercel.app/api/cron?key=YOUR_KEY` | Every 5 min, hours 9–15 (it stops itself outside 09:15–15:35) |
| ZS intraday ideas | `https://zs-ten-sepia.vercel.app/api/cron?key=YOUR_KEY&job=intraday` | Every 15 min, hours 9–14 (it works only 09:45–14:45) |
| ZS swing ideas | `https://zs-ten-sepia.vercel.app/api/cron?key=YOUR_KEY&job=swing` | Every 5 min, hours 15–16 (it works only after 15:40, in batches, and stops when finished) |

3. In each job's Advanced tab, set the request timeout to the maximum (30 s on the free plan is fine: the server finishes its batch even if cron-job.org stops waiting).
4. Use "Test run" on the swing job after 15:40 and check the result says `"ok": true`.

Keep these URLs private: the key in them is what lets the scheduler in.

## Ideas tab
- **Swing (long only):** after the close, the server scans every F&O stock plus your watchlist, about 200 names, in batches of about 40 (about 200 candle requests a day, well inside Angel One's limits). Each idea is graded A/B/C from: daily and weekly trend, order-block quality (freshness, strength of the move away, volume, size), confluence (gap, support, round number, 200-day EMA), reward:risk, strength against Nifty and this stock's past order-block results. News gaps and a bear OB just overhead count against it. When the market is risk-off (Nifty below its 50-day EMA, or fewer than 40% of stocks above theirs), only A ideas are shown.
- **Intraday (long and short):** from the evening's shortlist (the 20 strongest and 15 weakest liquid F&O stocks), the server checks 15m charts from 09:45: VWAP side, the 09:15–09:45 opening range, 15m order blocks, CPR, opening volume and gap size. Stops are at least 1 ATR (15m). No new entries after 14:45.
- **Track record:** every A and B idea is followed: a win means Target 1 was hit before the stop. It shows the real win rate and average R per type and grade, so you can see what works.
- **Telegram:** with the bot set up, you get the top 5 swing ideas after the scan and the top 5 intraday ideas around 09:45.
- **Without the scheduler:** press "Build swing ideas now" or "Refresh intraday ideas" in the tab.

## What each tab does

| Tab | Use it for |
|---|---|
| Ideas | Ranked swing (long) and intraday (long and short) setups with reasons, grades and a track record |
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
- **One queue shared by every server copy** (through Upstash): at least 1.2 s between candle requests and between quote requests, 2.5 s between symbol searches, 10 s between logins. Vercel may run several copies at once; they all wait their turn.
- If Angel One still replies "exceeding access rate", the server waits (1.5 s, 3 s, 6 s) and retries instead of failing.
- One login session is shared and reused for 6 hours; only one copy ever logs in at a time.
- Candles are cached and shared between copies (daily: 10 min during market hours, 6 h after; intraday: 30–60 s). Symbol codes come from the daily F&O list and are kept for 30 days, so symbol searches are rare.
- The page re-fetches a stock's daily candles only when they are over 20 minutes old (live quotes keep the last candle current), loads 15m/1h trends slowly in the background every 15 minutes, and pauses while the tab is hidden.

## Vercel free-plan note
The Hobby plan allows up to 12 server functions per deployment. This project now uses all 12 (`api/*.js`), so new features must share an existing one.
