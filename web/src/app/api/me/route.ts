import { safeUser } from "@/lib/auth";
import { z } from "zod";
import { fail, json, requireUser } from "@/lib/api";
import { db, getSettings } from "@/lib/db";
import { doesChecklist } from "@/lib/checklist";

export async function GET() {
  const { user, res } = await requireUser();
  if (res) return res;
  // The group shown and used is always the one team group set by the admin.
  const s = await getSettings();
  return json({ user: { ...safeUser(user), groupName: s.groupName, remindersOn: user.remindersOn, checklist: user.role === "ADMIN" || (await doesChecklist(user.id)) } });
}

// Each employee can turn their own report alarms on or off (only their own).
const Patch = z.object({ remindersOn: z.boolean() });
export async function PATCH(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  const u = await db.user.update({ where: { id: user.id }, data: { remindersOn: parsed.data.remindersOn } });
  return json({ remindersOn: u.remindersOn });
}
