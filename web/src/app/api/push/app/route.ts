// Save / remove the WorkPing Android app on this phone for reminders (Firebase device token).
import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";
import { fcmConfigured } from "@/lib/fcm";
import { FCM_PREFIX } from "@/lib/webpush";

const Body = z.object({ token: z.string().min(20).max(4096).regex(/^[\w:\-.]+$/) });

export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid device.");
  const endpoint = FCM_PREFIX + parsed.data.token;
  // The same phone moves to whoever is logged in on it now.
  await db.pushSub.upsert({
    where: { endpoint },
    update: { userId: user.id, device: "Android app" },
    create: { userId: user.id, endpoint, p256dh: "", auth: "", device: "Android app" },
  });
  return json({ ok: true, serverReady: fcmConfigured() });
}

export async function DELETE(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (parsed.success) await db.pushSub.deleteMany({ where: { endpoint: FCM_PREFIX + parsed.data.token, userId: user.id } });
  return json({ ok: true });
}
