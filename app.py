"""Local launcher. Use python app.py --quiet for headless operation."""

import argparse
import logging
import os
import sys
import webbrowser
from dataclasses import replace
from getpass import getpass

from waitress import create_server

from branchline.api import create_app
from branchline.config import Settings
from branchline.generation import ModelUnavailable, check_groq_key
from branchline.groq_env import env_path, read_key, save_key


def main():
    parser = argparse.ArgumentParser(description="Run Branchline")
    parser.add_argument("--quiet", action="store_true", help="Do not open a browser")
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--ollama", action="store_true", help="Use local Ollama even with a saved Groq key"
    )
    group.add_argument(
        "--save-groq-key", action="store_true", help="Save or replace the local Groq key and exit"
    )
    group.add_argument(
        "--groq",
        action="store_true",
        help="Send questions and retrieved evidence to Groq on a separate local port",
    )
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    settings = Settings.from_env()
    path = env_path()
    saved = "" if args.ollama or args.save_groq_key else read_key(path)
    if args.save_groq_key or (
        args.groq and not saved and not os.getenv("GROQ_API_KEY", "").strip()
    ):
        if not sys.stdin.isatty():
            parser.error("Enter your key in a terminal or set GROQ_API_KEY.")
        print(f"Graph-RAG | Groq setup. Save one key in plain text at {path}")
        print(
            "Choose Groq or Ollama on the website. Only Groq sends questions and excerpts to the cloud."
        )
        saved = getpass("Paste Groq API key (hidden) and press Enter: ").strip()
        try:
            check_groq_key(saved, settings.groq_model)
            save_key(path, saved)
        except (ValueError, ModelUnavailable) as exc:
            parser.error(str(exc))
        print("Saved. Future launches will read the key automatically.")
        if args.save_groq_key:
            return
    if args.groq or saved:
        print(
            "Choose a model in the sidebar. Groq sends questions and selected code excerpts to the cloud."
        )
        key = os.getenv("GROQ_API_KEY", "").strip() or saved
        if not key or not key.isascii() or not key.isprintable() or " " in key:
            parser.error("Supply a valid Groq API key in a terminal or set GROQ_API_KEY.")
        settings = replace(
            settings,
            groq_key=key,
            manage_groq_key=not os.getenv("GROQ_API_KEY", "").strip(),
            port=int(os.getenv("GROQ_APP_PORT", "8766")),
            host="127.0.0.1",
        )
    server = create_server(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        threads=6,
        max_request_body_size=16384,
        connection_limit=64,
    )
    url = f"http://127.0.0.1:{settings.port}"
    logging.info("Branchline available at %s", url)
    if not args.quiet:
        webbrowser.open(url)
    server.run()


if __name__ == "__main__":
    main()
