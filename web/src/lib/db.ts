import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export async function getSettings() {
  // A plain read is one quick query; only the very first time (no settings row yet) do we create it.
  return (await db.settings.findUnique({ where: { id: 1 } })) ?? db.settings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
}
