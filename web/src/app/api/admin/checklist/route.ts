import { z } from "zod";
import { fail, json, requireAdmin } from "@/lib/api";
import { db, getSettings } from "@/lib/db";
import { nowInZone } from "@/lib/time";
import { checklistHistory, DEFAULT_CHECKLIST, getChecklistSetup } from "@/lib/checklist";

// Admin: who does the checklist, the list itself, and (with ?userId=) that person's last 30 days.
export async function GET(req: Request) {
  const { res } = await requireAdmin();
  if (res) return res;
  const setup = await getChecklistSetup();
  const userId = new URL(req.url).searchParams.get("userId");
  const today = nowInZone((await getSettings()).timezone).day;
  const history = userId ? await checklistHistory(userId, today) : [];
  return json({ ...setup, defaults: DEFAULT_CHECKLIST, today, history });
}

const Put = z.object({
  userIds: z.array(z.string()).max(1, "The checklist is done by one employee."), // one employee (or nobody)
  items: z.array(z.string().trim().min(1).max(80)).min(1, "Add at least one thing to check.").max(40),
});

export async function PUT(req: Request) {
  const { res } = await requireAdmin();
  if (res) return res;
  const parsed = Put.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const items = [...new Set(parsed.data.items)];
  const data = { userIds: JSON.stringify([...new Set(parsed.data.userIds)]), items: JSON.stringify(items) };
  await db.checklistSetup.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  return json({ ok: true });
}
