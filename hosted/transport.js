let worker,
  serial = 0;
const pending = new Map();
function compute(route, body) {
  if (!worker) {
    worker = new Worker("/static/engine.js");
    worker.onmessage = ({ data: { id, result } }) => {
      const job = pending.get(id);
      pending.delete(id);
      if (result.error) job.reject(new Error(result.error));
      else job.resolve(result);
    };
    worker.onerror = () => {
      worker.terminate();
      worker = null;
      for (const job of pending.values())
        job.reject(new Error("Graph engine stopped. Reload and try again."));
      pending.clear();
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, route, body });
  });
}

export async function request(route, body, signal) {
  if (route === "demo") {
    const response = await fetch("/api/demo");
    if (!response.ok)
      throw new Error("Could not load the demo. Reload the page.");
    return response.json();
  }
  const evidence = await compute(route, body);
  if (route !== "ask" || evidence.mode === "no_match") return evidence;
  const { summary, paths, excerpts } = evidence;
  const fallback = { mode: "graph", facts: summary, paths };
  if (body.provider !== "groq") return fallback;
  try {
    const response = await fetch("/api/groq", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: body.question,
        facts: summary.slice(0, 4000),
        excerpts: excerpts.map((s) => s.slice(0, 1200)),
      }),
    });
    const result = await response.json();
    if (!response.ok || !result.answer)
      throw new Error(result.error || "Groq unavailable");
    return { mode: "generated", answer: result.answer, paths };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { ...fallback, warning: "Graph results only · " + error.message };
  }
}
