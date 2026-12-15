import { z } from "zod";
import { fail, json, requireUser } from "@/lib/api";
import { db, getSettings } from "@/lib/db";
import { nowInZone } from "@/lib/time";
import { checklistHistory, getChecklistSetup } from "@/lib/checklist";

// The checklist page. Someone with checklist access: today's list and their last 30 days.
// Admins: everyone with access, the list, and the chosen person's history (?userId=). Everyone else: nothing.
export async function GET(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const setup = await getChecklistSetup();
  const today = nowInZone((await getSettings()).timezone).day;
  if (setup.userIds.includes(user.id)) {
    return json({ role: "doer", today, items: setup.items, history: await checklistHistory(user.id, today) });
  }
  if (user.role === "ADMIN") {
    const doers = await db.user.findMany({ where: { id: { in: setup.userIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const wanted = new URL(req.url).searchParams.get("userId");
    const doer = doers.find((d) => d.id === wanted) ?? doers[0] ?? null;
    return json({ role: "admin", today, items: setup.items, doers, doer, history: doer ? await checklistHistory(doer.id, today) : [] });
  }
  return json({ role: "none" });
}

const Submit = z.object({
  results: z.array(z.object({ item: z.string(), ok: z.boolean() })),
  note: z.string().max(500).default(""),
});

// Save today's checklist: ticked = done, not ticked = not done / not available. Saving again replaces today's.
export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const setup = await getChecklistSetup();
  if (!setup.userIds.includes(user.id)) return fail("The daily checklist isn't assigned to you.", 403);
  const parsed = Submit.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  const done = new Set(parsed.data.results.filter((r) => r.ok).map((r) => r.item));
  const results = JSON.stringify(setup.items.map((item) => ({ item, ok: done.has(item), note: "" })));
  const day = nowInZone((await getSettings()).timezone).day;
  // createdAt is the time it was last saved (shown in the history).
  await db.checklistEntry.upsert({
    where: { userId_day: { userId: user.id, day } },
    update: { results, createdAt: new Date() },
    create: { userId: user.id, day, results },
  });
  return json({ ok: true });
}
