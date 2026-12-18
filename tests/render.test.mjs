import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { renderServer, limiter } from "../hosted/render.mjs";

test("limits apply per client and globally across rolling intervals", () => {
  const allow = limiter(1, 2, 3);
  assert.equal(allow("a", 0), true);
  assert.equal(allow("a", 1), false);
  assert.equal(allow("b", 2), true);
  assert.equal(allow("c", 3), false);
  assert.equal(allow("a", 60000), true);
  assert.equal(allow("c", 120000), false);
  assert.equal(allow("c", 3600000), true);
});

test("public Render app maps archives and serves Groq without login or exposing credentials", async (t) => {
  const origin = "https://test.onrender.com";
  const key = "server-only-fixture";
  const server = renderServer({
    GROQ_API_KEY: key,
    RENDER_EXTERNAL_URL: origin,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const request = globalThis.fetch;
  const post = (route, body, from = origin) =>
    request(base + "/api/" + route, {
      method: "POST",
      headers: { "content-type": "application/json", origin: from },
      body: JSON.stringify(body),
    });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url);
    if (url === "https://codeload.github.com/example/project/zip/HEAD")
      return new Response("zip");
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer " + key);
    return Response.json({
      choices: [{ message: { content: "Demo answer" } }],
    });
  });
  const demo = await (await request(base + "/api/demo")).json();
  assert.equal(demo.default_provider, "groq");
  assert.ok(!JSON.stringify(demo).includes(key));
  assert.equal((await request(base + "/healthz")).status, 200);
  assert.equal((await request(base + "/.env")).status, 404);
  const zip = await post("archive", {
    url: "https://github.com/example/project",
  });
  assert.equal(zip.headers.get("x-repository"), "example/project");
  assert.equal(await zip.text(), "zip");
  const question = {
    question: "What is this repo?",
    facts: "docs",
    excerpts: [],
  };
  assert.equal(
    (await post("groq", question, "https://example.org")).status,
    403,
  );
  assert.equal(
    (await post("groq", { question: "x".repeat(70000) })).status,
    413,
  );
  for (let i = 0; i < 5; i++)
    assert.deepEqual(await (await post("groq", question)).json(), {
      answer: "Demo answer",
    });
  assert.equal((await post("groq", question)).status, 429);
  assert.equal(calls.length, 6);
});
