"""Per-user Groq configuration shared by local Branchline checkouts."""

import os
from pathlib import Path
from tempfile import NamedTemporaryFile


def env_path() -> Path:
    base = os.getenv("LOCALAPPDATA") or os.getenv("XDG_CONFIG_HOME")
    return (Path(base) if base else Path.home() / ".config") / "Branchline" / ".env"


def read_key(path: Path) -> str:
    if not path.is_file():
        return ""
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        name, sep, value = line.partition("=")
        if sep and name.strip() == "GROQ_API_KEY":
            return value.strip().strip("'").strip('"')
    return ""


def validate_format(key: str) -> None:
    # Groq keys are single-line tokens. Reject pasted shell commands and assignments.
    if (
        not key.startswith("gsk_")
        or len(key) < 12
        or not key.isascii()
        or not all(char.isalnum() or char in "_-" for char in key)
    ):
        raise ValueError("Paste only the Groq key starting with gsk_. No key was saved.")


def save_key(path: Path, key: str) -> None:
    validate_format(key)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    old = path.read_text(encoding="utf-8-sig") if path.exists() else ""
    lines = [line for line in old.splitlines() if line.partition("=")[0].strip() != "GROQ_API_KEY"]
    lines.append("GROQ_API_KEY=" + key)
    tmp = NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", delete=False)
    try:
        with tmp:
            tmp.write("\n".join(lines) + "\n")
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)
