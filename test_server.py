"""Self-check for server.py:  python -m unittest test_server"""
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

os.environ["DATA_DIR"] = tempfile.mkdtemp()
import server  # noqa: E402  (DATA_DIR must be set first)


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def req(self, path, method="GET", body=None):
        data = None if body is None else json.dumps(body).encode()
        r = urllib.request.Request(self.base + path, data=data, method=method)
        try:
            with urllib.request.urlopen(r) as resp:
                return resp.status, resp.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_roundtrip(self):
        links = [{"id": "a", "name": "Wiki", "url": "https://wiki", "login": "marc"}]
        self.assertEqual(self.req("/api/profiles/test-1")[0], 404)
        self.assertEqual(self.req("/api/profiles/test-1", "PUT", links)[0], 200)
        status, body = self.req("/api/profiles/test-1")
        self.assertEqual((status, json.loads(body)), (200, links))
        self.assertIn("test-1", json.loads(self.req("/api/profiles")[1]))

    def test_rejects_bad_input(self):
        self.assertEqual(self.req("/api/profiles/..%2Fx", "PUT", [])[0], 400)
        self.assertEqual(self.req("/api/profiles/UPPER", "PUT", [])[0], 400)
        self.assertEqual(self.req("/api/profiles/ok", "PUT", {"not": "list"})[0], 400)
        self.assertEqual(self.req("/api/profiles/ok", "PUT", [{"name": "x"}])[0], 400)

    def test_static_whitelist(self):
        self.assertEqual(self.req("/index.html")[0], 200)
        self.assertEqual(self.req("/icons/fardon-hq/favicon.ico")[0], 200)
        self.assertEqual(self.req("/icons/../server.py")[0], 404)
        self.assertEqual(self.req("/server.py")[0], 404)
        self.assertEqual(self.req("/data/test-1.json")[0], 404)


if __name__ == "__main__":
    unittest.main()
