"""Deterministic keyword search, one-hop traversal and source excerpts."""

import posixpath
import re
from dataclasses import dataclass

from .graph import Graph

STOP = frozenset(
    "a an what which is how does uses use import imports the this and are who in to of file files where".split()
)
MAX_PATHS = 8
MAX_EDGES = 12


@dataclass(frozen=True)
class Evidence:
    paths: list[str]
    summary: str
    excerpts: list[str]


def keywords(question: str) -> list[str]:
    words = (word.strip(".-/") for word in re.findall(r"[\w./-]+", question.casefold()))
    return list(dict.fromkeys(word for word in words if word and word not in STOP))[:24]


def rank(graph: Graph, terms: list[str]) -> list[str]:
    """Score path hits above code hits. Break ties with exact file names."""
    if not terms:
        return []
    matches = []
    for name in graph.nodes:
        if not name:
            continue
        path = name.casefold()
        text = graph.source.get(name, "").casefold()
        score = sum(10 if term in path else int(term in text) for term in terms)
        if score:
            exact = path in terms or posixpath.basename(path) in terms
            matches.append((-score, not exact, name))
    return [name for _, _, name in sorted(matches)]


def excerpt(code: str, terms: list[str]) -> str:
    lines = code.splitlines()
    match = next((i for i, line in enumerate(lines) if any(t in line.casefold() for t in terms)), 0)
    start = max(0, match - 2)
    return "\n".join(
        f"{i} {line[:240]}" for i, line in enumerate(lines[start : start + 14], start + 1)
    )[:900]


def overview(graph: Graph) -> Evidence:
    """Ground broad questions in documentation and the most connected files."""
    files = [name for name, directory in graph.nodes.items() if not directory]
    docs = [
        name
        for name in files
        if name.casefold()
        in {
            "readme",
            "readme.md",
            "readme.rst",
            "readme.txt",
            "docs/readme.md",
            ".github/readme.md",
        }
        and graph.source.get(name)
    ]
    docs.sort(key=lambda name: name.count("/"))
    manifests = [
        name for name in files if name in {"package.json", "pyproject.toml", "Cargo.toml", "go.mod"}
    ]
    connected = sorted(graph.adjacent, key=lambda name: -len(graph.adjacent[name]))
    paths = list(dict.fromkeys(docs + manifests + connected + files))[:MAX_PATHS]
    facts = [
        f"{graph.repo} contains {len(files)} files and {len(graph.links)} detected references."
    ]
    if docs:
        facts.append(f"{docs[0]} (opening lines): {graph.source[docs[0]][:500].strip()}")
    facts.append("Top-level entries: " + ", ".join(graph.children.get("", [])[:15]))
    facts.extend(f"{a} L{line} → {b}" for a, b, line in graph.links[:MAX_EDGES])
    snippets = [f"{p}\n{excerpt(graph.source[p], [])}" for p in paths if p in graph.source]
    return Evidence(paths, "\n".join(facts), snippets)


def retrieve(graph: Graph, question: str) -> Evidence | None:
    query = " ".join(re.findall(r"[\w]+", question.casefold()))
    if re.fullmatch(
        r"(?:(?:what is|what does|describe|explain|summarize|tell me about|overview of) )?"
        r"(?:(?:this|the) )?(?:repo|repository|project|codebase)(?: about| do| for| overview)?",
        query,
    ):
        return overview(graph)
    terms = keywords(question)
    ranked = rank(graph, terms)
    if not ranked:
        return None
    root = ranked[0]
    edges = graph.adjacent.get(root, [])
    children = graph.children.get(root, [])
    candidates = [root]
    facts = [
        f"{root} has {len(children)} direct children and {len(edges)} references in either direction."
    ]
    for src, dst, line in edges[:MAX_EDGES]:
        candidates.append(dst if src == root else src)
        facts.append(f"{src} L{line} → {dst}")
    if len(edges) > MAX_EDGES:
        facts.append(f"Showing the first {MAX_EDGES} references.")
    if children:
        facts.append("Direct entries (up to five): " + ", ".join(children[:5]))
    candidates.extend(children[:5])
    candidates.extend(ranked[:4])
    paths = list(dict.fromkeys(candidates))[:MAX_PATHS]
    snippets = [f"{p}\n{excerpt(graph.source[p], terms)}" for p in paths if p in graph.source]
    return Evidence(paths, "\n".join(facts), snippets)
