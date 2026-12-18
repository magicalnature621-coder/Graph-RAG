import io
import unittest
from unittest.mock import patch

from branchline import ingestion
from branchline.api import create_app
from branchline.config import Settings
from branchline.graph import build_graph
from tests.test_graph import archive


class LargeGraphTests(unittest.TestCase):
    def setUp(self):
        self.client = create_app(Settings(model="")).test_client()

    def map_files(self, files):
        stream = io.BytesIO(archive(files))
        with patch.object(ingestion, "fetch_archive", return_value=stream):
            response = self.client.post("/api/map", json={"url": "https://github.com/user/repo"})
        self.assertTrue(stream.closed)
        self.assertEqual(response.status_code, 200)
        return response.json["graph"], {"graph_id": response.json["graph_id"]}

    def test_full_tree_without_eager_source(self):
        files = {f"src/{i}.ts": "import './base'" for i in range(450)}
        files["src/base.ts"] = "export const x = 'café';" * 500
        graph, key = self.map_files(files | {"image.png": b"\0"})
        self.assertEqual(len(graph["nodes"]), len(files) + 3)
        self.assertEqual(len(graph["links"]), 450)
        self.assertEqual(graph["source"], {})
        self.assertCountEqual(graph["indexed"], files)
        preview = self.client.post("/api/preview", json=key | {"path": "src/base.ts"})
        self.assertEqual(preview.json, {"text": files["src/base.ts"][:10000], "partial": True})
        with self.client.post("/api/export", json=key) as response:
            exported = response.json
        self.assertEqual(exported["source"], files)
        self.assertEqual(exported["links"], graph["links"])
        self.assertEqual(exported["nodes"], graph["nodes"])
        for path in ("image.png", "../src/base.ts", None):
            response = self.client.post("/api/preview", json=key | {"path": path})
            self.assertEqual(response.status_code, 404)

    def test_alias_resolved_before_source_is_trimmed(self):
        files = {
            "tsconfig.json": '{"compilerOptions":{"baseUrl":"./src","paths":{"@/*":["./*"]}}}',
            "src/main.ts": "//" + "é" * 100 + "\nimport x from '@/core'",
            "src/core/index.ts": "export default 1",
        }
        with patch.object(ingestion, "MAX_INDEX_BYTES", 120):
            graph, key = self.map_files(files)
        self.assertEqual(graph["links"], [["src/main.ts", "src/core/index.ts", 2]])
        self.assertIn("src/main.ts", graph["truncated"])
        preview = self.client.post("/api/preview", json=key | {"path": "src/main.ts"}).json
        self.assertTrue(preview["partial"])
        self.assertTrue(files["src/main.ts"].startswith(preview["text"]))
        with self.client.post("/api/export", json=key) as response:
            source = response.json["source"]
        self.assertLessEqual(sum(len(text.encode()) for text in source.values()), 120)
        self.assertEqual(source["src/core/index.ts"], files["src/core/index.ts"])

    def test_invalid_config_does_not_guess_alias(self):
        graph = build_graph(
            "test", {"tsconfig.json": "{", "src/base.ts": "", "src/main.ts": "import '@/base'"}
        )
        self.assertEqual(graph.links, [])

    def test_expired_graph(self):
        for route in ("preview", "export"):
            response = self.client.post("/api/" + route, json={"graph_id": "missing"})
            self.assertEqual(response.status_code, 404)
            self.assertIn("expired", response.json["error"])

    def test_source_takes_priority_over_bulk_data(self):
        with patch.object(ingestion, "MAX_SCAN_BYTES", 4):
            files = ingestion.read_files(archive({"a.json": "[]", "z.ts": "f()"}))
        self.assertEqual(files, {"z.ts": "f()", "a.json": None})

    @patch("branchline.ingestion.build_opener")
    def test_fetch_archive_rewinds_and_closes(self, opener):
        response = io.BytesIO(archive({"index.ts": "f()"}))
        opener.return_value.open.return_value = response
        _, files = ingestion.download("https://github.com/user/repo")
        self.assertTrue(response.closed)
        self.assertEqual(files, {"index.ts": "f()"})
