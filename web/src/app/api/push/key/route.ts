// Public key the phone needs to turn on reminder notifications.
import { fail, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  if (!publicKey || !process.env.VAPID_PRIVATE_KEY) return fail("Reminder notifications are not set up on the server yet.", 503);
  return json({ publicKey });
}
