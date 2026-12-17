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

async function request(route, body) {
  const options = body
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    : {};
  const response = await fetch("/api/" + route, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}

async function loadGraph(url) {
  const submit = $("load").querySelector("button");
  submit.disabled = true;
  put("status", url ? "Mapping…" : "Loading demo…");
  try {
    draw(await (url ? request("map", { url }) : request("demo")));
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
  if (!graphId) return;
  const requestId = ++version;
  put("answer", "Searching graph and checking the local model…");
  put("hits", "");
  try {
    const result = await request("ask", {
      graph_id: graphId,
      question: $("q").value,
    });
    if (requestId !== version) return;
    put("answer", result.answer);
    for (const path of result.paths) button("hits", path, path);
    if (result.paths.length) select(result.paths[0], true);
  } catch (error) {
    if (requestId === version) put("answer", error.message);
  }
};

window.addEventListener("resize", fit);
loadGraph();
