"""HTTP boundary. Clients submit questions, never preassembled model prompts."""

from threading import BoundedSemaphore

from flask import Flask, request
from werkzeug.exceptions import BadRequest, HTTPException, NotFound, ServiceUnavailable

from . import graph_rag
from .config import Settings
from .demo import DEMO
from .ingestion import ImportFailure
from .store import GraphStore


def field(name: str, limit: int) -> str:
    data = request.get_json()
    value = data.get(name) if isinstance(data, dict) else None
    if not isinstance(value, str) or not 0 < len(value.strip()) <= limit:
        raise BadRequest(f"Expected {name} to contain 1 to {limit} characters.")
    return value.strip()


def create_app(settings: Settings | None = None) -> Flask:
    settings = settings or Settings.from_env()
    app = Flask(__name__)
    app.config.update(MAX_CONTENT_LENGTH=16384, TRUSTED_HOSTS=["127.0.0.1", "localhost", "[::1]"])
    app.json.ensure_ascii = False
    store = GraphStore(settings.cache_size, settings.cache_ttl)
    imports = BoundedSemaphore(1)
    questions = BoundedSemaphore(2)

    @app.before_request
    def check_origin():
        if request.method == "POST" and request.headers.get("Origin") not in {
            None,
            request.host_url.rstrip("/"),
        }:
            return {"error": "Cross-origin requests are disabled."}, 403

    @app.after_request
    def headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        )
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.errorhandler(HTTPException)
    def http_error(exc):
        return {"error": exc.description}, exc.code

    @app.errorhandler(ImportFailure)
    def github_error(exc):
        return {"error": str(exc)}, 502

    @app.get("/")
    def home():
        return app.send_static_file("index.html")

    @app.get("/healthz")
    def health():
        return {"status": "ok"}

    @app.get("/api/demo")
    def demo():
        return {"graph_id": "demo", "graph": DEMO.export()}

    @app.post("/api/map")
    def analyze():
        url = field("url", 512)
        if not imports.acquire(blocking=False):
            raise ServiceUnavailable("Another repository is loading. Try again shortly.")
        try:
            graph = graph_rag.index_repository(url)
            return app.json.response(graph_id=store.put(graph), graph=graph.export())
        except ValueError as exc:
            raise BadRequest(str(exc)) from exc
        finally:
            imports.release()

    @app.post("/api/ask")
    def ask():
        key = field("graph_id", 64)
        question = field("question", 1000)
        graph = DEMO if key == "demo" else store.get(key)
        if graph is None:
            raise NotFound("Repository session expired. Map the repository again.")
        if not questions.acquire(blocking=False):
            raise ServiceUnavailable("Question queue full. Try again shortly.")
        try:
            return graph_rag.ask(graph, question, settings)
        finally:
            questions.release()

    return app
