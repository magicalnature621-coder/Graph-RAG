import io
import os
import sys
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import app
from branchline.groq_env import env_path, read_key, save_key


class KeyTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "Branchline" / ".env"
        self.fake = "gsk_" + "example" * 5

    def test_location_and_ignore_rules(self):
        location = env_path()
        self.assertEqual(location, Path(app.__file__).resolve().with_name(".env"))
        self.assertIn(".env", location.with_name(".gitignore").read_text().splitlines())

    def test_save_and_update(self):
        self.path.parent.mkdir()
        self.path.write_text("OTHER=keep\n", encoding="utf8")
        save_key(self.path, self.fake)
        save_key(self.path, self.fake + "2")
        self.assertEqual(read_key(self.path), self.fake + "2")
        self.assertIn("OTHER=keep", self.path.read_text())
        with self.assertRaises(ValueError):
            save_key(self.path, "bad\nkey")
        self.assertEqual(read_key(self.path), self.fake + "2")

    def test_restart(self):
        output = io.StringIO()
        with (
            patch.dict(os.environ, {"GROQ_API_KEY": ""}),
            patch.object(app, "env_path", return_value=self.path),
            patch.object(app, "check_groq_key"),
            patch.object(app, "getpass", return_value=self.fake) as prompt,
            patch.object(sys.stdin, "isatty", return_value=True),
            patch.object(app, "create_server") as server,
            redirect_stdout(output),
        ):
            with patch.object(sys, "argv", ["app.py", "--save-groq-key"]):
                app.main()
                server.assert_not_called()
            for flags, expected in [([], True), (["--groq"], True), (["--ollama"], False)]:
                with patch.object(sys, "argv", ["app.py", "--quiet", *flags]):
                    app.main()
                    client = server.call_args.args[0].test_client()
                    self.assertEqual(client.get("/api/demo").json["uses_groq"], expected)
            prompt.assert_called_once()
            self.assertNotIn(self.fake, output.getvalue())
