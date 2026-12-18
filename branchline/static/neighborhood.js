/** Bounded SVG view of a full graph. The index stays intact for search and export. */
export function drawNeighborhood({
  nodes,
  repo,
  path,
  page,
  element,
  select,
  showLinks,
}) {
  const node = nodes.get(path);
  const entries = node.dir ? node.children : showLinks ? node.edges : [];
  const size = 16;
  const start = page * size;
  const shown = entries.slice(start, start + size).map((item) => {
    if (node.dir) return { key: item };
    const [a, b, line] = item;
    return { key: a === path ? b : a, incoming: b === path, line };
  });
  function describe(n) {
    if (n.dir)
      return n.children.length === 1
        ? "1 entry"
        : n.children.length + " entries";
    return n.edges.length === 1
      ? "1 reference"
      : n.edges.length + " references";
  }
  const rows = Math.max(1, Math.ceil(shown.length / 2));
  const width = 690,
    height = Math.max(190, rows * 68);
  const center = width / 2;
  const centerY = height / 2;
  const layer = element("g", { id: "lines" });
  function label(group, text, y, color, fontSize = 13) {
    element(
      "text",
      {
        x: 0,
        y,
        fill: color,
        "text-anchor": "middle",
        "font-size": fontSize,
        "font-family": "Segoe UI, sans-serif",
      },
      group,
    ).textContent = text;
  }
  function card(key, x, y, caption, isCenter = false) {
    const dir = nodes.get(key).dir;
    const accent = dir ? "#68e5c0" : "#84beff";
    const name = key.split("/").pop() || repo.split("/").pop();
    const short =
      name.length > 21 ? name.slice(0, 13) + "…" + name.slice(-6) : name;
    const group = element("g", {
      "data-i": 1,
      transform: "translate(" + x + " " + y + ")",
      ...(isCenter ? { role: "group" } : { role: "button", tabindex: 0 }),
      "aria-label": key || repo,
    });
    element("title", {}, group).textContent = key || repo;
    element(
      "rect",
      {
        x: -97,
        y: -26,
        width: 194,
        height: 52,
        rx: 9,
        fill: dir ? "#12332f" : "#152639",
        stroke: accent,
        "stroke-width": isCenter ? 2.5 : 1,
      },
      group,
    );
    label(group, (dir ? "▣  " : "●  ") + short, -3, accent);
    label(group, caption, 15, "#b7c7d9", 11);
    if (!isCenter) {
      group.onclick = () => select(key);
      group.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select(key);
        }
      };
    }
  }
  for (const [i, entry] of shown.entries()) {
    const side = i < rows ? -1 : 1;
    const count = side === -1 ? rows : shown.length - rows;
    const y = centerY + ((i % rows) - (count - 1) / 2) * 68;
    const x = center + side * 245;
    const x1 = center + side * 97,
      x2 = x - side * 97,
      mid = (x1 + x2) / 2;
    const curve = entry.incoming ? [x2, y, x1, centerY] : [x1, centerY, x2, y];
    const [a, b, c, d] = curve;
    element(
      "path",
      {
        d: `M${a} ${b} C${mid} ${b} ${mid} ${d} ${c} ${d}`,
        fill: "none",
        stroke: node.dir ? "#435971" : "#b48aff",
        "stroke-width": 1.5,
        ...(node.dir
          ? {}
          : { "marker-end": "url(#arrow)", "stroke-dasharray": "5 3" }),
      },
      layer,
    );
    const n = nodes.get(entry.key);
    const caption = node.dir
      ? describe(n)
      : (entry.incoming ? "Used by" : "References") + " · L" + entry.line;
    card(entry.key, x, y, caption);
  }
  const caption = node.dir || showLinks ? describe(node) : "References hidden";
  card(path, center, centerY, caption, true);
  return {
    width,
    height,
    start,
    end: start + shown.length,
    total: entries.length,
  };
}
