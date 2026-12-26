import { getMigrations } from "better-auth/db/migration";
import { pool, options } from "./accounts.mjs";
import { readFile } from "node:fs/promises";
if (!process.env.DATABASE_URL) throw Error("Set direct DATABASE_URL");
const db = pool(process.env.DATABASE_URL);
try {
  const plan = await getMigrations(options(db, "http://localhost", undefined));
  if (plan.unsafeChanges.length || plan.schemaProblems.length)
    throw Error("Review schema first");
  await plan.runMigrations();
  await db.query(
    await readFile(new URL("../accounts/neon.sql", import.meta.url), "utf8"),
  );
  console.log("Migration complete");
} finally {
  await db.end();
}
