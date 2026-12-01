// Runs the production version of WorkPing on this computer, connected to the ONLINE (Supabase) database –
// the same way it runs on Vercel. Use it to test before deploying.
//   npm run try-online      → open http://localhost:3100
// Press Ctrl+C to stop; this computer then switches back to its local database by itself.
// Note: anything you do here (logins, reports, settings) changes the REAL online data.
import { spawn, execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { ONLINE_DATABASE_URL, ONLINE_DIRECT_URL } = process.env;
if (!ONLINE_DATABASE_URL || !ONLINE_DIRECT_URL) {
  console.error("\n❌ Put ONLINE_DATABASE_URL and ONLINE_DIRECT_URL in .env first (see README → Going live).\n");
  process.exit(1);
}
const PORT = process.env.PORT || "3100";
const env = {
  ...process.env,
  DATABASE_URL: ONLINE_DATABASE_URL,
  DIRECT_URL: ONLINE_DIRECT_URL,
  NEXT_DIST_DIR: ".next-online", // keep apart from the local dev server's build files
  NODE_ENV: "production",
};
const sh = (cmd) => execSync(cmd, { cwd: root, stdio: "inherit", env });

let restored = false;
function restoreLocal() {
  if (restored) return;
  restored = true;
  console.log("\nSwitching this computer back to its local database…");
  try {
    execSync("npx prisma generate", { cwd: root, stdio: "inherit" });
  } catch {
    console.error('Could not switch back. Run "npx prisma generate" in the web folder before starting WorkPing again.');
  }
}

try {
  sh("node scripts/db-schema.mjs");
  sh("npx prisma generate --schema prisma/schema.postgres.prisma");
  sh("npx next build");
} catch {
  restoreLocal();
  process.exit(1);
}

console.log(`\n▶ WorkPing (online database) is running at http://localhost:${PORT}  – press Ctrl+C to stop.\n`);
const server = spawn(process.execPath, [join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", PORT], { cwd: root, stdio: "inherit", env });
const stop = () => server.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => {
  restoreLocal();
  process.exit(code ?? 0);
});
