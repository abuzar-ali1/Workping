# WorkPing

Employees write their start, mid-day and end-of-day task reports. AI polishes the text, and the report is sent to their WhatsApp group **from their own number**, through their own WhatsApp Web.

```
WorkPing/
├── web/         Web app (Next.js): login, report page, admin page, AI polishing, database
└── extension/   Chrome extension: reminders + sends the report through WhatsApp Web
```

---

## 1. Run it on this computer

Open PowerShell in the `web` folder:

```powershell
cd "$HOME\Desktop\WorkPing\web"
```

```powershell
npm run dev
```

Then open http://localhost:3000.

- **Admin logins:** in `web/ADMIN-LOGINS.txt` (private, never upload it). Each admin can change their password with the **Change password** button.
- **Test employee:** `TEST_EMPLOYEE_EMAIL` / `TEST_EMPLOYEE_PASSWORD` in `web/.env`.

### Add the AI key (needed for "Polish with AI")
**Free option: Google Gemini**
1. Go to https://aistudio.google.com/apikey and sign in with a Google account.
2. Click **Create API key** and copy it.
3. Open `web/.env` and paste it: `GEMINI_API_KEY="..."`
4. Stop the app (Ctrl+C) and run `npm run dev` again.

The free tier has daily limits, and Google may use free-tier text to improve its products. For private reports, switch to a paid plan later.

**Paid option: Claude.** Put a key from https://console.anthropic.com in `ANTHROPIC_API_KEY` and set `AI_PROVIDER="claude"`.

---

## 2. Install the Chrome extension (each employee, once)

**Easiest:** send employees `<your WorkPing address>/setup`. That page has the download button, the address to paste, and a checklist that turns green as each step is done. Admin → Employees → **Add employee** also gives you a ready-to-send invite message with that link and their login.

By hand:

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select the `WorkPing/extension` folder
4. The settings page opens. Enter the WorkPing web address and click **Save**.
5. Open https://web.whatsapp.com and scan the QR code with the phone
   (WhatsApp → Settings → Linked devices → Link a device)
6. Reload the WorkPing tab. The badge should say **"WhatsApp Web connected"**.

---

## 3. How sending works

1. Employee writes the report → **Polish with AI** → checks/edits the result → **Send**
2. The extension finds the WhatsApp Web tab, or opens it in a new tab
3. **Not logged in** → nothing is sent, and the app says *"Please log in to your WhatsApp Web"*
4. **Logged in** → it opens the employee's group, types the report and sends it
5. The app shows ✅ and the admin board shows **Sent**

**Admin setting "Send automatically":** when it's off, the report is typed into the group and the employee presses Enter. This is the safest option for their numbers.

**The group name in Admin → Employees must match the WhatsApp group name exactly.**

### Report windows
Each report can only be written and sent inside its own time window (Admin → Settings → Report windows):

| Report | Allowed | Alarm |
|---|---|---|
| 🌅 Morning | 9:30 AM – 1:00 PM | 9:30 AM |
| ☀️ Mid-day | 1:00 PM – 4:00 PM | 1:30 PM |
| 🌙 End of day | 4:00 PM – 11:00 PM | 5:30 PM |

Outside its window a report is **locked** (before) or **missed** (after). From 11:00 PM to 9:30 AM nothing can be sent. The server enforces this too, so it can't be bypassed. Warnings for a report stop when its window closes.

### Reminders
Report times are set in Admin → Settings (default **9:30 AM** morning, **1:30 PM** mid-day, **5:30 PM** end of day). At each time the extension:

- plays the **WorkPing alarm** (a clear two-tone chime) for **5 seconds (or until the employee clicks it away)**, shows a Windows notification and **pops the report window up over whatever tab the employee is on**
- if the report is not sent, reminds again — **exactly 3 reminders, 10 minutes apart**, then **no more sound** that day for that report. This is a hard limit: even if the admin changes a time, Chrome restarts or a scheduled send fails, a report never makes more than 3 sounds in a day (the Test buttons in settings don't count)
- stops as soon as that report is sent. Notifications have **Write report now** and **Snooze 5 min** buttons (a snoozed reminder comes back **without sound**).

**Alarm sound** (each employee picks one in the extension settings; clicking a style plays it). Both are calm: low notes only, a soft fade, no beeps or sirens. **All 3 reminders play exactly the same sound.**

| Style | Sound |
|---|---|
| 🌙 Soft | very quiet, low bell notes |
| 🔔 Normal (default) | calm, gentle ding-dong chime |

If Chrome was closed at report time, the warnings start as soon as Chrome opens. Employees can change the gap, sound on/off and work days in the extension settings, and test each warning there. Chrome must be running.

**Turning alarms off:** every employee has an **On / Off** switch in the **Reminders** box on My Report. Off = no alarms, sounds, notifications or popups at all (from the extension or the web page) until they turn it on again. It is saved on their account, so it applies on every computer. They can still write and send reports.

Without the extension, the web page gives the same 3 warnings (sound + desktop notification + blinking tab title), but only while the WorkPing tab is open. On phones, the 5-second alarm rings only while the WorkPing app is open on screen; when it is closed, the phone shows a notification with its own notification sound (websites can't play a custom or longer sound there).

### Only the last 30 days are kept
Reports are kept for **30 days** (today and the 29 days before it). Older reports are **deleted permanently** by the app itself (it checks about once an hour while people use it), so the database stays small. History and the admin board only go back 30 days. To change the number, edit `KEEP_DAYS` in `web/src/lib/db.ts`.

### Scheduled reports (every employee)
Write a report now and let it go out later, e.g. write the mid-day report at 11 AM and send it at 1:45 PM.

1. On **My Report**, click the report's card (a locked one says *click to schedule*), write it and **Polish with AI**.
2. Choose **⏰ Schedule**, pick a time inside that report's window, and click **Schedule for …**.
3. At that time the employee's WorkPing extension sends it from **their own WhatsApp**, then shows "Scheduled report sent".

- A scheduled report counts as handled: no alarm or warnings for it.
- Scheduling it again replaces the old one. The card has **Cancel schedule**.
- Chrome must be open with WhatsApp Web logged in. If Chrome was closed at that time, it is sent as soon as Chrome opens (if the window is still open). If it couldn't be sent, the employee gets an alarm and a **Send it now** button.
- Admins see it as **⏰ time** on the board until it is sent.

**After updating the extension files, click the reload icon for WorkPing on `chrome://extensions`.**

---

## 4. If sending stops working after a WhatsApp update

WhatsApp sometimes changes its web page. All the page lookups are in the `SELECTORS` list at the top of `extension/whatsapp.js`. Update them there, then click the reload icon for WorkPing on `chrome://extensions`. Employees can always use **Copy text** and paste the report by hand in the meantime.

---

## 5. Going live (so employees can use it)

Your computer keeps working as a private test copy. The live copy runs on **Vercel** (the website) with **Supabase** (the database). You need three free accounts: Supabase, GitHub and Vercel.

> **Costs:** Supabase's free plan is enough for a small team (a free project pauses after about a week with no use, so daily use keeps it awake). Vercel's free **Hobby** plan is meant for non-commercial use. For a company, Vercel expects the **Pro** plan (about $20/month).

### Step 1 – Create the database (Supabase)
1. Go to https://supabase.com → **Start your project** → sign in.
2. **New project**. Name: `workping`. Set a **database password** and save it somewhere safe. Region: the closest to you (e.g. *South Asia (Mumbai)*).
3. When it's ready, click **Connect** (top of the page) → **ORMs** → **Prisma**. You'll see two addresses:
   - `DATABASE_URL` (port **6543**, transaction pooler)
   - `DIRECT_URL` (port **5432**)
4. Open `web/.env` and add both, with your password in place of `[YOUR-PASSWORD]`:
   ```
   ONLINE_DATABASE_URL="postgresql://...:6543/postgres?pgbouncer=true&connection_limit=1"
   ONLINE_DIRECT_URL="postgresql://...:5432/postgres"
   ```

### Step 2 – Copy your data online
Close the **Start WorkPing** window first, then in PowerShell:
```powershell
cd "$HOME\Desktop\WorkPing\web"
npm run go-online
```
This creates the tables in Supabase and copies your settings, admins, employees (with their passwords) and all report history. It's safe to run again; nothing is copied twice.

### Step 3 – Put the code on GitHub (private)
The whole `WorkPing` folder is one git repository (website + extension + this guide), connected to
https://github.com/abuzar-ali1/Workping. Keep that repository **Private** (GitHub → repository → Settings → General → Danger Zone → Change visibility).

To upload changes:
```powershell
cd "$HOME\Desktop\WorkPing"
git add -A
git commit -m "Describe what you changed"
git push
```
Your `.env`, `ADMIN-LOGINS.txt`, the local database and `node_modules` are **never** uploaded (they're blocked in `.gitignore`).
Always upload with `git push`. Never drag files onto the GitHub website, because that ignores `.gitignore` and would upload your passwords.

### Step 4 – Put the website online (Vercel)
1. Go to https://vercel.com → sign in **with GitHub** → **Add New… → Project** → import `Workping`.
2. Set **Root Directory** to `web` (click **Edit** next to it). Vercel then builds only the website; the extension folder is just kept on GitHub.
3. Before clicking Deploy, open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the port-**6543** address from Step 1 |
   | `DIRECT_URL` | the port-**5432** address from Step 1 |
   | `AUTH_SECRET` | a new random secret (see below) |
   | `GEMINI_API_KEY` | your Gemini key (or `ANTHROPIC_API_KEY` + `AI_PROVIDER` = `claude`) |
   | `VAPID_PUBLIC_KEY` | copy from your `web\.env` (phone reminder notifications) |
   | `VAPID_PRIVATE_KEY` | copy from your `web\.env` |
   | `VAPID_SUBJECT` | `mailto:` + an email you check, e.g. `mailto:it@yourcompany.com` |
   | `CRON_SECRET` | copy from your `web\.env` |

   Make a new random secret with:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"
   ```
4. Click **Deploy**. After a minute or two you get an address like `https://workping-abc.vercel.app`.
5. **Important for speed:** Vercel → your project → **Settings → Functions → Function Region**: pick the **same region as your Supabase project**. Yours is in **Tokyo**, so choose *Tokyo, Japan (hnd1)*. Then redeploy (Deployments → ⋯ → Redeploy). Every click waits on the database, so a server far from it makes the whole app slow.

### Step 5 – Check it yourself
1. Open `https://<your-address>/login` and log in with your admin account. Check **Admin → Settings** (company name, times).
2. In your own WorkPing extension settings, change the address to the new one and click **Save**.
3. Open `https://<your-address>/setup`. All the checks should turn green.

### Step 5b – Turn on phone reminders (free timer)
Vercel's free plan can't run a timer every few minutes, so a free service calls WorkPing instead:
1. Run `npm run update-online-db` once (adds the phone-device tables online).
2. Sign up at https://cron-job.org (free) → **Create cronjob**.
3. URL: `https://<your-address>/api/cron/remind?key=<your CRON_SECRET>`; schedule: **every 5 minutes**. Save.
4. It sends each employee up to **3 reminders, 10 minutes apart**, for a report they haven't sent yet (never on Sunday). Add `&dry=1` to the URL in a browser to see who would get one, without sending.

### Android app (best for Android phones)
A real WorkPing Android app with the alarm sound built in: reminders ring even when it is closed, with nothing to set up on the phone.
Free, no Play Store: GitHub builds the APK and you share it (website link or WhatsApp). One-time setup: see **[android-app/README.md](android-app/README.md)**.

### Phones (iPhone and Android)
WorkPing works as an app on phones; there's nothing to download from a store.
- **Android (Chrome):** open the WorkPing address → log in → tap **Install** on the "Get the WorkPing app" card (or menu ⋮ → **Install app**). Open WorkPing from the home screen → **Turn on reminders** → **Allow**.
- **iPhone (Safari, iOS 16.4 or newer):** open the address **in Safari** → tap **Share** □↑ → **Add to Home Screen** → **Add**. Open WorkPing **from the home screen icon** (reminders don't work inside Safari itself) → log in → **Turn on reminders** → **Allow**.
- **Sending from a phone:** write → **Polish with AI** → **Send via WhatsApp** → WhatsApp opens with the report ready → pick your group → **Send** → back in WorkPing tap **✓ Yes, I sent it**. It still goes from the employee's own number.
- **Reminder sound when WorkPing is closed:**
  - **Android:** each employee can make reminders ring with the WorkPing alarm (5 s). On My Report → Reminders: *Download the WorkPing alarm* → tap *Send a test* → press and hold the reminder → Settings ⚙️ → **Sound** → *WorkPing alarm* (on some phones *+ Add* / *From files*). Tapping or swiping the reminder stops it.
  - **iPhone:** reminders use the iPhone's own notification sound (Apple doesn't allow a custom sound for web apps). Settings → Notifications → WorkPing → Sounds must be on.
  - Silent mode / Do Not Disturb mutes them, like any app. Reminders only arrive when Step 5b (Vercel keys + cron-job.org) is done.
- **While WorkPing is open** on the phone, it plays the WorkPing alarm itself (5 s, tap to stop).

### Step 6 – Invite employees
1. **Admin → Employees → Add employee.** Enter name, email, a starting password and the **exact** WhatsApp group name.
2. Click **📋 Copy invite message** and send it to that person privately. It contains the setup link and their login.
3. They open the `/setup` link and follow it (about 5 minutes).

### Updating later
- **Changed the website code?** In the `WorkPing` folder: `git add -A`, `git commit -m "..."`, `git push`. Vercel updates the site by itself in about a minute.
- **Changed the extension?** Raise `"version"` in `extension/manifest.json` **and** `LATEST_EXTENSION` in `web/src/lib/version.ts` (same number), then run:
  ```powershell
  cd "$HOME\Desktop\WorkPing\web"
  npm run pack-extension
  ```
  Commit and push. Employees download the zip again from `/setup`, replace their WorkPing-extension folder, and click reload ↻ on `chrome://extensions`. Anyone still on an older version sees a yellow **"Please update your WorkPing extension"** box on My Report (and, from v1.5.0, a Chrome notification once a day) until they update. The extension cannot update itself: each computer keeps its own copy until it is replaced.
- **Changed the database (prisma/schema.prisma)?** Run `npm run update-online-db` **before** pushing. It only adds the new columns online and doesn't touch any data. (Don't use `go-online` for this: it copies this computer's settings over the online ones.)
- After going live, the **online** copy is the real one. Employees, reports and settings you change on your computer stay on your computer.
