// Writes capacitor.config.json before each build.
// The app opens your live WorkPing website, so it needs its address:
//   WORKPING_URL=https://your-workping.vercel.app  (GitHub: Settings → Secrets and variables → Actions → Variables)
import fs from "node:fs";

const url = (process.env.WORKPING_URL || "").trim().replace(/\/+$/, "");
if (!/^https:\/\/[^/]+$/.test(url)) {
  console.error("Set WORKPING_URL to your live WorkPing address, e.g. https://your-workping.vercel.app");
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
      // When WorkPing is open, still show the reminder (with the alarm sound).
      presentationOptions: ["sound", "alert"],
    },
  },
};
fs.writeFileSync(new URL("../capacitor.config.json", import.meta.url), JSON.stringify(config, null, 2) + "\n");
console.log("capacitor.config.json ready for", url);
