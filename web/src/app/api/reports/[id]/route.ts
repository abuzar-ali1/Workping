import { z } from "zod";
import { db, getSettings } from "@/lib/db";
import { closedMessage, nowInZone, openSlot, type Slot } from "@/lib/time";
import { fail, json, requireUser } from "@/lib/api";
import { autoOn, planFromMorning } from "@/lib/tasks";

const Body = z.object({
  status: z.enum(["SENT", "FAILED"]),
  error: z.string().max(500).optional(),
  // When it really went out (the extension sends this if it could only tell WorkPing later, e.g. after the internet came back).
  sentAt: z.string().datetime().optional(),
});

// The web app reports back whether the extension managed to send the message.
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user, res } = await requireUser();
  if (res) return res;
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");

  const report = await db.report.findUnique({ where: { id } });
  if (!report || report.userId !== user.id) return fail("Report not found.", 404);

  // The real send time: never in the future, never before the report was written.
  let sentAt = new Date();
  if (parsed.data.sentAt) {
    const t = new Date(parsed.data.sentAt);
    if (t.getTime() < sentAt.getTime() && t.getTime() >= report.createdAt.getTime() - 60 * 1000) sentAt = t;
  }

  if (parsed.data.status === "SENT") {
    const s = await getSettings();
    // Checked at the moment it was sent, so a report that went out in time still counts if WorkPing hears about it late.
    const at = nowInZone(s.timezone, sentAt);
    const fresh = sentAt.getTime() - report.createdAt.getTime() < 15 * 60 * 1000;
    const stillOpen = report.day === at.day && openSlot(s, at.minutes) === report.slot;
    if (!fresh && !stillOpen) return fail(closedMessage(report.slot as Slot, s), 409);
  }

  const updated = await db.report.update({
    where: { id },
    data: {
      status: parsed.data.status,
      error: parsed.data.error ?? "",
      sentAt: parsed.data.status === "SENT" ? sentAt : null,
    },
  });
  if (updated.status === "SENT") {
    // Sent: any other report waiting for this slot today (e.g. an auto report) is no longer needed.
    await db.report.deleteMany({ where: { userId: user.id, day: updated.day, slot: updated.slot, status: "SCHEDULED", id: { not: id } } });
    // Morning report sent with auto reports on: make today's task list and schedule mid-day / end of day.
    if (updated.slot === "START" && autoOn(user)) await planFromMorning(user, updated.polishedText, updated.day).catch((e) => console.error("auto tasks", e));
  }
  return json({ report: updated });
}

// Cancel one of your own scheduled reports (only while it is still waiting to be sent).
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user, res } = await requireUser();
  if (res) return res;
  const { id } = await ctx.params;
  const { count } = await db.report.deleteMany({ where: { id, userId: user.id, status: "SCHEDULED" } });
  if (!count) return fail("This scheduled report was already sent or cancelled.", 404);
  return json({ ok: true });
}
