"""HTTP boundary. Clients submit questions, never preassembled model prompts."""

import json
from dataclasses import replace
from threading import BoundedSemaphore, Lock

from flask import Flask, Response, request
from werkzeug.exceptions import BadRequest, HTTPException, NotFound, ServiceUnavailable

from . import generation, graph_rag, groq_env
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
    key_lock = Lock()
    manage_key = (
        settings.manage_groq_key and settings.host == "127.0.0.1" and bool(settings.groq_key)
    )

    # Keep each route immutable. A choice in one tab must never redirect another tab's question.
    providers = {"graph": replace(settings, model="", groq_key="")}
    if settings.model:
        providers["ollama"] = replace(settings, groq_key="")
    if settings.groq_key and settings.groq_model:
        providers["groq"] = replace(settings, model=settings.groq_model)
    default = "groq" if "groq" in providers else "ollama" if "ollama" in providers else "graph"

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
        return {
            "graph_id": "demo",
            "graph": DEMO.export(),
            "uses_groq": default == "groq",
            "default_provider": default,
            "can_update_key": manage_key,
            "models": {name: config.model for name, config in providers.items()},
        }

    @app.post("/api/groq-key")
    def update_key():
        if (
            not manage_key
            or request.remote_addr != "127.0.0.1"
            or request.headers.get("Origin") != request.host_url.rstrip("/")
        ):
            return {"error": "Key updates require the local app and a same-origin browser."}, 403
        key = field("key", 256)
        with key_lock:
            try:
                generation.check_groq_key(key, settings.groq_model)
                groq_env.save_key(groq_env.env_path(), key)
            except (ValueError, generation.KeyRejected) as exc:
                return {"error": str(exc)}, 400
            except generation.ModelUnavailable as exc:
                return {"error": str(exc)}, 502
            except OSError:
                return {"error": "Cannot write the local .env file."}, 500
            providers["groq"] = replace(settings, model=settings.groq_model, groq_key=key)
        return {"saved": True}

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
        provider = request.get_json().get("provider", default)
        if not isinstance(provider, str) or provider not in providers:
            raise BadRequest("That model is unavailable. Refresh the page and choose another.")
        graph = DEMO if key == "demo" else store.get(key)
        if graph is None:
            raise NotFound("Repository session expired. Map the repository again.")
        if not questions.acquire(blocking=False):
            raise ServiceUnavailable("Question queue full. Try again shortly.")
        config = providers[provider]
        if provider == "ollama" and request.get_json().get("stream") is True:

            def events():
                for event in graph_rag.answer_events(graph, question, config, stream=True):
                    if "mode" in event:
                        event.update(provider=provider, model=config.model)
                    yield json.dumps(event) + "\n"

            response = Response(events(), mimetype="application/x-ndjson")
            response.call_on_close(questions.release)
            return response
        try:
            result = graph_rag.ask(graph, question, config)
            return {**result, "provider": provider, "model": providers[provider].model}
        finally:
            questions.release()

    return app
