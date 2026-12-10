"""Token Towers dashboard: a dumb relay between the mod and a browser.

The mod POSTs its snapshot to /api/snapshot and takes back what the browser queued.
The browser reads /api/state and queues messages with /api/send.
Both write endpoints need the token the mod started us with (blocks other local pages).
"""
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(sys.argv[1])
TOKEN = sys.argv[2]
PAGE = Path(__file__).parent / "index.html"  # read per request, so page edits show on reload

lock = threading.Lock()
state = {"rooms": [], "replies": [], "at": 0, "asks": {}}  # asks: what each session waits on, by sessionId
outbox: list = []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body=b"", kind="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?")[0] == "/":
            return self.reply(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        if self.path == "/api/state":
            with lock:
                return self.reply(200, json.dumps(state).encode())
        self.reply(404)

    def do_POST(self):
        if self.headers.get("X-Token") != TOKEN:
            return self.reply(403)
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        except ValueError:
            return self.reply(400)
        global outbox
        with lock:
            if self.path == "/api/snapshot":
                # Every session sends its snapshot; replies each session caught are merged, not overwritten.
                seen = {(r.get("at"), r.get("from"), r.get("text")): r for r in state["replies"] + body.get("replies", [])}
                body["replies"] = sorted(seen.values(), key=lambda r: r.get("at") or 0)[-30:]
                me = body.pop("self", None)
                ask = body.pop("ask", None)
                if me:
                    if ask:
                        state["asks"][me] = ask
                    else:
                        state["asks"].pop(me, None)
                state.update(body)
                # A message goes to another session (a session can't message itself);
                # an answer goes only to the session that asked.
                mine = lambda m: ("answer" in m) == (m.get("sessionId") == me)
                taken = [m for m in outbox if mine(m)]
                outbox = [m for m in outbox if not mine(m)]
                return self.reply(200, json.dumps(taken).encode())
            if self.path == "/api/answer":
                if not body.get("sessionId") or not body.get("id"):
                    return self.reply(400)
                outbox.append({"sessionId": body["sessionId"], "answer": {"id": body["id"], "value": body.get("value")}})
                return self.reply(200, b"{}")
            if self.path == "/api/send" and body.get("sessionId"):
                outbox.append(body)
                return self.reply(200, b"{}")
        self.reply(404)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
