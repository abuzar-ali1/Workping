# WorkPing Android app

A small Android app that opens your live WorkPing website and has the **WorkPing alarm sound built in**.
Reminders ring with that alarm even when the app is closed. Employees don't set anything up.

- Costs nothing: GitHub builds the APK online, Firebase sends the reminders. No Play Store needed.
- Website changes reach the app by themselves (the app shows the live website).
- You only need a new APK when something in this `android-app` folder changes.
- iPhones keep using the home-screen web app (Apple doesn't allow installing apps from a file).

---

## One-time setup (about 15 minutes)

### 1. Create the free Firebase project
1. Go to https://console.firebase.google.com and sign in with a Google account.
2. **Create a project** → name it `WorkPing` → you can turn **off** Google Analytics → **Create project**.
3. On the project page, click the **Android** icon ("Add app").
   - **Android package name:** `com.workping.app` (exactly this)
   - App nickname: `WorkPing`
   - Click **Register app**.
4. Click **Download google-services.json**. Keep this file; you need it in step 3. Click **Next** until it finishes (you can skip the SDK steps: they are already done).

### 2. Let the WorkPing server send reminders (Vercel)
1. Firebase → ⚙️ **Project settings** → **Service accounts** tab → **Generate new private key** → **Generate key**. A `.json` file downloads.
2. Open it in Notepad and copy **everything**.
3. Vercel → your project → **Settings → Environment Variables** → add:
   - Name: `FIREBASE_SERVICE_ACCOUNT`
   - Value: paste the whole file
4. **Redeploy** (Deployments → ⋯ → Redeploy).

Keep this private key secret: never send it to anyone or put it on GitHub.

### 3. Give GitHub what it needs to build the app
GitHub → your `Workping` repository → **Settings** → **Secrets and variables** → **Actions**.

**Variables** tab → **New repository variable**:

| Name | Value |
|---|---|
| `WORKPING_URL` | your live address, e.g. `https://your-workping.vercel.app` (no `/` at the end) |

**Secrets** tab → **New repository secret** (three times):

| Name | Value |
|---|---|
| `GOOGLE_SERVICES_JSON` | the whole `google-services.json` from step 1 (open it in Notepad, copy all) |
| `KEYSTORE_BASE64` | the whole text of `android-app\signing\KEYSTORE_BASE64.txt` on this computer |
| `KEYSTORE_PASSWORD` | the text of `android-app\signing\KEYSTORE_PASSWORD.txt` on this computer |

> **Back up the `android-app\signing` folder** (e.g. on a USB stick or your Google Drive, privately).
> It is the app's signing key. Every update must be signed with it; if it is lost, employees must
> uninstall the app and install it again. It is never uploaded to GitHub.

### 4. Build the app
GitHub → **Actions** → **Android app** → **Run workflow** → **Run workflow**.
After about 5–10 minutes it turns green ✅. The APK is then:
- on your website at `https://<your-address>/WorkPing.apk` (Vercel updates about a minute later), and
- in the finished run under **Artifacts** (a zip with `WorkPing.apk`).

If it turns red ❌, open it: the first failing step says what is missing.

---

## Giving the app to employees (Android)
Either:
- they open WorkPing in Chrome on their phone → **My Report → Reminders** → **⭐ Get the WorkPing Android app** → **Download the app**, or
- you send `WorkPing.apk` in WhatsApp (as a document).

On the phone:
1. Tap **WorkPing.apk**. If asked, tap **Settings** → allow installing from this source → back → **Install**.
2. If Play Protect warns about an unknown app: **More details → Install anyway**. (It warns because the app is not from the Play Store.)
3. Open **WorkPing**, log in, tap **Allow** for notifications. Done: reminders ring with the WorkPing alarm.

Tapping a reminder opens that report. Tapping or swiping it stops the sound.

## Auto-send (WorkPing sends to WhatsApp by itself)

Each employee turns it on **once**: open the WorkPing app → the yellow card **"Turn on auto-send"** →
**Open settings** → **Installed apps** (or **Downloaded apps**) → **WorkPing auto-send** → **On** → **Allow**.

- If it's greyed out or says **"Restricted setting"** (Android 13+ for apps not from the Play Store):
  App info → **⋮** (top right) → **Allow restricted settings** → then turn it on. The card's
  "It's greyed out" button walks them through it.
- Then **Send** in WorkPing opens WhatsApp, searches the group, taps it and presses Send, and comes back
  with "Report sent!". It only acts while a report is being sent, and never reads chats.
- **Safety:** it only presses Send when the open chat's name is exactly the group's name and the message box
  holds the report. Anything unexpected (group not found, other chat, other text typed) → it stops,
  WhatsApp stays open, and WorkPing asks "Did you send it?" (the normal 2 taps).
- **If a WhatsApp update breaks it:** change the names in `web/src/lib/autosend-config.ts` and redeploy the
  website — phones pick it up without a new APK. Bigger changes: fix `android-app/android/app/src/main/java/com/workping/app/autosend/`,
  push, and GitHub builds a new APK; the app shows **"New version of the WorkPing app"** to everyone.
- The helper's logic is tested on every build (`app/src/test/.../SendPlannerTest.java`).
- iPhone: Apple doesn't allow this, so iPhones keep "Send via WhatsApp" (2 taps).

## Updating the app
Only needed when something in `android-app/` changes: push the change, GitHub builds a new APK by itself
and puts it on the website. Employees download it and tap **Install** (it installs over the old one; they stay logged in).

## Technical notes
- Built with Capacitor. `scripts/prepare.mjs` writes `capacitor.config.json` from `WORKPING_URL`.
- The reminder channel `workping_alarm_v1` (created in `MainActivity.java`) plays `res/raw/workping_alarm.wav`.
  Android never lets an app change a channel's sound afterwards: to change the sound, replace the file and
  use a new channel id (`…_v2`) in `MainActivity.java`, `AndroidManifest.xml` and `web/src/lib/fcm.ts`.
- The server sends to app devices (saved as `fcm:<token>`) through `web/src/lib/fcm.ts`.
