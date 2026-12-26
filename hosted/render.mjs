/** Render web service for the shared browser engine. No credentials are sent to the browser. */
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import worker from "../dist/server/index.js";

function reject(res, status, error) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify({ error }));
}

// Global ceilings remain effective when a client changes addresses.
export function limiter(perClient, perMinute, perHour) {
  const accepted = [];
  return (client, now = Date.now()) => {
    while (accepted.length && accepted[0].at <= now - 3600000) accepted.shift();
    if (accepted.length >= perHour) return false;
    const recent = accepted.filter((entry) => entry.at > now - 60000);
    if (
      recent.length >= perMinute ||
      recent.filter((entry) => entry.client === client).length >= perClient
    )
      return false;
    accepted.push({ client, at: now });
    return true;
  };
}

export function renderServer(config = {}) {
  const { GROQ_API_KEY, RENDER_EXTERNAL_URL } = config;
  const accountApi =
    config.DATABASE_URL &&
    config.BETTER_AUTH_SECRET &&
    import("./accounts.mjs").then(({ accounts }) => accounts(config));
  const allowLogin = limiter(10, 60, 600);
  const allowHistory = limiter(100, 500, 5000);
  const env = { GROQ_API_KEY, publicGroq: true };
  const allowGroq = limiter(5, 15, 120);
  const allowArchive = limiter(4, 15, 100);
  let active = 0;
  return createServer(async (req, res) => {
    if (!req.url.startsWith("/")) return reject(res, 400, "Invalid URL.");
    const url = new URL("http://localhost" + req.url);
    const path = url.pathname;
    if (!["GET", "POST"].includes(req.method))
      return reject(res, 405, "Method not allowed.");
    const accountRoute =
      /^\/api\/account\/(session|login|logout|signup|save|list|delete)$/.exec(
        path,
      );
    if (accountRoute && (!accountApi || req.method !== "POST"))
      return reject(res, 404, "Accounts unavailable.");
    const limit = accountRoute?.[1] === "save" ? 420000 : 65536;
    const limited = req.method === "POST" || path.startsWith("/runtime/");
    if (limited && active >= 12)
      return reject(res, 503, "Server busy. Try again shortly.");
    if (limited) active++;
    try {
      // Only forward content and browser-origin metadata, never client identity headers.
      const headers = new Headers();
      for (const key of ["content-type", "sec-fetch-site"]) {
        if (req.headers[key]) headers.set(key, req.headers[key]);
      }
      let body;
      if (req.method === "POST") {
        if (
          RENDER_EXTERNAL_URL &&
          req.headers.origin !== new URL(RENDER_EXTERNAL_URL).origin
        )
          return reject(
            res,
            403,
            "Open this service in your browser and try again.",
          );
        if (Number(req.headers["content-length"]) > limit)
          return reject(res, 413, "Request too large.");
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > limit) return reject(res, 413, "Request too large.");
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
        const client =
          req.headers["x-forwarded-for"]?.split(",")[0].trim().slice(0, 64) ||
          req.socket.remoteAddress;
        if (accountRoute) {
          const rate = ["login", "signup"].includes(accountRoute[1])
            ? allowLogin
            : allowHistory;
          if (!rate(client)) return reject(res, 429, "Try again later.");
          const result = await (await accountApi)(path, req, body);
          const cookies = result.headers.getSetCookie();
          if (cookies.length) res.setHeader("Set-Cookie", cookies);
          res.writeHead(result.status, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(await result.text());
          return;
        }
        const allow =
          path === "/api/groq"
            ? allowGroq
            : path === "/api/archive"
              ? allowArchive
              : null;
        if (allow && !allow(client)) {
          res.setHeader("Retry-After", "60");
          return reject(res, 429, "Request limit reached. Try again later.");
        }
      }
      const request = new Request(url, {
        method: req.method,
        headers,
        body,
        signal: AbortSignal.timeout(150000),
      });
      const response = await worker.fetch(request, env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) {
        let bytes = 0;
        await pipeline(
          Readable.fromWeb(response.body),
          async function* bounded(source) {
            for await (const chunk of source) {
              bytes += chunk.length;
              if (bytes > 100 * 1024 ** 2)
                throw new Error("Response exceeds archive limit.");
              yield chunk;
            }
          },
          res,
          { signal: request.signal },
        );
      } else res.end();
    } catch {
      if (res.headersSent) res.destroy();
      else reject(res, 502, "Could not complete the request.");
    } finally {
      if (limited) active--;
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.env.PORT || 10000);
  renderServer(process.env).listen(port, "0.0.0.0", () =>
    console.log("Branchline listening on port", port),
  );
}
