"""Build the containment tree and directed, line-numbered dependency edges."""

import ast
import json
import posixpath as path
import re
from collections import defaultdict
from dataclasses import dataclass, field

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
    r"""(?:\bfrom\s*|\b(?:require|import)\s*(?:\(\s*)?|@import\s*|#include\s*|(?:src|href)\s*=\s*)['"]([^'"\n]+)['"]"""
)


@dataclass
class Graph:
    repo: str
    nodes: dict[str, bool]  # True for directories, including the empty root
    links: list[Edge]
    source: dict[str, str]
    children: dict[str, list[str]]
    adjacent: dict[str, list[Edge]]

    truncated: set[str] = field(default_factory=set)

    def for_browser(self):
        if (
            len(self.nodes) <= 400
            and sum(map(len, self.source.values())) <= 1_000_000
            and not self.truncated
        ):
            return self.export()
        return {
            "repo": self.repo,
            "nodes": list(self.nodes.items()),
            "links": self.links,
            "source": {},
            "indexed": list(self.source),
            "truncated": sorted(self.truncated),
        }

    def export(self):
        result = dict(
            repo=self.repo, nodes=list(self.nodes.items()), links=self.links, source=self.source
        )
        if self.truncated:
            result["truncated"] = sorted(self.truncated)
        return result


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


def alias_root(files):
    """Resolve the common root @/* shortcut only when explicitly configured."""
    for config in ("tsconfig.json", "jsconfig.json"):
        try:
            options = json.loads(files.get(config) or "{}")["compilerOptions"]
            target = options["paths"]["@/*"][0]
            base = options.get("baseUrl", ".")
            if isinstance(target, str) and target.endswith("/*") and isinstance(base, str):
                return path.normpath(path.join(base, target[:-2]))
        except (TypeError, KeyError, IndexError, ValueError, RecursionError):
            continue
    return None


def references(filename: str, code: str, alias=None):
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
        if alias is not None and ref.startswith("@/"):
            yield path.join(alias, ref[2:]), line
        elif ref and (ref.startswith((".", "/")) or bare_paths):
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
    alias = alias_root(files)
    edges = {}
    for filename, code in source.items():
        for ref, line in references(filename, code, alias):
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
