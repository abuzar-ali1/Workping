// One-time setup of the ONLINE database (Supabase):
//   1. creates the tables there
//   2. copies everything from this computer: settings, admins, employees (with their passwords) and all report history
// Safe to run again: rows that are already online are left as they are.
//
// Run with:  npm run go-online
// Needs ONLINE_DATABASE_URL and ONLINE_DIRECT_URL in .env (see .env.example).
// Stop the local WorkPing server first (close the "Start WorkPing" window), or Windows may lock Prisma's files.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PG_SCHEMA = "prisma/schema.postgres.prisma";
const ONLINE = process.env.ONLINE_DATABASE_URL;
const DIRECT = process.env.ONLINE_DIRECT_URL;

function stop(msg) {
  console.error("\n❌ " + msg + "\n");
  process.exit(1);
}
function run(cmd, env = {}) {
  console.log("   > " + cmd);
  execSync(cmd, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
}

if (!ONLINE || !DIRECT) stop("Put ONLINE_DATABASE_URL and ONLINE_DIRECT_URL (from Supabase → Connect) in web/.env first.");
if (!/^postgres(ql)?:\/\//.test(ONLINE) || !/^postgres(ql)?:\/\//.test(DIRECT)) stop("The ONLINE_ addresses must start with postgresql://");
if (ONLINE.includes("[YOUR-PASSWORD]") || DIRECT.includes("[YOUR-PASSWORD]")) stop("Replace [YOUR-PASSWORD] in the ONLINE_ addresses with your Supabase database password.");

const localFile = resolve(root, "prisma", (process.env.DATABASE_URL || "file:./dev.db").replace(/^file:/, ""));
const pgEnv = { DATABASE_URL: ONLINE, DIRECT_URL: DIRECT };

if (process.argv.includes("--copy")) {
  await copyData();
  process.exit(0);
}

let pgGenerated = false;
try {
  console.log("\n1/3  Creating the tables in Supabase…");
  run("node scripts/db-schema.mjs");
  try {
    run(`npx prisma generate --schema ${PG_SCHEMA}`);
  } catch {
    stop('Could not prepare Prisma. Close the "Start WorkPing" window (the local server) and run this again.');
  }
  pgGenerated = true;
  run(`npx prisma db push --schema ${PG_SCHEMA} --skip-generate`, pgEnv);

  console.log("\n2/3  Copying your data online…");
  // Runs in its own process: on Windows, a process that loaded Prisma keeps its engine file locked,
  // which would stop step 3 from switching this computer back to the local database.
  run("node --no-warnings scripts/go-online.mjs --copy");
  console.log("\n✅ The online database is ready. Next: deploy on Vercel (see README → Going live).");
} finally {
  if (pgGenerated) {
    console.log("\n3/3  Switching this computer back to its local database…");
    try {
      run("npx prisma generate");
    } catch {
      console.error('   Could not switch back. Run "npx prisma generate" in the web folder before starting WorkPing again.');
    }
  }
}

// Step 2 (run as: node scripts/go-online.mjs --copy, after the Postgres Prisma client was generated).
async function copyData() {
  const require = createRequire(import.meta.url);
  const { PrismaClient } = require("@prisma/client");
  const online = new PrismaClient({ datasourceUrl: ONLINE });

  if (!existsSync(localFile)) {
    console.log("   No local database found – creating the admin accounts from SEED_ADMINS instead.");
    await online.$disconnect();
    run("node prisma/seed.mjs", pgEnv);
  } else {
    const { DatabaseSync } = await import("node:sqlite");
    const local = new DatabaseSync(localFile, { readOnly: true });
    const all = (t) => local.prepare(`SELECT * FROM "${t}"`).all();
    const date = (v) => (v == null ? null : new Date(typeof v === "number" ? v : Date.parse(v)));

    const settings = all("Settings")[0];
    if (settings) {
      const { autoSend, ...rest } = settings;
      delete rest.id;
      const data = { ...rest, autoSend: !!autoSend };
      await online.settings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
      console.log("   ✓ Settings");
    }

    const users = all("User").map((u) => ({ ...u, active: !!u.active, createdAt: date(u.createdAt) }));
    const u = await online.user.createMany({ data: users, skipDuplicates: true });
    console.log(`   ✓ People: ${u.count} copied (${users.length - u.count} were already online)`);

    const reports = all("Report").map((r) => ({ ...r, createdAt: date(r.createdAt), sentAt: date(r.sentAt) }));
    const r = await online.report.createMany({ data: reports, skipDuplicates: true });
    console.log(`   ✓ Reports: ${r.count} copied (${reports.length - r.count} were already online)`);

    local.close();
    await online.$disconnect();
  }
}
