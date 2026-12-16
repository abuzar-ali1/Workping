import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { safeUser } from "@/lib/auth";
import { fail, json, requireAdmin } from "@/lib/api";
import { setChecklistAccess } from "@/lib/checklist";
import { rescheduleToday } from "@/lib/tasks";

const Update = z.object({
  name: z.string().trim().min(1).optional(),
  role: z.enum(["ADMIN", "EMPLOYEE"]).optional(),
  active: z.boolean().optional(),
  password: z.string().min(8, "Password must be at least 8 characters.").optional(),
  checklist: z.boolean().optional(), // daily office checklist access
  autoReports: z.boolean().optional(), // auto mid-day / end-of-day reports access
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user: me, res } = await requireAdmin();
  if (res) return res;
  const { id } = await ctx.params;
  const parsed = Update.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  if (!(await db.user.findUnique({ where: { id } }))) return fail("Employee not found.", 404);
  const { password, checklist, autoReports, ...rest } = parsed.data;
  if (checklist !== undefined) await setChecklistAccess(id, checklist);
  if (id === me.id && (rest.role === "EMPLOYEE" || rest.active === false)) {
    return fail("You can't remove your own admin access.");
  }
  const user = await db.user.update({
    where: { id },
    data: {
      ...rest,
      ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}),
      // Giving access also turns the employee's own switch on (they can turn it off); taking it away turns it off.
      ...(autoReports !== undefined ? { autoTasksAllowed: autoReports, autoTasks: autoReports } : {}),
    },
  });
  if (autoReports !== undefined) await rescheduleToday(user);
  return json({ user: safeUser(user) });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user: me, res } = await requireAdmin();
  if (res) return res;
  const { id } = await ctx.params;
  if (id === me.id) return fail("You can't delete your own account.");
  const { count } = await db.user.deleteMany({ where: { id } });
  if (!count) return fail("Employee not found.", 404);
  await setChecklistAccess(id, false).catch(() => {});
  return json({ ok: true });
}
