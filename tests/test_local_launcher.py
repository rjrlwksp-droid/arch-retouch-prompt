"""Exercise local launch and authentication without making an image request."""
from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import codex_image as codex, studio


class LocalLauncher(unittest.TestCase):
    def test_app_environment_keeps_user_login_and_strips_api_options(self):
        inherited = {
            "CODEX_HOME": "local-test-profile",
            "OPENAI_API_KEY": "ignore",
            "OPENAI_ORGANIZATION": "ignore",
            "CODEX_API_KEY": "ignore",
            "CODEX_ACCESS_TOKEN": "ignore",
            "OPENAI_BASE_URL": "ignore",
            "AZURE_OPENAI_API_KEY": "ignore",
            "CODEX_SESSION_ID": "ignore",
            "PATH": "tools",
        }
        with patch.dict(os.environ, inherited, clear=True):
            self.assertEqual(codex.codex_environment(), {"CODEX_HOME": inherited["CODEX_HOME"], "PATH": "tools"})
            self.assertEqual(os.environ["OPENAI_API_KEY"], "ignore")

    def test_no_relative_or_working_directory_lookup(self):
        with tempfile.TemporaryDirectory() as folder:
            fake = Path(folder) / "codex"
            fake.touch(mode=0o700)
            with patch("os.get_exec_path", return_value=["", ".", folder]):
                self.assertEqual(codex.path_command("codex"), str(fake))
                with patch.object(Path, "cwd", return_value=Path(folder)):
                    self.assertIsNone(codex.path_command("codex"))

    def test_only_static_files_and_no_remote_queue(self):
        self.assertNotIn("/lab/channel.mjs", studio.PUBLIC)
        for uri, (asset, _) in studio.PUBLIC.items():
            if not asset.endswith(("js", "html")):
                continue
            body = (studio.ASSETS / asset).read_text(encoding="utf-8")
            for marker in ("/api/arch/", "dataset.online", "api.openai.com", "OPENAI_API_KEY"):
                self.assertNotIn(marker, body, uri)

    def test_probe_does_not_open_a_browser_or_start_a_turn(self):
        with patch("sys.argv", ["studio.py", "--check-codex"]), \
             patch.object(studio.webbrowser, "open_new_tab") as tab, \
             patch.object(studio.render, "probe", return_value="local") as probe:
            self.assertEqual(studio.main(), 0)
            probe.assert_called_once()
            probe.side_effect = codex.GenerationError("no ChatGPT session")
            self.assertEqual(studio.main(), 4)
            tab.assert_not_called()

    @unittest.skipUnless(os.name == "nt", "Windows app discovery")
    def test_registered_app_and_missing_codex(self):
        with patch.object(codex, "path_command", return_value=None), \
             patch.object(codex, "windows_app_cli", return_value="registered") as app:
            self.assertEqual(codex.codex_command(), ["registered"])
            app.return_value = None
            with self.assertRaises(codex.GenerationError):
                codex.codex_command()
