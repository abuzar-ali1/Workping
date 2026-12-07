// Server side of reminder notifications (Web Push). Works for Android, iPhone (installed app) and laptop browsers.
import webpush from "web-push";
import { db } from "./db";

export function pushConfigured() {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

let ready = false;
function setup() {
  if (ready) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:workping@localhost",
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!
  );
  ready = true;
}

export type PushPayload = { title: string; body: string; url: string; tag: string; final?: boolean };

/** Sends to every device of this user. Devices that were uninstalled/expired are removed. Returns how many got it. */
export async function sendToUser(userId: string, payload: PushPayload) {
  if (!pushConfigured()) return 0;
  setup();
  const subs = await db.pushSub.findMany({ where: { userId } });
  let delivered = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 30, urgency: "high", topic: payload.tag.slice(0, 32) }
        );
        delivered++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.pushSub.deleteMany({ where: { id: s.id } });
        else console.error("push failed", code, (err as Error).message);
      }
    })
  );
  return delivered;
}
