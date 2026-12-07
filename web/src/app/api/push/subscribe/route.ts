// Save / remove this device for reminder notifications.
import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";

const Sub = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }),
});

function deviceName(ua: string) {
  if (/iPhone|iPad|iPod/i.test(ua)) return "iPhone";
  if (/Android/i.test(ua)) return "Android";
  if (/Windows/i.test(ua)) return "Windows";
  if (/Mac/i.test(ua)) return "Mac";
  return "Other";
}

export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Sub.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid subscription.");
  const { endpoint, keys } = parsed.data;
  const device = deviceName(req.headers.get("user-agent") || "");
  // The same device moves to whoever is logged in on it now.
  await db.pushSub.upsert({
    where: { endpoint },
    update: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth, device },
    create: { userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, device },
  });
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const body = await req.json().catch(() => null);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  if (endpoint) await db.pushSub.deleteMany({ where: { endpoint, userId: user.id } });
  return json({ ok: true });
}
