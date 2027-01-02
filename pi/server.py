#!/usr/bin/env python3
"""Private wired management plane, independent from the workstation's public monitor."""
import http.cookies
import http.server
import json
import os
from pathlib import Path
import re
import signal
import socket
import ssl
import subprocess
import sys
import threading

from bridge import Bridge, PORT, interface, wired
from identity import Store

HERE = Path(__file__).resolve().parent
DATA = Path("/var/lib/djlink")
RUN = Path("/run/djlink")
UPDATER = Path("/run/djlink-update.sock")
VERSION = HERE.parent / ".djlink-version"
MAX_UPDATE = 64 * 1024 * 1024
DEVICE, SESSION = "__Host-djlink-device", "__Host-djlink-session"


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # No requests, credentials or URLs in logs.

    def send(self, code, payload):
        if isinstance(payload, tuple):
            mime, raw = payload
        else:
            mime, raw = "application/json", json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; "
                         "object-src 'none'; base-uri 'none'; form-action 'self'")
        for name, value, age in self.new_cookies:
            self.send_header("Set-Cookie", f"{name}={value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={age}")
        self.end_headers()
        self.wfile.write(raw)

    def update_application(self, store, bridge, device, session, raw):
        def check():
            if not store.logged_in(device, session):
                raise PermissionError()
            if bridge.connected:
                raise ValueError("Déconnecte la régie avant la maintenance.")
        with store.lock:
            check()
        length = int(self.headers.get("Content-Length", "-1"))
        if (not 64 < length <= MAX_UPDATE or self.headers.get("Transfer-Encoding")
                or self.headers.get("X-DJLink-Maintenance") != "confirm"):
            raise ValueError("Paquet ou confirmation invalide.")
        if not self.server.maintenance.acquire(blocking=False):
            raise BlockingIOError()
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as updater:
                updater.settimeout(45)
                updater.connect(str(UPDATER))
                updater.sendall(length.to_bytes(4, "big"))
                if raw:
                    updater.sendall(raw)
                    length -= len(raw)
                while length:
                    block = self.rfile.read(min(length, 65536))
                    if not block:
                        raise ValueError("Transfert interrompu.")
                    updater.sendall(block)
                    length -= len(block)
                with updater.makefile("rb") as reply:
                    serial = reply.readline(24)
                if serial == b"0\n":
                    raise ValueError("Signature, contenu ou numéro de version refusé.")
                if not re.fullmatch(rb"[1-9][0-9]{0,18}\n", serial):
                    raise OSError()
                # Login or stage connection may have changed during upload.
                with store.lock:
                    check()
                    updater.sendall(b"Y")
                return {"installing": int(serial)}
        finally:
            self.server.maintenance.release()

    def request_api(self, post):
        path = self.path
        upload = post and path == "/update"
        # Drain bounded requests before rejecting their origin. Unread TLS records can
        # otherwise reset the connection before the browser receives the 403.
        raw = None
        if post and (not upload or int(self.headers.get("Content-Length", "-1")) <= 4096):
            count = int(self.headers.get("Content-Length", "-1"))
            if not 2 <= count <= 4096 or self.headers.get("Transfer-Encoding"):
                raise ValueError()
            raw = self.rfile.read(count)
            if len(raw) != count:
                raise ValueError()
        host = self.headers.get("Host", "").lower()
        if not re.fullmatch(r"[a-z0-9.-]+:[0-9]{1,5}", host):
            raise PermissionError()
        if post and (self.headers.get("Origin") != "https://" + host or
                     self.headers.get_content_type() != ("application/octet-stream" if upload else "application/json") or
                     self.headers.get("X-DJLink") != "1"):
            raise PermissionError()
        static = {"/": ("text/html", "index.html"), "/admin.js": ("text/javascript", "admin.js"),
                  "/admin.css": ("text/css", "admin.css")}
        if not post and path in static:
            mime, name = static[path]
            return mime, (HERE / "web" / name).read_bytes()
        cookies = http.cookies.SimpleCookie(self.headers.get("Cookie", ""))
        device, session = [cookies[k].value if k in cookies else "" for k in (DEVICE, SESSION)]
        store, bridge = self.server.bridge.store, self.server.bridge
        if upload:
            return self.update_application(store, bridge, device, session, raw)
        body = {}
        if post:
            body = json.loads(raw)
            if not isinstance(body, dict):
                raise ValueError()
        with store.lock:
            if post and path == "/login":
                device, session = store.login(device, body.get("password"), body.get("code"))
                self.new_cookies = [(DEVICE, device, 31536000), (SESSION, session, 28800)]
                return {"ok": True}
            signed = store.logged_in(device, session)
            if not post and path == "/session":
                return {"setup": bool(store.setup), "authenticated": signed}
            if not signed:
                raise PermissionError()
            if not post and path == "/state":
                return dict(bridge.status(), updates=UPDATER.is_socket(),
                            release=VERSION.read_text().strip() if VERSION.exists() else "initiale")
            if not post:
                raise ValueError()
            if path == "/logout":
                store.session = None
                self.new_cookies = [(SESSION, "", 0)]
            elif path == "/password":
                store.change_password(body.get("old"), body.get("password"))
            elif path == "/approve":
                bridge.approve(body["pc"], body.get("suffix"))
            elif path == "/revoke":
                if not body.get("pc") or body["pc"] != store.data.get("pc"):
                    raise ValueError("Le PC autorisé a changé.")
                bridge.revoke()
            elif path == "/inputs":
                bridge.update(body)
            elif path != "/scan":
                raise ValueError()
        if path == "/scan":
            bridge.scan()
        return {"ok": True}

    def handle_api(self, post):
        self.new_cookies = []
        try:
            self.send(200, self.request_api(post))
        except BlockingIOError:
            self.send(429, {"error":"Trop de tentatives. Réessaie dans une minute."})
        except PermissionError:
            self.send(403, {"error":"Accès refusé. Vérifie le code, le mot de passe et le navigateur autorisé."})
        except (ValueError, KeyError, TypeError, http.cookies.CookieError) as ex:
            message = str(ex) if type(ex) is ValueError and str(ex).endswith(".") else "Demande invalide."
            self.send(400, {"error":message})
        except (OSError, subprocess.SubprocessError):
            self.send(503, {"error":"Opération indisponible. Vérifie les périphériques et le stockage."})

    def do_GET(self):
        self.handle_api(False)

    def do_POST(self):
        self.handle_api(True)


class Admin(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, bridge, name=None):
        self.bridge = bridge
        self.limit = threading.BoundedSemaphore(12)
        self.maintenance = threading.Lock()
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.minimum_version = ssl.TLSVersion.TLSv1_3
        self.context.load_cert_chain(bridge.store.root / "server.pem")
        super().__init__(address, Handler, bind_and_activate=False)
        if name:
            wired(self.socket, name)
        self.server_bind()
        self.server_activate()

    def process_request(self, request, client_address):
        if self.limit.acquire(blocking=False):
            super().process_request(request, client_address)
        else:
            request.close()

    def process_request_thread(self, request, client_address):
        try:
            request.settimeout(6)
            with self.context.wrap_socket(request, server_side=True) as client:
                self.finish_request(client, client_address)
        except (OSError, ssl.SSLError):
            pass
        finally:
            request.close()
            self.limit.release()


def main():
    os.umask(0o077)
    store = Store(DATA)
    if sys.argv[1:] == ["--reset-admin"]:
        # Physical recovery, only available to the system account with the service stopped.
        store.first.unlink(missing_ok=True)
        store.file.unlink(missing_ok=True)
        (DATA / "pc.cer").unlink(missing_ok=True)
        store.new_setup()
        return
    if len(sys.argv) != 1:
        raise SystemExit("Arguments inconnus")
    name = interface()
    bridge = Bridge(store, RUN, HERE.parent / "djlink-1.1.0.jar")
    signal.signal(signal.SIGTERM, lambda *_: bridge.stopped.set())
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock, Admin(("",8444), bridge, name) as server:
            wired(sock, name)
            sock.bind(("", PORT))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            (RUN / f"ready-{os.getpid()}").touch()
            bridge.serve(sock)
            server.shutdown()
    finally:
        bridge.close()


if __name__ == "__main__":
    main()
