import { z } from "zod";
import { fail, json, requireUser } from "@/lib/api";
import { polishReport, PolishError } from "@/lib/polish";
import { getSettings } from "@/lib/db";
import { closedMessage, nowInZone, slotWindows } from "@/lib/time";

const Body = z.object({
  text: z.string().trim().min(3, "Please write a bit more.").max(4000, "Report is too long."),
  slot: z.enum(["START", "MID", "END"]),
});

export async function POST(req: Request) {
  const { res } = await requireUser();
  if (res) return res;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const s = await getSettings();
  // Allowed while the report's window is open, or before it opens (to schedule it). Not after it closed.
  if (nowInZone(s.timezone).minutes >= slotWindows(s)[parsed.data.slot].close) return fail(closedMessage(parsed.data.slot, s), 409);
  try {
    const polished = await polishReport(parsed.data.text, parsed.data.slot);
    return json({ polished });
  } catch (err) {
    if (err instanceof PolishError) return fail(err.message, 502);
    console.error("polish failed", err);
    return fail("Something went wrong while polishing. Please try again.", 500);
  }
}
