"""Runtime settings for a single local deployment."""

import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Settings:
    host: str = "127.0.0.1"
    port: int = 8765
    model: str = "llama3.2"
    groq_model: str = "openai/gpt-oss-20b"
    model_timeout: int = 60
    groq_key: str = field(default="", repr=False)
    manage_groq_key: bool = False
    cache_size: int = 3
    cache_ttl: int = 1800

    @classmethod
    def from_env(cls):
        settings = cls(
            host=os.getenv("BRANCHLINE_HOST", cls.host),
            port=int(os.getenv("BRANCHLINE_PORT", cls.port)),
            model=os.getenv("OLLAMA_MODEL", cls.model).strip(),
            groq_model=os.getenv("GROQ_MODEL", cls.groq_model).strip(),
            model_timeout=int(os.getenv("OLLAMA_TIMEOUT", cls.model_timeout)),
            cache_size=int(os.getenv("GRAPH_CACHE_SIZE", cls.cache_size)),
            cache_ttl=int(os.getenv("GRAPH_TTL_SECONDS", cls.cache_ttl)),
        )
        if settings.host not in {"127.0.0.1", "0.0.0.0"} or not 1 <= settings.port <= 65535:
            raise ValueError("Invalid Branchline bind address or port")
        if min(settings.cache_size, settings.cache_ttl, settings.model_timeout) < 1:
            raise ValueError("Timeouts and cache size must be positive")
        return settings
