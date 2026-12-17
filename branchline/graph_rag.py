"""Start here to follow one repository import or one user question."""

from . import generation, ingestion, retrieval
from .config import Settings
from .graph import Graph, build_graph


def index_repository(url: str) -> Graph:
    repo, files = ingestion.download(url)
    return build_graph(repo, files)


def fallback(evidence, error=None):
    reason = str(error) or "Ollama unavailable" if error else "Generation disabled"
    return {
        "mode": "graph",
        "paths": evidence.paths,
        "facts": evidence.summary,
        "warning": reason if error else "",
        "key_rejected": isinstance(error, generation.KeyRejected),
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
