"""Reader console capture and a minimal Attraccess API client for lab tests."""

import base64
import json
import os
import re
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from pexpect import TIMEOUT

DB_QUERY = Path(__file__).with_name("db-query.mjs")
# The key LICENSE.md grants non-profit use with; it licenses the Attractap module that reader pairing needs.
NON_PROFIT_LICENSE_KEY = ("I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at "
                          "https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md")


class ReaderConsole:
    """Background capture of the reader's UART with marker waits and commands.

    Uses the driver's unwrapped ``_read``/``_write``: labgrid tracks steps
    (``read``, ``write``, file transfers) on one global stack, so a step in
    this thread that overlaps one in the test thread breaks both.
    """

    def __init__(self, driver, log_path):
        self.driver = driver
        self.data = b""
        self.lock = threading.Lock()
        self.log = log_path.open("ab")
        self.thread = None
        self.running = False
        # Why the capture lost the serial connection since it was started, or None.
        self.lost = None

    def start(self):
        self.lost = None
        self.running = True
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def stop(self):
        self.running = False
        if self.thread:
            self.thread.join(timeout=5)

    def _run(self):
        while self.running:
            try:
                chunk = self.driver._read(timeout=0.2, max_size=4096)
            except TIMEOUT:
                continue
            except Exception as error:  # The connection does not come back by itself: reopen the port.
                if self.running and not self.lost:
                    self.lost = f"{type(error).__name__}: {error}"
                    self.note(f"serial connection lost: {self.lost}")
                time.sleep(0.2)
                continue
            self.log.write(chunk)
            self.log.flush()
            with self.lock:
                self.data += chunk

    def note(self, text):
        """Write a harness line into the reader log file (not the buffer ``expect`` searches)."""
        stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        self.log.write(f"\n===== HIL harness {stamp}: {text}\n".encode())
        self.log.flush()

    def mark(self):
        with self.lock:
            return len(self.data)

    def since(self, mark):
        with self.lock:
            return self.data[mark:].decode(errors="replace")

    def expect(self, pattern, since, timeout):
        """Wait for a regex in the complete log lines after position ``since``.

        The UART arrives in chunks that can end inside a line; a capture such as
        ``([0-9a-f]+)`` would otherwise match just the part received so far.
        """
        regex = re.compile(pattern.encode())
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            with self.lock:
                match = regex.search(self.data, since, self.data.rfind(b"\n") + 1)
            if match:
                return match
            time.sleep(0.1)
        raise AssertionError(f"reader log did not show /{pattern}/ within {timeout}s")

    def stream(self):
        return ConsoleStream(self)

    def command(self, topic, payload, attempts=3, timeout=5):
        """Send a serial CMND and return the RESP payload text.

        Stray input on the port can precede a command; the leading newline
        ends it, and a command without reply is resent.
        """
        line = f"\nCMND {topic} {json.dumps(payload, separators=(',', ':'))}\n".encode()
        for attempt in range(attempts):
            mark = self.mark()
            self.driver._write(line)
            try:
                return self.expect(rf"RESP {re.escape(topic)} ([^\r\n]*)", mark, timeout).group(1).decode()
            except AssertionError:
                if attempt == attempts - 1:
                    raise


class ConsoleStream:
    """New output of a ReaderConsole as a read/write console for ReaderTestHooks.

    The console's capture thread owns the serial port; this reads its buffer
    from the moment the stream was opened.
    """

    def __init__(self, console):
        self.console = console
        self.cursor = console.mark()

    def write(self, data):
        self.console.driver._write(data)

    def read(self, timeout=0.25, max_size=65536):
        deadline = time.monotonic() + timeout
        while True:
            with self.console.lock:
                chunk = self.console.data[self.cursor:self.cursor + max_size]
            if chunk:
                self.cursor += len(chunk)
                return chunk
            if time.monotonic() >= deadline:
                raise TIMEOUT("no reader output")
            time.sleep(0.02)


class Api:
    """The few Attraccess REST calls the lab tests need, plus dev-DB user setup."""

    def __init__(self, base_url, database_url):
        self.base = base_url.rstrip("/") + "/api"
        self.database_url = database_url

    def sql(self, statement, *args):
        """Run one statement on the run's throwaway PostgreSQL database; return ``(rows, changes)``.

        ``?`` marks parameters; camelCase identifiers need double quotes. Rows are lists of values in column
        order (bytea columns arrive as ``bytes``). Goes through ``db-query.mjs`` (Node and the API's ``pg``
        driver), so the lab's Python needs no database driver.
        """
        done = subprocess.run(["node", str(DB_QUERY)], input=json.dumps({"sql": statement, "params": list(args)}),
                              capture_output=True, text=True, env={**os.environ, "DATABASE_URL": self.database_url})
        if done.returncode != 0:
            raise RuntimeError(f"database statement failed: {done.stderr.strip()}\n{statement}")
        answer = json.loads(done.stdout)
        rows = [[base64.b64decode(value["$bytes"]) if isinstance(value, dict) and "$bytes" in value else value
                 for value in row] for row in answer["rows"]]
        return rows, answer["changes"]

    def call(self, method, path, body=None, token=None, form=None, timeout=40):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        data = None
        if form is not None:
            boundary = uuid.uuid4().hex
            data = b""
            for key, value in form.items():
                if isinstance(value, tuple):  # a file: (file name, bytes, content type)
                    name, content, kind = value
                    data += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"; filename=\"{name}\"\r\n"
                             f"Content-Type: {kind}\r\n\r\n").encode() + content + b"\r\n"
                else:
                    data += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n".encode()
            data += f"--{boundary}--\r\n".encode()
            headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
        elif body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                text = response.read().decode()
                is_json = "json" in response.headers.get("Content-Type", "")
                return response.status, json.loads(text) if text and is_json else text or None
        except urllib.error.HTTPError as error:
            text = error.read().decode()
            try:
                return error.code, json.loads(text)
            except ValueError:
                return error.code, text

    def login(self, username, password="password"):
        status, body = self.call("POST", "/auth/session/local",
                                 {"username": username, "password": password, "tokenLocation": "body"})
        assert status in (200, 201), body
        return body["authToken"]

    def store_license(self, token, key=NON_PROFIT_LICENSE_KEY):
        """Enter the license key as an administrator does under Settings -> Application Settings.

        A new database has no license (the API never takes one from the environment), and without one the API
        closes every reader pairing connection.
        """
        status, body = self.call("PATCH", "/settings", {"app": {"licenseKey": key}}, token=token)
        assert status == 200, body
        return body

    def create_user(self, username):
        """Create a verified user without roles, sharing the admin's password.

        The run uses a throwaway database, so writing it directly avoids the
        e-mail verification round trip.
        """
        rows, _ = self.sql('SELECT id FROM "user" WHERE username = ?', username)
        if rows:
            return rows[0][0]
        rows, _ = self.sql('INSERT INTO "user" (username, email, "isEmailVerified") VALUES (?, ?, true) RETURNING id',
                           username, f"{username}@lab.test")
        user_id = rows[0][0]
        self.sql('INSERT INTO authentication_detail ("userId", type, password) '
                 "SELECT ?::int, 'local_password', password FROM authentication_detail "
                 "WHERE \"userId\" = (SELECT id FROM \"user\" WHERE username = 'admin')", user_id)
        return user_id


def bluetooth_setup_closed(console):
    """A fresh reader opens Bluetooth setup (ATT-1371) at boot and keeps NimBLE until 10 s after it got paired.

    A restart ends it too, without a word: the crash test restarts the reader within those 10 s.
    """
    with console.lock:
        opened = console.data.rfind(b"Bluetooth setup open")
    if opened >= 0:
        console.expect(r"Bluetooth setup closed|Prior boot: ", opened, 60)
