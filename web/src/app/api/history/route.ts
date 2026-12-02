// Report history grouped by day: each day has a Morning, Mid-day and End-of-day report.
// Employees see only their own history. Admins can pass ?userId= to see anyone's.
//   GET /api/history?userId=...&before=YYYY-MM-DD&days=14
import { db, getSettings, keepFrom, tidyReports } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";
import { nowInZone } from "@/lib/time";

export const dynamic = "force-dynamic";

const SLOTS = ["START", "MID", "END"] as const;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const isSunday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay() === 0;

export async function GET(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const url = new URL(req.url);

  let userId = user.id;
  const asked = url.searchParams.get("userId");
  if (asked && asked !== user.id) {
    if (user.role !== "ADMIN") return fail("Admins only.", 403);
    userId = asked;
  }
  const person = await db.user.findUnique({ where: { id: userId } });
  if (!person) return fail("Employee not found.", 404);

  const s = await getSettings();
  await tidyReports(s);
  const today = nowInZone(s.timezone).day;
  const before = url.searchParams.get("before");
  const end = before && DAY_RE.test(before) ? addDays(before, -1) : today; // newest day shown
  const count = Math.min(60, Math.max(1, Number(url.searchParams.get("days")) || 14));
  const oldest = keepFrom(today); // only the last 30 days are kept
  const start = [addDays(end, -(count - 1)), oldest].sort().at(-1)!;

  const [reports, first] = await Promise.all([
    db.report.findMany({
      where: { userId, day: { gte: start, lte: end } },
      orderBy: { createdAt: "desc" },
      select: { id: true, slot: true, day: true, status: true, rawText: true, polishedText: true, finalMessage: true, groupName: true, error: true, createdAt: true, sentAt: true, scheduledFor: true },
    }),
    db.report.findFirst({ where: { userId }, orderBy: { day: "asc" }, select: { day: true } }),
  ]);
  const joined = person.createdAt.toISOString().slice(0, 10);
  const earliest = [first && first.day < joined ? first.day : joined, oldest].sort().at(-1)!;

  const days = [];
  for (let day = end; day >= start && day >= earliest; day = addDays(day, -1)) {
    const mine = reports.filter((r) => r.day === day);
    if (isSunday(day) && mine.length === 0) continue;
    const slots = Object.fromEntries(
      SLOTS.map((slot) => {
        const list = mine.filter((r) => r.slot === slot);
        // Best one per slot: SENT beats FAILED beats PENDING. Also keep how many tries/updates there were.
        const best = list.find((r) => r.status === "SENT") ?? list.find((r) => r.status === "SCHEDULED") ?? list.find((r) => r.status === "FAILED") ?? list[0] ?? null;
        return [slot, best ? { ...best, attempts: list.length } : null];
      })
    );
    const sent = SLOTS.filter((x) => slots[x]?.status === "SENT").length;
    days.push({ day, isToday: day === today, sent, slots });
  }

  return json({
    user: { id: person.id, name: person.name, groupName: person.groupName },
    days,
    nextBefore: start > earliest ? start : null, // pass as ?before= to load older days
  });
}
