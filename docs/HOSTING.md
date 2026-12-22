# Hosting

Two options: **your own VPS** (recommended: always on, attachments kept, data on a server you control) or the free
Render + Neon setup further below.

## Option A: VPS (Ubuntu 24.04 / 26.04, Docker)

Files in `deploy/vps/`: ERP + PostgreSQL 16 + Caddy (automatic HTTPS) + daily backups. Only ports 22, 80 and 443 are open.

1. Point a domain at the server (A record). Without one, `<ip-with-dashes>.sslip.io` works for a start.
2. With the local database running, from this PC (you type the server password; it is not stored):

   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\vps\deploy.ps1 -Server <ip> -Domain <domain> -ChangePassword -CopyData
   ```

3. Open `https://<domain>`, sign in and change the `admin` password. Enter new data only there from now on.

- **Update the ERP:** merge into `main` (see *Automatic updates*), or run the same command with only `-Server <ip>`. Data stays.
- **Change the domain:** add the A record, then run with `-Server <ip> -Domain <new domain>`.
  Fingerprint sign-in on the website belongs to one address, so everyone turns it on again after a change. In the phone
  app, press and hold the logo on the sign-in screen to enter the new address (or install an app built for it).
- **Secrets** are generated on the server in `/opt/mangesh-erp/deploy/vps/.env`. Add `GROQ_API_KEY` there for the AI assistant.
- **Backups:** daily in `/opt/mangesh-erp/deploy/vps/backups` (7 days, 4 weeks, 6 months). They are on the same server, so
  copy them elsewhere regularly. They cover the database, not uploaded attachments (Docker volume `mangesh-erp-vps_uploads`).
- **Power BI:** PostgreSQL is not open to the internet. Use an SSH tunnel: `ssh -L 5433:127.0.0.1:5432 root@<ip>`, then connect to `localhost:5433`.
- **Restoring over existing data** needs `-ReplaceData`; the previous database is kept as `mangesh_erp_old_<time>`.

### Automatic updates (CI/CD)

1. Every push to `Jaydeep` or `main` is built and tested by GitHub (`.github/workflows/deploy.yml`, demo data only).
2. When `main` passes, GitHub publishes the tested code to the branch `production`. Never edit that branch by hand.
3. The server looks at `production` every minute, builds the new version while the ERP keeps running, copies the
   database to `/opt/mangesh-erp/deploy-dumps` (last 10), switches and checks that the ERP answers. If it does not, the
   previous version is started again.

So: push to `Jaydeep` = test only. Merge `Jaydeep` into `main` = live after the tests. GitHub holds no server password.

Turn it on once, after the workflow is on `main`:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\vps\deploy.ps1 -Server <ip> -AutoDeploy
```

- **Private repository:** the command prints a read-only key. Add it on GitHub (repository -> Settings -> Deploy keys,
  without write access) **before** making the repository private, then run the command again.
- **Which version is live:** `https://<domain>/api/health` shows `build` (commit, or `manual` when installed from a PC).
- **On the server:** log `journalctl -u mangesh-erp-deploy`, try a failed version again
  `bash /opt/mangesh-erp/deploy/vps/autodeploy.sh --retry`, turn off `systemctl disable --now mangesh-erp-deploy.timer`.
- Going back restores the program, not the database: a migration that already ran stays. Keep migrations additive.
- A version installed from a PC stays until the next release of `main` replaces it, so merge those changes too.
- The phone app is not part of this. Build and install it separately.
- The same test on this PC (Docker running): `bash deploy/vps/ci-test.sh`.

---

# Option B: Free hosting on Render + Neon

One always-reachable https address for the web app **and** the mobile app, with this PC switched off.

| Part | Where | Free plan |
|---|---|---|
| API + Socket.IO + web app (one service) | **Render** web service (`render.yaml`) | 750 h/month, sleeps after 15 min idle |
| PostgreSQL database | **Neon** | 1 GB storage per project, 100 compute-hours/month |
| Mobile app | points at the Render address | — |

> Free tiers change. Check render.com/docs/free and neon.com/docs/introduction/plans before relying on the numbers.

---

## 1. Put the code on GitHub

Render deploys from a GitHub branch. The repository (`ERP-System`) should stay **private**.
`.env`, the workbook (`*.xlsx`), `backups/` and `uploads/` are git-ignored and never uploaded.

```powershell
git push origin Jaydeep
```

(Use whichever branch you want Render to deploy; every push to it redeploys.)

## 2. Create the database on Neon

1. Sign up at neon.com and create a project: name `mangesh-erp`, region **AWS Asia Pacific (Singapore)**.
2. On the dashboard click **Connect**, **turn off "Connection pooling"**, and copy the connection string.
   It looks like `postgresql://neondb_owner:…@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
   (no `-pooler` in the host name). Keep it secret — it is the database password.

## 3. Fill the database

**Either** copy everything from this PC (production, POs, quality, HR, users, settings):

```powershell
powershell -ExecutionPolicy Bypass -File server\scripts\copy-db-to-hosted.ps1
```

It asks for the Neon connection string, dumps the local Docker database, checks Neon is empty and restores
into it. The local database is not changed; a copy of the dump stays in `backups\`.

**Or** start clean from the workbook (wipes the target, creates `admin` + masters, imports the sheets):

```powershell
$env:DATABASE_URL = '<Neon connection string>'; cd server; npx prisma migrate deploy; node scripts/load-real-workbook.js "<workbook.xlsx>" --wipe-demo; Remove-Item Env:DATABASE_URL
```

After the switch, **enter new data only in the hosted ERP** — the local database no longer receives it.

## 4. Create the service on Render

1. Sign in at render.com with GitHub → **New → Blueprint** → choose the `ERP-System` repository and branch.
   Render reads `render.yaml` (service `mangesh-alloys-erp`, region Singapore, free plan).
2. It asks for the secret values:
   - `DATABASE_URL` — the Neon connection string from step 2.
   - `CORS_ORIGIN` — your Render address, e.g. `https://mangesh-alloys-erp.onrender.com` (can be filled after the first deploy).
   - `POWERBI_PASSWORD`, `POWERBI_HR_PASSWORD` — optional (read-only reporting roles; the AI assistant uses the first).
   - `GROQ_API_KEY` — optional (AI assistant). Use a **new** key, not the one that was shared in chat.
   - `JWT_SECRET` is generated by Render.
3. **Apply**. The first build takes ~5–8 minutes. Every start applies pending migrations and refreshes the
   reporting roles, then serves the API and the web app.
4. Open `https://<service>.onrender.com/api/health` → `{"status":"ok","db":"up"}`, then the address itself to sign in.
5. Sign in as `admin` and **change the password** (and every other user's) before sharing the address.

## 5. Point the mobile app at it

Either in the app: sign-in screen → **Server** → enter `mangesh-alloys-erp.onrender.com` (https is added) → Test → Save,
or build the APK with the address baked in:

```powershell
cd mobile; flutter build apk --release --dart-define=ERP_SERVER=https://mangesh-alloys-erp.onrender.com
```

No `adb reverse` or same Wi-Fi needed any more — it works on mobile data anywhere.

## What to expect on the free plan

- **Wake-up delay.** After 15 minutes without visitors the service sleeps; the next visit waits about a minute
  (the app and the sign-in "Test" button wait up to 90 s). Neon also pauses when idle and wakes in about a second.
- **Background jobs run only while awake** — alert scans, the 23:55 stock snapshot and view refreshes are skipped
  while asleep and run again on the next visit.
- **Uploaded files are temporary.** Render's free disk is wiped on every restart/sleep: dispatch documents attached
  to a dispatch and import files do not survive. Data in the database is unaffected. (Fix later: store attachments
  in the database or object storage, or use a paid instance with a disk.)
- **Backups** are Neon's point-in-time restore (`MANAGED_BACKUPS=neon` turns off the "no local backup" alert).
  The free restore window is short — run `copy-db-to-hosted.ps1`-style dumps yourself for long-term copies:
  `docker run --rm postgres:17-alpine pg_dump "<Neon string>" -Fc > backups\neon-YYYYMMDD.dump`.
- **Confidential data** (salary, HR) now lives with Neon/Render. Keep the repository private, use strong passwords,
  and give hr.* permissions only to HR users.

## Updating

Push to the deployed branch → Render rebuilds and restarts (migrations apply automatically). Local development is
unchanged (`start.bat`, Docker database on this PC).
