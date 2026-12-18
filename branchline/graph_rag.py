"""Start here to follow one repository import or one user question."""

from . import generation, ingestion, retrieval
from .config import Settings
from .graph import Graph, build_graph


def index_repository(url: str) -> Graph:
    return index_files(*ingestion.download(url))


def index_files(repo: str, files: dict[str, str | None]) -> Graph:
    graph = build_graph(repo, files)
    # Resolve imports against whole files before limiting stored source. Divide
    # remaining space across larger files so the end of the tree stays searchable.
    remaining = ingestion.MAX_INDEX_BYTES
    sizes = sorted((len(text.encode()), p) for p, text in graph.source.items())
    for i, (size, p) in enumerate(sizes):
        share = remaining // (len(sizes) - i)
        if size > share:
            graph.source[p] = graph.source[p].encode()[:share].decode(errors="ignore")
            graph.truncated.add(p)
        remaining -= min(size, share)
    return graph


def fallback(evidence, error=None):
    reason = str(error) or "Ollama unavailable" if error else "Generation disabled"
    return {
        "mode": "graph",
        "paths": evidence.paths,
        "facts": evidence.summary,
        "warning": reason if error else "",
        "answer": f"{evidence.summary}\n\nGraph results only · {reason}",
    }


def answer_events(graph: Graph, question: str, settings: Settings, stream=False):
    evidence = retrieval.retrieve(graph, question)
    if evidence is None:
        yield {
            "mode": "no_match",
            "paths": [],
            "answer": "Try a path or symbol from this repository.",
        }
        return
    if not settings.model:
        yield fallback(evidence)
        return
    try:
        if stream and not settings.groq_key:
            pieces = []
            for part in generation.local_tokens(question, evidence, settings, True):
                pieces.append(part)
                yield {"delta": part}
            answer = "".join(pieces).strip()
            if not answer:
                raise generation.ModelUnavailable("Ollama returned no answer.")
        else:
            answer = generation.generate(question, evidence, settings)
        yield {"mode": "generated", "paths": evidence.paths, "answer": answer}
    except generation.ModelUnavailable as exc:
        yield fallback(evidence, exc)


def ask(graph: Graph, question: str, settings: Settings) -> dict:
    return next(answer_events(graph, question, settings))
