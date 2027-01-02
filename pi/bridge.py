"""Ethernet discovery only supplies addresses. StageBridge still requires mutual TLS."""
import base64
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import threading
import time
from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric import ec

from identity import code_for, fingerprint, put
from meters import Meters

PORT = 38443
PC = b"DJLINK6-PC "
PI = b"DJLINK6-PI "
DEFAULTS = dict(clock="", xone="", linkPort=0, device="", threshold=-3)
MIDI = re.compile("[0-9a-f]{24}-[0-9a-f]{24}")


def java(jar):
    return ["java", "-Xmx192m", "-Djava.awt.headless=true", "-cp", str(jar), "local.djlink.StageBridge"]


def interface():
    override = os.getenv("DJLINK_ETHERNET")
    names = [name for _, name in socket.if_nameindex() if name.startswith(("eth", "en"))]
    for name in sorted(names):
        if not (Path("/sys/class/net") / name / "wireless").exists() and (not override or name == override):
            return name
    raise RuntimeError("Interface Ethernet indisponible")


def wired(sock, name):
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, name.encode() + b"\0")


class Bridge:
    def __init__(self, store, run, jar):
        self.stage_port = 8443
        self.store, self.run, self.jar = store, run, jar
        self.candidates = {}
        self.child = None
        self.connected = False
        self.stopped = threading.Event()
        self.address = ""
        self.error = ""
        self.midi_lost = False
        self.ports = []
        self.devices = []
        self.meters = Meters()
        self.settings = {**DEFAULTS, **store.data.get("inputs", {})}
        self.meters.configure(self.settings["device"], self.settings["threshold"])
        self.retry = 0

    def scan(self):
        result = subprocess.run(java(self.jar) + ["--ports"], capture_output=True,
                                timeout=10, check=True, text=True)
        ports = []
        for line in result.stdout.splitlines():
            parts = line.split("\t")
            if len(parts) >= 2 and MIDI.fullmatch(parts[0]):
                ports.append(dict(id=parts[0], label=parts[1][:120]))
        with self.store.lock:
            self.ports, self.devices = ports, self.meters.devices()

    def update(self, params):
        if params.keys() != DEFAULTS.keys():
            raise ValueError("Champs incomplets.")
        for role, choices in (("xone", self.ports), ("clock", self.ports), ("device", self.devices)):
            if params[role] not in ["", self.settings[role], *(p["id"] for p in choices)]:
                raise ValueError("Actualise la liste des entrées.")
        if params["clock"] and params["clock"] == params["xone"]:
            raise ValueError("Choisis deux entrées MIDI distinctes.")
        if type(params["linkPort"]) is not int or not 0 <= params["linkPort"] <= 32767:
            raise ValueError("Port local invalide.")
        if type(params["threshold"]) not in (int, float) or not -60 <= params["threshold"] <= 0:
            raise ValueError("Seuil incorrect.")
        restart = self.midi_lost or any(params[k] != self.settings[k] for k in ("xone", "clock", "linkPort"))
        self.store.save(inputs=params)
        self.settings = params
        self.meters.configure(params["device"], params["threshold"])
        if restart:
            self.stop_child()
            self.midi_lost = False
        self.retry = 0

    def observe(self, packet, address):
        ip = ipaddress.IPv4Address(address)
        if ip.is_multicast or ip.is_unspecified or ip.is_reserved or not packet.startswith(PC) or len(packet) > 1400:
            return False
        der = base64.b64decode(packet[len(PC):], validate=True)
        key = fingerprint(der)
        paired = self.store.data.get("pc")
        if paired and key != paired:
            return False
        now = time.monotonic()
        self.candidates = {k:v for k,v in self.candidates.items() if now - v[2] < 15}
        if key not in self.candidates:
            if len(self.candidates) >= 16:
                return False
            cert = x509.load_der_x509_certificate(der)
            if not isinstance(cert.public_key(), ec.EllipticCurvePublicKey) or der == self.store.der:
                return False
        self.candidates[key] = (der, address, now)
        if paired and address != self.address and not self.connected:
            self.address = address
            put(self.run / "address", address)
        return True

    def approve(self, key, suffix):
        if self.store.data.get("pc"):
            raise ValueError("Révoque d’abord le PC actuel.")
        if key not in self.available():
            raise ValueError("Demande expirée. Relance la recherche sur le PC.")
        der, address, _ = self.candidates[key]
        if suffix != code_for(der, self.store.der)[-4:]:
            raise ValueError("Code différent. Annule et vérifie le PC.")
        put(self.store.root / "pc.cer", der)
        self.store.save(pc=key)
        self.address = address
        put(self.run / "address", address)
        self.retry = 0
        self.candidates.clear()

    def revoke(self):
        self.store.save(pc="")
        self.stop_child()
        self.address = ""
        self.candidates.clear()
        (self.store.root / "pc.cer").unlink(missing_ok=True)

    def available(self):
        return {key:dict(address=addr, code=code_for(der, self.store.der)[:-4] + "••••")
                for key,(der,addr,seen) in self.candidates.items() if time.monotonic()-seen < 12}

    def status(self):
        pc = self.store.data.get("pc")
        return dict(address=self.address, paired=pc or "", connected=self.connected,
                    error=self.error, midiLost=self.midi_lost, candidates={} if pc else self.available(),
                    inputs=self.settings, ports=self.ports, devices=self.devices,
                    meters=self.meters.snapshot(), fingerprint=fingerprint(self.store.der))

    def stop_child(self):
        child, self.child = self.child, None
        self.connected = False
        self.midi_lost = False
        if child is not None:
            child.terminate()
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()

    def read_child(self, child):
        with child.stdout:
            for line in child.stdout:
                with self.store.lock:
                    if child is not self.child:
                        return
                    if line.strip() == "MIDI_LOST":
                        self.midi_lost = True
                        continue
                    self.connected = (line.strip() == "CONNECTED")
                    if self.connected:
                        self.error = ""

    def supervise(self):
        if self.child and self.child.poll() is not None:
            self.child = None
            self.connected = False
            self.retry = time.monotonic() + 5
            self.error = "Passerelle arrêtée. Vérifie les entrées et les certificats. Nouvel essai dans 5 s."
        if self.child or not self.address or not self.store.data.get("pc") or time.monotonic() < self.retry:
            return
        root = self.store.root
        if fingerprint((root / "pc.cer").read_bytes()) != self.store.data["pc"]:
            raise RuntimeError("Identité de régie incohérente")
        config = self.run / "scene.properties"
        put(config, f"id=scene-1\naddress={self.address}\nport={self.stage_port}\nidentity={root}/identity.p12\n"
            f"passwordFile={root}/password\npeer={root}/pc.cer\nclock={self.settings['clock']}\n"
            f"xone={self.settings['xone']}\nlinkPort={self.settings['linkPort'] or ''}\n")
        self.child = subprocess.Popen(java(self.jar) + ["--managed", str(config)],
                                      stdout=subprocess.PIPE, text=True)
        threading.Thread(target=self.read_child, args=(self.child,), daemon=True).start()

    def serve(self, sock):
        sock.settimeout(.1)
        next_publish = 0
        response = PI + base64.b64encode(self.store.der)
        while not self.stopped.is_set():
            try:
                packet, addr = sock.recvfrom(1500)
                with self.store.lock:
                    accepted = self.observe(packet, addr[0])
                if accepted:
                    sock.sendto(response, addr)
            except (OSError, ValueError, UnsupportedAlgorithm):
                pass
            if time.monotonic() >= next_publish:
                with self.store.lock:
                    self.supervise()
                    levels = self.meters.snapshot()
                    send = {k:levels[k] for k in ("state", "channels", "threshold")}
                    put(self.run / "meters.json", json.dumps(send, allow_nan=False))
                next_publish = time.monotonic() + .09

    def close(self):
        self.stopped.set()
        with self.store.lock:
            self.stop_child()
            self.meters.close()
