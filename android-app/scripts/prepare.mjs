// Writes capacitor.config.json before each build.
// The app opens your live WorkPing website, so it needs its address:
//   WORKPING_URL=https://your-workping.vercel.app  (GitHub: Settings → Secrets and variables → Actions → Variables)
import fs from "node:fs";

// Accepts "https://x.vercel.app", "x.vercel.app", "https://x.vercel.app/login/" ... and keeps only https://x.vercel.app
let raw = (process.env.WORKPING_URL || "").trim().replace(/^["']|["']$/g, "");
if (raw && !/^https?:\/\//i.test(raw)) raw = "https://" + raw;
let url = "";
try {
  const u = new URL(raw);
  if (u.protocol === "http:") u.protocol = "https:"; // the live site always has https
  if (u.protocol === "https:" && u.hostname.includes(".")) url = u.origin;
} catch {
  /* not an address */
}
if (!url) {
  // "::error::" makes GitHub show this message on the run's summary page.
  console.log(`::error::WORKPING_URL is "${raw || "(empty)"}". Set it (GitHub → Settings → Secrets and variables → Actions → Variables) to your live WorkPing address, e.g. https://your-workping.vercel.app`);
  process.exit(1);
}

const config = {
  appId: "com.workping.app",
  appName: "WorkPing",
  webDir: "www",
  server: {
    url, // the app shows the live WorkPing website, so website updates reach the app by themselves
    androidScheme: "https",
    errorPath: "offline.html",
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    PushNotifications: {
      // While WorkPing is open, the website itself plays the WorkPing alarm and shows the warning,
      // so Android must not show its own notification (it would use the phone's normal sound).
      presentationOptions: [],
    },
  },
};
fs.writeFileSync(new URL("../capacitor.config.json", import.meta.url), JSON.stringify(config, null, 2) + "\n");
console.log("capacitor.config.json ready for", url);
