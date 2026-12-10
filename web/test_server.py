"""Self-check of the server's routing: python web/test_server.py prints ok, or fails on the first broken rule."""
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

PORT, KEY = 7801, "K"
URL = f"http://127.0.0.1:{PORT}"


def call(path, body=None, key=KEY):
    req = urllib.request.Request(URL + path, method="POST" if body is not None else "GET",
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={"X-Token": key} if key else {})
    try:
        with urllib.request.urlopen(req, timeout=3) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, None


def snapshot(me, ask=None):
    return call("/api/snapshot", {"rooms": [], "replies": [], "at": 1, "self": me, "ask": ask})[1]


def main():
    server = subprocess.Popen([sys.executable, str(Path(__file__).parent / "server.py"), str(PORT), KEY])
    try:
        for _ in range(50):
            try:
                call("/api/state"); break
            except OSError:
                time.sleep(0.1)

        # Answers go only to the session they are for.
        assert call("/api/answer", {"sessionId": "A", "id": "q1", "value": "yes"})[0] == 200, "answer accepted"
        assert snapshot("B") == [], "B must not get A's answer"
        assert snapshot("A") == [{"sessionId": "A", "answer": {"id": "q1", "value": "yes"}}], "A gets its answer"
        assert snapshot("A") == [], "an answer is handed out once"

        # Messages go to another session, as before.
        call("/api/send", {"sessionId": "A", "text": "hi"})
        assert snapshot("A") == [], "A never delivers its own message"
        assert snapshot("B") == [{"sessionId": "A", "text": "hi"}], "B delivers it"

        # Each session's ask is its own: another session's snapshot does not erase it.
        ask = {"id": "q1", "kind": "reply", "text": "Push?"}
        snapshot("A", ask)
        snapshot("B", None)
        assert call("/api/state")[1]["asks"] == {"A": ask}, "B's empty ask leaves A's"
        snapshot("A", None)
        assert call("/api/state")[1]["asks"] == {}, "A clears its own ask"

        # The key and the fields are checked.
        assert call("/api/answer", {"sessionId": "A", "id": "q1", "value": "x"}, key="wrong")[0] == 403, "wrong key refused"
        assert call("/api/answer", {"sessionId": "A", "value": "x"})[0] == 400, "answer without id refused"
        print("ok")
    finally:
        server.terminate()
        server.wait(5)


if __name__ == "__main__":
    main()
