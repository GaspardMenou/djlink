package local.djlink;

import org.deepsymmetry.beatlink.Beat;
import org.deepsymmetry.beatlink.DeviceAnnouncement;
import javax.sound.midi.*;
import java.lang.management.ManagementFactory;
import java.net.DatagramPacket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.LockSupport;

import static local.djlink.PlayerNetworkCheck.*;

/** Real time, synthetic inputs. No discovery, physical receiver, HTTP server or OSC destination. */
final class Qualification implements Receiver {
    private static final long SECOND = 1_000_000_000L;
    private static final int HZ = 48; // 120 BPM, 24 PPQN
    private final List<Long> decode = new ArrayList<>(), tap = new ArrayList<>(), intervalError = new ArrayList<>();
    private final List<Long> lateness = new ArrayList<>(), stateJson = new ArrayList<>();
    private final List<Long> receivedAt = new ArrayList<>();
    private final List<Long> noteAt = new ArrayList<>();
    private long arrival, lastTick, waveChars, peakHeap;
    private int starts, stops, ticks, beats, missed, extra, waveReads, statusPackets, inputTicks;

    @Override public void close() { }
    @Override public void send(MidiMessage m, long stamp) {
        long now = System.nanoTime();
        switch (m.getStatus()) {
            case ShortMessage.START -> starts++;
            case ShortMessage.STOP -> stops++;
            case ShortMessage.TIMING_CLOCK -> {
                if (ticks++ > 0) intervalError.add(Math.abs(now - lastTick - Math.round((double) SECOND / HZ)));
                lastTick = now;
            }
            case ShortMessage.NOTE_ON -> tap.add(now - arrival);
        }
    }

    static Map<String, Object> ms(List<Long> values) {
        int n = values.size();
        if (n == 0) return Map.of("n", 0);
        var sorted = new ArrayList<>(values);
        Collections.sort(sorted);
        return Map.of("n", n, "p50", (sorted.get((n-1)/2) + sorted.get(n/2)) / 2e6,
            "p95", sorted.get((95*n-1)/100) / 1e6, "p99", sorted.get((99*n-1)/100) / 1e6,
            "max", sorted.get(n-1) / 1e6);
    }

    private static void waitUntil(long time) throws InterruptedException {
        long left;
        while ((left = time - System.nanoTime()) > 0) {
            LockSupport.parkNanos(left);
            if (Thread.interrupted()) throw new InterruptedException();
        }
    }

    private void load(DjLink app, int decks, long start, int seconds) throws Exception {
        for (int i = 0; i < seconds * 20; i++) {
            waitUntil(start + i * (SECOND / 20));
            long now = System.nanoTime();
            if (now - start >= seconds * SECOND) break;
            i = (int)((now - start) / (SECOND / 20));
            DjLink.JSON.toJson(app.state());
            stateJson.add(System.nanoTime() - now);
            if (i % 20 == 0) {
                for (int n = 1; n <= decks; n++) {
                    var wave = app.waveform(n);
                    if (Boolean.TRUE.equals(wave.get("available"))) {
                        waveChars += DjLink.JSON.toJson(wave).length();
                        waveReads++;
                    }
                }
                peakHeap = Math.max(peakHeap, ManagementFactory.getMemoryMXBean().getHeapMemoryUsage().getUsed());
            }
        }
    }

    private void feed(DjLink app, List<DeviceAnnouncement> players, DatagramPacket[][] packets,
                      MidiDecoder.Clock live, MidiDecoder.Mixer mixer, long start, int seconds) throws Exception {
        for (int i = 0; i < seconds * HZ; i++) {
            waitUntil(start + (i * SECOND + HZ - 1) / HZ);
            long now = System.nanoTime();
            if (now - start >= seconds * SECOND) break;
            // Do not catch up by injecting a burst after a stall.
            i = (int)((now - start) * HZ / SECOND);
            if (i % 24 == 0) {
                for (int n = 0; n < players.size(); n++) {
                    int before = tap.size();
                    long received = System.nanoTime();
                    Beat beat = new Beat(packets[n][i / 24 % 4]) {
                        @Override public long getTimestamp() { return received; }
                    };
                    if (n == 0) {
                        decode.add(System.nanoTime() - received);
                        lateness.add(received - start - i * SECOND / HZ);
                        receivedAt.add(received - start);
                        beats++;
                    }
                    arrival = received;
                    app.acceptBeat(beat);
                    int sent = tap.size() - before;
                    if (n == 0) {
                        if (sent == 0) missed++;
                        noteAt.add(sent == 1 ? received - start + tap.get(before) : null);
                    }
                    extra += Math.max(0, sent - (n == 0 ? 1 : 0));
                }
            }
            if (live != null) {
                live.receive(new byte[]{(byte)0xf8}, now, -1);
                inputTicks++;
                mixer.receive(new byte[]{(byte)0xbf, 0, (byte)(i % 128)}, now, -1);
            }
            if (i % 8 == 0) {
                for (var player : players) {
                    app.acceptStatus(playing(player, 1, 120, player.getDeviceNumber() == 1, System.nanoTime()));
                    statusPackets++;
                }
            }
        }
        waitUntil(start + seconds * SECOND);
    }

    // Emit only uniquely matched or absent master taps. Refuse an ambiguous run.
    private void writePairs(Path path, String profile) throws IOException {
        try (var writer = Files.newBufferedWriter(path, java.nio.file.StandardOpenOption.CREATE_NEW)) {
            writer.write("base,evenement,reference_ms,receptions_ms\n");
            for (int i = 0; i < receivedAt.size(); i++) {
                writer.write(String.format(Locale.ROOT, "synthetique-%s,b%d,%.3f,", profile, i+1, receivedAt.get(i)/1e6));
                if (noteAt.get(i) != null) writer.write(String.format(Locale.ROOT, "%.3f", noteAt.get(i)/1e6));
                writer.newLine();
            }
        }
    }

    private void run(String profile, int seconds, Path csv) throws Exception {
        boolean hybrid = profile.equals("hybrid");
        int decks = hybrid ? 6 : Integer.parseInt(profile);
        var live = new MidiDecoder.Clock();
        var mixer = new MidiDecoder.Mixer();
        SourceState.Input[] inputs = hybrid ? new SourceState.Input[]{live::snapshot, mixer::snapshot}
                                            : new SourceState.Input[0];
        var players = new ArrayList<DeviceAnnouncement>();
        var packets = new DatagramPacket[decks][4];
        for (int n = 0; n < decks; n++) {
            var device = player(n % 2 == 0 ? "CDJ-3000" : "CDJ-3000X", n+1, 11+n);
            players.add(device);
            for (int p = 0; p < 4; p++) {
                byte[] bytes = pulse(device, 120, p+1, 0).getPacketBytes();
                packets[n][p] = new DatagramPacket(bytes, bytes.length, device.getAddress(), 50001);
            }
        }
        var app = new DjLink(Path.of("target"), RegressionCheck::wave, System::nanoTime, inputs);
        var pool = Executors.newFixedThreadPool(2);
        var cpu = ManagementFactory.getOperatingSystemMXBean();
        var result = new LinkedHashMap<String,Object>();
        try {
            app.selectNetwork(PlayerNetwork.discover(players, ""));
            for (var device : players) {
                app.acceptStatus(playing(device, 1, 120, device.getDeviceNumber() == 1, System.nanoTime()));
                app.waveformTick();
                if (!Boolean.TRUE.equals(app.waveform(device.getDeviceNumber()).get("available")))
                    throw new AssertionError("Missing synthetic waveform");
            }
            DjLink.JSON.toJson(app.state());
            app.settings.midiMode = "both";
            app.midiReceiver = this;
            if (hybrid) live.receive(new byte[]{(byte)0xfa}, System.nanoTime(), -1);
            long cpuStart = cpu instanceof com.sun.management.OperatingSystemMXBean os ? os.getProcessCpuTime() : -1;
            long start = System.nanoTime();
            var clock = pool.submit(app::clockLoop);
            var reader = pool.submit(() -> { load(app, decks, start, seconds); return null; });
            feed(app, players, packets, hybrid ? live : null, mixer, start, seconds);
            app.closed = true;
            long elapsed = System.nanoTime() - start;
            clock.get(5, TimeUnit.SECONDS);
            reader.get(5, TimeUnit.SECONDS);
            result.put("elapsedSeconds", elapsed / 1e9);
            if (cpuStart >= 0 && cpu instanceof com.sun.management.OperatingSystemMXBean os)
                result.put("cpuCoresMean", (os.getProcessCpuTime() - cpuStart) / (double)elapsed);
        } finally {
            RegressionCheck.close(app);
            pool.shutdownNow();
        }
        result.put("platform", cpu.getName() + " " + cpu.getArch() + " Java " + System.getProperty("java.version"));
        result.put("syntheticProfile", profile);
        result.put("peakSampledHeapBytes", peakHeap);
        result.put("waveReads", waveReads);
        result.put("waveJsonChars", waveChars);
        result.put("statusPackets", statusPackets);
        result.put("midiInputTicks", inputTicks);
        result.put("scheduledBeats", seconds * 2);
        result.put("injectedBeats", beats);
        result.put("skippedInjections", seconds * 2 - beats);
        result.put("missingTaps", missed);
        result.put("unexpectedTaps", extra);
        result.put("clockStarts", starts);
        result.put("clockStops", stops);
        result.put("clockTicks", ticks);
        result.put("injectionLatenessMs", ms(lateness));
        result.put("beatDecodeMs", ms(decode));
        result.put("beatToNoteOnMs", ms(tap));
        result.put("absoluteClockIntervalErrorMs", ms(intervalError));
        result.put("stateToJsonMs", ms(stateJson));
        System.out.println(DjLink.JSON.toJson(result));
        if (csv != null && extra == 0) writePairs(csv, profile);
        if (beats == 0 || missed > 0 || extra > 0 || starts != 1 || stops != 0 || ticks < 2
            || waveReads == 0 || stateJson.isEmpty() || hybrid && inputTicks == 0)
            throw new AssertionError("Incomplete load, missing/extra tap or interrupted clock");
    }

    public static void main(String[] args) throws Exception {
        if ((args.length != 2 && args.length != 3) || !Set.of("1", "2", "6", "hybrid").contains(args[0]))
            throw new IllegalArgumentException("Qualification <1|2|6|hybrid> <seconds> [pairs.csv]");
        int seconds = Integer.parseInt(args[1]);
        if (seconds < 2 || seconds > 3600) throw new IllegalArgumentException("2..3600 seconds");
        new Qualification().run(args[0], seconds, args.length == 3 ? Path.of(args[2]) : null);
    }
}
