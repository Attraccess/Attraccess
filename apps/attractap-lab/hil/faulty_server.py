"""A server between the reader and the lab API that is broken in the ways real installations are (ATT-2064).

One port, one fault at a time (``mode``), switchable while the reader keeps its address, so a test can also repair the
fault and watch the reader come back by itself.
"""

import contextlib
import re
import socket
import ssl
import tempfile
import threading
from pathlib import Path

from attractap_lab import lab_tls

FORWARD = "forward"  # a correct reverse proxy
NO_UPGRADE = "no-upgrade"  # plain nginx without the Upgrade and Connection headers
NO_SUBPROTOCOL = "no-subprotocol"  # a proxy that drops the header the secure session needs
SERVER_DOWN = "server-down"  # the proxy answers, Attraccess behind it does not
OTHER_SERVER = "other-server"  # some other web server
HTTPS_REDIRECT = "https-redirect"  # port 80 of a server that only wants HTTPS

ANSWERS = {
    SERVER_DOWN: ("502 Bad Gateway", "", "<h1>502 Bad Gateway</h1>"),
    OTHER_SERVER: ("404 Not Found", "", "<h1>404 Not Found</h1>"),
    HTTPS_REDIRECT: ("301 Moved Permanently", "Location: https://attraccess.example/\r\n", ""),
}


def self_signed(hostname):
    """A TLS context with a certificate nobody trusts, made out to ``hostname``."""
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.TemporaryDirectory(prefix="hil-self-signed-") as directory:
        lab_tls.openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "key.pem", "-out", "cert.pem",
                        "-days", "30", "-subj", "/CN=self-signed",
                        "-addext", f"subjectAltName={lab_tls.subject_alt_names(hostname)}", cwd=directory)
        context.load_cert_chain(Path(directory) / "cert.pem", Path(directory) / "key.pem")
    return context


def trusted(hostname):
    """A TLS context with a certificate the reader images of HIL_WSS=1 trust."""
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.TemporaryDirectory(prefix="hil-trusted-") as directory:
        context.load_cert_chain(*lab_tls.issue_server(hostname, directory))
    return context


class FaultyServer:
    def __init__(self, upstream_port):
        self.upstream_port = upstream_port
        self.mode = FORWARD
        self.tls = None  # an ssl.SSLContext: this port speaks HTTPS
        self.connections = 0
        self._open = set()
        self._listener = socket.create_server(("0.0.0.0", 0))
        self.port = self._listener.getsockname()[1]
        threading.Thread(target=self._accept, name="faulty-server", daemon=True).start()

    def close(self):
        self._listener.close()
        self.drop_connections()

    def drop_connections(self):
        """Break what is open, like a proxy that restarts."""
        for connection in list(self._open):
            with contextlib.suppress(OSError):
                connection.shutdown(socket.SHUT_RDWR)

    def _accept(self):
        while True:
            try:
                client, _ = self._listener.accept()
            except OSError:
                return
            self.connections += 1
            threading.Thread(target=self._serve, args=(client,), daemon=True).start()

    def _serve(self, client):
        self._open.add(client)
        try:
            client.settimeout(15)
            if self.tls:
                client = self.tls.wrap_socket(client, server_side=True)
                self._open.add(client)
            request = b""
            while b"\r\n\r\n" not in request:
                data = client.recv(4096)
                if not data:
                    return
                request += data
            if self.mode in ANSWERS:
                status, headers, body = ANSWERS[self.mode]
                client.sendall(f"HTTP/1.1 {status}\r\n{headers}Content-Type: text/html\r\n"
                               f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n{body}".encode())
                return
            if self.mode == NO_UPGRADE:
                request = re.sub(rb"(?im)^(upgrade|connection):[^\r\n]*\r\n", b"", request)
                request = request.replace(b"\r\n\r\n", b"\r\nConnection: close\r\n\r\n", 1)
            elif self.mode == NO_SUBPROTOCOL:
                request = re.sub(rb"(?im)^sec-websocket-protocol:[^\r\n]*\r\n", b"", request)
            self._forward(client, request)
        except OSError:  # includes a TLS handshake the reader refused
            pass
        finally:
            self._open.discard(client)
            client.close()

    def _forward(self, client, request):
        with socket.create_connection(("127.0.0.1", self.upstream_port)) as upstream:
            upstream.sendall(request)
            client.settimeout(None)
            back = threading.Thread(target=self._pipe, args=(upstream, client), daemon=True)
            back.start()
            self._pipe(client, upstream)
            back.join(5)

    @staticmethod
    def _pipe(source, sink):
        with contextlib.suppress(OSError):
            while data := source.recv(65536):
                sink.sendall(data)
        for side in (source, sink):
            with contextlib.suppress(OSError):
                side.shutdown(socket.SHUT_RDWR)
