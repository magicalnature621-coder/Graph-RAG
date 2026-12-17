"""Thread-safe, bounded snapshot cache for a single application process."""

from collections import OrderedDict
from secrets import token_urlsafe
from threading import Lock
from time import monotonic

from .graph import Graph


class GraphStore:
    def __init__(self, capacity: int, ttl: int):
        self.capacity = capacity
        self.ttl = ttl
        self._lock = Lock()
        self._items: OrderedDict[str, tuple[float, Graph]] = OrderedDict()

    def put(self, graph: Graph) -> str:
        key = token_urlsafe(24)
        with self._lock:
            self._items[key] = (monotonic() + self.ttl, graph)
            while len(self._items) > self.capacity:
                self._items.popitem(last=False)
        return key

    def get(self, key: str) -> Graph | None:
        with self._lock:
            if key not in self._items:
                return None
            expires, graph = self._items[key]
            if monotonic() >= expires:
                del self._items[key]
                return None
            self._items.move_to_end(key)
            return graph
