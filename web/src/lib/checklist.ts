// The daily office checklist (server side): who does it, what to check, and the last 30 days.
import { db, keepFrom } from "./db";

/** The built-in list (from the office notebook). The admin can change it in Admin → Checklist. */
export const DEFAULT_CHECKLIST = [
  "Windows clean",
  "Kitchen clean",
  "Tables clean",
  "Pots clean",
  "AC is off",
  "Office clean",
  "Internet / WiFi working",
  "Necessary items checked",
  "Water available",
  "Lights off",
];

export type ChecklistResult = { item: string; ok: boolean; note: string };
export type ChecklistDay = { day: string; results: ChecklistResult[]; note: string; at: string };

function list(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
  } catch {
    return [];
  }
}

export async function getChecklistSetup() {
  const row = (await db.checklistSetup.findUnique({ where: { id: 1 } })) ?? { userIds: "[]", items: "" };
  const items = list(row.items);
  return { userIds: list(row.userIds), items: items.length ? items : DEFAULT_CHECKLIST };
}

/** True if this person fills the checklist. Never throws (before the online database has the tables it's just false). */
export async function doesChecklist(userId: string) {
  try {
    return (await getChecklistSetup()).userIds.includes(userId);
  } catch {
    return false;
  }
}

/** The person's checklists for the last 30 days, newest first. Older ones are deleted for good. */
export async function checklistHistory(userId: string, today: string): Promise<ChecklistDay[]> {
  const from = keepFrom(today);
  await db.checklistEntry.deleteMany({ where: { day: { lt: from } } });
  const rows = await db.checklistEntry.findMany({ where: { userId, day: { gte: from } }, orderBy: { day: "desc" } });
  return rows.map((r) => {
    let results: ChecklistResult[] = [];
    try {
      results = JSON.parse(r.results);
    } catch {
      // unreadable row: show it empty
    }
    return { day: r.day, results, note: r.note, at: r.createdAt.toISOString() };
  });
}

/** Adds one thing to check (the checklist person or an admin can do this). Returns the new list. */
export async function addChecklistItem(item: string) {
  const setup = await getChecklistSetup();
  const clean = item.trim().replace(/\s+/g, " ");
  if (setup.items.some((i) => i.toLowerCase() === clean.toLowerCase())) return { items: setup.items, added: false };
  if (setup.items.length >= 40) throw new Error("The list is full (40 items).");
  const items = [...setup.items, clean];
  await db.checklistSetup.upsert({
    where: { id: 1 },
    update: { items: JSON.stringify(items) },
    create: { id: 1, userIds: JSON.stringify(setup.userIds), items: JSON.stringify(items) },
  });
  return { items, added: true };
}

/** Gives or takes away one person's checklist access (the tick on their account in Admin → Employees). */
export async function setChecklistAccess(userId: string, on: boolean) {
  const setup = await getChecklistSetup();
  const ids = on ? [...new Set([...setup.userIds, userId])] : setup.userIds.filter((x) => x !== userId);
  const row = await db.checklistSetup.findUnique({ where: { id: 1 } });
  await db.checklistSetup.upsert({
    where: { id: 1 },
    update: { userIds: JSON.stringify(ids) },
    create: { id: 1, userIds: JSON.stringify(ids), items: row?.items ?? "" },
  });
}
