// Reminders for the WorkPing Android app, sent through Firebase Cloud Messaging (free).
// The app plays the WorkPing alarm from its own "Report reminders" channel, even when it is closed.
//
// Setup: Firebase console → Project settings → Service accounts → Generate new private key.
// Put the whole downloaded JSON file in the FIREBASE_SERVICE_ACCOUNT environment variable (Vercel).
import { importPKCS8, SignJWT } from "jose";

/** Must match MainActivity.CHANNEL_ID and AndroidManifest.xml in android-app. */
const CHANNEL_ID = "workping_alarm_v1";

type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };

function account(): ServiceAccount | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (!raw) return null;
  try {
    // Accept the JSON itself, or the same JSON in base64.
    const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const a = JSON.parse(json) as ServiceAccount;
    if (!a.project_id || !a.client_email || !a.private_key) return null;
    a.private_key = a.private_key.replace(/\\n/g, "\n");
    return a;
  } catch {
    return null;
  }
}

export function fcmConfigured() {
  return !!account();
}

let cached: { token: string; until: number } | null = null;

// A short-lived Google access token, made from the service account key (no extra library needed).
async function accessToken(a: ServiceAccount) {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const tokenUri = a.token_uri || "https://oauth2.googleapis.com/token";
  const key = await importPKCS8(a.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(a.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error("Firebase login failed: " + (data.error_description || res.status));
  cached = { token: data.access_token, until: Date.now() + (data.expires_in || 3600) * 1000 };
  return cached.token;
}

export type FcmPayload = { title: string; body: string; url: string; tag: string };

/** "ok", "gone" (the app was uninstalled / token expired: forget this device) or "error". */
export async function sendFcm(deviceToken: string, p: FcmPayload): Promise<"ok" | "gone" | "error"> {
  const a = account();
  if (!a) return "error";
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await accessToken(a)}` },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: { title: p.title, body: p.body },
          data: { url: p.url, tag: p.tag },
          android: {
            priority: "HIGH",
            ttl: "1800s",
            notification: {
              channel_id: CHANNEL_ID, // the channel with the built-in WorkPing alarm sound
              sound: "workping_alarm", // for very old Android versions without channels
              tag: p.tag, // the next warning for the same report replaces this one (and rings again)
              icon: "ic_stat_workping",
              color: "#059669",
              notification_priority: "PRIORITY_MAX",
              visibility: "PUBLIC",
              default_vibrate_timings: false,
              vibrate_timings: ["0s", "0.5s", "0.25s", "0.5s", "0.25s", "0.5s"],
            },
          },
        },
      }),
    });
    if (res.ok) return "ok";
    const err = (await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string } };
    const status = err.error?.status;
    if (res.status === 404 || status === "UNREGISTERED" || (status === "INVALID_ARGUMENT" && /token/i.test(err.error?.message || ""))) return "gone";
    console.error("FCM send failed", res.status, status, err.error?.message);
    return "error";
  } catch (e) {
    console.error("FCM send failed", (e as Error).message);
    return "error";
  }
}
