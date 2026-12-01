// Creates the admin accounts and default settings.
// Run with: npm run seed
//
// Admins come from SEED_ADMINS in .env, in the form:
//   SEED_ADMINS="Full Name|email@company.com|password;Second Name|second@company.com|password"
// Existing accounts are left as they are (passwords are not reset).
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

const admins = (process.env.SEED_ADMINS || "")
  .split(";")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((entry) => {
    const [name, email, password] = entry.split("|").map((x) => (x || "").trim());
    return { name, email: email.toLowerCase(), password };
  });

if (admins.length === 0 || admins.some((a) => !a.name || !a.email || a.password.length < 8)) {
  console.error('Set SEED_ADMINS in .env, e.g. SEED_ADMINS="Name|email@company.com|password-8-chars"');
  process.exit(1);
}

await db.settings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });

for (const a of admins) {
  const existing = await db.user.findUnique({ where: { email: a.email } });
  if (existing) {
    if (existing.role !== "ADMIN") await db.user.update({ where: { id: existing.id }, data: { role: "ADMIN" } });
    console.log(`Admin ${a.email} already exists - kept.`);
    continue;
  }
  await db.user.create({
    data: { name: a.name, email: a.email, role: "ADMIN", passwordHash: await bcrypt.hash(a.password, 10) },
  });
  console.log(`Created admin: ${a.name} <${a.email}>`);
}

await db.$disconnect();
