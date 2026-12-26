import { betterAuth } from "better-auth";
import pg from "pg";

export function pool(connectionString) {
  return new pg.Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 15000,
  });
}

export function options(database, origin, secret) {
  return {
    database,
    baseURL: origin,
    secret,
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
    },
  };
}

export function accounts(env) {
  const db = pool(env.DATABASE_URL);
  db.on("error", () => console.error("Idle database connection lost"));
  const origin = new URL(env.RENDER_EXTERNAL_URL).origin;
  const auth = betterAuth(options(db, origin, env.BETTER_AUTH_SECRET));
  const json = (value, status = 200) => Response.json(value, { status });
  return async (path, req, body) => {
    if (
      req.method !== "POST" ||
      req.headers.origin !== origin ||
      req.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      return json(null, 403);
    let input;
    try {
      input = JSON.parse(body);
    } catch {
      return json(null, 400);
    }
    if (!input || typeof input !== "object") return json(null, 400);
    const headers = new Headers({
      origin,
      "content-type": "application/json",
      cookie: req.headers.cookie || "",
    });
    const action = path.split("/").at(-1);
    if (["login", "signup", "logout", "session"].includes(action)) {
      const route = {
        login: "sign-in/email",
        signup: "sign-up/email",
        logout: "sign-out",
        session: "get-session",
      }[action];
      const response = await auth.handler(
        new Request(origin + "/api/auth/" + route, {
          method: action === "session" ? "GET" : "POST",
          headers,
          body:
            action === "session"
              ? undefined
              : JSON.stringify({
                  name: "Branchline user",
                  email: input.email,
                  password: input.password,
                }),
        }),
      );
      const result = response.ok ? await response.json() : null;
      const user = result?.user;
      const out = json(
        user ? { id: user.id, email: user.email } : null,
        response.status,
      );
      for (const cookie of response.headers.getSetCookie())
        out.headers.append("set-cookie", cookie);
      return out;
    }
    const session = await auth.api.getSession({ headers });
    if (!session || input.owner !== session.user.id) return json(null, 401);
    const id = session.user.id;
    if (
      action === "list" &&
      Number.isSafeInteger(input.offset) &&
      input.offset >= 0
    )
      return json(
        (
          await db.query(
            "SELECT id,repo,question,answer,provider,created_at FROM branchline_chats WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET $2",
            [id, input.offset],
          )
        ).rows,
      );
    if (action === "delete" && /^[a-f0-9-]{36}$/.test(input.id)) {
      await db.query(
        "DELETE FROM branchline_chats WHERE user_id=$1 AND id=$2",
        [id, input.id],
      );
      return json(null);
    }
    if (
      action === "save" &&
      ["repo", "question", "answer", "provider"].every(
        (k) => typeof input[k] === "string",
      )
    ) {
      await db.query(
        "INSERT INTO branchline_chats(user_id,repo,question,answer,provider) VALUES($1,$2,$3,$4,$5)",
        [id, input.repo, input.question, input.answer, input.provider],
      );
      return json(null);
    }
    return json(null, 400);
  };
}
