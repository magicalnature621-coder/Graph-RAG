export function createClient() {
  let notify;
  const channel =
    typeof BroadcastChannel === "function"
      ? new BroadcastChannel("branchline.session")
      : null;
  async function call(action, payload = {}) {
    const res = await fetch("/api/account/" + action, {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      if (res.status === 401) refresh();
      throw Object.assign(
        new Error(
          "Unable to complete request. Check your details and try again.",
        ),
        { status: res.status },
      );
    }
    return res.json();
  }
  let version = 0;
  async function refresh() {
    const current = ++version;
    try {
      const user = await call("session");
      if (current === version) notify(null, user ? { user } : null);
    } catch {
      if (current === version) notify(null, null);
    }
  }
  async function change(action, input) {
    const user = await call(action, input);
    version++;
    const session = user ? { user } : null;
    notify(null, session);
    channel?.postMessage("refresh");
    return { data: { session } };
  }
  return {
    auth: {
      onAuthStateChange(fn) {
        notify = fn;
        if (channel) channel.onmessage = refresh;
        window.addEventListener("focus", refresh);
        refresh();
      },
      signUp: (data) => change("signup", data),
      signInWithPassword: (data) => change("login", data),
      signOut: () => change("logout"),
    },
    request(owner, method, query, body) {
      if (method === "POST") return call("save", { ...body, owner });
      const params = new URLSearchParams(query);
      if (method === "DELETE")
        return call("delete", { owner, id: params.get("id").slice(3) });
      return call("list", { owner, offset: Number(params.get("offset")) });
    },
  };
}
