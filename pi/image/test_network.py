"""Only launched by test_network.sh in disposable Linux network namespaces."""
import hashlib
import http.client
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path
import ssl
import subprocess as sp
import sys
import time


def wait(read, matches, limit=40):
    until = time.monotonic() + limit
    while time.monotonic() < until:
        result = read()
        if matches(result):
            return result
        time.sleep(.25)
    raise TimeoutError(str(result)[:400])


def main(root, uid, gid, java, pi):
    assert os.geteuid() == 0 and uid != "0"
    assert {d["ifname"] for d in json.loads(sp.check_output(["ip", "-j", "link"]))} == {"lo", "djltest0"}
    first = (root / "var/lib/djlink/first-access.txt").read_text().splitlines()
    pin = first[1].split()[-1].lower()
    cookies = {}

    def admin(path, body=None):
        host = address + ":8444"
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE  # Pin the offline first-access fingerprint before sending.
        conn = http.client.HTTPSConnection(address, 8444, context=context, timeout=5)
        conn.connect()
        assert hashlib.sha256(conn.sock.getpeercert(binary_form=True)).hexdigest() == pin
        headers = {"Content-Type": "application/json", "X-DJLink": "1", "Host": "djlink-pi.local:8444",
                   "Origin": "https://djlink-pi.local:8444", "Cookie": "; ".join(k+"="+v for k,v in cookies.items())}
        conn.request("GET" if body is None else "POST", path, json.dumps(body) if body else None, headers)
        res = conn.getresponse()
        assert res.status == 200, (path, res.status, host)
        for k, v in res.getheaders():
            if k.lower() == "set-cookie":
                cookies.update({key:c.value for key,c in SimpleCookie(v).items()})
        data = json.loads(res.read())
        conn.close()
        return data

    proc = sp.Popen([java+"/bin/java", "-ea", "-Djava.awt.headless=true", "-cp",
                     "target/checks:target/djlink-1.1.0.jar", "local.djlink.PiFixture",
                     str(root.parent/"desktop"), "isolated-veth"], user=int(uid), group=int(gid),
                    extra_groups=[], stdin=sp.PIPE, stdout=sp.PIPE, text=True)

    def pc(**body):
        proc.stdin.write((json.dumps(body) if body else "")+"\n")
        proc.stdin.flush()
        result = json.loads(proc.stdout.readline())
        assert result["http"] == 200, result
        return result

    def pi_addresses():
        data = sp.check_output(["nsenter", "-t", pi, "-n", "ip", "-j", "-4", "addr", "show", "eth0"])
        return [a["local"] for d in json.loads(data) for a in d["addr_info"]]

    def check_link(prefix):
        nonlocal address
        data = wait(pc, lambda v:v["connected"] and v["peers"][0]["address"].startswith(prefix))
        peer = data["peers"][0]
        address = peer["address"]
        assert peer["fingerprint"] == pin
        state = wait(lambda:admin("/state"), lambda s:s["connected"])
        assert state["paired"] == key and state["address"] == local
        print("mTLS connected", local, address)

    local = "169.254.72.1"
    assert "Auto-IP" in pc()["adapters"][0]["label"]
    pc(action="search", adapter="djltest0")
    wait(pi_addresses, lambda a:any(ip.startswith("169.254.") for ip in a), 65)
    peer = wait(pc, lambda v:v["peers"])["peers"][0]
    address = peer["address"]
    assert address.startswith("169.254.") and peer["fingerprint"] == pin
    admin("/login", {"password":"isolated-test-only", "code":first[-1]})
    key, candidate = next(iter(admin("/state")["candidates"].items()))
    assert candidate["code"][:-4] == peer["code"][:-4]
    pc(action="pair", fingerprint=pin)
    admin("/approve", {"pc":key, "suffix":peer["code"][-4:]})
    check_link("169.254.")

    # Remove carrier. No workstation adapter or stale listener should remain.
    def ip(*args):
        sp.run(["ip", *args], check=True)

    ip("link", "set", "djltest0", "down")
    ip("-4", "addr", "flush", "dev", "djltest0")
    wait(pc, lambda v:v["saved"] and not v["connected"] and not v["port"])
    local = "192.0.2.1"
    ip("addr", "add", local+"/24", "brd", "+", "dev", "djltest0")
    ip("link", "set", "djltest0", "up")
    with sp.Popen(["dnsmasq","--no-daemon","--conf-file=/dev/null","--port=0","--interface=djltest0",
                   "--bind-interfaces","--dhcp-range=192.0.2.2,192.0.2.9,5m","--dhcp-leasefile=/dev/null"]) as dhcp:
        try:
            wait(pi_addresses, lambda a:any(ip.startswith("192.0.2.") for ip in a), 55)
            check_link("192.0.2.")
        finally:
            dhcp.terminate()
    admin("/revoke", {"pc":key})
    wait(pc, lambda v:not v["connected"])
    assert not pc(action="forget", fingerprint=pin)["saved"]
    proc.stdin.close()
    assert proc.wait(timeout=10) == 0
    print("OK: isolated image startup, Auto-IP, HTTPS, pairing, carrier loss, DHCP and revocation")


if __name__ == "__main__":
    main(Path(sys.argv[1]), *sys.argv[2:])
