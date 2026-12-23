"""python3 -m unittest discover agent"""
import contextlib
import http.server
import io
import json
import os
import stat
import tempfile
import threading
import unittest

import agent


class Vault(http.server.BaseHTTPRequestHandler):
    answers, seen = [], []

    def do_GET(self):
        Vault.seen.append((self.path, self.headers["Authorization"]))
        status, body = Vault.answers.pop(0)
        self.send_response(status)
        if status == 302:
            self.send_header("Location", "/elsewhere")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def log_message(self, *args):
        pass


def bundle(secrets, missing=()):
    return 200, {"secrets": secrets, "missing": list(missing)}


class AgentTest(unittest.TestCase):
    def setUp(self):
        Vault.answers, Vault.seen = [], []
        self.server = http.server.HTTPServer(("127.0.0.1", 0), Vault)
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.tmp = tempfile.TemporaryDirectory()
        self.out = os.path.join(self.tmp.name, "secrets")
        os.mkdir(self.out)
        token = os.path.join(self.tmp.name, "token")
        with open(token, "w") as f:
            f.write("pod-token\n")
        self.env = {"VAULT_URL": f"http://127.0.0.1:{self.server.server_port}/", "VAULT_TOKEN_FILE": token,
                    "VAULT_SECRETS_DIR": self.out, "VAULT_KEYS": "DB_URL, DB_PASSWORD"}
        self.time = 0

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def go(self):
        def sleep(s):
            self.time += s
        err = io.StringIO()
        try:
            with contextlib.redirect_stderr(err):
                agent.run(self.env, sleep, lambda: self.time)
        finally:
            self.log = err.getvalue()

    def test_writes_one_private_file_per_key(self):
        value = "it's \"$HOME\"\r\nline 2 ✓\n"
        with open(os.path.join(self.out, "OLD_KEY"), "w") as f:
            f.write("stale")
        for _ in range(2):   # an init container can run again on the same volume
            Vault.answers = [bundle({"DB_URL": "jdbc:x", "DB_PASSWORD": value})]
            self.go()
        self.assertEqual(sorted(os.listdir(self.out)), ["DB_PASSWORD", "DB_URL"])
        path = os.path.join(self.out, "DB_PASSWORD")
        with open(path, encoding="utf-8", newline="") as f:
            self.assertEqual(f.read(), value)
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode) & 0o337, 0)
        self.assertEqual(Vault.seen[0], ("/api/v1/secrets?keys=DB_URL%2CDB_PASSWORD", "Bearer pod-token"))
        self.assertNotIn("HOME", self.log)

    def test_waits_for_the_vault(self):
        Vault.answers = [(503, {"message": "not yet"}), bundle({"DB_URL": "x"})]
        self.go()
        self.assertEqual(self.time, 1)

    def test_gives_up_after_the_timeout(self):
        self.env["VAULT_URL"] = "http://127.0.0.1:1"
        with self.assertRaisesRegex(agent.Refused, "gave up: cannot reach"):
            self.go()
        self.assertLessEqual(self.time, 60)

    def test_refusals_stop_the_app_at_once(self):
        for answer, message in [
            ((403, {"message": "No enabled access rule for ServiceAccount a/b"}), "a/b.*403"),
            ((401, None), "HTTP 401"),
            ((302, {}), "HTTP 302"),
            (bundle({"DB_URL": "x"}, ["DB_PASSWORD"]), "not in the vault: DB_PASSWORD"),
            (bundle({}), "no secrets"),
            ((200, []), "did not answer like"),
            (bundle({"..": "x"}), "file name"),
            (bundle({"a/b": "x"}), "file name"),
        ]:
            with self.subTest(message):
                Vault.answers = [answer]
                with self.assertRaisesRegex(agent.Refused, message):
                    self.go()
                self.assertEqual(os.listdir(self.out), [])
        self.assertEqual(self.time, 0)

    def test_needs_a_url(self):
        self.env["VAULT_URL"] = ""
        with self.assertRaisesRegex(agent.Refused, "VAULT_URL"):
            self.go()


if __name__ == "__main__":
    unittest.main()
