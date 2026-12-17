import io
import unittest
import zipfile
from unittest.mock import patch

from branchline import ingestion
from branchline.demo import DEMO
from branchline.graph import build_graph
from branchline.retrieval import retrieve
from branchline.store import GraphStore


def archive(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, content in files.items():
            z.writestr(f"project-head/{name}", content)
    return buf.getvalue()


class ImportTests(unittest.TestCase):
    def test_public_urls(self):
        self.assertEqual(
            ingestion.repository_name("https://github.com/user/my.repo.git/"), "user/my.repo"
        )
        for url in [
            "https://github.com.example.org/user/project",
            "https://github.com/user/../",
            "file:///tmp/file",
            "https://github.com/a/b?x=1",
        ]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                ingestion.repository_name(url)

    def test_budgets_keep_tree(self):
        data = archive(
            {"a.py": "abc", "b.py": "def", "empty/": "", "img.bin": b"\0", "zero.py": b"\0"}
        )
        with patch.object(ingestion, "MAX_INDEX_BYTES", 4):
            files = ingestion.read_files(data)
        self.assertEqual(
            files, {"a.py": "abc", "b.py": None, "empty/": None, "img.bin": None, "zero.py": None}
        )

    def test_invalid_archive(self):
        with self.assertRaises(ingestion.ImportFailure):
            ingestion.read_files(b"not a zip")
        with self.assertRaises(ValueError):
            ingestion.read_files(archive({"../escaped.py": "a"}))

    def test_download_size(self):
        with (
            patch("branchline.ingestion.build_opener") as opener,
            patch.object(ingestion, "MAX_ARCHIVE", 2),
        ):
            opener.return_value.open.return_value = io.BytesIO(b"abc")
            with self.assertRaises(ValueError):
                ingestion.download("https://github.com/user/project")


class GraphTests(unittest.TestCase):
    def test_demo(self):
        self.assertEqual(len(DEMO.links), 5)
        self.assertIn(("tests/auth.test.ts", "src/auth.ts", 1), DEMO.links)

    def test_python_cycles(self):
        graph = build_graph(
            "sample",
            {
                "pkg/a.py": "from . import b\nfrom . import b",
                "pkg/b.py": "import pkg.a",
                "icon.png": None,
                "broken.py": "(",
            },
        )
        self.assertEqual(len(graph.links), 2)
        self.assertIn(("pkg/a.py", "pkg/b.py", 1), graph.links)
        self.assertEqual(graph.children["pkg"], ["pkg/a.py", "pkg/b.py"])
        self.assertFalse(graph.nodes["icon.png"])

    def test_src_layout_and_nested_imports(self):
        graph = build_graph(
            "test",
            {"main.py": "import pkg.a", "src/pkg/a.py": "from . import b", "src/pkg/b.py": ""},
        )
        self.assertEqual(len(graph.links), 2)

    def test_repository_overview(self):
        result = retrieve(DEMO, "what is this repo")
        self.assertEqual(result.paths[0], "README.md")
        self.assertIn("Orbit session viewer", result.summary)
        self.assertIn("src/main.ts", result.paths)

    def test_overview_without_docs(self):
        graph = build_graph("user/sample", {"main.py": "import helper", "helper.py": ""})
        result = retrieve(graph, "What does this repository do?")
        self.assertIn("user/sample", result.summary)
        self.assertIn("main.py L1 → helper.py", result.summary)

    def test_ranking_and_neighborhood(self):
        result = retrieve(DEMO, "What uses auth.ts?")
        self.assertEqual(result.paths[0], "src/auth.ts")
        self.assertIn("src/main.ts", result.paths)
        self.assertIn("src/store.ts", result.paths)
        self.assertIn("tests/auth.test.ts L1 → src/auth.ts", result.summary)
        self.assertIn("2 export const login", result.excerpts[0])

    def test_folders_and_limits(self):
        graph = build_graph(
            "sample", {f"dir/{n}.py": "import core" for n in range(30)} | {"core.py": "pass"}
        )
        self.assertIn("30 direct children", retrieve(graph, "dir").summary)
        result = retrieve(graph, "core.py")
        self.assertEqual(len(result.paths), 8)
        self.assertEqual(result.summary.count("→"), 12)

    def test_cache_capacity_and_expiry(self):
        store = GraphStore(2, 60)
        with patch("branchline.store.monotonic", return_value=1):
            a, b = store.put(DEMO), store.put(DEMO)
            self.assertIs(store.get(a), DEMO)
            store.put(DEMO)
            self.assertIsNone(store.get(b))
        with patch("branchline.store.monotonic", return_value=61):
            self.assertIsNone(store.get(a))
