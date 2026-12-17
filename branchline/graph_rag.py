"""Start here to follow one repository import or one user question."""

from . import generation, ingestion, retrieval
from .config import Settings
from .graph import Graph, build_graph


def index_repository(url: str) -> Graph:
    repo, files = ingestion.download(url)
    return build_graph(repo, files)


def ask(graph: Graph, question: str, settings: Settings) -> dict:
    evidence = retrieval.retrieve(graph, question)
    if evidence is None:
        return {
            "mode": "no_match",
            "paths": [],
            "answer": "Try a path or symbol from this repository.",
        }

    if settings.model:
        try:
            answer = generation.generate(question, evidence, settings)
            return {"mode": "generated", "paths": evidence.paths, "answer": answer}
        except generation.ModelUnavailable as exc:
            reason = str(exc) or "Ollama unavailable"
    else:
        reason = "Generation disabled"

    return {
        "mode": "graph",
        "paths": evidence.paths,
        "answer": f"{evidence.summary}\n\nGraph results only · {reason}",
    }
