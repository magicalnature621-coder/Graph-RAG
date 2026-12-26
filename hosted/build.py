"""Build the Sites Worker with only the public UI and graph engine bundled."""

import json
from pathlib import Path

from branchline.demo import DEMO
from branchline.generation import SYSTEM

ROOT = Path(__file__).resolve().parents[1]
HOST = ROOT / "hosted"
APP = ROOT / "branchline"


def build():
    assets = {
        "/": (APP / "static/index.html").read_text(encoding="utf8"),
        "/static/transport.js": (HOST / "transport.js").read_text(encoding="utf8"),
        "/static/engine.js": (HOST / "engine.js").read_text(encoding="utf8"),
    }
    for name in (
        "style.css",
        "app.js",
        "answers.js",
        "neighborhood.js",
        "accounts.js",
    ):
        assets["/static/" + name] = (APP / "static" / name).read_text(encoding="utf8")
    assets["/static/account-client.js"] = (HOST / "account-client.js").read_text(
        encoding="utf8"
    )
    # Only package source files used by the Python graph engine. Never copy a working tree or .env.
    modules = {
        name + ".py": (APP / (name + ".py")).read_text(encoding="utf8")
        for name in (
            "__init__",
            "ingestion",
            "graph",
            "graph_rag",
            "retrieval",
            "config",
            "generation",
            "groq_env",
            "demo",
        )
    }
    assets["/static/engine.json"] = json.dumps(
        {
            "modules": modules,
            "main": (HOST / "engine.py").read_text(encoding="utf8"),
        }
    )
    server = ROOT / "dist/server"
    server.mkdir(parents=True, exist_ok=True)
    script = (HOST / "worker.mjs").read_text(encoding="utf8")
    (server / "index.js").write_text(
        "const ASSETS = "
        + json.dumps(assets)
        + ";\n"
        + "const DEMO = "
        + json.dumps(DEMO.export())
        + ";\n"
        + "const SYSTEM = "
        + json.dumps(SYSTEM)
        + ";\n"
        + script,
        encoding="utf8",
    )


if __name__ == "__main__":
    build()
