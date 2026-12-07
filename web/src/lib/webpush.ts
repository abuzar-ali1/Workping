// Server side of reminder notifications.
// - Web Push: the installed web app on Android / iPhone and laptop browsers.
// - Firebase (FCM): the WorkPing Android app (devices saved as "fcm:<token>"), with the built-in alarm sound.
import webpush from "web-push";
import { db } from "./db";
import { fcmConfigured, sendFcm } from "./fcm";

export const FCM_PREFIX = "fcm:";

export function webPushConfigured() {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

/** true when at least one way of sending reminders is set up on the server. */
export function pushConfigured() {
  return webPushConfigured() || fcmConfigured();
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
  const subs = await db.pushSub.findMany({ where: { userId } });
  let delivered = 0;
  await Promise.all(
    subs.map(async (s) => {
      if (s.endpoint.startsWith(FCM_PREFIX)) {
        // The WorkPing Android app
        if (!fcmConfigured()) return;
        const r = await sendFcm(s.endpoint.slice(FCM_PREFIX.length), payload);
        if (r === "ok") delivered++;
        else if (r === "gone") await db.pushSub.deleteMany({ where: { id: s.id } });
        return;
      }
      if (!webPushConfigured()) return;
      setup();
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
