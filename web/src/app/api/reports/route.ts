import { z } from "zod";
import { db, tidyReports, getSettings } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";
import { buildWhatsAppMessage, closedMessage, nowInZone, openSlot, slotWindows, SLOT_LABEL, to12h, toMinutes, zonedTime } from "@/lib/time";

const Body = z.object({
  slot: z.enum(["START", "MID", "END"]),
  rawText: z.string().trim().min(1).max(4000),
  polishedText: z.string().trim().min(1, "The report is empty.").max(4000),
  // Optional HH:MM (company time zone, today): save it now and let the employee's Chrome extension send it then.
  sendAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a valid time.").optional(),
});

// Today's reports for the logged-in employee (the extension also reads this to send scheduled reports).
export async function GET() {
  const { user, res } = await requireUser();
  if (res) return res;
  const s = await getSettings();
  await tidyReports(s);
  const { day } = nowInZone(s.timezone);
  const reports = await db.report.findMany({
    where: { userId: user.id, day },
    orderBy: { createdAt: "desc" },
  });
  // remindersOn tells the Chrome extension whether this employee wants report alarms at all.
  return json({ day, reports, autoSend: s.autoSend, remindersOn: user.remindersOn });
}

// Create a report and return the exact WhatsApp message to send.
// With sendAt it is saved as SCHEDULED instead, and the extension sends it at that time.
export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");

  const s = await getSettings();
  // Everyone reports to the one team group the admin set; employees can't choose or change it.
  const groupName = s.groupName;
  if (!groupName) return fail("The team WhatsApp group is not set yet. Ask your admin to set it.");
  const { day, minutes } = nowInZone(s.timezone);
  const { slot, sendAt } = parsed.data;
  const w = slotWindows(s)[slot];

  if (sendAt) {
    // A scheduled report can be written before its window opens, but it must be sent inside the window.
    if (minutes >= w.close) return fail(closedMessage(slot, s, minutes), 409);
    const at = toMinutes(sendAt);
    if (at < w.open || at >= w.close) return fail(`Pick a time between ${to12h(w.openAt)} and ${to12h(w.closeAt)} for the ${SLOT_LABEL[slot]}.`);
    if (at <= minutes) return fail("Pick a time later than now.");
  } else if (openSlot(s, minutes) !== slot) {
    // Only the report whose time window is open right now can be sent immediately.
    return fail(closedMessage(slot, s, minutes), 409);
  }

  const finalMessage = buildWhatsAppMessage({ slot, day, body: parsed.data.polishedText });

  // Only one scheduled report per slot: a new one replaces the old one.
  if (sendAt) await db.report.deleteMany({ where: { userId: user.id, day, slot, status: "SCHEDULED" } });

  const report = await db.report.create({
    data: {
      userId: user.id,
      slot,
      day,
      rawText: parsed.data.rawText,
      polishedText: parsed.data.polishedText,
      finalMessage,
      groupName,
      ...(sendAt ? { status: "SCHEDULED", scheduledFor: zonedTime(day, sendAt, s.timezone) } : {}),
    },
  });

  return json({ id: report.id, message: finalMessage, groupName, autoSend: s.autoSend, scheduledFor: report.scheduledFor });
}
