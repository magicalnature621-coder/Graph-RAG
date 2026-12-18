"""Read a public GitHub default-branch archive without extracting files to disk."""

import io
import re
import time
import zipfile
import zlib
from http.client import HTTPException
from tempfile import TemporaryFile
from typing import BinaryIO
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, build_opener

MAX_ARCHIVE = 100 * 1024**2
MAX_ENTRIES = 20_000
MAX_INDEX_BYTES = 32_000_000
MAX_SCAN_BYTES = 64_000_000
MAX_FILE_BYTES = 500_000
TEXT = re.compile(r"\.(?:[cm]?[jt]sx?|py|css|html?|md|json|c|cpp|h|hpp)$", re.I)


class ImportFailure(Exception):
    """Safe message for the user when GitHub is unavailable."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def repository_name(url: str) -> str:
    match = re.fullmatch(
        r"https://github\.com/([a-zA-Z0-9-]{1,39})/([\w.-]{1,104})/?", url.strip(), re.ASCII
    )
    if not match or not match[2].removesuffix(".git").strip("."):
        raise ValueError("Use https://github.com/owner/repository for a public repository.")
    return match[1] + "/" + match[2].removesuffix(".git")


def fetch_archive(repo: str) -> BinaryIO:
    target = f"https://codeload.github.com/{repo}/zip/HEAD"
    deadline = time.monotonic() + 120
    # Python 3.10 zipfile needs seekable(), missing on its SpooledTemporaryFile.
    data = TemporaryFile(mode="w+b")
    try:
        with build_opener(NoRedirect()).open(target, timeout=30) as response:
            while chunk := response.read1(65536):
                if time.monotonic() > deadline:
                    raise TimeoutError
                if data.tell() + len(chunk) > MAX_ARCHIVE:
                    raise ValueError("Archive exceeds 100 MiB.")
                data.write(chunk)
            data.seek(0)
            return data
    except ValueError:
        data.close()
        raise
    except HTTPError as exc:
        data.close()
        exc.close()
        if exc.code == 404:
            raise ImportFailure("Repository not found. Check the URL and public access.") from exc
        raise ImportFailure(f"GitHub returned HTTP {exc.code}. Try again later.") from exc
    except (OSError, HTTPException) as exc:
        data.close()
        raise ImportFailure("Could not download the repository. Check your connection.") from exc


def read_files(data: bytes | BinaryIO) -> dict[str, str | None]:
    """Retain tree entries even if their source is binary or beyond the index budget."""
    files = {}
    remaining = MAX_SCAN_BYTES
    try:
        with zipfile.ZipFile(io.BytesIO(data) if isinstance(data, bytes) else data) as archive:
            if len(archive.infolist()) > MAX_ENTRIES:
                raise ValueError(f"Choose a smaller repository (limit {MAX_ENTRIES:,} entries).")

            # Read config and source before bulk data, preserving every path.
            def priority(item):
                name = item.filename.partition("/")[2]
                if name.lower() in {"readme.md", "tsconfig.json", "jsconfig.json", "package.json"}:
                    return 0
                return 2 if name.endswith((".json", ".md")) else 1

            for item in sorted(archive.infolist(), key=priority):
                key = item.filename.partition("/")[2].rstrip("/")
                if not key:
                    continue
                parts = key.split("/")
                if len(parts) > 100 or any(p in {"", ".", ".."} for p in parts):
                    raise ValueError("Unsupported repository path.")
                if item.is_dir():
                    files[key + "/"] = None
                    continue
                files[key] = None
                if TEXT.search(key) and item.file_size <= min(remaining, MAX_FILE_BYTES):
                    raw = archive.read(item)
                    remaining -= len(raw)
                    if b"\0" not in raw:
                        files[key] = raw.decode(errors="replace")
    except (zipfile.BadZipFile, RuntimeError, OSError, EOFError, zlib.error) as exc:
        raise ImportFailure("Unable to read the GitHub ZIP archive.") from exc
    return files


def download(url: str) -> tuple[str, dict[str, str | None]]:
    repo = repository_name(url)
    archive = fetch_archive(repo)
    try:
        return repo, read_files(archive)
    finally:
        if not isinstance(archive, bytes):
            archive.close()
