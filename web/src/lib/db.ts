import { PrismaClient } from "@prisma/client";
import { nowInZone, SLOT_ORDER, slotWindows, type ScheduleTimes } from "./time";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export async function getSettings() {
  // A plain read is one quick query; only the very first time (no settings row yet) do we create it.
  return (await db.settings.findUnique({ where: { id: 1 } })) ?? db.settings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
}

/** Reports are kept for this many days (today included). Older ones are deleted for good to keep the database small. */
export const KEEP_DAYS = 30;

/** The oldest day (YYYY-MM-DD) that is still kept, e.g. today 2026-12-31 → 2026-12-02. */
export function keepFrom(today: string) {
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - (KEEP_DAYS - 1))).toISOString().slice(0, 10);
}

let lastPrune = 0;
/** Deletes reports older than KEEP_DAYS. Runs at most once an hour per server, so it costs nothing on most requests. */
export async function pruneOldReports(s: ScheduleTimes, force = false) {
  if (!force && Date.now() - lastPrune < 60 * 60 * 1000) return 0;
  lastPrune = Date.now();
  const { count } = await db.report.deleteMany({ where: { day: { lt: keepFrom(nowInZone(s.timezone).day) } } });
  return count;
}

/** Housekeeping before reading reports: delete old ones and close scheduled ones that missed their window. */
export async function tidyReports(s: ScheduleTimes) {
  await pruneOldReports(s);
  await expireScheduled(s);
}

/** Scheduled reports whose window closed before they were sent (e.g. Chrome was closed) are marked as not sent. */
export async function expireScheduled(s: ScheduleTimes) {
  const { day, minutes } = nowInZone(s.timezone);
  const w = slotWindows(s);
  const closed = SLOT_ORDER.filter((x) => minutes >= w[x].close);
  await db.report.updateMany({
    where: { status: "SCHEDULED", OR: [{ day: { lt: day } }, { day, slot: { in: closed } }] },
    data: { status: "FAILED", error: "NOT_SENT_IN_TIME" },
  });
}
