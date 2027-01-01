package local.djlink;

import com.google.gson.JsonObject;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static local.djlink.PlayerNetworkCheck.*;
import static local.djlink.RegressionCheck.*;

final class SourceStateCheck {
    private static JsonObject state(DjLink app) throws Exception {
        var request = new Exchange("/api/state", "GET", "", "192.0.2.1");
        app.http(request);
        assert request.code == 200;
        return DjLink.JSON.fromJson(request.output.toString(StandardCharsets.UTF_8), JsonObject.class);
    }

    private static JsonObject source(DjLink app, String id) throws Exception {
        for (var item : state(app).getAsJsonArray("sources")) {
            if (item.getAsJsonObject().get("id").getAsString().equals(id)) return item.getAsJsonObject();
        }
        throw new AssertionError("Missing source " + id);
    }

    static void run(Path root) throws Exception {
        var now = new AtomicLong(10_000_000_000L);
        var app = app(root, now);
        try {
            var empty = state(app);
            assert empty.getAsJsonArray("sources").isEmpty() && empty.get("referenceId").isJsonNull();
            var az = player("XDJ-AZ", 1, 21);
            var cdj = player("CDJ-3000", 3, 11);
            var other = player("CDJ-3000X", 3, 12);
            app.selectNetwork(PlayerNetwork.discover(List.of(az, cdj), ""));
            assert state(app).getAsJsonArray("decks").size() == 4;
            assert state(app).getAsJsonArray("sources").size() == 2 : "No inferred AZ sources";
            var waiting = source(app, "cdj:3");
            assert waiting.get("origin").getAsString().equals("direct");
            assert !waiting.get("fresh").getAsBoolean() && waiting.get("ageMs").isJsonNull();
            assert waiting.get("transport").getAsString().equals("unknown");
            var session = waiting.get("sessionId").getAsString();
            app.acceptStatus(playing(az, 1, 148, false, now.get()));
            app.acceptStatus(playing(cdj, 1, 150, true, now.get()));
            app.acceptBeat(pulse(cdj, 150, now.get()));
            now.addAndGet(100_000_000L);
            assert state(app).get("referenceId").getAsString().equals("cdj:3");
            assert source(app, "xdj-az:1").get("bpm").getAsDouble() == 148;
            var live = source(app, "cdj:3");
            assert live.get("sessionId").getAsString().equals(session);
            assert live.get("ageMs").getAsLong() == 100 && live.get("sequence").getAsLong() == 2;
            assert live.get("bpm").getAsDouble() == 150 && live.get("phase").getAsDouble() == 0.25;
            assert live.get("unit").isJsonNull() && live.get("position").isJsonNull();
            now.addAndGet(300_000_000L);
            assert source(app, "cdj:3").get("phase").isJsonNull() : "No projection past a missing beat";
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj), ""));
            assert source(app, "cdj:3").get("sessionId").getAsString().equals(session)
                : "Removing a linked USB host must not replace the playing device";
            now.addAndGet(1_600_000_000L);
            var stale = source(app, "cdj:3");
            assert !stale.get("fresh").getAsBoolean() && stale.get("ageMs").getAsLong() == 2000;
            assert stale.get("transport").getAsString().equals("unknown") && stale.get("bpm").isJsonNull();
            assert stale.getAsJsonArray("capabilities").isEmpty();
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj, other), ""));
            assert state(app).getAsJsonArray("sources").isEmpty();
            app.selectNetwork(PlayerNetwork.discover(List.of(other), ""));
            var replaced = source(app, "cdj:3");
            assert !replaced.get("sessionId").getAsString().equals(session);
            assert replaced.get("sequence").getAsLong() == 0 && replaced.get("phase").isJsonNull();

            // An old master reconnects while another player is still announcing master.
            app.selectNetwork(PlayerNetwork.discover(List.of(az, other), ""));
            app.acceptStatus(playing(az, 1, 148, true, now.get()));
            app.acceptStatus(playing(other, 3, 150, false, now.get()));
            app.selectNetwork(PlayerNetwork.discover(List.of(other), ""));
            app.acceptStatus(playing(other, 3, 150, true, now.addAndGet(50_000_000L)));
            app.selectNetwork(PlayerNetwork.discover(List.of(az, other), ""));
            app.acceptStatus(playing(az, 1, 148, true, now.addAndGet(50_000_000L)));
            app.acceptStatus(playing(az, 1, 148, true, now.addAndGet(50_000_000L)));
            assert state(app).get("referenceId").getAsString().equals("cdj:3")
                : "A returning master flag must not displace a healthy incumbent";
            app.acceptStatus(playing(other, 3, 150, false, now.addAndGet(50_000_000L)));
            assert state(app).get("referenceId").getAsString().equals("xdj-az:1");

            app.selectNetwork(LOCAL);
            app.acceptStatus(status(88, 120, now.get()));
            app.acceptBeat(beat(1, 120, 0, 1, now.get()));
            app.acceptStatus(status(1, 88, 126, false, 1, 7, 1, now.addAndGet(100_000_000L)));
            var stopped = source(app, "xdj-az:1");
            assert stopped.get("phase").isJsonNull() && stopped.get("transport").getAsString().equals("stopped");
            app.acceptStatus(status(88, 126, now.addAndGet(100_000_000L)));
            var resumed = source(app, "xdj-az:1");
            assert resumed.get("phase").isJsonNull() : "Old phase after pause";
            assert resumed.get("bpm").getAsDouble() == 126;
        } finally { close(app); }
    }
}
