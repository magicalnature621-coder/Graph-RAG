"""Local launcher. Use python app.py --quiet for headless operation."""

import argparse
import logging
import webbrowser

from waitress import create_server

from branchline.api import create_app
from branchline.config import Settings


def main():
    parser = argparse.ArgumentParser(description="Run Branchline")
    parser.add_argument("--quiet", action="store_true", help="Do not open a browser")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    settings = Settings.from_env()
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
