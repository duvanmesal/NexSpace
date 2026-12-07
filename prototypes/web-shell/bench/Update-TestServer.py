"""Release Ready 0.3.0 · local update server for the isolated release test (127.0.0.1 only, test data only).

Serves the Tauri static manifest per channel and the update package. Every request re-reads
``control.json`` in the served folder so a test can switch scenarios without restarting:

  {"beta": {"status": 200, "manifest": "beta.json"},       # or "raw": "<text>" for an invalid answer
   "stable": {"status": 204},
   "files": {"mode": "normal" | "interrupt" | "corrupt"}}

Usage: python Update-TestServer.py <folder> <port>
"""
import http.server
import json
import pathlib
import sys
import time

ROOT = pathlib.Path(sys.argv[1]).resolve()
PORT = int(sys.argv[2])


def control():
    try:
        return json.loads((ROOT / "control.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        with open(ROOT / "requests.log", "a", encoding="utf-8") as log:
            log.write(f"{time.strftime('%H:%M:%S')} {self.command} {self.path} {args[1] if len(args) > 1 else ''}\n")

    def send(self, status, body=b"", kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self):
        c = control()
        parts = self.path.strip("/").split("/")
        if len(parts) == 2 and parts[1] == "latest.json" and parts[0] in ("beta", "stable"):
            spec = c.get(parts[0], {"status": 204})
            status = spec.get("status", 200)
            if status != 200:
                return self.send(status)
            if "raw" in spec:
                return self.send(200, spec["raw"].encode("utf-8"))
            return self.send(200, (ROOT / spec["manifest"]).read_bytes())
        if len(parts) == 2 and parts[0] == "files":
            path = (ROOT / "files" / parts[1]).resolve()
            if path.parent != (ROOT / "files") or not path.is_file():
                return self.send(404)
            data = bytearray(path.read_bytes())
            mode = c.get("files", {}).get("mode", "normal")
            if mode == "corrupt":
                data[len(data) // 2] ^= 0xFF
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if mode == "interrupt":
                # Half the package, then the connection drops: an interrupted download.
                self.wfile.write(bytes(data[: len(data) // 2]))
                self.wfile.flush()
                self.close_connection = True
                self.connection.shutdown(2)
                return
            chunk = 1 << 20
            for i in range(0, len(data), chunk):
                self.wfile.write(bytes(data[i : i + chunk]))
                if mode == "slow":
                    time.sleep(0.05)
            return
        self.send(404)


http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
