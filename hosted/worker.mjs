const hashes = {
  "pyodide.js":
    "718D40F1C015DD25EC724CC8FC4E2325D6A45A92AE225121FF6953F224A16F72",
  "pyodide.asm.js":
    "1263F02B5B26099B96112378156F242DD98B39A8201BA7765E5FE3D455C5CE91",
  "pyodide.asm.wasm":
    "E2F4EE75B325E35EB31BFB8C613D4DD5098F5502C156A97847686875B5025480",
  "python_stdlib.zip":
    "4298B6EE445CB724C3973437DA47789752B9E6FF4E26619026B283EC801FC46B",
  "pyodide-lock.json":
    "3256FFC76388DE0E37F4B34D42AB484268D1AFC675179FF97B2A5BB14F84CCAC",
};
const types = {
  js: "text/javascript",
  css: "text/css",
  wasm: "application/wasm",
  json: "application/json",
  zip: "application/zip",
};
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; connect-src 'self' https://*.supabase.co; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'none'; form-action 'self'",
};
const json = (data, status = 200) => Response.json(data, { status, headers });
const fail = (error, status = 400) => json({ error }, status);

async function runtime(file) {
  if (!Object.hasOwn(hashes, file)) return fail("Missing runtime file", 404);
  const res = await fetch(
    "https://cdn.jsdelivr.net/npm/pyodide@0.29.3/" + file,
    { redirect: "manual" },
  );
  if (!res.ok) return fail("Unable to load the graph engine", 502);
  const bytes = await res.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  if (hex !== hashes[file]) return fail("Runtime integrity check failed", 502);
  return new Response(bytes, {
    headers: {
      ...headers,
      "Content-Type": types[file.split(".").pop()],
      "Cache-Control": "private, max-age=86400",
    },
  });
}

async function archive(url, signal) {
  const match =
    typeof url === "string" &&
    /^https:\/\/github\.com\/([a-zA-Z0-9-]{1,39})\/([\w.-]{1,104})\/?$/.exec(
      url.trim(),
    );
  if (!match)
    return fail(
      "Use https://github.com/owner/repository for a public repository.",
    );
  const repo = match[2].replace(/\.git$/, "");
  if (!repo.replaceAll(".", "")) return fail("Invalid repository name.");
  const name = match[1] + "/" + repo;
  const res = await fetch("https://codeload.github.com/" + name + "/zip/HEAD", {
    redirect: "manual",
    headers: { "User-Agent": "Branchline/1.0" },
    signal,
  });
  if (!res.ok)
    return fail(
      res.status === 404
        ? "Repository not found. Check public access."
        : "GitHub could not provide this archive. Try again.",
      502,
    );
  if (Number(res.headers.get("content-length")) > 100 * 1024 ** 2)
    return fail("Archive exceeds 100 MiB.", 413);
  return new Response(res.body, {
    headers: {
      ...headers,
      "Content-Type": "application/zip",
      "X-Repository": name,
    },
  });
}

const model = "openai/gpt-oss-20b";
async function groq({ question, facts, excerpts }, key, signal) {
  if (!key) return fail("Groq is unavailable.", 503);
  if (
    typeof question !== "string" ||
    !question.trim() ||
    question.length > 1000 ||
    typeof facts !== "string" ||
    facts.length > 4000 ||
    !Array.isArray(excerpts) ||
    excerpts.length > 8 ||
    excerpts.some((s) => typeof s !== "string" || s.length > 1200)
  )
    return fail("Invalid question or evidence.");
  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      signal,
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify({
        model,
        max_completion_tokens: 1800,
        messages: [
          {
            role: "system",
            content:
              SYSTEM +
              " Give a direct answer, then up to four concise Markdown bullets with bold labels and path and line citations. Stay under 180 words unless asked for detail.",
          },
          {
            role: "user",
            content: JSON.stringify({ question, facts, excerpts }),
          },
        ],
      }),
    },
  );
  if (!response.ok)
    return fail(
      response.status === 429
        ? "Groq rate limit reached."
        : "Groq returned HTTP " + response.status + ".",
      502,
    );
  const answer = (await response.json()).choices?.[0]?.message?.content;
  return typeof answer === "string" && answer.trim()
    ? json({ answer })
    : fail("Groq returned no answer.", 502);
}

async function serve(request, env) {
  const path = new URL(request.url).pathname;
  if (request.method === "GET") {
    if (Object.hasOwn(ASSETS, path))
      return new Response(ASSETS[path], {
        headers: {
          ...headers,
          "Content-Type":
            (path === "/" ? "text/html" : types[path.split(".").pop()]) +
            "; charset=utf-8",
        },
      });
    if (path === "/healthz") return json({ status: "ok" });
    if (path.startsWith("/runtime/")) return runtime(path.slice(9));
    if (path === "/api/demo") {
      const models = { graph: "" };
      if (env.GROQ_API_KEY) models.groq = model;
      return json({
        graph: DEMO,
        graph_id: "demo",
        models,
        hosted: true,
        default_provider: models.groq ? "groq" : "graph",
      });
    }
  }
  if (
    request.method !== "POST" ||
    !["/api/archive", "/api/groq"].includes(path)
  )
    return fail("Not found.", 404);
  if (
    request.headers.get("content-type") !== "application/json" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return fail("Expected a same-site JSON request.", 403);
  if (Number(request.headers.get("content-length")) > 65536)
    return fail("Request too large.", 413);
  let data;
  try {
    const body = await request.text();
    if (body.length > 65536) return fail("Request too large.", 413);
    data = JSON.parse(body);
    if (!data || typeof data !== "object")
      return fail("Expected a JSON object.");
  } catch {
    return fail("Invalid request.");
  }
  if (path === "/api/archive") return archive(data.url, request.signal);
  // Public mode is enabled only by the rate-limited Render server.
  if (
    env.publicGroq !== true &&
    !request.headers.get("oai-authenticated-user-id")
  )
    return fail("Sign in to use Groq.", 403);
  return groq(data, env.GROQ_API_KEY, request.signal);
}
export default {
  async fetch(request, env) {
    try {
      return await serve(request, env);
    } catch {
      return fail("Upstream service unavailable. Try again.", 502);
    }
  },
};
