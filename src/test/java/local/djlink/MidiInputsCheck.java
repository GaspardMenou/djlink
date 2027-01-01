package local.djlink;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import javax.sound.midi.MidiDevice;
import javax.sound.midi.MidiMessage;
import javax.sound.midi.MidiUnavailableException;
import javax.sound.midi.Receiver;
import javax.sound.midi.Transmitter;

/** Fake ports only. Any attempt to obtain an output fails the check. */
final class MidiInputsCheck {
    private static final long MS = 1_000_000L;

    private static final class PortInfo extends MidiDevice.Info {
        PortInfo(String name, String description) { super(name, "Vendor", description, "1"); }
    }

    private static final class Device implements MidiDevice {
        final PortInfo info;
        final int transmitters;
        final List<Receiver> receivers = new ArrayList<>(); // Includes those of closed transmitters.
        boolean open, failOpen, failTransmitter;
        int opens;
        CountDownLatch opening, release;

        Device(String name, String description, int transmitters) {
            info = new PortInfo(name, description);
            this.transmitters = transmitters;
        }
        void send(int... bytes) { for (var receiver : List.copyOf(receivers)) receiver.send(message(bytes), -1); }

        @Override public MidiDevice.Info getDeviceInfo() { return info; }
        @Override public void open() throws MidiUnavailableException {
            if (failOpen) throw new MidiUnavailableException("private driver detail");
            if (opening != null) {
                opening.countDown();
                try { assert release.await(5, TimeUnit.SECONDS); }
                catch (InterruptedException e) { throw new AssertionError(e); }
            }
            open = true;
            opens++;
        }
        @Override public void close() { open = false; }
        @Override public boolean isOpen() { return open; }
        @Override public long getMicrosecondPosition() { return -1; }
        @Override public int getMaxReceivers() { return transmitters == 0 ? -1 : 0; }
        @Override public int getMaxTransmitters() { return transmitters; }
        @Override public Receiver getReceiver() { throw new AssertionError("An input must never request an output"); }
        @Override public List<Receiver> getReceivers() { throw new AssertionError("Output access"); }
        @Override public List<Transmitter> getTransmitters() { return List.of(); }
        @Override public Transmitter getTransmitter() throws MidiUnavailableException {
            if (failTransmitter) throw new MidiUnavailableException("private driver detail");
            return new Transmitter() {
                private Receiver receiver;
                @Override public void setReceiver(Receiver value) { receiver = value; receivers.add(value); }
                @Override public Receiver getReceiver() { return receiver; }
                @Override public void close() { }
            };
        }
    }

    private static final class Ports implements MidiInputs.Driver {
        final List<Device> devices = new ArrayList<>();
        int scans;
        boolean fail;
        Ports(Device... devices) { this.devices.addAll(List.of(devices)); }
        @Override public MidiDevice.Info[] infos() {
            scans++;
            if (fail) throw new IllegalStateException("private driver detail");
            return devices.stream().map(Device::getDeviceInfo).toArray(MidiDevice.Info[]::new);
        }
        @Override public MidiDevice device(MidiDevice.Info info) {
            return devices.stream().filter(device -> device.info == info).findFirst().orElseThrow(IllegalArgumentException::new);
        }
    }

    private static MidiMessage message(int... values) {
        byte[] bytes = new byte[values.length];
        for (int i = 0; i < bytes.length; i++) bytes[i] = (byte)values[i];
        return new MidiMessage(bytes) { @Override public Object clone() { return message(values); } };
    }

    private static String refused(MidiInputs inputs, String clock, String xone) {
        try { inputs.configure(clock, xone); }
        catch (Exception expected) {
            assert !expected.getMessage().contains("private") : "Driver details must stay out of messages";
            return expected.getMessage();
        }
        throw new AssertionError("Configuration must be refused");
    }

    static void run() throws Exception {
        clock();
        mixer();
        mixerNotes();
        identity();
        lifecycle();
        routing();
        nonBlocking();
        System.out.println("OK — passive MIDI ports, identity, loss, clock decoding and Xone:96 controls.");
    }

    /** Sends ticks from the given time. Returns the time of the next one. */
    private static long ticks(MidiDecoder clock, long from, int count, double bpm) {
        double period = 60_000_000_000.0 / (24 * bpm);
        for (int i = 0; i < count; i++) clock.receive(new byte[] {(byte)0xf8}, from + Math.round(i * period), -1);
        return from + Math.round(count * period);
    }

    private static void send(MidiDecoder clock, long now, int... bytes) { clock.receive(message(bytes).getMessage(), now, -1); }
    private static boolean near(Double value, double expected, double margin) {
        return value != null && Math.abs(value - expected) < margin;
    }

    private static void clock() {
        var clock = new MidiDecoder.Clock();
        long now = 5_000 * MS;
        var silent = clock.snapshot(now);
        assert !silent.fresh() && silent.ageMs() == null && silent.bpm() == null && silent.transport().equals("unknown");
        assert silent.id().equals("midi:live") && silent.kind().equals("midi") && silent.origin().equals("direct");

        now = ticks(clock, now, 12, 120);
        assert clock.snapshot(now).bpm() == null : "Too few ticks for a tempo";
        now = ticks(clock, now, 20, 120);
        var alone = clock.snapshot(now);
        assert near(alone.bpm(), 120, .001) && alone.phase() == null && alone.transport().equals("unknown");
        assert alone.capabilities().equals(List.of("tempo")) && alone.sequence() == 32;
        send(clock, now, 0xfe);
        send(clock, now, 0x90, 60, 100);
        assert clock.snapshot(now).sequence() == 32 : "Unrelated messages are not clock activity";

        send(clock, now, 0xfb);
        now = ticks(clock, now, 3, 120);
        var continued = clock.snapshot(now);
        assert continued.transport().equals("playing") && continued.phase() == null : "Continue alone gives no position";

        send(clock, now, 0xfa);
        assert clock.snapshot(now).phase() == null : "Start waits for its first tick";
        now = ticks(clock, now, 1, 120);
        assert clock.snapshot(now).phase() == 0;
        now = ticks(clock, now, 30, 120);
        assert clock.snapshot(now).phase() == 6 / 24.0;
        send(clock, now, 0xfc);
        now = ticks(clock, now, 10, 120);
        var stopped = clock.snapshot(now);
        assert stopped.transport().equals("stopped") && stopped.phase() == null && near(stopped.bpm(), 120, .001);
        send(clock, now, 0xfb);
        now = ticks(clock, now, 1, 120);
        assert clock.snapshot(now).phase() == 7 / 24.0 : "Continue resumes where Stop left the song";
        send(clock, now, 0xf2, 2, 0);
        now = ticks(clock, now, 1, 120);
        assert clock.snapshot(now).phase() == 12 / 24.0 : "Song position in sixteenth notes";

        // Every message twice, as with two routes to the same port.
        send(clock, now, 0xfa);
        send(clock, now, 0xfa);
        long before = clock.snapshot(now).sequence();
        for (int i = 0; i < 48; i++) {
            long at = now + i * 20 * MS;
            send(clock, at, 0xf8);
            send(clock, at + MS / 2, 0xf8);
        }
        now += 47 * 20 * MS;
        assert near(clock.snapshot(now).bpm(), 125, .001) && clock.snapshot(now).phase() == 23 / 24.0;
        assert clock.snapshot(now).sequence() == before + 48;

        // Real ticks released together after a stall keep their driver times.
        clock = new MidiDecoder.Clock();
        send(clock, 0, 0xfa);
        for (int i = 0; i < 24; i++) {
            long at = i < 10 || i > 14 ? i * 20 * MS : 14 * 20 * MS + i;
            clock.receive(new byte[] {(byte)0xf8}, at, i * 20_000L);
        }
        assert clock.snapshot(23 * 20 * MS).phase() == 23 / 24.0;

        // Jitter of 2 ms, then one tick 10 ms late.
        clock = new MidiDecoder.Clock();
        for (int i = 0; i < 49; i++) send(clock, i * 20 * MS + (i % 3 - 1) * 2 * MS + 2 * MS + (i == 48 ? 10 * MS : 0), 0xf8);
        assert near(clock.snapshot(48 * 20 * MS + 20 * MS).bpm(), 125, 1.5) : clock.snapshot(980 * MS).bpm();

        // Missing ticks, then silence.
        clock = new MidiDecoder.Clock();
        send(clock, 0, 0xfa);
        now = ticks(clock, 0, 48, 120);
        assert clock.snapshot(now + 200 * MS).phase() == null : "No frozen phase after missing ticks";
        now = ticks(clock, now + 300 * MS, 24, 120);
        var gap = clock.snapshot(now);
        assert gap.transport().equals("playing") && near(gap.bpm(), 120, .001) && gap.phase() == null;
        long lastTick = gap.observedMs();
        String session = gap.sessionId();
        assert clock.snapshot(lastTick * MS + 1999 * MS).fresh();
        var lost = clock.snapshot(lastTick * MS + 2001 * MS);
        assert !lost.fresh() && lost.bpm() == null && lost.transport().equals("unknown") && lost.capabilities().isEmpty();
        now = ticks(clock, now + 3000 * MS, 24, 128);
        var back = clock.snapshot(now);
        assert back.fresh() && !back.sessionId().equals(session) && back.sequence() == 24;
        assert near(back.bpm(), 128, .001) && back.transport().equals("unknown") && back.phase() == null;
        assert clock.snapshot(now - 1000 * MS).ageMs() == 0 : "A callback may be newer than the snapshot";

        // Transport messages alone keep the source alive, not its old tempo.
        send(clock, now + 1500 * MS, 0xfc);
        var commandOnly = clock.snapshot(now + 2500 * MS);
        assert commandOnly.fresh() && commandOnly.transport().equals("stopped") && commandOnly.bpm() == null;
        ticks(clock = new MidiDecoder.Clock(), 0, 48, 450);
        assert clock.snapshot(300 * MS).bpm() == null : "Outside the supported tempo range";
    }

    private static void mixer() {
        var mixer = new MidiDecoder.Mixer();
        var unknown = mixer.snapshot(0);
        assert !unknown.fresh() && unknown.controls().equals(new SourceState.Controls(null, null));
        for (int[] ignored : new int[][] {{0xb0, 0, 9}, {0xbf, 4, 9}, {0xbf, 6, 9}, {0x9f, 0, 9}, {0xbf, 0}, {0xf8}})
            send(mixer, 0, ignored);
        assert mixer.snapshot(0).sequence() == 0;
        send(mixer, MS, 0xbf, 0, 0);
        assert mixer.snapshot(MS).controls().equals(new SourceState.Controls(0, null)) : "Zero is a value, null is unknown";
        for (int control : List.of(1, 2, 3, 5)) send(mixer, MS, 0xbf, control, 10 * control);
        var all = mixer.snapshot(600_000 * MS);
        assert all.controls().equals(new SourceState.Controls(0, 10, 20, 30, 50));
        assert all.fresh() && all.sequence() == 5 && all.capabilities().equals(List.of("controls")) : "An idle mixer is not lost";
        assert all.id().equals("xone") && all.kind().equals("mixer") && all.bpm() == null && all.transport().equals("unknown");
        mixer.reset();
        assert mixer.snapshot(0).controls().fader1() == null && !mixer.snapshot(0).sessionId().equals(all.sessionId());
    }

    private static void mixerNotes() throws Exception {
        var mixer = new MidiDecoder.Mixer();
        for (int[] ignored : new int[][] {{0x90, 0, 127}, {0x9f, 0x34, 127}, {0x9f, 3}, {0x9f, 4, 1},
                                           {0x9f, 4, 0xff}, {0x8f, 0xff, 0}, {0x9f, 8, 127, 0}})
            send(mixer, 0, ignored);
        assert !mixer.snapshot(0).fresh();
        send(mixer, MS, 0xbf, 0, 12);
        send(mixer, MS, 0x9f, 0, 127);
        var held = mixer.snapshot(MS);
        assert held.controls().fader1() == 12 && held.controls().notes().equals(Map.of(0,127));
        send(mixer, MS, 0x8f, 0, 64);
        assert held.controls().notes().get(0) == 127 : "A previously published snapshot changed";
        assert mixer.snapshot(MS).controls().notes().get(0) == 0;
        send(mixer, MS, 0x9f, 0x0d, 127);
        send(mixer, MS, 0x9f, 0x0d, 0);
        assert mixer.snapshot(MS).controls().notes().get(0x0d) == 0;
        for (int note = 0; note <= 0x33; note++) {
            send(mixer, MS, 0x9f, note, 127);
            assert mixer.snapshot(MS).controls().notes().get(note) == 127;
        }
        var all = mixer.snapshot(1000 * MS);
        assert all.controls().notes().size() == 19 + 7;
        for (int note : List.of(0x16, 0x1a, 0x1e, 0x22, 0x26, 0x2a, 0x33))
            assert all.controls().notes().get(note) == 127;
        send(mixer, 1000 * MS, 0x8f, 0x15, 0);
        assert mixer.snapshot(1000 * MS).controls().notes().get(0x16) == 127 : "Late release cleared new source";

        var reading = StageProtocol.Reading.from(all, 1000 * MS, all.sessionId());
        var bytes = new ByteArrayOutputStream();
        StageProtocol.write(new DataOutputStream(bytes), reading);
        var restored = StageProtocol.read(new DataInputStream(new ByteArrayInputStream(bytes.toByteArray())),
            StageProtocol.Reading.class);
        restored.validate();
        assert restored.observation("bridge:stage", "link", 1100 * MS, 100).controls().equals(all.controls());
        assert DjLink.JSON.fromJson("{\"fader1\":0}", SourceState.Controls.class).equals(new SourceState.Controls(0, null));
        for (var bad : List.of(Map.of(-1,127), Map.of(52,0), Map.of(1,2), Map.of(19,127,20,127), Map.of(43,127,51,127))) {
            var controls = new SourceState.Controls(null, null, null, null, null, bad);
            try {
                new StageProtocol.Reading("mixer", "a", 1, true, 0L, null, null, "unknown", controls, false, null).validate();
                throw new AssertionError("Invalid mixer notes accepted " + bad);
            } catch (IOException expected) { }
        }
        mixer.reset();
        assert !mixer.snapshot(0).fresh() && mixer.snapshot(0).controls().notes().isEmpty();
    }

    private static void identity() throws Exception {
        var machine = new Device("Digitakt", "In", -1);
        var machineOut = new Device("Digitakt", "External MIDI Port", 0);
        var xone = new Device("Xone:96", "In", -1);
        var windowsIn = new Device("MIDIIN2 (Push)", "In", -1);
        var windowsOut = new Device("MIDIOUT2 (Push)", "Out", 0);
        var driver = new Ports(machine, machineOut, xone, windowsIn, windowsOut);
        var inputs = new MidiInputs(driver, System::nanoTime);
        assert driver.scans == 0 && inputs.snapshots(0).isEmpty() && inputs.error().isEmpty() && inputs.clockId().isEmpty();
        assert !inputs.conflicts(machineOut.info);

        var ports = inputs.ports();
        assert ports.stream().map(MidiInputs.Port::name).toList().equals(List.of("Digitakt", "Xone:96", "MIDIIN2 (Push)"));
        String machineId = ports.get(0).id(), xoneId = ports.get(1).id(), windowsId = ports.get(2).id();
        Collections.reverse(driver.devices);
        assert inputs.ports().get(2).equals(ports.get(0)) : "Identity must survive reordering";
        assert !machineId.toLowerCase().contains("digitakt");
        assert MidiInputs.matches(machineId, machineOut.info) && !MidiInputs.matches(machineId, xone.info);
        assert MidiInputs.matches(windowsId, windowsOut.info);
        assert !MidiInputs.matches("", machineOut.info) && !MidiInputs.matches(null, machineOut.info);

        inputs.configure(machineId, xoneId);
        assert machine.open && xone.open && !machineOut.open && !windowsIn.open;
        assert inputs.conflicts(machineOut.info) && inputs.conflicts(xone.info) && !inputs.conflicts(windowsOut.info);
        assert inputs.snapshots(0).stream().map(SourceState::id).toList().equals(List.of("midi:live", "xone"));
        refused(inputs, machineId, machineId);
        refused(inputs, "unknown", "");
        refused(inputs, null, "");
        assert inputs.clockId().equals(machineId) && machine.open && xone.open : "A refusal keeps the active selection";

        // A second identical port makes the identity ambiguous.
        driver.devices.add(new Device("Digitakt", "In", -1));
        assert inputs.ports().size() == 3;
        inputs.refresh();
        assert !machine.open && xone.open && inputs.error().contains("ambiguë");
        assert refused(inputs, machineId, xoneId).contains("même identité");
        assert xone.open && inputs.xoneId().equals(xoneId);
        inputs.close();
        assert !xone.open && inputs.snapshots(0).isEmpty();
        refused(inputs, "", xoneId);
    }

    private static void lifecycle() throws Exception {
        var first = new Device("Machine", "In", -1);
        var second = new Device("Other", "In", -1);
        var output = new Device("Machine", "Out", 0);
        var driver = new Ports(first, output, second);
        var time = new AtomicLong(1000 * MS);
        var inputs = new MidiInputs(driver, time::get);
        String firstId = inputs.ports().get(0).id(), secondId = inputs.ports().get(1).id();

        // Failures leave nothing open and keep the previous selection.
        second.failOpen = true;
        refused(inputs, firstId, secondId);
        assert !first.open && inputs.clockId().isEmpty() && inputs.snapshots(0).isEmpty();
        second.failOpen = false;
        second.failTransmitter = true;
        refused(inputs, firstId, secondId);
        assert !first.open && !second.open;
        second.failTransmitter = false;

        inputs.configure(firstId, "");
        first.send(0xfa);
        first.send(0xf8);
        var heard = inputs.snapshots(time.get()).get(0);
        assert heard.fresh() && heard.sequence() == 2 && heard.transport().equals("playing");
        int opens = first.opens;
        inputs.configure(firstId, secondId);
        assert inputs.snapshots(time.get()).get(0).equals(heard) && first.opens == opens : "An unchanged input is not interrupted";

        // Swap roles while both devices stay open. Old callbacks reach neither new source.
        var oldClock = first.receivers.get(first.receivers.size() - 1);
        inputs.configure(secondId, firstId);
        assert first.open && second.open;
        oldClock.send(message(0xfa), -1);
        assert inputs.snapshots(time.get()).stream().noneMatch(SourceState::fresh);
        first.send(0xbf, 0, 127);
        assert inputs.snapshots(time.get()).get(1).controls().fader1() == 127;

        // Loss, late callback, return without reopening, explicit confirmation.
        String session = inputs.snapshots(time.get()).get(1).sessionId();
        driver.devices.remove(first);
        inputs.refresh();
        first.send(0xbf, 0, 5);
        var lost = inputs.snapshots(time.get()).get(1);
        assert !first.open && !lost.fresh() && lost.controls().fader1() == null && !lost.sessionId().equals(session);
        assert second.open && inputs.xoneId().equals(firstId) && inputs.error().contains("Xone:96");
        assert inputs.conflicts(output.info) : "A lost port may return at any time";
        driver.devices.add(first);
        opens = first.opens;
        inputs.refresh();
        inputs.refresh();
        assert !first.open && first.opens == opens && !inputs.error().isEmpty() : "Never reopen without confirmation";
        inputs.configure(secondId, firstId);
        assert first.open && inputs.error().isEmpty() && !inputs.snapshots(time.get()).get(1).fresh();

        first.open = false; // Closed by the driver while still listed.
        inputs.refresh();
        assert !inputs.error().isEmpty() && second.open;
        driver.fail = true;
        inputs.refresh();
        assert !second.open && !inputs.error().contains("private");
        int scans = driver.scans;
        inputs.snapshots(time.get());
        inputs.conflicts(output.info);
        assert driver.scans == scans : "Snapshots and conflict checks never enumerate";
        inputs.configure("", "");
        assert inputs.snapshots(time.get()).isEmpty() && inputs.error().isEmpty() && !inputs.conflicts(output.info);
        inputs.close();
    }

    private static void routing() throws Exception {
        var clock = new Device("Machine", "In", -1);
        var output = new Device("Machine", "Out", 0);
        var lights = new Device("Lights", "Out", 0);
        var driver = new Ports(clock, output, lights);
        try (var inputs = new MidiInputs(driver, System::nanoTime)) {
            var app = new DjLink(inputs, java.nio.file.Path.of("."), ref -> null, System::nanoTime);
            try {
                var get = new RegressionCheck.Exchange("/api/inputs", "GET", "", "127.0.0.1");
                app.http(get);
                assert get.code == 200 && get.output.toString().contains("Machine") && !clock.open;
                String id = inputs.ports().get(0).id();
                String body = DjLink.JSON.toJson(java.util.Map.of("clock", id, "xone", ""));
                app.midiDevice = output;
                var denied = new RegressionCheck.Exchange("/api/inputs", "POST", body, "127.0.0.1");
                app.http(denied);
                assert denied.code == 400 && !clock.open;
                app.midiDevice = null;
                var post = new RegressionCheck.Exchange("/api/inputs", "POST", body, "127.0.0.1");
                app.http(post);
                assert post.code == 200 && inputs.clockId().equals(id) && clock.open;
                var settings = new DjLink.Settings();
                settings.midi = 1;
                settings.midiPort = MidiInputs.id(output.info);
                try { app.configure(settings); throw new AssertionError("MIDI feedback"); }
                catch (IllegalArgumentException expected) { }
                assert app.midiPorts().size() == 1;
                settings.midi = 2;
                settings.midiPort = MidiInputs.id(lights.info);
                driver.devices.set(2, new Device("Artist", "Out", 0));
                try { app.configure(settings); throw new AssertionError("Stale output index"); }
                catch (IllegalArgumentException expected) { }
                driver.devices.set(2, lights);
                driver.devices.add(new Device("Lights", "Out", 0));
                try { app.configure(settings); throw new AssertionError("Ambiguous output"); }
                catch (IllegalArgumentException expected) { }
                assert driver.devices.stream().noneMatch(d -> d.transmitters == 0 && d.open);
                driver.devices.remove(3);
                var receiver = new RegressionCheck.TestMidiReceiver();
                lights.open();
                app.midiDevice = lights;
                app.midiReceiver = receiver;
                app.settings.midi = 2;
                app.settings.midiPort = settings.midiPort;
                app.clockRunning = true;
                Collections.swap(driver.devices, 1, 2);
                settings.midi = 1;
                app.configure(settings);
                assert app.clockRunning && lights.open && app.midiReceiver == receiver && receiver.closeCount == 0;
                app.configure(new DjLink.Settings());
                assert !app.clockRunning && !lights.open && receiver.closeCount == 1;
                var replacement = new Device("Machine", "In", -1);
                driver.devices.set(0, replacement);
                inputs.refresh();
                assert !clock.open && !replacement.open && inputs.snapshots(0).get(0).portLost();
                driver.devices.add(clock);
                try { inputs.checkSelection(id, ""); throw new AssertionError("Ambiguous input"); }
                catch (IllegalArgumentException expected) { }
            } finally { app.oscSocket.close(); }
        }
    }

    private static void nonBlocking() throws Exception {
        var slow = new Device("Slow", "In", -1);
        slow.opening = new CountDownLatch(1);
        slow.release = new CountDownLatch(1);
        var inputs = new MidiInputs(new Ports(slow), System::nanoTime);
        String id = inputs.ports().get(0).id();
        var failure = new Throwable[1];
        var opener = new Thread(() -> { try { inputs.configure(id, ""); } catch (Throwable e) { failure[0] = e; } });
        opener.start();
        assert slow.opening.await(5, TimeUnit.SECONDS);
        var reader = new Thread(() -> { inputs.snapshots(0); inputs.clockId(); inputs.error(); });
        reader.start();
        reader.join(2000);
        boolean blocked = reader.isAlive();
        slow.release.countDown();
        opener.join(5000);
        assert !blocked : "Snapshots must not wait for a driver";
        assert failure[0] == null && inputs.clockId().equals(id);
        inputs.close();
    }
}
