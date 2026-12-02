import { z } from "zod";
import { db, getSettings } from "@/lib/db";
import { closedMessage, nowInZone, openSlot, type Slot } from "@/lib/time";
import { fail, json, requireUser } from "@/lib/api";

const Body = z.object({
  status: z.enum(["SENT", "FAILED"]),
  error: z.string().max(500).optional(),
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

  if (parsed.data.status === "SENT") {
    const s = await getSettings();
    const { day } = nowInZone(s.timezone);
    const fresh = Date.now() - report.createdAt.getTime() < 15 * 60 * 1000;
    const stillOpen = report.day === day && openSlot(s) === report.slot;
    if (!fresh && !stillOpen) return fail(closedMessage(report.slot as Slot, s), 409);
  }

  const updated = await db.report.update({
    where: { id },
    data: {
      status: parsed.data.status,
      error: parsed.data.error ?? "",
      sentAt: parsed.data.status === "SENT" ? new Date() : null,
    },
  });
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
