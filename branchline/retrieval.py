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


def retrieve(graph: Graph, question: str) -> Evidence | None:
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
