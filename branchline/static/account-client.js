import { AuthClient } from "./supabase-auth.js";
import { projectUrl, publishableKey } from "./account-config.js";

export function createClient(config = { projectUrl, publishableKey }) {
  const { projectUrl: endpoint, publishableKey: key } = config;
  if (!endpoint || !key) return null;
  const auth = new AuthClient({
    url: endpoint + "/auth/v1",
    headers: { apikey: key },
    storageKey: "branchline.account." + new URL(endpoint).hostname,
    detectSessionInUrl: false,
    flowType: "pkce",
  });
  async function request(id, method, query = "", body) {
    const {
      data: { session },
    } = await auth.getSession();
    if (!id || session?.user.id !== id) throw new Error("Session changed");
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
  return { auth, request };
}
