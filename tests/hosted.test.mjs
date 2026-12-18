import test from "node:test";
import assert from "node:assert/strict";
import worker from "../dist/server/index.js";

const env = { GROQ_API_KEY: "dummy-local-test-value" };
const post = (path, body, headers = {}) =>
  worker.fetch(
    new Request("https://example.com/api/" + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    env,
  );

test("hosted UI advertises configured models without exposing the key", async () => {
  const req = new Request("https://example.com/api/demo");
  const demo = await (await worker.fetch(req, env)).json();
  assert.equal(demo.default_provider, "groq");
  assert.ok(!JSON.stringify(demo).includes(env.GROQ_API_KEY));
  assert.equal(
    (await (await worker.fetch(req, {})).json()).default_provider,
    "graph",
  );
  for (const path of [
    "/.env",
    "/runtime/unknown",
    "/static/.env",
    "/api/other",
  ]) {
    const response = await worker.fetch(
      new Request("https://example.com" + path),
      env,
    );
    assert.equal(response.status, 404);
  }
});
test("reject untrusted archive targets and unauthenticated generation before fetching", async () => {
  for (const url of [
    "https://github.com.evil.com/u/p",
    "https://github.com/user/..",
    "file:///tmp/test",
    "https://github.com/x/y?ref=main",
  ]) {
    assert.equal((await post("archive", { url })).status, 400);
  }
  assert.equal((await post("groq", {})).status, 403);
  assert.equal(
    (
      await post(
        "groq",
        {},
        { "oai-authenticated-user-id": "demo", "sec-fetch-site": "cross-site" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await post(
        "groq",
        { question: "x".repeat(1001), facts: "", excerpts: [] },
        { "oai-authenticated-user-id": "demo" },
      )
    ).status,
    400,
  );
});
test("runtime downloads and Groq reject redirects without forwarding credentials", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options.redirect]);
    return Response.redirect("https://example.org/");
  });
  const runtime = await worker.fetch(
    new Request("https://example.com/runtime/pyodide.js"),
    env,
  );
  const model = await post(
    "groq",
    { question: "What imports this?", facts: "one file", excerpts: [] },
    { "oai-authenticated-user-id": "demo" },
  );
  assert.equal(runtime.status, 502);
  assert.equal(model.status, 502);
  assert.deepEqual(calls, [
    ["https://cdn.jsdelivr.net/npm/pyodide@0.29.3/pyodide.js", "manual"],
    ["https://api.groq.com/openai/v1/chat/completions", "manual"],
  ]);
});
