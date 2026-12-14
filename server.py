#!/usr/bin/env python3
"""Rayonnance portal server: serves the static page and stores each profile's links on disk.

Zero dependencies (Python 3.8+ stdlib). Access control is the network: bind it to the
tailnet only. Run:  python3 server.py   (env: PORT=8088, HOST=0.0.0.0, DATA_DIR=./data)

API
  GET  /api/profiles          -> ["fardon-hq", "rayonnance", ...]
  GET  /api/profiles/<name>   -> [ {link}, ... ]   (404 if the profile was never saved)
  PUT  /api/profiles/<name>   <- [ {link}, ... ]   (replaces the whole list)
"""
import json
import os
import re
import tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DATA_DIR", ROOT / "data")).resolve()
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
MAX_BODY = 2 * 1024 * 1024
STATIC = {"/", "/index.html", "/app.js", "/style.css", "/favicon.ico"}


def validate_links(data):
    """Return the list if it is a list of links with name+url strings, else raise ValueError."""
    if not isinstance(data, list):
        raise ValueError("expected a JSON array")
    for i, item in enumerate(data):
        if not isinstance(item, dict):
            raise ValueError(f"item {i + 1} is not an object")
        if not isinstance(item.get("name"), str) or not isinstance(item.get("url"), str):
            raise ValueError(f"item {i + 1} needs string name and url")
    return data


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)  # a crash mid-write never leaves a half-written profile


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def profile_path(self):
        name = self.path.split("?")[0][len("/api/profiles/"):]
        return DATA_DIR / f"{name}.json" if NAME_RE.match(name) else None

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/profiles":
            names = sorted(p.stem for p in DATA_DIR.glob("*.json")) if DATA_DIR.exists() else []
            return self.send_json(200, names)
        if path.startswith("/api/profiles/"):
            p = self.profile_path()
            if p is None:
                return self.send_json(400, {"error": "bad profile name"})
            if not p.exists():
                return self.send_json(404, {"error": "no such profile"})
            return self.send_json(200, json.loads(p.read_text(encoding="utf-8")))
        is_icon = path.startswith("/icons/") and ".." not in path and path.endswith((".ico", ".png"))
        if path not in STATIC and not is_icon:  # never serve data/, server.py, .git, ...
            return self.send_json(404, {"error": "not found"})
        return super().do_GET()

    def do_PUT(self):
        if not self.path.startswith("/api/profiles/"):
            return self.send_json(404, {"error": "not found"})
        p = self.profile_path()
        if p is None:
            return self.send_json(400, {"error": "bad profile name"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self.send_json(413, {"error": "body missing or too large"})
        try:
            data = validate_links(json.loads(self.rfile.read(length)))
        except ValueError as e:  # JSONDecodeError is a ValueError
            return self.send_json(400, {"error": str(e)})
        write_atomic(p, data)
        return self.send_json(200, {"saved": len(data)})


def main():
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8088"))
    print(f"Serving {ROOT} on http://{host}:{port}  (data: {DATA_DIR})")
    ThreadingHTTPServer((host, port), Handler).serve_forever()


if __name__ == "__main__":
    main()
