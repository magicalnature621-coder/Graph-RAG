# Branchline · Graph-RAG

Explore the file tree and dependencies of a public GitHub repository, then ask questions about the code. The graph and retrieval run locally. Choose Ollama or optional Groq generation. The demo works without a GitHub account or a model.

## Public deployment on Render

[Deploy to Render](https://render.com/deploy?repo=https://github.com/magicalnature621-coder/Graph-RAG)

The [Blueprint](render.yaml) runs [Dockerfile.render](Dockerfile.render) on a free web service. Supply `GROQ_API_KEY` in Render's environment settings. Keep it out of Git, build arguments and browser code. Use the service's default HTTPS URL. This deployment accepts requests from its own Render origin and serves `/healthz`. The Blueprint disables automatic redeploys. Deploy the latest commit from the Render dashboard after changes.

Anyone with the URL can map a public repository and ask questions without signing in. Groq requests consume the site's configured quota. [The server](hosted/render.mjs) limits Groq to 5 requests per client per minute, 15 per minute overall and 120 per hour. Archive downloads have limits of 4, 15 and 100 respectively. These counters are per process and reset on restart. They do not guarantee a spending cap. Review provider usage and set account limits where available. Graph-only questions run in the browser.

Each tab uses the same Python graph engine as the desktop app via Pyodide. Reloading clears the graph. A large project requires sufficient browser memory. Ollama runs only in the desktop version.

## Guest access and saved answers

Guests can map repositories and ask questions immediately. On Render, use **Sign up** or **Log in** to start saving subsequent questions and answers. Open **Chat history** to revisit an answer, reopen its repository at the current revision, or delete a saved entry. Chats include the repository name, provider and time. Answers can include source excerpts. The graph itself stays in the tab. Logging out clears the displayed question and answer.

### Render and Neon

The Render build uses Better Auth with email and password, same-origin session cookies and Neon Postgres. Signups start a session immediately. Email delivery and address verification are not configured. The server checks ownership for every history operation. Only the server receives database credentials.

1. Install Node 24 or newer and run `npm ci --prefix hosted --ignore-scripts`.
2. Set `DATABASE_URL` in your shell to the direct owner connection for an empty Neon database and run `node hosted/migrate.mjs`. This creates the auth tables and applies [the history schema](accounts/neon.sql).
3. Use a separate login with SELECT, INSERT, UPDATE and DELETE on the five application tables. Set its pooled URL as `DATABASE_URL` in Render with `sslmode=verify-full`. Set `BETTER_AUTH_SECRET` to a stable random secret of at least 32 bytes and keep `GROQ_API_KEY`. Render supplies `RENDER_EXTERNAL_URL`.
4. Build with `python -m hosted.build`. To test with a test database, export the runtime URL and run `node hosted/smoke.mjs`. The test creates and cleans up two disposable users.

### Optional standalone Python accounts

The Python app defaults to guest mode. For a separate local installation, create a Supabase project and apply [the database migration](accounts/001_history.sql) once. Enable email and password signup in Supabase Auth, set the Site URL to the deployment URL and configure custom SMTP for public email confirmation. Add the project HTTPS URL and its **publishable** key to [account-config.js](branchline/static/account-config.js). Never put an administrative key, database password or Groq key in this file. Missing settings leave the application in guest mode.

The browser uses the pinned Supabase Auth client. The database derives ownership from the authenticated session and uses row-level policies for reads, writes and deletes. To rebuild the bundled client and run the account tests, run `npm ci --ignore-scripts`, `npm run build` and `npm test` inside `accounts/` with Node 24 or newer. Tests use PGlite and simulated Auth responses.

## Run on Windows

Install Python 3.10 or newer. Double-click **Start.cmd** in the repository root. The launcher creates a virtual environment, installs pinned dependencies and opens [Branchline](http://127.0.0.1:8765). Keep the terminal open. Press Ctrl+C to stop.

For a manual setup in PowerShell, run these commands in the project folder.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

On Linux or macOS, use `python3 -m venv .venv` and replace the Python executable in the next two commands with `.venv/bin/python`.

## Configure Groq in VS Code

1. Open the project folder and open `.env` beside `app.py`. If it is missing, copy `.env.example` to `.env`.
2. Set `GROQ_API_KEY` to a key from [Groq Console](https://console.groq.com/keys), save the file and restart the app. Keep the value private. The file is plain text and excluded from Git and the Docker build.
3. Start with `Start.cmd` on Windows. With a key, open http://127.0.0.1:8766 and choose Groq, Ollama or Graph only under **Answer model**. Without a key the default port is 8765. Questions and selected repository excerpts go to Groq only when using that provider.

The backend reads the project file at startup. A nonempty terminal environment variable named `GROQ_API_KEY` takes precedence. Use `python app.py --ollama` for local-only mode. If you prefer hidden input, run `python app.py --save-groq-key` in the VS Code terminal to verify a key and write it to this project's file. The website cannot change your key.

### Troubleshooting answers

Ollama streams partial text to the browser. The local prompt includes at most three short excerpts and the model stays warm for 20 minutes. Rapid repeats of a successful Ollama question use a per-tab cache of up to 24 answers, cleared when you reload or map another repository. Graph evidence remains available if a provider fails.

## Try the graph

1. Ask **What uses auth.ts?** in the Orbit demo. Select a matching file to see its incoming and outgoing references.
2. Paste `https://github.com/pallets/flask` and select **Map repository**. Search for `app.py` and press Enter.
3. Drag to pan, scroll to zoom, and click a node to read its source. Purple arrows point from an importing file to its dependency. The JSON export includes indexed source code.
4. For large projects such as `https://github.com/librecorsa/librecorsa`, open a folder to see its contents or a file to see its incoming and outgoing references. Use the page arrows to browse 16 items at a time. **Up** opens the parent folder and **Root** returns to the top. Search covers the whole tree. Try `src/types/f1.ts` and press Enter.

For generated answers, install Ollama, run `ollama pull llama3.2` and keep Ollama running locally. If generation fails, the app returns graph facts and paths. Check generated claims against the cited source lines.

## Where the GraphRAG code lives

Start with [branchline/graph_rag.py](branchline/graph_rag.py). It coordinates two operations.

- **Index a repository.** [ingestion.py](branchline/ingestion.py) validates the URL and reads the default branch ZIP. The ZIP uses temporary storage that is released after import. [graph.py](branchline/graph.py) builds the parent/child and incoming/outgoing indexes. [store.py](branchline/store.py) keeps a bounded, expiring set of snapshots with distinct IDs so tabs can query different repositories.
- **Answer a question.** [retrieval.py](branchline/retrieval.py) assigns 10 points per path match or 1 per source-only match. It expands the top result by one hop, gathers up to 12 reference facts and selects up to eight paths for context. [generation.py](branchline/generation.py) submits those facts and numbered excerpts to local Ollama. An unmatched question skips the model.

[app.py](app.py) starts Waitress. [api.py](branchline/api.py) handles JSON validation, origin checks, request limits and errors. [static/](branchline/static/) contains HTML, CSS and JavaScript for rendering, navigation and requests. The browser sends a graph ID and question. Python builds the prompt.

## HTTP interface

Send JSON with `Content-Type: application/json`. The original prototype's routes have moved under `/api`.

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| GET | `/healthz` | — | Server availability |
| GET | `/api/demo` | — | Demo graph and ID |
| POST | `/api/map` | `{"url":"https://github.com/pallets/flask"}` | `graph_id` and `graph` with all nodes and links. Large graphs list `indexed` paths instead of embedding source |
| POST | `/api/preview` | `{"graph_id":"demo","path":"README.md"}` | Source preview and a `partial` flag |
| POST | `/api/export` | `{"graph_id":"demo"}` | JSON download with nodes, edges and indexed source |
| POST | `/api/ask` | `{"graph_id":"demo","provider":"ollama","question":"What uses auth.ts?"}` | `answer`, `paths` and `mode` (generated, graph or no_match) |

An expired or evicted graph ID returns HTTP 404. Remap the repository. The server accepts one import and two questions concurrently. Busy requests receive HTTP 503.

## Deployment and configuration

The Flask server is a **single-process local application**. There is no user login. Keep it on loopback. The cache lives in memory and resets on restart. Public multi-user hosting would require authentication, project permissions, shared storage and resource isolation for archive processing.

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

## Separate private Sites deployment

The hosted build uses the same UI, graph builder, import limits and retrieval code. A browser worker runs Python through Pyodide. Your first map or question downloads the runtime. Its files are pinned to version 0.29.3 and checked against SHA-256 digests. The server streams public GitHub ZIPs. Your graph stays in the current tab and clears on reload. Large imports need enough browser memory for the ZIP and index.

In **Groq** mode only, the server sends your question and selected evidence to Groq. **Graph only** keeps retrieval in your tab. Ollama is available in the Desktop version. The hosted version uses a separate server secret, so changing your local `.env` does not update the hosted key.

Build with `python -m hosted.build` from the repository root. The Worker entry point is `dist/server/index.js`. Deploy behind owner-only Sites authentication. The Groq endpoint relies on the platform-provided user identity header and a server-side `GROQ_API_KEY` secret. Keep this deployment private. Anyone allowed to sign in could use the configured Groq account.

## Scope and limits

- Use trusted public repositories. The importer reads the archive without checking out or running project code. GitHub archives may omit submodule contents and export-ignored files.
- Limits are 100 MiB compressed, 20,000 archive entries, 100 path components and 100,000 dependency edges. The tree retains unsupported files. The importer scans up to 64 MB of text, skipping files over 500 KB. It resolves references before trimming larger files to keep up to 32 MB of source for questions and export. The export lists any shortened paths under `truncated`. Previews show up to 10,000 characters. Above 150 nodes or 500 references, the graph displays one folder or file at a time.
- Python imports use the AST. Relative JavaScript, TypeScript, HTML, CSS and C/C++ references use pattern matching. The importer recognizes an explicit `@/*` mapping in a root `tsconfig.json` or `jsconfig.json` written in strict JSON. Other aliases, dynamic loading and runtime calls may be missed. Edges show the earliest detected source line.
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
python -m hosted.build
node --test tests/neighborhood.test.mjs tests/hosted.test.mjs tests/render.test.mjs
```

The [CI workflow](.github/workflows/ci.yml) runs checks on Python 3.10 and 3.13 and tests the container health endpoint.
