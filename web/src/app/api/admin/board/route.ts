// Admin: who sent which report on a given day.
import { db, getSettings, keepFrom, tidyReports } from "@/lib/db";
import { json, requireAdmin } from "@/lib/api";
import { nowInZone } from "@/lib/time";

export async function GET(req: Request) {
  const { res } = await requireAdmin();
  if (res) return res;
  const s = await getSettings();
  await tidyReports(s);
  const url = new URL(req.url);
  const today = nowInZone(s.timezone).day;
  const day = url.searchParams.get("day") || today;

  const [users, reports] = await Promise.all([
    db.user.findMany({ where: { active: true, role: "EMPLOYEE" }, orderBy: { name: "asc" } }),
    db.report.findMany({ where: { day }, orderBy: { createdAt: "desc" } }),
  ]);

  const rows = users.map((u) => {
    const mine = reports.filter((r) => r.userId === u.id);
    // Best status per slot: SENT beats FAILED beats PENDING.
    const pick = (slot: string) => {
      const list = mine.filter((r) => r.slot === slot);
      return list.find((r) => r.status === "SENT") ?? list.find((r) => r.status === "SCHEDULED") ?? list.find((r) => r.status === "FAILED") ?? list[0] ?? null;
    };
    return {
      id: u.id,
      name: u.name,
      START: pick("START"),
      MID: pick("MID"),
      END: pick("END"),
    };
  });

  return json({ day, rows, groupName: s.groupName, oldest: keepFrom(today), today });
}
