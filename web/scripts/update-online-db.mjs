// Brings the ONLINE (Supabase) database up to date with prisma/schema.prisma – adds new tables/columns only.
// It does NOT copy or change any data (unlike "npm run go-online", which copies this computer's data online).
// Prisma stops by itself if a change would delete any data.
//
// Run with:  npm run update-online-db      (do this BEFORE pushing code that changes schema.prisma)
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { ONLINE_DATABASE_URL, ONLINE_DIRECT_URL } = process.env;
if (!ONLINE_DATABASE_URL || !ONLINE_DIRECT_URL) {
  console.error("\n❌ Put ONLINE_DATABASE_URL and ONLINE_DIRECT_URL in .env first (see README → Going live).\n");
  process.exit(1);
}
const run = (args, env = process.env) => execFileSync(process.execPath, args, { cwd: root, stdio: "inherit", env });

run([join(root, "scripts", "db-schema.mjs")]);
console.log("\nUpdating the online database (new columns only, no data is copied or deleted)…");
try {
  run([join(root, "node_modules", "prisma", "build", "index.js"), "db", "push", "--skip-generate", "--schema", "prisma/schema.postgres.prisma"], {
    ...process.env,
    DATABASE_URL: ONLINE_DATABASE_URL,
    DIRECT_URL: ONLINE_DIRECT_URL,
  });
  console.log("\n✅ The online database is up to date. You can push the code now.\n");
} catch {
  console.error("\n❌ Could not update the online database. Nothing was changed. Check the message above.\n");
  process.exit(1);
}
