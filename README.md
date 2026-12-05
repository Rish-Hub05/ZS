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

Add these four environment variables in Vercel (Settings, then Environment Variables), then redeploy:

| Key | Value |
|---|---|
| `ANGEL_API_KEY` | API key from your SmartAPI app |
| `ANGEL_CLIENT_ID` | Your Angel One client ID |
| `ANGEL_PIN` | Your Angel One login PIN |
| `ANGEL_TOTP_SECRET` | The text key shown under the TOTP QR code |

**Check it works:** after logging in, open `/api/status`. You should see `"ok": true`. If not, it names the missing variable or Angel One's error.

**What the routes do** (all need your login and are read-only, never placing orders):

| Route | Returns |
|---|---|
| `/api/candles?sym=SUZLON&tf=15m` | Candles for `1m 3m 5m 15m 30m 1h 75m 1D` (75m is built from 15m, 5 per session) |
| `/api/quotes?syms=SUZLON,AGL,NIFTY` | Live price, day high/low/open, previous close, volume |
| `/api/status` | Whether the variables are set and the Angel One login works |

**In the page:** the board's Live panel holds your watchlist (add or remove NSE symbols; `NIFTY` is the Nifty 50 benchmark). Daily candles load for every symbol when you open the page. Prices refresh every 30 seconds from 09:15 to 15:30 IST on weekdays. Pick any timeframe in the chart's menu; on intraday charts the daily order blocks are drawn as dashed bands so you can time entries inside them.

**Limits:** one Angel One login is reused while Vercel keeps the server warm, and candles are cached for 15 to 120 seconds to stay inside Angel One's request limits. Your Vercel server's IP changes, which is fine for data; placing orders by API would need a static IP.
