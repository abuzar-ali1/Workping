import { z } from "zod";
import { fail, json, requireUser } from "@/lib/api";
import { db, getSettings } from "@/lib/db";
import { nowInZone } from "@/lib/time";
import { checklistHistory, getChecklistSetup } from "@/lib/checklist";

// The checklist for the person it's assigned to: today's list, whether today is done, and the last 30 days.
export async function GET() {
  const { user, res } = await requireUser();
  if (res) return res;
  const setup = await getChecklistSetup();
  if (!setup.userIds.includes(user.id)) return json({ assigned: false });
  const s = await getSettings();
  const today = nowInZone(s.timezone).day;
  const history = await checklistHistory(user.id, today);
  return json({ assigned: true, today, items: setup.items, history });
}

const Submit = z.object({
  results: z.array(z.object({ item: z.string(), ok: z.boolean(), note: z.string().max(300).default("") })).min(1),
  note: z.string().max(500).default(""),
});

// Submit today's checklist (once a day; it can't be changed afterwards).
export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const setup = await getChecklistSetup();
  if (!setup.userIds.includes(user.id)) return fail("The daily checklist isn't assigned to you.", 403);
  const parsed = Submit.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Please answer every item.");
  const answers = new Map(parsed.data.results.map((r) => [r.item, r]));
  const missing = setup.items.filter((i) => !answers.has(i));
  if (missing.length) return fail(`Please answer: ${missing.join(", ")}.`);
  const results = setup.items.map((item) => {
    const a = answers.get(item)!;
    return { item, ok: a.ok, note: a.ok ? "" : a.note.trim() };
  });
  const day = nowInZone((await getSettings()).timezone).day;
  if (await db.checklistEntry.findUnique({ where: { userId_day: { userId: user.id, day } } }))
    return fail("Today's checklist is already submitted.", 409);
  await db.checklistEntry.create({ data: { userId: user.id, day, results: JSON.stringify(results), note: parsed.data.note.trim() } });
  return json({ ok: true }, 201);
}
