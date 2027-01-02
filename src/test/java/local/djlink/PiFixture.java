package local.djlink;

import java.io.*;
import java.net.*;
import java.nio.file.Path;
import java.util.*;

/** JSON lines driver for pi/test_service.py. No external interface or device. */
public final class PiFixture {
    public static void main(String[] args) throws Exception {
        if (!PiFixture.class.desiredAssertionStatus()) throw new IllegalStateException("Use -ea");
        var dir = Path.of(args[0]);
        var local = (Inet4Address)InetAddress.getByName("127.0.0.1");
        var adapter = new PiPairing.Adapter("test", "Loopback", local, local);
        var app = new DjLink(dir, ref -> null, System::nanoTime);
        try (var pairing = new PiPairing(app, dir, adapter, Integer.parseInt(args[1]))) {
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
