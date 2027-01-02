package local.djlink;

import java.io.*;
import java.net.*;
import java.nio.file.Path;
import java.util.*;

/** JSON lines driver on loopback or inside the CI-only Ethernet namespace. */
public final class PiFixture {
    public static void main(String[] args) throws Exception {
        if (!PiFixture.class.desiredAssertionStatus()) throw new IllegalStateException("Use -ea");
        var dir = Path.of(args[0]);
        var local = (Inet4Address)InetAddress.getByName("127.0.0.1");
        var adapter = new PiPairing.Adapter("test", "Loopback", local, local);
        var app = new DjLink(dir, ref -> null, System::nanoTime);
        var direct = new PiPairing.Adapter("eth0", "Auto-IP", (Inet4Address)InetAddress.getByName("169.254.1.2"),
            InetAddress.getByName("169.254.255.255"));
        var lease = new PiPairing.Adapter("eth0", "DHCP", (Inet4Address)InetAddress.getByName("192.0.2.2"),
            InetAddress.getByName("192.0.2.255"));
        assert PiPairing.preferred(List.of(direct, lease, adapter)).equals(List.of(lease, adapter));
        assert PiPairing.preferred(List.of(lease, direct)).equals(List.of(lease));
        assert PiPairing.preferred(List.of(direct)).equals(List.of(direct));
        boolean wired = args[1].equals("isolated-veth");
        if (wired && !Collections.list(NetworkInterface.getNetworkInterfaces()).stream()
                .allMatch(n -> Set.of("lo","djltest0").contains(n.getName())))
            throw new IllegalStateException("Private test network required");
        try (var pairing = wired ? new PiPairing(app, dir)
                                 : new PiPairing(app, dir, adapter, Integer.parseInt(args[1]))) {
            app.pairing = pairing;
            for (String method : List.of("POST","GET")) {
                var lan = new RegressionCheck.Exchange("/api/pi", method, "{}", "192.0.2.1");
                app.http(lan);
                assert lan.code == 403;
            }
            var cross = new RegressionCheck.Exchange("/api/pi", "POST", "{}", "127.0.0.1");
            cross.request.set("Origin","https://example.invalid");
            app.http(cross);
            assert cross.code == 403;
            pairing.restore();
            var reader = new BufferedReader(new InputStreamReader(System.in));
            String line;
            while ((line = reader.readLine()) != null) {
                var exchange = new RegressionCheck.Exchange("/api/pi", line.isEmpty() ? "GET" : "POST", line, "127.0.0.1");
                exchange.request.set("Origin","http://localhost:8080");
                app.http(exchange);
                var state = DjLink.JSON.fromJson(exchange.output.toString("UTF-8"), com.google.gson.JsonObject.class);
                state.addProperty("port",app.stage == null ? 0 : app.stage.port());
                state.addProperty("http",exchange.code);
                System.out.println(state);
            }
        } finally {
            app.closed = true;
            if (app.stage != null) app.stage.close();
            app.oscSocket.close();
        }
    }
}
