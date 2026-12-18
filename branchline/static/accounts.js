import { AuthClient } from "./supabase-auth.js";
import { projectUrl, publishableKey } from "./account-config.js";
import { formatAnswer } from "./answers.js";

const $ = (id) => document.getElementById(id);
const put = (id, text) => ($(id).textContent = text);
const PAGE = 20;

export function initAccounts(
  reset,
  openRepo,
  config = { projectUrl, publishableKey },
) {
  const { projectUrl: endpoint, publishableKey: key } = config;
  const guest = { userId: () => null, save: () => {} };
  if (!endpoint || !key) return guest;
  const auth = new AuthClient({
    url: endpoint + "/auth/v1",
    headers: { apikey: key },
    storageKey: "branchline.account." + new URL(endpoint).hostname,
    detectSessionInUrl: false,
    flowType: "pkce",
  });
  const form = $("credentials"),
    dialog = $("account-dialog"),
    history = $("history-dialog");
  let user = null,
    signup = false,
    generation = 0,
    offset = 0,
    ready = false;
  const groups = new Map();
  const userId = () => user?.id ?? null;
  const status = (text) => {
    $("saved-status").hidden = false;
    put("saved-status", text);
  };
  function update(session) {
    const next = session?.user ?? null;
    if (ready && (next?.id ?? null) === userId()) return;
    if (ready) reset();
    window.requestAnimationFrame?.(() =>
      window.dispatchEvent(new window.Event("resize")),
    );
    ready = true;
    user = next;
    generation++;
    history.close();
    dialog.close();
    form.reset();
    groups.clear();
    $("entries").replaceChildren();
    put("history-user", "");
    put("history-message", "");
    $("account").hidden = false;
    $("signup").hidden = $("signin").hidden = !!user;
    $("history").hidden = $("signout").hidden = !user;
    status(
      user
        ? "Signed in · New answers save to your history."
        : "Guest · Log in to save new chats.",
    );
  }
  auth.onAuthStateChange((_event, session) => update(session));
  function mode(create) {
    signup = create;
    put("account-title", create ? "Create account" : "Welcome back");
    put("auth-submit", create ? "Sign up" : "Log in");
    put(
      "auth-copy",
      create
        ? "Use at least 10 characters. Questions and answers will be saved to your account."
        : "Log in to revisit your questions across repositories.",
    );
    put(
      "auth-switch",
      create ? "Already registered? Log in" : "Create an account",
    );
    $("password").value = "";
    $("password").minLength = create ? 10 : 1;
    $("password").autocomplete = create ? "new-password" : "current-password";
    put("auth-message", "");
    if (!dialog.open) dialog.showModal();
    $("email").focus();
  }
  $("signin").onclick = () => mode(false);
  $("signup").onclick = () => mode(true);
  $("auth-switch").onclick = () => mode(!signup);
  $("guest").onclick = () => dialog.close();
  for (const modal of [dialog, history])
    modal.querySelector(".close").onclick = () => modal.close();
  dialog.onclose = () => form.reset();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const create = signup;
    const credentials = {
      email: $("email").value.trim(),
      password: $("password").value,
    };
    $("auth-submit").disabled = $("auth-switch").disabled = true;
    put("auth-message", "Connecting…");
    try {
      const { data, error } = await (create
        ? auth.signUp(credentials)
        : auth.signInWithPassword(credentials));
      if (error) throw error;
      if (!data.session) {
        mode(false);
        put(
          "auth-message",
          "Check your email to confirm your address, then come back to log in.",
        );
      }
    } catch (err) {
      put(
        "auth-message",
        err.status === 429
          ? "Too many attempts. Please try again later."
          : create
            ? err.message
            : "Login failed. Check your email, password and email confirmation.",
      );
    } finally {
      $("auth-submit").disabled = $("auth-switch").disabled = false;
    }
  };
  $("signout").onclick = async () => {
    $("signout").disabled = true;
    try {
      const { error } = await auth.signOut({ scope: "local" });
      if (error) throw error;
    } catch {
      status("Could not log out. Check your connection and try again.");
    } finally {
      $("signout").disabled = false;
    }
  };
  async function request(id, method, query = "", body) {
    const {
      data: { session },
    } = await auth.getSession();
    if (!id || session?.user.id !== id || id !== userId())
      throw new Error("Session changed");
    const res = await fetch(endpoint + "/rest/v1/branchline_chats" + query, {
      method,
      cache: "no-store",
      headers: {
        apikey: key,
        Authorization: "Bearer " + session.access_token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error("History unavailable");
    return method === "GET" ? res.json() : null;
  }
  async function save(id, repo, question, result, provider) {
    if (!id || id !== userId()) return;
    const answer = result.mode === "graph" ? result.facts : result.answer;
    if (!answer) return;
    try {
      await request(id, "POST", "", {
        repo,
        question,
        answer,
        provider: result.mode === "generated" ? provider : "graph",
      });
      if (id === userId()) {
        status("Saved to chat history");
        if (history.open) load(true);
      }
    } catch {
      if (id === userId())
        status("Answer not saved. Check your connection or log in again.");
    }
  }
  function render(row, id) {
    const entry = document.createElement("details");
    const title = document.createElement("summary");
    const label = document.createElement("small");
    label.textContent =
      row.provider + " · " + new Date(row.created_at).toLocaleString();
    title.append(label, document.createTextNode(row.question));
    const content = document.createElement("div");
    formatAnswer(content, row.answer);
    const open = document.createElement("button");
    open.textContent = "Map repository";
    open.onclick = () => {
      history.close();
      openRepo(row.repo);
    };
    const remove = document.createElement("button");
    remove.textContent = "Delete";
    remove.onclick = async () => {
      if (!confirm("Delete this question and answer from your history?"))
        return;
      remove.disabled = true;
      try {
        await request(id, "DELETE", "?id=eq." + encodeURIComponent(row.id));
        if (id === userId()) load(true);
      } catch {
        put("history-message", "Could not delete this chat. Try again.");
        remove.disabled = false;
      }
    };
    entry.append(title, content, open, remove);
    if (!groups.has(row.repo)) {
      const group = document.createElement("div");
      const heading = document.createElement("h3");
      heading.textContent = row.repo;
      group.append(heading);
      groups.set(row.repo, group);
      $("entries").append(group);
    }
    groups.get(row.repo).append(entry);
  }
  async function load(restart) {
    const id = userId(),
      current = ++generation;
    if (restart) {
      offset = 0;
      groups.clear();
      $("entries").replaceChildren();
    }
    $("history-more").hidden = true;
    put("history-message", "Loading…");
    try {
      const rows = await request(
        id,
        "GET",
        "?select=id,repo,question,answer,provider,created_at&order=created_at.desc,id.desc&limit=" +
          (PAGE + 1) +
          "&offset=" +
          offset,
      );
      if (current !== generation || id !== userId() || !history.open) return;
      rows.slice(0, PAGE).forEach((row) => render(row, id));
      offset += Math.min(rows.length, PAGE);
      put(
        "history-message",
        offset ? "" : "No saved chats yet. Ask a question to get started.",
      );
      $("history-more").hidden = rows.length <= PAGE;
    } catch {
      if (current === generation)
        put(
          "history-message",
          "Could not load your chats. Reopen history to try again.",
        );
    }
  }
  $("history").onclick = () => {
    put("history-user", user.email);
    history.showModal();
    load(true);
  };
  $("history-more").onclick = () => load(false);
  return { userId, save };
}
