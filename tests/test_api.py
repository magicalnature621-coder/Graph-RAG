import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from branchline.api import create_app
from branchline.config import Settings
from branchline.ingestion import ImportFailure
from tests.test_graph import archive


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client = create_app(Settings()).test_client()

    def ask(self, question="What uses auth.ts?", key="demo"):
        return self.client.post("/api/ask", json={"graph_id": key, "question": question})

    @patch("branchline.generation.build_opener")
    def test_groq(self, opener):
        settings = Settings(model="openai/gpt-oss-20b", groq_key="test-secret")
        self.client = create_app(settings).test_client()
        self.assertNotIn("test-secret", repr(settings))
        opener.return_value.open.return_value = io.BytesIO(
            b'{"choices":[{"message":{"content":"See src/main.ts"}}]}'
        )
        self.assertEqual(self.ask().json["answer"], "See src/main.ts")
        request = opener.return_value.open.call_args.args[0]
        self.assertEqual(request.get_header("User-agent"), "Branchline/1.0")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-secret")
        self.assertTrue(self.client.get("/api/demo").json["uses_groq"])
        opener.return_value.open.side_effect = TimeoutError()
        self.assertIn("Groq unavailable", self.ask().json["answer"])

    @patch("branchline.generation.build_opener")
    def test_groq_access_errors(self, opener):
        self.client = create_app(
            Settings(model="openai/gpt-oss-20b", groq_key="dummy")
        ).test_client()
        for status, body, reason in [
            (403, b"error code: 1010", "gateway"),
            (403, b"private details", "permissions"),
            (401, b"private details", "API key"),
        ]:
            with self.subTest(status=status, reason=reason):
                opener.return_value.open.side_effect = HTTPError(
                    "https://api.groq.com", status, "error", {}, io.BytesIO(body)
                )
                result = self.ask("what is this repo").json
                self.assertEqual(result["mode"], "graph")
                self.assertIn("Orbit session viewer", result["answer"])
                self.assertIn(reason, result["answer"])
                self.assertNotIn("private details", result["answer"])

    @patch("branchline.generation.urlopen")
    @patch("branchline.generation.build_opener")
    def test_switch_models_on_same_graph(self, groq, ollama):
        config = Settings(groq_key="test-secret", groq_model="cloud-test", model="local-test")
        client = create_app(config).test_client()
        demo = client.get("/api/demo").json
        self.assertNotIn("test-secret", json.dumps(demo))
        self.assertEqual(
            demo["models"], {"groq": "cloud-test", "ollama": "local-test", "graph": ""}
        )
        body = {"graph_id": "demo", "question": "What uses auth.ts?"}
        ollama.return_value = io.BytesIO(b'{"response": "local answer"}')
        result = client.post("/api/ask", json={**body, "provider": "ollama"}).json
        self.assertEqual(result["answer"], "local answer")
        self.assertEqual(json.loads(ollama.call_args.args[0].data)["model"], "local-test")
        self.assertIsNone(ollama.call_args.args[0].get_header("Authorization"))
        groq.assert_not_called()
        groq.return_value.open.return_value = io.BytesIO(
            b'{"choices":[{"message":{"content":"cloud answer"}}]}'
        )
        result = client.post("/api/ask", json={**body, "provider": "groq"}).json
        self.assertEqual(result["answer"], "cloud answer")
        self.assertEqual(
            json.loads(groq.return_value.open.call_args.args[0].data)["model"], "cloud-test"
        )
        self.assertEqual(
            client.post("/api/ask", json={**body, "provider": "graph"}).json["mode"], "graph"
        )
        ollama.assert_called_once()
        groq.assert_called_once()
        for provider in ("bad", None, [], "groq"):
            self.assertEqual(
                self.client.post("/api/ask", json={**body, "provider": provider}).status_code, 400
            )

    def test_routes(self):
        for path in ("/", "/static/app.js", "/static/style.css", "/healthz", "/api/demo"):
            with self.subTest(path=path), self.client.get(path) as response:
                self.assertEqual(response.status_code, 200)
                self.assertIn("Content-Security-Policy", response.headers)

    def test_validation(self):
        self.assertEqual(self.ask("").status_code, 400)
        self.assertEqual(self.ask("x" * 1001).status_code, 400)
        self.assertEqual(self.ask(key="expired").status_code, 404)
        self.assertEqual(
            self.client.post("/api/map", json={"url": "https://evil.invalid/example"}).status_code,
            400,
        )
        self.assertEqual(self.client.post("/api/map", data="bad").status_code, 415)
        self.assertEqual(self.client.post("/api/map", json={"url": "a" * 20000}).status_code, 413)
        self.assertEqual(
            self.client.post(
                "/api/ask", headers={"Origin": "https://example.org"}, json={}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.get("/healthz", headers={"Host": "example.org"}).status_code, 400
        )

    @patch("branchline.ingestion.fetch_archive", side_effect=ImportFailure("Unavailable"))
    def test_import_error(self, fetch):
        response = self.client.post("/api/map", json={"url": "https://github.com/user/repo"})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json["error"], "Unavailable")

    @patch("branchline.ingestion.fetch_archive")
    def test_two_tabs(self, fetch):
        self.client = create_app(Settings(model="")).test_client()
        fetch.side_effect = [
            archive({"main.py": "import local", "local.py": "pass"}),
            archive({"other.py": "pass"}),
        ]
        keys = [
            self.client.post("/api/map", json={"url": "https://github.com/user/repo"}).json[
                "graph_id"
            ]
            for _ in range(2)
        ]
        self.assertNotEqual(keys[0], keys[1])
        self.assertEqual(self.ask("local.py", keys[0]).json["paths"], ["local.py", "main.py"])
        self.assertEqual(self.ask("local.py", keys[1]).json["mode"], "no_match")

    @patch("branchline.generation.urlopen")
    def test_ollama_request(self, model):
        model.return_value = io.BytesIO(b'{"response":"See src/main.ts L1"}')
        response = self.ask().json
        self.assertEqual(response["mode"], "generated")
        self.assertEqual(response["answer"], "See src/main.ts L1")
        payload = json.loads(model.call_args.args[0].data)
        evidence = json.loads(payload["prompt"])
        self.assertIn("src/main.ts L1", evidence["facts"])
        self.assertIn("2 export const login", evidence["excerpts"][0])

    @patch("branchline.generation.urlopen")
    def test_no_match_skips_model(self, model):
        self.assertEqual(self.ask("zzzzzz").json["mode"], "no_match")
        model.assert_not_called()

    @patch("branchline.generation.urlopen")
    def test_fallback(self, model):
        model.side_effect = [TimeoutError(), io.BytesIO(b"{}"), io.BytesIO(b"broken")]
        for _ in range(3):
            result = self.ask().json
            self.assertEqual(result["mode"], "graph")
            self.assertIn("src/main.ts L1", result["answer"])
