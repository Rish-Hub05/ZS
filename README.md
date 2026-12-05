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

## Next: live Angel One data

The live data routes will go in `api/` and start with `if (!requireAuth(req, res)) return;`, so they are locked behind the same login. They will read these environment variables, which you add in Vercel yourself:

`ANGEL_API_KEY`, `ANGEL_CLIENT_ID`, `ANGEL_PIN`, `ANGEL_TOTP_SECRET`
