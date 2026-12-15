import { z } from "zod";
import { fail, json, requireUser } from "@/lib/api";
import { addChecklistItem, getChecklistSetup } from "@/lib/checklist";

const Add = z.object({ item: z.string().trim().min(1, "Type what to check.").max(80, "Keep it short (80 letters at most).") });

// The checklist person (or an admin) adds one more thing to check. Only admins can remove things (Admin → Checklist).
export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const setup = await getChecklistSetup();
  if (user.role !== "ADMIN" && !setup.userIds.includes(user.id)) return fail("The daily checklist isn't assigned to you.", 403);
  const parsed = Add.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  try {
    const r = await addChecklistItem(parsed.data.item);
    if (!r.added) return fail("That's already on the list.");
    return json({ items: r.items }, 201);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not add it.");
  }
}
