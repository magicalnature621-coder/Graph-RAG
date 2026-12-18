import test from "node:test";
import assert from "node:assert/strict";
import { drawNeighborhood } from "../branchline/static/neighborhood.js";

function render(nodes, path, page, showLinks = true) {
  const buttons = [],
    paths = [],
    labels = [],
    selected = [];
  function element(tag, attrs) {
    const item = { attrs };
    if (attrs.role === "button") buttons.push(item);
    if (tag === "path") paths.push(item);
    if (tag === "text") labels.push(item);
    return item;
  }
  const view = drawNeighborhood({
    nodes,
    repo: "user/repo",
    path,
    page,
    element,
    showLinks,
    select: (key) => selected.push(key),
  });
  return { view, buttons, paths, labels, selected };
}

test("a large directory is completely reachable in bounded pages", () => {
  const children = Array.from({ length: 3380 }, (_, i) => i + ".ts");
  const nodes = new Map([["", { dir: true, children }]]);
  for (const key of children) nodes.set(key, { dir: false, edges: [] });
  const seen = [];
  for (let page = 0; ; page++) {
    const { buttons, paths, selected, view } = render(nodes, "", page);
    assert.ok(buttons.length <= 16);
    assert.equal(paths.length, buttons.length);
    buttons.forEach((b) => b.onclick());
    seen.push(...selected);
    if (view.end === view.total) break;
    assert.ok(page < children.length);
  }
  assert.deepEqual(seen, children);
});

test("a file with hundreds of references shows direction and respects the toggle", () => {
  const edges = Array.from({ length: 469 }, (_, i) =>
    i % 2 ? ["core", String(i), i + 1] : [String(i), "core", i + 1],
  );
  const nodes = new Map([["core", { dir: false, edges }]]);
  for (let i = 0; i < edges.length; i++)
    nodes.set(String(i), { dir: false, edges: [edges[i]] });
  const { view, labels, paths } = render(nodes, "core", 29);
  assert.equal(view.total, 469);
  assert.equal(paths.length, 5);
  assert.ok(labels.some((l) => l.textContent === "Used by · L465"));
  assert.ok(labels.some((l) => l.textContent === "References · L466"));
  assert.equal(render(nodes, "core", 0, false).paths.length, 0);
});
