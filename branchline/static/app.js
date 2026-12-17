import { showResult, readStream } from "./answers.js";
let canUpdateKey = false,
  activeQuestion;
const localCache = new Map();

const $ = (id) => document.getElementById(id),
  put = (id, t) => ($(id).textContent = t),
  svg = $("map"),
  v = $("view");
let data,
  N,
  x,
  y,
  z,
  H,
  W,
  drag,
  selected,
  version = 0,
  graphId;
function element(tag, attrs, parent = v) {
  let e = document.createElementNS(svg.namespaceURI, tag);
  for (let k in attrs) e.setAttribute(k, attrs[k]);
  parent.append(e);
  return e;
}
function transform() {
  v.setAttribute(
    "transform",
    "translate(" + x + " " + y + ") scale(" + z + ")",
  );
}
function fit() {
  if (!data) return;
  z = Math.min(1.4, (svg.clientWidth - 30) / W, (svg.clientHeight - 30) / H);
  x = (svg.clientWidth - W * z) / 2;
  y = (svg.clientHeight - H * z) / 2;
  transform();
}
function zoom(k, a = svg.clientWidth / 2, b = svg.clientHeight / 2) {
  if (!data) return;
  k = Math.min(k, 4 / z);
  x = a + (x - a) * k;
  y = b + (y - b) * k;
  z *= k;
  transform();
}
function button(box, text, p) {
  let b = document.createElement("button");
  b.textContent = text;
  b.onclick = () => select(p, true);
  $(box).append(b);
}
function select(p, focus) {
  let n = N.get(p);
  if (selected) selected.setAttribute("stroke-width", 1);
  selected = n.rect;
  selected.setAttribute("stroke-width", 3);
  if (focus) {
    z = 1;
    x = svg.clientWidth / 2 - n.x;
    y = svg.clientHeight / 2 - n.y;
    transform();
  }
  put("title", p || data.repo);
  put("related", "");
  if (p) button("related", "↑ " + (n.parent || data.repo), n.parent);
  for (let c of n.children) button("related", "↳ " + c, c);
  for (let [a, b, l] of n.edges)
    button(
      "related",
      a === p ? "→ " + b + " · L" + l : "← " + a + " · L" + l,
      a === p ? b : a,
    );
  put(
    "code",
    n.dir
      ? n.children.length + " direct entries"
      : Object.hasOwn(data.source, p)
        ? data.source[p]
            .slice(0, 10000)
            .split("\n")
            .map((s, i) => i + 1 + "  " + s)
            .join("\n")
        : "Source not indexed",
  );
}
function draw({ graph_id, graph: d }) {
  activeQuestion?.abort();
  localCache.clear();
  graphId = graph_id;
  data = d;
  version++;
  selected = null;
  v.replaceChildren();
  put("repo", d.repo);
  put("answer", "");
  put("hits", "");
  N = new Map(
    d.nodes.map(([p, dir]) => [
      p,
      {
        dir,
        children: [],
        edges: [],
        parent: p.substring(0, p.lastIndexOf("/")),
      },
    ]),
  );
  for (let [p, n] of N) if (p) N.get(n.parent).children.push(p);
  W = H = 0;
  function layout(p, i) {
    let n = N.get(p);
    n.x = 84 + i * 226;
    W = Math.max(W, n.x + 84);
    for (let c of n.children) layout(c, i + 1);
    n.y = n.children.length
      ? (N.get(n.children[0]).y + N.get(n.children.at(-1)).y) / 2
      : (H += 62) - 31;
  }
  layout("", 0);
  for (let [p, n] of N)
    if (p) {
      let a = N.get(n.parent);
      element("path", {
        d:
          "M" +
          a.x +
          " " +
          a.y +
          " C" +
          (a.x + 145) +
          " " +
          a.y +
          " " +
          (n.x - 145) +
          " " +
          n.y +
          " " +
          n.x +
          " " +
          n.y,
        stroke: "#465a72",
        fill: "none",
        "stroke-width": 1.6,
      });
    }
  let layer = element("g", { id: "lines" });
  $("deps").onchange = () =>
    layer.setAttribute("display", $("deps").checked ? "inline" : "none");
  $("deps").onchange();
  for (let e of d.links) {
    let a = N.get(e[0]),
      b = N.get(e[1]);
    a.edges.push(e);
    b.edges.push(e);
    let s = a.y < b.y ? 1 : -1;
    element(
      "path",
      {
        d:
          "M" +
          a.x +
          " " +
          (a.y + s * 18) +
          " Q" +
          ((a.x + b.x) / 2 + 65) +
          " " +
          (a.y + b.y) / 2 +
          " " +
          b.x +
          " " +
          (b.y - s * 19),
        fill: "none",
        stroke: "#b48aff",
        "stroke-dasharray": "5 3",
        "marker-end": "url(#arrow)",
      },
      layer,
    );
  }
  for (let [p, n] of N) {
    let g = element("g", {
        "data-i": 1,
        transform: "translate(" + n.x + " " + n.y + ")",
      }),
      color = n.dir ? "#68e5c0" : "#84beff";
    n.rect = element(
      "rect",
      {
        x: -82,
        y: -18,
        width: 164,
        height: 36,
        rx: 8,
        fill: n.dir ? "#12332f" : "#152639",
        stroke: color,
      },
      g,
    );
    let t = p.split("/").pop() || d.repo.split("/").pop();
    element("title", {}, g).textContent = p || d.repo;
    element(
      "text",
      {
        x: -72,
        y: 5,
        fill: color,
        "font-family": "monospace",
        "font-size": 12,
      },
      g,
    ).textContent =
      (n.dir ? "■ " : "● ") + (t.length > 18 ? t.slice(0, 15) + "…" : t);
    g.onclick = () => select(p);
  }
  put(
    "count",
    N.size +
      " nodes · " +
      d.links.length +
      " references · " +
      Object.keys(d.source).length +
      " files indexed",
  );
  fit();
  select("");
}
$("fit").onclick = fit;
$("plus").onclick = () => zoom(1.4);
$("minus").onclick = () => zoom(1 / 1.4);
svg.onwheel = (e) => {
  e.preventDefault();
  zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.offsetX, e.offsetY);
};
svg.onpointerdown = (e) => {
  drag = [e.clientX - x, e.clientY - y];
};
window.onpointermove = (e) => {
  if (drag) {
    x = e.clientX - drag[0];
    y = e.clientY - drag[1];
    transform();
  }
};
window.onpointercancel = window.onpointerup = () => (drag = null);
$("search").onkeydown = (e) => {
  if (data && e.key === "Enter") {
    let p = [...N.keys()].find((p) =>
      p.toLowerCase().includes(e.target.value.toLowerCase()),
    );
    put("status", p === undefined ? "No match" : "");
    if (p !== undefined) select(p, true);
  }
};
$("save").onclick = () => {
  if (!data) return;
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data)], { type: "application/json" }),
  );
  a.download = "graph.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

async function request(route, body, signal, onDelta) {
  const options = body
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    : {};
  let response;
  try {
    response = await fetch("/api/" + route, { ...options, signal });
  } catch {
    throw new Error(
      "Can't reach Graph-RAG. Run Start.cmd in the project folder, keep the terminal open, then reload this page and map your repository again.",
    );
  }
  if (response.headers.get("content-type")?.includes("application/x-ndjson")) {
    return readStream(response, onDelta);
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(
      "Open the address printed by Start.cmd to connect to Graph-RAG.",
    );
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}

const selector = $("provider");
const preference = "branchline.provider";
const notes = {
  groq: "Cloud · Groq receives your question and selected repository excerpts.",
  ollama: "Local · Ollama answers on this computer.",
  graph: "Local · Show graph evidence without using an LLM.",
};

function describeModel() {
  $("credentials").hidden = selector.value !== "groq" || !canUpdateKey;
  $("new-key").value = "";
  put("key-status", "");
  put("model-note", notes[selector.value]);
  $("model-note").classList.toggle("local", selector.value !== "groq");
}

function configureModels({ models, default_provider, can_update_key }) {
  canUpdateKey = can_update_key;
  selector.replaceChildren();
  for (const id of ["groq", "ollama", "graph"]) {
    const name = models[id];
    const label =
      id === "graph"
        ? "Graph only"
        : (id === "groq" ? "Groq" : "Ollama") +
          " · " +
          (name || "Unavailable").replace(/^openai\//, "");
    const option = new Option(label, id);
    option.disabled = !Object.hasOwn(models, id);
    selector.add(option);
  }
  let saved;
  try {
    saved = localStorage.getItem(preference);
  } catch {
    /* Storage may be disabled. */
  }
  selector.value = saved
    ? Object.hasOwn(models, saved)
      ? saved
      : "graph"
    : default_provider;
  selector.disabled = false;
  describeModel();
}

$("key-form").onsubmit = async (event) => {
  event.preventDefault();
  const input = $("new-key"),
    submit = event.target.querySelector("button");
  submit.disabled = true;
  put("key-status", "Checking access with Groq…");
  try {
    const saving = request("groq-key", { key: input.value.trim() });
    input.value = "";
    await saving;
    $("credentials").open = false;
    if (selector.value === "groq") {
      put("answer", "");
      put("hits", "");
      put("key-status", "Key verified and saved. Send your question again.");
    }
  } catch (error) {
    if (selector.value === "groq") put("key-status", error.message);
  } finally {
    submit.disabled = false;
  }
};

selector.onchange = () => {
  activeQuestion?.abort();
  ++version;
  put("answer", "");
  put("hits", "");
  describeModel();
  try {
    localStorage.setItem(preference, selector.value);
  } catch {
    /* Tab only. */
  }
};

async function loadGraph(url) {
  const submit = $("load").querySelector("button");
  submit.disabled = true;
  put("status", url ? "Mapping…" : "Loading demo…");
  try {
    const result = await (url ? request("map", { url }) : request("demo"));
    if (!url) configureModels(result);
    draw(result);
    put("status", "");
  } catch (error) {
    put("status", error.message);
  } finally {
    submit.disabled = false;
  }
}

$("load").onsubmit = (event) => {
  event.preventDefault();
  loadGraph($("url").value.trim());
};

$("ask").onsubmit = async (event) => {
  event.preventDefault();
  if (!graphId || selector.disabled) return;
  activeQuestion?.abort();
  activeQuestion = new AbortController();
  const requestId = ++version;
  const provider = selector.value,
    question = $("q").value.trim();
  put("key-status", "");
  put(
    "answer",
    selector.value === "graph"
      ? "Searching graph…"
      : "Asking " + selector.selectedOptions[0].text + "…",
  );
  put("hits", "");
  try {
    const stream = provider === "ollama";
    let partial = "";
    const result =
      (stream && localCache.get(question)) ||
      (await request(
        "ask",
        {
          graph_id: graphId,
          provider,
          question,
          stream,
        },
        activeQuestion.signal,
        (chunk) => {
          if (requestId === version) {
            partial += chunk;
            put("answer", partial);
          }
        },
      ));
    if (requestId !== version) return;
    if (stream && result.mode === "generated") {
      if (localCache.size >= 24)
        localCache.delete(localCache.keys().next().value);
      localCache.set(question, result);
    }
    showResult($("answer"), result);
    if (result.key_rejected && canUpdateKey) {
      $("credentials").open = true;
      $("credentials").scrollIntoView({ block: "nearest" });
    }
    if (result.paths.length) {
      const title = document.createElement("small");
      title.textContent = "RELATED FILES";
      $("hits").append(title);
      for (const path of result.paths) button("hits", path, path);
    }
    if (result.paths.length) select(result.paths[0], true);
  } catch (error) {
    if (requestId === version) put("answer", error.message);
  }
};

window.addEventListener("resize", fit);
loadGraph();
