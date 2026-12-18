import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { setTimeout as delay } from "node:timers/promises";
import { initAccounts } from "../branchline/static/accounts.js";

test("guest, sign up, saved answers, log out, session isolation, reload history and delete", async (t) => {
  const dom = new JSDOM(
    await readFile(
      new URL("../branchline/static/index.html", import.meta.url),
      "utf8",
    ),
    { url: "https://example.org/" },
  );
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  globalThis.localStorage = window.localStorage;
  globalThis.BroadcastChannel = undefined;
  globalThis.confirm = () => true;
  const $ = (id) => document.getElementById(id);
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.close = () => {
      dialog.open = false;
    };
    dialog.showModal = () => {
      dialog.open = true;
    };
  }
  const records = new Map();
  const api = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const path = new URL(url).pathname;
    api.push(path);
    if (path.endsWith("/signup") || path.endsWith("/token")) {
      const { email } = JSON.parse(opts.body);
      return Response.json({
        user: { id: email, email },
        access_token: email,
        expires_in: 3600,
        refresh_token: "fixture",
        token_type: "bearer",
      });
    }
    if (path.endsWith("/logout")) return new Response(null, { status: 204 });
    assert.equal(path, "/rest/v1/branchline_chats");
    const id = opts.headers.Authorization;
    if (opts.method === "POST") {
      const record = JSON.parse(opts.body);
      assert.equal(record.user_id, undefined);
      records.set(id, [
        { ...record, created_at: new Date().toISOString(), id: "one" },
      ]);
    } else if (opts.method === "DELETE") records.delete(id);
    return Response.json(records.get(id) || []);
  });
  const until = async (condition) => {
    for (let i = 0; i < 100; i++) {
      if (condition()) return;
      await delay(10);
    }
    throw new Error(
      "Timed out " +
        $("auth-message").textContent +
        " " +
        $("history-message").textContent,
    );
  };
  const account = initAccounts(
    () => {},
    () => {},
    { projectUrl: "https://example.supabase.co", publishableKey: "fixture" },
  );
  await until(() => !$("account").hidden);
  const save = () =>
    account.save(
      account.userId(),
      "org/repo",
      "question",
      {
        mode: "generated",
        answer: "**Saved** answer <script>alert(1)</script>",
      },
      "groq",
    );
  await save();
  assert.equal(api.length, 0);
  async function login(button, email) {
    $(button).click();
    $("email").value = email;
    $("password").value = "example-only-12345";
    await $("credentials").onsubmit({ preventDefault() {} });
    await until(() => account.userId() === email);
  }
  await login("signup", "one@example.com");
  await save();
  $("history").click();
  await until(() => $("entries").children.length === 1);
  assert.match($("entries").textContent, /Saved/);
  assert.equal($("entries").querySelector("script"), null);
  await $("signout").onclick();
  assert.equal(account.userId(), null);
  assert.equal($("entries").textContent, "");
  await login("signup", "two@example.com");
  $("history").click();
  await until(() => $("history-message").textContent.startsWith("No saved"));
  await $("signout").onclick();
  await login("signin", "one@example.com");
  $("history").click();
  await until(() => $("entries").children.length === 1);
  await $("entries").querySelector("button:last-child").onclick();
  await until(() => !records.size);
  await $("signout").onclick();
  dom.window.close();
});
