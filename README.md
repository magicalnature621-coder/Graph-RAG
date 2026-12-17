# Graph-RAG

Branchline maps a public GitHub repository at its default branch. Run python app.py with Python 3.10 or newer, or double-click Start.cmd on Windows. Open http://127.0.0.1:8765 if needed. No pip packages required.

Paste a repository URL and click Map repository. Drag to pan, scroll to zoom, press Enter in path search, and click nodes to inspect incoming and outgoing references. Purple arrows point to dependencies. Export includes indexed source. The initial Orbit repository is a fictional example.

Questions use keyword ranking over paths and text followed by one-hop graph expansion and matching source excerpts. For generated answers install Ollama locally, run ollama pull llama3.2 and keep Ollama running. Otherwise the app displays graph facts and matching paths. Verify generated answers against source.

The app reads ZIP entries in memory without executing repository code. Use trusted public projects. The tree reflects GitHub's archive, excluding submodule contents and export-ignored files. Archives above 100 MiB are rejected. Very large trees can slow the SVG viewer. Text indexing covers selected extensions up to 500 KB per file and 32 MB total. Preview shows the first 10,000 characters. Python AST imports and pattern-based relative JS/TS, HTML, CSS and C/C++ references are approximate. Aliases, dynamic loads and runtime calls may be missed. Each pair shows the first detected line.

Run python -m unittest for offline tests.
