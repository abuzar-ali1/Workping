import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { safeUser } from "@/lib/auth";
import { fail, json, requireAdmin } from "@/lib/api";
import { getChecklistSetup, setChecklistAccess } from "@/lib/checklist";

const Create = z.object({
  name: z.string().trim().min(1, "Name is required."),
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  role: z.enum(["ADMIN", "EMPLOYEE"]).default("EMPLOYEE"),
  checklist: z.boolean().default(false), // can use the daily office checklist
  autoReports: z.boolean().default(false), // auto mid-day / end-of-day reports from the morning tasks
});

export async function GET() {
  const { res } = await requireAdmin();
  if (res) return res;
  const users = await db.user.findMany({ orderBy: [{ role: "asc" }, { name: "asc" }] });
  const access = await getChecklistSetup().then((s) => s.userIds, () => [] as string[]);
  return json({ users: users.map((u) => ({ ...safeUser(u), checklist: access.includes(u.id), autoReports: u.autoTasksAllowed })) });
}

export async function POST(req: Request) {
  const { res } = await requireAdmin();
  if (res) return res;
  const parsed = Create.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const d = parsed.data;
  if (await db.user.findUnique({ where: { email: d.email } })) return fail("That email is already used.");
  const user = await db.user.create({
    data: {
      name: d.name,
      email: d.email,
      role: d.role,
      passwordHash: await bcrypt.hash(d.password, 10),
      autoTasksAllowed: d.autoReports,
      autoTasks: d.autoReports,
    },
  });
  if (d.checklist) await setChecklistAccess(user.id, true);
  return json({ user: { ...safeUser(user), checklist: d.checklist, autoReports: d.autoReports } }, 201);
}
