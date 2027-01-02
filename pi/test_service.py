"""Isolated admin UI, enrollment, discovery and live mTLS on loopback only."""
import http.client
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import unittest

from unittest.mock import patch
from bridge import Bridge, PC, interface
from identity import Store, fingerprint
from server import Admin, DEVICE, SESSION

BASE = Path(__file__).resolve().parents[1]
JAR = BASE / "target/djlink-1.1.0.jar"


class InterfaceTest(unittest.TestCase):
    @patch("bridge.socket.if_nameindex", return_value=[(1, "lo"), (2, "eth7"), (3, "eth1")])
    @patch("bridge.Path.exists", return_value=False)
    def test_wired_startup(self, *_):
        with patch.dict(os.environ, DJLINK_ETHERNET=""):
            self.assertEqual(interface(), "eth1")
        with patch.dict(os.environ, DJLINK_ETHERNET="eth7"):
            self.assertEqual(interface(), "eth7")
        with patch.dict(os.environ, DJLINK_ETHERNET="eth8"):
            self.assertRaises(RuntimeError, interface)


class ServiceTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.cookies = {}
        self.start()

    def start(self):
        self.store = Store(self.root / "private")
        run = self.root / "runtime"
        run.mkdir(exist_ok=True)
        self.bridge = Bridge(self.store, run, JAR)
        self.admin = Admin(("127.0.0.1", 0), self.bridge)
        threading.Thread(target=self.admin.serve_forever, daemon=True).start()
        self.udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.udp.bind(("127.0.0.1", 0))
        self.addCleanup(self.udp.close)
        self.addCleanup(self.bridge.close)
        self.addCleanup(self.admin.server_close)
        self.addCleanup(self.admin.shutdown)

    def call(self, uri, data=None, expected=200, origin=None):
        host, port = self.admin.server_address
        context = ssl.create_default_context(cafile=str(self.store.root / "server.pem"))
        context.check_hostname = False  # The test connects over 127.0.0.1; match the generated leaf.
        conn = http.client.HTTPSConnection(host, port, context=context, timeout=10)
        try:
            headers = {"Content-Type":"application/json", "X-DJLink":"1",
                       "Origin":origin or f"https://{host}:{port}",
                       "Cookie":"; ".join(k+"="+v for k,v in self.cookies.items())}
            if isinstance(data, bytes):
                headers["Content-Type"] = "application/octet-stream"
                headers["X-DJLink-Maintenance"] = "confirm"
            conn.request("GET" if data is None else "POST", uri,
                         data if data is None or isinstance(data, bytes) else json.dumps(data), headers)
            res = conn.getresponse()
            body = res.read()
            self.assertEqual(res.status, expected, body[:100])
            for k, v in res.getheaders():
                if k.lower() == "set-cookie":
                    cookie = SimpleCookie(v)
                    self.assertTrue(cookie)
                    for key, c in cookie.items():
                        self.assertTrue(c["secure"] and c["httponly"] and c["samesite"] == "Strict")
                        self.cookies[key] = c.value
            return json.loads(body) if "json" in res.getheader("Content-Type") else body
        finally:
            conn.close()

    def enroll(self):
        self.password = "synthetic-only-passphrase"
        self.call("/login", {"code":self.store.setup, "password":self.password})
        self.assertFalse(self.store.first.exists())
        self.assertIn(DEVICE,self.cookies)
        self.assertIn(SESSION,self.cookies)

    def test_maintenance(self):
        blob = b"sample" * 100
        self.call("/update", blob, 403)
        self.enroll()
        self.call("/update", blob, 403, origin="https://invalid.example")
        self.call("/update", b"tiny", 400)
        self.bridge.connected = True
        self.call("/update", blob, 400)
        self.bridge.connected = False
        path = self.root / "up.sock"
        with patch("server.UPDATER", path), socket.socket(socket.AF_UNIX) as listener:
            self.assertFalse(self.call("/state")["updates"])
            listener.bind(str(path))
            listener.listen()
            self.assertTrue(self.call("/state")["updates"])
            blob = b"sample" * 25000
            for serial, expected in [(b"0", 400), (b"42", 200)]:
                received = []
                def worker():
                    with listener.accept()[0] as peer, peer.makefile("rb") as stream:
                        size = int.from_bytes(stream.read(4), "big")
                        received.append(stream.read(size))
                        peer.sendall(serial + b"\n")
                        received.append(stream.read(1))
                thread = threading.Thread(target=worker, daemon=True)
                thread.start()
                result = self.call("/update", blob, expected)
                thread.join(3)
                self.assertEqual(received, [blob, b"Y" if expected == 200 else b""])
                if expected == 200:
                    self.assertEqual(result["installing"], 42)

    def test_authentication(self):
        self.assertTrue(self.call("/session")["setup"])
        for url in ("/", "/admin.js", "/admin.css"):
            page = self.call(url)
            self.assertNotIn(self.store.setup.encode(),page)
            self.assertGreater(len(page),100)
        self.call("/../identity.py",expected=403)
        self.call("/state",expected=403)
        self.call("/inputs",{},403)
        self.call("/login",{"code":"wrong", "password":"long-test-password"},403)
        self.call("/login",{"code":self.store.setup,"password":"tiny"},400)
        for _ in range(10):
            self.call("/login",{},403,origin="https://invalid.example")
        first = self.store.setup
        self.enroll()
        settings = self.call("/state")
        self.assertNotIn(first, json.dumps(settings))
        self.assertNotIn(self.password,self.store.file.read_text())
        self.assertEqual(self.store.file.stat().st_mode & 0o077, 0)
        self.call("/approve",{"pc":"unknown"},400)
        self.call("/inputs",dict(settings["inputs"],linkPort=-1),400)
        self.call("/inputs",dict(settings["inputs"],device="unknown"),400)
        self.call("/inputs",dict(settings["inputs"],threshold=-6))
        self.call("/logout",{})
        self.call("/state",expected=403)
        device=self.cookies.pop(DEVICE)
        for _ in range(8):
            self.call("/login",{"code":first,"password":self.password},403)
        self.cookies[DEVICE]=device
        self.call("/login",{"password":self.password})
        self.call("/password",{"old":self.password,"password":"updated-test-password"})
        self.call("/state",expected=403)
        self.call("/login",{"password":self.password},403)
        self.call("/login",{"password":"updated-test-password"})
        self.assertEqual(self.call("/state")["inputs"]["threshold"],-6)

    def test_cooldown(self):
        for _ in range(6):
            self.call("/login",{"code":"bad","password":"long-test-password"},403)
        self.call("/login",{},429)

    def desktop(self):
        proc = subprocess.Popen(["java", "-ea", "-Djava.awt.headless=true", "-cp",
            os.pathsep.join([str(BASE/"target/checks"),str(JAR)]), "local.djlink.PiFixture",
            str(self.root/"desktop"), str(self.udp.getsockname()[1])],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        def done():
            if proc.poll() is None:
                proc.stdin.close()
                proc.wait(timeout=10)
            proc.stdout.close()
        self.addCleanup(done)
        self.proc = proc
        return done

    def request(self, **body):
        self.proc.stdin.write((json.dumps(body) if body else "")+"\n")
        self.proc.stdin.flush()
        result = json.loads(self.proc.stdout.readline())
        self.assertEqual(result["http"],200,result)
        return result

    def until(self, read, condition):
        end = time.monotonic()+22
        while time.monotonic() < end:
            value=read()
            if condition(value):
                return value
            time.sleep(.15)
        self.fail("Timed out waiting for isolated bridge: "+str(value)[:350])

    def test_pair_restart_and_revoke(self):
        self.enroll()
        # The fixture binds an ephemeral port. Do not start a child until it is known.
        stop = self.desktop()
        self.request(action="search",adapter="test")
        threading.Thread(target=self.bridge.serve, args=(self.udp,), daemon=True).start()
        pc = self.until(self.request,lambda v:v["peers"])
        pi = self.call("/state")
        key, candidate = next(iter(pi["candidates"].items()))
        peer = pc["peers"][0]
        self.assertEqual(candidate["code"],peer["code"][:-4]+"••••")
        self.assertEqual(peer["fingerprint"],fingerprint(self.store.der))
        pc = self.request(action="pair",fingerprint=peer["fingerprint"])
        self.assertFalse(pc["connected"])
        self.bridge.stage_port = pc["port"]
        self.call("/approve",dict(pc=key,suffix="----"),400)
        self.call("/approve",dict(pc=key,suffix=peer["code"][-4:]))
        self.call("/approve",dict(pc=key),400)
        self.until(self.request,lambda v:v["connected"] and v["meters"]["state"]=="off")
        self.assertTrue(self.call("/state")["connected"])
        # A foreign certificate and new IP must never replace a pinned PC.
        import base64
        stranger=Store(self.root/"stranger")
        with self.store.lock:
            self.assertFalse(self.bridge.observe(PC+base64.b64encode(stranger.der),"127.0.0.2"))
            self.assertEqual(self.bridge.address,"127.0.0.1")
        # A change in the DHCP hint alone cannot break an authenticated session.
        der=(self.store.root/"pc.cer").read_bytes()
        with self.store.lock:
            self.bridge.observe(PC+base64.b64encode(der),"127.0.0.2")
            self.assertEqual(self.bridge.address,"127.0.0.1")
        self.bridge.close()
        stop()
        self.admin.shutdown()
        self.admin.server_close()
        self.udp.close()
        self.start()
        self.assertFalse(self.call("/session")["setup"])
        self.call("/state",expected=403)
        self.call("/login",dict(password=self.password))
        self.assertEqual(self.call("/state")["paired"],key)
        self.desktop()
        pc=self.until(self.request,lambda v:v["port"]>0)
        self.bridge.stage_port=pc["port"]
        # Retain identity across a new lease; replace the obsolete address on discovery.
        self.bridge.observe(PC+base64.b64encode(der),"127.0.0.2")
        threading.Thread(target=self.bridge.serve,args=(self.udp,),daemon=True).start()
        self.until(self.request,lambda v:v["connected"])
        self.assertEqual(self.bridge.address,"127.0.0.1")
        self.call("/revoke",dict(pc="different"),400)
        self.call("/revoke",dict(pc=key))
        self.until(self.request,lambda v:not v["connected"] and v["meters"] is None)
        self.assertFalse(self.call("/state")["paired"])
        self.assertFalse(self.request(action="forget",fingerprint=peer["fingerprint"])["saved"])


if __name__ == "__main__":
    unittest.main()
