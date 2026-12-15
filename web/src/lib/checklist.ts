// The daily office checklist (server side): who does it, what to check, and the last 30 days.
import { db, keepFrom } from "./db";

/** The built-in list: is each thing in the office clean / working? The admin can change it in Admin → Checklist. */
export const DEFAULT_CHECKLIST = [
  "Office clean",
  "Tables clean",
  "Windows clean",
  "Kitchen clean",
  "Pots clean",
  "Water filled in the filter",
  "Internet working",
  "Printer working",
  "AC working",
  "Lights working",
  "Necessary items available",
];

/** The first list. A saved list made only of these items is swapped for the new one above; single old names are renamed. */
const OLD_DEFAULT = ["Windows clean", "Kitchen clean", "Tables clean", "Pots clean", "AC is off", "Office clean", "Internet / WiFi working", "Necessary items checked", "Water available", "Lights off"];
const RENAMED: Record<string, string> = {
  "AC is off": "AC working",
  "Internet / WiFi working": "Internet working",
  "Necessary items checked": "Necessary items available",
  "Water available": "Water filled in the filter",
  "Lights off": "Lights working",
};
function upgrade(items: string[]) {
  if (items.every((i) => OLD_DEFAULT.includes(i))) return DEFAULT_CHECKLIST;
  return [...new Set(items.map((i) => RENAMED[i] ?? i))];
}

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
  return { userIds: list(row.userIds), items: items.length ? upgrade(items) : DEFAULT_CHECKLIST };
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
