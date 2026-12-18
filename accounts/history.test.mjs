import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("database denies guest access, ownership spoofing and cross-account reads and deletions", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  await db.exec(`
 create role anon;
 create role authenticated;
 create schema auth;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${a}'), ('${b}');
 create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
 grant usage on schema auth to authenticated;`);
  await db.exec(
    await readFile(new URL("./001_history.sql", import.meta.url), "utf8"),
  );
  await db.exec("set role anon");
  await assert.rejects(
    db.query("select * from branchline_chats"),
    /permission denied/,
  );
  const sql =
    "insert into branchline_chats (repo,question,answer,provider) values ('org/repo','Question','Answer','graph') returning id,user_id";
  await assert.rejects(db.query(sql), /permission denied/);
  await db.exec(`reset role; set role authenticated; set test.uid='${a}'`);
  const saved = (await db.query(sql)).rows[0];
  assert.equal(saved.user_id, a);
  await db.exec(`set test.uid='${b}'`);
  assert.equal(
    (await db.query("select * from branchline_chats")).rows.length,
    0,
  );
  assert.equal(
    (
      await db.query("delete from branchline_chats where id=$1 returning id", [
        saved.id,
      ])
    ).rows.length,
    0,
  );
  await assert.rejects(
    db.query(
      "insert into branchline_chats(user_id,repo,question,answer,provider) values ($1,'test','test','test','graph')",
      [a],
    ),
    /permission denied/,
  );
  await db.query(sql);
  await db.exec(`set test.uid='${a}'`);
  assert.deepEqual(
    (await db.query("delete from branchline_chats returning id")).rows,
    [{ id: saved.id }],
  );
  await db.exec("reset role");
  assert.deepEqual(
    (await db.query("select user_id from branchline_chats")).rows,
    [{ user_id: b }],
  );
});
