// Sends a test reminder to all of the logged-in employee's devices, and says which ones got it.
import { db } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";
import { fcmConfigured } from "@/lib/fcm";
import { FCM_PREFIX, pushConfigured, sendToUser } from "@/lib/webpush";

export async function POST() {
  const { user, res } = await requireUser();
  if (res) return res;
  if (!pushConfigured()) return fail("Reminder notifications are not set up on the server yet.", 503);
  const subs = await db.pushSub.findMany({ where: { userId: user.id }, select: { endpoint: true, device: true } });
  const hasApp = subs.some((s) => s.endpoint.startsWith(FCM_PREFIX));
  if (hasApp && !fcmConfigured()) {
    return fail("The WorkPing Android app can't get reminders yet: the admin must add FIREBASE_SERVICE_ACCOUNT in Vercel and redeploy.", 503);
  }
  const delivered = await sendToUser(user.id, {
    title: "🔔 WorkPing test reminder",
    body: "Reminders are working on this device. Tap to open WorkPing.",
    url: "/",
    tag: "workping-test",
  });
  if (!delivered) return fail("No device is set up for reminders yet. Tap “Turn on reminders” first.", 404);
  const names = [...new Set(subs.map((s) => (s.endpoint.startsWith(FCM_PREFIX) ? "Android app" : `${s.device} (web)`)))];
  return json({ delivered, devices: names });
}
