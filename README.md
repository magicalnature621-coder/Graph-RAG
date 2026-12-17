# Branchline · Graph-RAG

Explore the file tree and dependencies of a public GitHub repository, then ask questions about the code. The graph and retrieval run locally. Choose Ollama or optional Groq generation. The demo works without a GitHub account or a model.

## Run on Windows

Install Python 3.10 or newer. Double-click **Start.cmd** in the repository root. The launcher creates a virtual environment, installs pinned dependencies and opens [Branchline](http://127.0.0.1:8765). Keep the terminal open. Press Ctrl+C to stop.

For a manual setup in PowerShell, run these commands in the project folder.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

On Linux or macOS, use `python3 -m venv .venv` and replace the Python executable in the next two commands with `.venv/bin/python`.

## Save a Groq key once

In a terminal with the project's virtual environment active, run `python app.py --save-groq-key`. Enter only the key at the hidden prompt. This also replaces an outdated key. The launcher stores it as plain text in `%LOCALAPPDATA%\Branchline\.env` on Windows, outside the repository. Keep this file private. All local copies of Branchline for that user share it.

With the saved key, `Start.cmd` or `python app.py` opens the app on port 8766. Use **Answer model** above the question box to choose Groq, Ollama or Graph only. Changing models keeps the current graph and question. Send the question again to compare answers. The browser remembers your choice for this site. Only the provider name is stored in the browser. Questions, graph facts and selected source excerpts go to Groq. `GROQ_API_KEY` overrides the saved value in Groq mode. `python app.py --ollama` uses local generation on port 8765 without reading the file. Remove the GROQ_API_KEY entry from the file to return to local generation by default.

### Troubleshooting answers

If Groq rejects the saved key, select **Groq → Update Groq key**, enter a valid key from [Groq Console](https://console.groq.com/keys) and choose **Verify & save**. The app checks the read-only model list before writing to the local file. Send your question again. This form appears for locally managed keys on loopback. Environment-provided keys must be updated through the environment.

Ollama streams partial text to the browser. The local prompt includes at most three short excerpts and the model stays warm for 20 minutes. Rapid repeats of a successful Ollama question use a per-tab cache of up to 24 answers, cleared when you reload or map another repository. Graph evidence remains available if a provider fails.

## Try the graph

1. Ask **What uses auth.ts?** in the Orbit demo. Select a matching file to see its incoming and outgoing references.
2. Paste `https://github.com/pallets/flask` and select **Map repository**. Search for `app.py` and press Enter.
3. Drag to pan, scroll to zoom, and click a node to read its source. Purple arrows point from an importing file to its dependency. The JSON export includes indexed source code.

For generated answers, install Ollama, run `ollama pull llama3.2` and keep Ollama running locally. If generation fails, the app returns graph facts and paths. Check generated claims against the cited source lines.

## Where the GraphRAG code lives

Start with [branchline/graph_rag.py](branchline/graph_rag.py). It coordinates two operations.

- **Index a repository.** [ingestion.py](branchline/ingestion.py) validates the URL and reads the default branch ZIP in memory. [graph.py](branchline/graph.py) builds the parent/child and incoming/outgoing indexes. [store.py](branchline/store.py) keeps a bounded, expiring set of snapshots with distinct IDs so tabs can query different repositories.
- **Answer a question.** [retrieval.py](branchline/retrieval.py) assigns 10 points per path match or 1 per source-only match. It expands the top result by one hop, gathers up to 12 reference facts and selects up to eight paths for context. [generation.py](branchline/generation.py) submits those facts and numbered excerpts to local Ollama. An unmatched question skips the model.

[app.py](app.py) starts Waitress. [api.py](branchline/api.py) handles JSON validation, origin checks, request limits and errors. [static/](branchline/static/) contains HTML, CSS and JavaScript for rendering, navigation and requests. The browser sends a graph ID and question. Python builds the prompt.

## HTTP interface

Send JSON with `Content-Type: application/json`. The original prototype's routes have moved under `/api`.

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| GET | `/healthz` | — | Server availability |
| GET | `/api/demo` | — | Demo graph and ID |
| POST | `/api/map` | `{"url":"https://github.com/pallets/flask"}` | `graph_id` and `graph` with nodes, links and source |
| POST | `/api/ask` | `{"graph_id":"demo","provider":"ollama","question":"What uses auth.ts?"}` | `answer`, `paths` and `mode` (generated, graph or no_match) |

An expired or evicted graph ID returns HTTP 404. Remap the repository. The server accepts one import and two questions concurrently. Busy requests receive HTTP 503.

## Deployment and configuration

This is a **single-process local application**. There is no user login. Keep it on loopback. The cache lives in memory and resets on restart. Public multi-user hosting would require authentication, project permissions, shared storage and resource isolation for archive processing.

Set environment variables before starting the server. Use `python app.py --quiet` to skip browser launch.

| Variable | Default | Purpose |
| --- | --- | --- |
| BRANCHLINE_HOST | 127.0.0.1 | Bind address. The container uses 0.0.0.0 internally. |
| BRANCHLINE_PORT | 8765 | HTTP port |
| GRAPH_CACHE_SIZE | 3 | Maximum cached repositories |
| GRAPH_TTL_SECONDS | 1800 | Snapshot lifetime from import |
| OLLAMA_MODEL | llama3.2 | Empty disables generation |
| OLLAMA_TIMEOUT | 60 | Model request timeout in seconds |

The non-root container runs in graph-only mode. The local Ollama endpoint inside a container is separate from the host.

```sh
docker build -t branchline .
docker run --rm -p 127.0.0.1:8765:8765 branchline
```

## Scope and limits

- Use trusted public repositories. The importer reads the archive without checking out or running project code. GitHub archives may omit submodule contents and export-ignored files.
- Limits are 100 MiB compressed, 20,000 archive entries, 100 path components and 100,000 dependency edges. The tree retains unsupported files. Text indexing stops at 500 KB per file and 32 MB total. The preview displays the first 10,000 characters. Large SVG graphs may render slowly.
- Python imports use the AST. Relative JavaScript, TypeScript, HTML, CSS and C/C++ references use pattern matching. Aliases, dynamic loading and runtime calls may be missed. Edges show the earliest detected source line.
- Retrieval uses keywords and one-hop traversal. It has no embedding index. Try a specific path or identifier when a conceptual question misses.

## Development

In an activated virtual environment, run the following from the project root. The offline tests use ZIP fixtures and simulated Ollama responses.

```sh
python -m pip install -r requirements-dev.txt
python -m pip check
ruff check .
ruff format --check .
python -m unittest discover -v
node --check branchline/static/app.js
```

The [CI workflow](.github/workflows/ci.yml) runs checks on Python 3.10 and 3.13 and tests the container health endpoint.
