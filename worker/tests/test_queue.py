"""Run from `worker/` with `python -m unittest discover tests`."""

import socket
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import uvicorn

sys.path.insert(0, str(Path(__file__).parents[1]))
import app as worker

RUN_SECONDS = 0.5


def form() -> bytes:
    parts = b"".join(
        b'--b\r\nContent-Disposition: form-data; name="%s"; filename="a.png"\r\n'
        b"Content-Type: image/png\r\n\r\nx\r\n" % name
        for name in (b"reference", b"test")
    )
    return parts + b"--b--\r\n"


class QueueTest(unittest.TestCase):
    def setUp(self):
        self.server = uvicorn.Server(
            uvicorn.Config(worker.app, host="127.0.0.1", port=0, log_level="error")
        )
        thread = threading.Thread(target=self.server.run, daemon=True)
        thread.start()
        deadline = time.monotonic() + 10
        while not self.server.started:
            self.assertLess(time.monotonic(), deadline, "worker did not start")
            time.sleep(0.01)
        self.port = self.server.servers[0].sockets[0].getsockname()[1]
        self.addCleanup(thread.join, 10)
        self.addCleanup(setattr, self.server, "should_exit", True)

    def post(self) -> socket.socket:
        connection = socket.create_connection(("127.0.0.1", self.port), timeout=15)
        self.addCleanup(connection.close)
        body = form()
        connection.sendall(
            b"POST /compare HTTP/1.1\r\nHost: worker\r\n"
            b"Content-Type: multipart/form-data; boundary=b\r\n"
            b"Content-Length: %d\r\n\r\n" % len(body) + body
        )
        return connection

    def test_skips_comparisons_canceled_while_queued(self):
        started = threading.Event()
        runs = []

        def score(**_):
            runs.append(time.monotonic())
            started.set()
            time.sleep(RUN_SECONDS)
            return {"jod": 10}

        with mock.patch.object(worker, "compare_images", score):
            first = self.post()
            self.assertTrue(started.wait(10))
            canceled = [self.post() for _ in range(4)]
            time.sleep(0.1)
            for connection in canceled:
                connection.close()
            last = self.post()
            for connection in (first, last):
                self.assertIn(b"200 OK", connection.recv(1024))

        self.assertEqual(len(runs), 2)


if __name__ == "__main__":
    unittest.main()
