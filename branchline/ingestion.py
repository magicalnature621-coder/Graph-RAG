"""Read a public GitHub default-branch archive without writing its contents to disk."""

import io
import re
import time
import zipfile
import zlib
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, build_opener

MAX_ARCHIVE = 100 * 1024**2
MAX_ENTRIES = 20_000
MAX_INDEX_BYTES = 32_000_000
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


def fetch_archive(repo: str) -> bytes:
    target = f"https://codeload.github.com/{repo}/zip/HEAD"
    deadline = time.monotonic() + 45
    try:
        with build_opener(NoRedirect()).open(target, timeout=15) as response:
            data = io.BytesIO()
            while chunk := response.read1(65536):
                if time.monotonic() > deadline:
                    raise TimeoutError
                if data.tell() + len(chunk) > MAX_ARCHIVE:
                    raise ValueError("Archive exceeds 100 MiB.")
                data.write(chunk)
            return data.getvalue()
    except HTTPError as exc:
        if exc.code == 404:
            raise ImportFailure("Repository not found. Check the URL and public access.") from exc
        raise ImportFailure(f"GitHub returned HTTP {exc.code}. Try again later.") from exc
    except OSError as exc:
        raise ImportFailure("Could not download the repository. Check your connection.") from exc


def read_files(data: bytes) -> dict[str, str | None]:
    """Retain tree entries even if their source is binary or beyond the index budget."""
    files = {}
    remaining = MAX_INDEX_BYTES
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if len(archive.infolist()) > MAX_ENTRIES:
                raise ValueError(f"Choose a smaller repository (limit {MAX_ENTRIES:,} entries).")
            for item in archive.infolist():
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
    return repo, read_files(fetch_archive(repo))
