// Sends a test reminder to all of the logged-in employee's devices.
import { fail, json, requireUser } from "@/lib/api";
import { pushConfigured, sendToUser } from "@/lib/webpush";

export async function POST() {
  const { user, res } = await requireUser();
  if (res) return res;
  if (!pushConfigured()) return fail("Reminder notifications are not set up on the server yet.", 503);
  const delivered = await sendToUser(user.id, {
    title: "🔔 WorkPing test reminder",
    body: "Reminders are working on this device. Tap to open WorkPing.",
    url: "/",
    tag: "workping-test",
  });
  if (!delivered) return fail("No device is set up for reminders yet. Tap “Turn on reminders” first.", 404);
  return json({ delivered });
}
