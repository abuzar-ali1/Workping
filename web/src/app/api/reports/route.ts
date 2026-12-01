import { z } from "zod";
import { db, getSettings } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";
import { buildWhatsAppMessage, closedMessage, nowInZone, openSlot } from "@/lib/time";

const Body = z.object({
  slot: z.enum(["START", "MID", "END"]),
  rawText: z.string().trim().min(1).max(4000),
  polishedText: z.string().trim().min(1, "The report is empty.").max(4000),
});

// Today's reports for the logged-in employee.
export async function GET() {
  const { user, res } = await requireUser();
  if (res) return res;
  const s = await getSettings();
  const { day } = nowInZone(s.timezone);
  const reports = await db.report.findMany({
    where: { userId: user.id, day },
    orderBy: { createdAt: "desc" },
  });
  return json({ day, reports });
}

// Create a report (status PENDING) and return the exact WhatsApp message to send.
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
  // Only the report whose time window is open right now can be sent.
  if (openSlot(s, minutes) !== parsed.data.slot) return fail(closedMessage(parsed.data.slot, s, minutes), 409);
  const finalMessage = buildWhatsAppMessage({
    slot: parsed.data.slot,
    name: user.name,
    day,
    body: parsed.data.polishedText,
  });

  const report = await db.report.create({
    data: {
      userId: user.id,
      slot: parsed.data.slot,
      day,
      rawText: parsed.data.rawText,
      polishedText: parsed.data.polishedText,
      finalMessage,
      groupName,
    },
  });

  return json({ id: report.id, message: finalMessage, groupName, autoSend: s.autoSend });
}
