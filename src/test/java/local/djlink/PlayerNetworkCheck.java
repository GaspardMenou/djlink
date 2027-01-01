package local.djlink;

import org.deepsymmetry.beatlink.*;
import javax.sound.midi.ShortMessage;
import java.net.DatagramPacket;
import java.net.InetAddress;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

import static local.djlink.RegressionCheck.*;

/** Real Beat Link decoders, synthetic packets, and no physical network or MIDI output. */
final class PlayerNetworkCheck {
    static DeviceAnnouncement player(String model, int number, int address) throws Exception {
        byte[] bytes = new byte[54];
        ByteBuffer.wrap(bytes).put(HexFormat.of().parseHex("5173707431576d4a4f4c0600"))
            .put(model.getBytes(StandardCharsets.US_ASCII)).put(0x24, (byte)number);
        return new DeviceAnnouncement(new DatagramPacket(bytes, bytes.length, InetAddress.getByName("192.0.2." + address), 50000));
    }

    static CdjStatus playing(DeviceAnnouncement player, int usb, int bpm, boolean master, long time) throws Exception {
        int n = player.getDeviceNumber();
        byte[] bytes = status(n, 88, bpm, true, usb, 3, 1, time).getPacketBytes();
        ByteBuffer.wrap(bytes).position(11).put(player.getDeviceName().getBytes(StandardCharsets.US_ASCII))
            .putShort(0x22, (short)(bytes.length - 0x24));
        CdjStatus cdj = new CdjStatus(new DatagramPacket(bytes, bytes.length, player.getAddress(), 50002)) {
            @Override public long getTimestamp() { return time; }
        };
        return announcement(cdj, 0x0a, master, 0xff);
    }

    static Beat pulse(DeviceAnnouncement player, int bpm, long time) throws Exception {
        return pulse(player, bpm, 3, time);
    }

    static Beat pulse(DeviceAnnouncement player, int bpm, int phase, long time) throws Exception {
        byte[] bytes = beat(player.getDeviceNumber(), bpm, 0, phase, time).getPacketBytes();
        ByteBuffer.wrap(bytes).position(11).put(player.getDeviceName().getBytes(StandardCharsets.US_ASCII));
        return new Beat(new DatagramPacket(bytes, bytes.length, player.getAddress(), 50001)) {
            @Override public long getTimestamp() { return time; }
        };
    }

    static void run(Path root) throws Exception {
        var cdj = player("CDJ-3000", 5, 15);
        var x = player("CDJ-3000X", 6, 16);
        var replacement = player("CDJ-3000X", 6, 26);
        var az = player("XDJ-AZ", 1, 21);
        assert !DeviceFinder.getInstance().isDeviceMetadataLimited(x);
        assert !DeviceFinder.getInstance().isDeviceMetadataLimited(cdj);
        var mixed = PlayerNetwork.discover(List.of(az, player("XDJ-AZ", 5, 21), player("XDJ-AZ", 1, 10), cdj, x), "192.0.2.21");
        assert mixed.azAddress().equals("192.0.2.21") && mixed.conflicts().isEmpty();
        assert mixed.playerFor(5).model().equals("CDJ-3000") && mixed.playerFor(3).model().equals("XDJ-AZ");
        assert PlayerNetwork.discover(List.of(az, player("CDJ-3000X", 1, 17)), "").conflicts().contains(1);
        var pair = PlayerNetwork.discover(List.of(x, cdj, player("DJM-V10", 2, 20), player("CDJ-3000", 7, 17)), "");
        assert pair.azAddress().isEmpty() && pair.players().keySet().equals(Set.of(5, 6));
        assert pair.equals(PlayerNetwork.discover(List.of(cdj, x), ""));
        AtomicLong now = new AtomicLong(10_000_000_000L);
        DjLink app = new DjLink(root, RegressionCheck::wave, now::get);
        try {
            app.selectNetwork(pair);
            app.acceptStatus(playing(replacement, 6, 140, true, now.get()));
            app.acceptBeat(pulse(replacement, 140, now.get()));
            assert app.received.get() == 0 : "A matching number on another address must be ignored";
            CdjStatus a = playing(cdj, 5, 120, true, now.get());
            CdjStatus b = playing(x, 5, 130, false, now.get());
            app.acceptStatus(a); app.acceptStatus(b);
            assert app.selectedDeck(now.get()) == 5 && app.outputTempo(now.get()) == 120;
            assert app.deck(6, now.get()).get("model").equals("CDJ-3000X");
            assert app.deck(6, now.get()).get("sourcePlayer").equals(5);
            assert app.deck(6, now.get()).get("address").equals("192.0.2.16");
            assert app.state().get("lightingMode").equals(false);
            assert ((List<?>)app.state().get("decks")).size() == 6;
            app.waveformTick(); app.waveformTick();
            assert app.waveform(6).get("sourcePlayer").equals(5);
            var wave = new Exchange("/api/waveform/6", "GET", "", "127.0.0.1");
            app.http(wave);
            assert wave.code == 200 && wave.output.toString(StandardCharsets.UTF_8).contains("\"available\":true");

            var receiver = new TestMidiReceiver();
            app.midiReceiver = receiver;
            var clock = new ClockSchedule();
            app.clockStep(clock, now.get());
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj), ""));
            assert !app.waveform(6).get("available").equals(true) && app.clockRunning;
            app.selectNetwork(pair);
            app.clockStep(clock, now.get());
            assert Collections.frequency(receiver.attempts, ShortMessage.START) == 1 : "Another player rejoining must not restart clock";
            assert app.waveform(5).get("available").equals(true) && !app.statuses.containsKey(6);
            now.addAndGet(100_000_000L);
            app.acceptStatus(announcement(a, 0x0a, true, 6));
            CdjStatus master = playing(x, 6, 130, true, now.get());
            app.acceptStatus(master);
            Beat beat = pulse(x, 132, now.get());
            app.acceptBeat(beat);
            assert app.selectedDeck(now.get()) == 6 && app.outputTempo(now.get()) == 132;
            app.acceptStatus(playing(cdj, 5, 120, false, now.get()));
            app.clockStep(clock, now.get());
            assert clock.source.deck() == 6;
            app.waveformTick();
            assert app.waveform(6).get("sourcePlayer").equals(6);
            var oldGeneration = app.deck(6, now.get()).get("sourceGeneration");
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj, x, replacement), ""));
            app.acceptStatus(master); app.acceptBeat(beat);
            assert !app.clockRunning && app.outputTempo(now.get()) == 0;
            assert app.deck(6, now.get()).get("conflict").equals(true) && !app.statuses.containsKey(6);
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj, replacement), ""));
            app.acceptStatus(master);
            assert !app.statuses.containsKey(6) && !app.beats.containsKey(6);
            app.acceptStatus(playing(replacement, 6, 128, false, now.get()));
            assert !app.deck(6, now.get()).get("sourceGeneration").equals(oldGeneration);
            assert app.waveform(6).get("available").equals(false);
            for (int deck : List.of(5, 6, 7)) {
                var request = new Exchange("/api/settings", "POST", "{\"deck\":" + deck + "}", "127.0.0.1");
                app.http(request);
                assert request.code == (deck == 7 ? 400 : 200);
            }
            assert app.outputTempo(now.get()) == 128;
            now.addAndGet(DjLink.STALE_MS * 1_000_000L);
            assert app.outputTempo(now.get()) == 0;

            Path capture = root.resolve("cdjs.jsonl");
            Files.write(capture, List.of(capturePacket(a, "status", 100L), capturePacket(master, "status", 200L),
                capturePacket(beat, "beat", null)));
            var replay = ReplayExport.replay(capture, 1).frames().get(1).state();
            assert replay.get("selectedDeck").getAsInt() == 6 && replay.get("outputBpm").getAsDouble() == 132;
            var deck = replay.getAsJsonArray("decks").get(5).getAsJsonObject();
            assert deck.get("model").getAsString().equals("CDJ-3000X") && !deck.has("address");
        } finally { close(app); }
        System.out.println("OK — CDJ-3000 / CDJ-3000X, shared USB, decks 5/6, master, collisions, reconnect, replay.");
    }
}
