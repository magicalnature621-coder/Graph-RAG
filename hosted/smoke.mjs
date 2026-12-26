import { renderServer } from "./render.mjs";
import { pool } from "./accounts.mjs";
import { randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { once } from "node:events";

const origin = process.env.TEST_ORIGIN || "https://test.onrender.com";
const server = process.env.TEST_ORIGIN
  ? null
  : renderServer({
      DATABASE_URL: process.env.DATABASE_URL,
      RENDER_EXTERNAL_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    });
if (server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
}
const base = server ? "http://127.0.0.1:" + server.address().port : origin;
const run = randomUUID();
const emails = [1, 2].map((i) => "smoke-" + run + i + "@example.com");
const db = pool(process.env.DATABASE_URL);
const password = randomBytes(30).toString("hex");
let cookie = "";
async function post(action, data = {}, status = 200, from = origin) {
  const res = await fetch(base + "/api/account/" + action, {
    method: "POST",
    headers: { cookie, origin: from, "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  console.log(action, res.status);
  assert.equal(res.status, status);
  if (res.headers.getSetCookie().length)
    cookie = res.headers
      .getSetCookie()
      .map((x) => x.split(";")[0])
      .join("; ");
  return res.json();
}
try {
  assert.equal(await post("session"), null);
  await post("signup", {}, 403, "https://wrong.example");
  const a = await post("signup", { email: emails[0], password });
  assert.equal((await post("session")).id, a.id);
  const payload = {
    owner: a.id,
    repo: "demo",
    provider: "graph",
    question: "test",
    answer: "Hello",
  };
  await post("save", payload);
  const [row] = await post("list", { owner: a.id, offset: 0 });
  assert.equal(row.answer, "Hello");
  await post("logout");
  assert.equal(await post("session"), null);
  await post("list", { owner: a.id, offset: 0 }, 401);
  const b = await post("signup", { email: emails[1], password });
  await post("list", { owner: a.id, offset: 0 }, 401);
  assert.deepEqual(await post("list", { owner: b.id, offset: 0 }), []);
  await post("delete", { owner: b.id, id: row.id });
  await post("logout");
  assert.equal((await post("login", { email: emails[0], password })).id, a.id);
  assert.equal((await post("list", { owner: a.id, offset: 0 }))[0].id, row.id);
  await post("delete", { owner: a.id, id: row.id });
  assert.deepEqual(await post("list", { owner: a.id, offset: 0 }), []);
  await post("logout");
  console.log("PASS");
} finally {
  server?.close();
  console.log(
    "Test users cleaned:",
    (await db.query('delete from "user" where email=any($1)', [emails]))
      .rowCount,
  );
  await db.end();
}
