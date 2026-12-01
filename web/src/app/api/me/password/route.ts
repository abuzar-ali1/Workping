import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";

const Body = z.object({
  currentPassword: z.string().min(1, "Enter your current password."),
  newPassword: z.string().min(8, "New password must be at least 8 characters."),
});

export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  if (!(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) {
    return fail("Current password is wrong.", 401);
  }
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 10) },
  });
  return json({ ok: true });
}
