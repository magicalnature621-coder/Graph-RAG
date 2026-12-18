let engine;
async function boot() {
  importScripts("/runtime/pyodide.js");
  const [py, source] = await Promise.all([
    loadPyodide({ indexURL: self.location.origin + "/runtime/" }),
    fetch("/static/engine.json").then((r) => r.json()),
  ]);
  py.FS.mkdir("branchline");
  for (const [file, text] of Object.entries(source.modules)) {
    py.FS.writeFile("branchline/" + file, text);
  }
  py.runPython(source.main);
  return {
    load: py.globals.get("load_archive"),
    query: py.globals.get("query"),
  };
}

async function handle(route, body) {
  const py = await (engine ??= boot().catch((error) => {
    engine = null;
    throw error;
  }));
  if (route === "map") {
    const response = await fetch("/api/archive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(150000),
    });
    if (!response.ok) throw new Error((await response.json()).error);
    const name = response.headers.get("X-Repository");
    if (!name)
      throw new Error("The download failed. Reload the page and try again.");
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 100 * 1024 ** 2) {
        await reader.cancel();
        throw new Error("Archive exceeds 100 MiB.");
      }
      chunks.push(value);
    }
    const zip = new Uint8Array(await new Blob(chunks).arrayBuffer());
    chunks.length = 0;
    return JSON.parse(py.load(name, zip, crypto.randomUUID()));
  }
  const json = py.query(route, JSON.stringify(body));
  return route === "export"
    ? new Blob([json], { type: "application/json" })
    : JSON.parse(json);
}

self.onmessage = async ({ data: { id, route, body } }) => {
  try {
    self.postMessage({ id, result: await handle(route, body) });
  } catch (error) {
    self.postMessage({
      id,
      result: {
        error: error.message.startsWith("Traceback")
          ? "Could not process the repository. Reload and try again."
          : error.message,
      },
    });
  }
};
