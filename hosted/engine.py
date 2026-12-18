"""Browser worker entry points. Repository code is parsed, never executed."""

import json
from dataclasses import asdict

from branchline.demo import DEMO
from branchline.graph_rag import index_files
from branchline.ingestion import ImportFailure, read_files
from branchline.retrieval import retrieve

current = DEMO
snapshot = "demo"


def load_archive(name, buffer, key):
    global current, snapshot
    try:
        files = read_files(bytes(buffer.to_py()))
        graph = index_files(name, files)
    except (ValueError, ImportFailure) as exc:
        return json.dumps({"error": str(exc)})
    current, snapshot = graph, key
    return json.dumps({"graph": current.for_browser(), "graph_id": key}, ensure_ascii=False)


def query(route, body):
    data = json.loads(body)
    if data["graph_id"] != snapshot:
        return json.dumps({"error": "The graph changed. Try again."})
    if route == "export":
        return json.dumps(current.export(), ensure_ascii=False)
    if route == "preview":
        path = data["path"]
        text = current.source[path]
        return json.dumps(
            {"text": text[:10000], "partial": len(text) > 10000 or path in current.truncated}
        )
    evidence = retrieve(current, data["question"])
    if evidence is None:
        return json.dumps(
            {
                "mode": "no_match",
                "answer": "Try a path or symbol from this repository.",
                "paths": [],
            }
        )
    return json.dumps(asdict(evidence), ensure_ascii=False)
