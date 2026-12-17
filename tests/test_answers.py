import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from branchline.api import create_app
from branchline.config import Settings


class AnswerTests(unittest.TestCase):
    def setUp(self):
        self.client = create_app(Settings(groq_key="prior", manage_groq_key=True)).test_client()
        self.body = {
            "provider": "ollama",
            "question": "what is this repo",
            "graph_id": "demo",
            "stream": True,
        }
        self.headers = {"Origin": "http://localhost"}
        self.key = "gsk_" + "example" * 4

    @patch("branchline.generation.urlopen")
    def test_stream_and_release(self, model):
        for _ in range(3):
            model.return_value = io.BytesIO(
                b'{"response":"Hi","done":false}\n{"response":"!","done":true}\n'
            )
            with self.client.post("/api/ask", json=self.body) as result:
                self.assertEqual(result.mimetype, "application/x-ndjson")
                events = [json.loads(line) for line in result.data.splitlines()]
                self.assertEqual(events[0], {"delta": "Hi"})
                self.assertEqual(events[-1]["answer"], "Hi!")
                self.assertEqual(events[-1]["provider"], "ollama")
        data = json.loads(model.call_args.args[0].data)
        self.assertTrue(data["stream"])
        self.assertLessEqual(data["options"]["num_predict"], 150)
        self.assertLessEqual(len(json.loads(data["prompt"])["excerpts"]), 3)

    @patch("branchline.generation.urlopen")
    def test_incomplete_stream(self, model):
        model.return_value = io.BytesIO(b'{"response":"partial"}\n')
        with self.client.post("/api/ask", json=self.body) as result:
            event = json.loads(result.data.splitlines()[-1])
            self.assertEqual(event["mode"], "graph")
            self.assertIn("stopped", event["warning"])

    @patch("branchline.api.groq_env.save_key")
    @patch("branchline.generation.build_opener")
    def test_update_key(self, opener, save):
        open_request = opener.return_value.open
        endpoint = "/api/groq-key"
        body = {"key": self.key}
        self.assertEqual(self.client.post(endpoint, json=body).status_code, 403)
        self.assertEqual(
            self.client.post(
                endpoint, json=body, headers={"Origin": "https://example.org"}
            ).status_code,
            403,
        )
        open_request.assert_not_called()
        open_request.side_effect = [
            HTTPError("https://api.groq.com", 401, "Denied", {}, io.BytesIO(b"private")),
            io.BytesIO(b'{"data":[]}'),
            io.BytesIO(b'{"data":[{"id":"openai/gpt-oss-20b"}]}'),
            io.BytesIO(b'{"choices":[{"message":{"content":"Hello"}}]}'),
        ]
        for status in (400, 502):
            response = self.client.post(endpoint, json=body, headers=self.headers)
            self.assertEqual(response.status_code, status)
            self.assertNotIn(self.key, response.text)
            save.assert_not_called()
        result = self.client.post(endpoint, json=body, headers=self.headers)
        self.assertEqual(result.json, {"saved": True})
        save.assert_called_once()
        self.assertEqual(open_request.call_args.args[0].get_method(), "GET")
        answer = self.client.post("/api/ask", json={**self.body, "provider": "groq"})
        self.assertEqual(answer.json["answer"], "Hello")
        self.assertEqual(
            open_request.call_args.args[0].get_header("Authorization"), "Bearer " + self.key
        )
        self.assertNotIn(self.key, self.client.get("/api/demo").text)
