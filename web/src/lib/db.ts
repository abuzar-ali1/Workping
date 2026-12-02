import { PrismaClient } from "@prisma/client";
import { nowInZone, SLOT_ORDER, slotWindows, type ScheduleTimes } from "./time";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export async function getSettings() {
  // A plain read is one quick query; only the very first time (no settings row yet) do we create it.
  return (await db.settings.findUnique({ where: { id: 1 } })) ?? db.settings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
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
