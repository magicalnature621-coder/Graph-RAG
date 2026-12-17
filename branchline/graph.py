"""Build the containment tree and directed, line-numbered dependency edges."""

import ast
import posixpath as path
import re
from collections import defaultdict
from dataclasses import dataclass

Edge = tuple[str, str, int]
PYTHON_SUFFIXES = (".py", "/__init__.py")
WEB_SUFFIXES = (
    "",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
    ".json",
    "/index.js",
    "/index.jsx",
    "/index.ts",
    "/index.tsx",
)
IMPORT = re.compile(
    r"""(?:\bfrom\s*|\b(?:require|import)\s*\(?\s*|@import\s*|#include\s*|(?:src|href)\s*=\s*)['"]([^'"\n]+)['"]"""
)


@dataclass
class Graph:
    repo: str
    nodes: dict[str, bool]  # True for directories, including the empty root
    links: list[Edge]
    source: dict[str, str]
    children: dict[str, list[str]]
    adjacent: dict[str, list[Edge]]

    def export(self):
        return dict(
            repo=self.repo, nodes=list(self.nodes.items()), links=self.links, source=self.source
        )


def python_imports(filename: str, code: str):
    try:
        tree = ast.parse(code)
    except (SyntaxError, ValueError, RecursionError):
        return
    base = path.dirname(filename)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name.replace(".", "/"), node.lineno
        elif isinstance(node, ast.ImportFrom):
            module = (node.module or "").replace(".", "/")
            if node.level:
                module = path.join(base, "../" * (node.level - 1), module)
            if module:
                yield module, node.lineno
            for alias in node.names:
                yield path.join(module, alias.name), node.lineno


def references(filename: str, code: str):
    if filename.endswith(".py"):
        yield from python_imports(filename, code)
        return
    if not re.search(r"\.(?:[cm]?[jt]sx?|css|html?|c|cpp|h|hpp)$", filename, re.I):
        return
    bare_paths = filename.endswith((".html", ".htm", ".css", ".c", ".cpp", ".h", ".hpp"))
    # Track offsets incrementally so counting lines stays linear.
    line, offset = 1, 0
    for match in IMPORT.finditer(code):
        line += code.count("\n", offset, match.start())
        offset = match.start()
        ref = re.split(r"[?#]", match[1], maxsplit=1)[0]
        if ref and (ref.startswith((".", "/")) or bare_paths):
            yield path.join(path.dirname(filename), ref).lstrip("/"), line


def resolve(filename, ref, files):
    ref = path.normpath(ref)
    if filename.endswith(".py"):
        candidates, suffixes = (ref, "src/" + ref), PYTHON_SUFFIXES
    else:
        candidates, suffixes = (ref,), WEB_SUFFIXES
    for candidate in candidates:
        for suffix in suffixes:
            if candidate + suffix in files:
                return candidate + suffix
    return None


def build_graph(repo: str, files: dict[str, str | None]) -> Graph:
    nodes = {"": True}
    for key in files:
        name = key.rstrip("/")
        nodes[name] = key.endswith("/")
        while "/" in name:
            name = path.dirname(name)
            nodes[name] = True
    nodes = dict(sorted(nodes.items()))
    children = defaultdict(list)
    for name in nodes:
        if name:
            children[path.dirname(name)].append(name)

    source = {key: value for key, value in files.items() if value is not None}
    edges = {}
    for filename, code in source.items():
        for ref, line in references(filename, code):
            target = resolve(filename, ref, files)
            if target and target != filename:
                pair = filename, target
                edges[pair] = min(line, edges.get(pair, line))
                if len(edges) > 100_000:
                    raise ValueError("Too many dependencies to display.")
    links = [(a, b, line) for (a, b), line in edges.items()]
    adjacent = defaultdict(list)
    for edge in links:
        adjacent[edge[0]].append(edge)
        adjacent[edge[1]].append(edge)
    return Graph(repo, nodes, links, source, dict(children), dict(adjacent))
