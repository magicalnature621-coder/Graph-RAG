import io
import json
import unittest
from unittest.mock import patch

from branchline.api import create_app
from branchline.config import Settings


class AnswerTests(unittest.TestCase):
    def setUp(self):
        self.client = create_app(Settings(groq_key="prior")).test_client()
        self.body = {
            "provider": "ollama",
            "question": "what is this repo",
            "graph_id": "demo",
            "stream": True,
        }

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

    def test_website_cannot_read_or_replace_key(self):
        self.assertEqual(
            self.client.post("/api/groq-key", json={"key": "example"}).status_code, 404
        )
        self.assertEqual(self.client.get("/.env").status_code, 404)
        self.assertNotIn("prior", self.client.get("/api/demo").text)
        with self.client.get("/") as response:
            self.assertNotIn("prior", response.text)
            self.assertNotIn("GROQ_API_KEY", response.text)
            # Only the account form can collect a password.
            before, _, form = response.text.partition('<form id="credentials">')
            fields, _, after = form.partition("</form>")
            self.assertEqual(fields.count('type="password"'), 1)
            self.assertNotIn('type="password"', before + after)
