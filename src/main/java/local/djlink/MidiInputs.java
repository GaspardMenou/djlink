package local.djlink;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import javax.sound.midi.MidiDevice;
import javax.sound.midi.MidiMessage;
import javax.sound.midi.MidiSystem;
import javax.sound.midi.MidiUnavailableException;
import javax.sound.midi.Receiver;
import javax.sound.midi.Sequencer;
import javax.sound.midi.Synthesizer;
import javax.sound.midi.Transmitter;

/** Listen to up to two MIDI ports. Nothing is ever sent, and a lost port stays closed
 * until the operator calls configure again. */
final class MidiInputs implements AutoCloseable {
    /** Opaque and stable. Independent of the enumeration order. */
    record Port(String id, String name, String description) { }

    interface Driver {
        MidiDevice.Info[] infos();
        MidiDevice device(MidiDevice.Info info) throws MidiUnavailableException;
    }

    /** device is null when disabled or lost. problem explains a loss. */
    private record Slot(String id, MidiDecoder decoder, MidiDevice device, Transmitter transmitter, String problem) { }
    private record Selection(Slot clock, Slot xone) {
        Stream<Slot> slots() { return Stream.of(clock, xone); }
        boolean uses(MidiDevice device) { return slots().anyMatch(slot -> slot.device == device); }
    }

    private static final Slot OFF = new Slot("", null, null, null, "");
    private static final Pattern WINDOWS_PORT = Pattern.compile("midi(?:in|out)\\d*\\s*\\((.*?)\\)?");

    final Driver driver;
    private final LongSupplier time;
    private boolean closed;
    private ScheduledExecutorService monitor;

    synchronized void startMonitoring() {
        if (closed || monitor != null) return;
        monitor = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "midi-plug-monitor");
            t.setDaemon(true);
            return t;
        });
        monitor.scheduleWithFixedDelay(this::refresh, 500, 500, TimeUnit.MILLISECONDS);
    }
    // Readers never wait for a driver call. Only configure, refresh and close take the monitor.
    private volatile Selection selection = new Selection(OFF, OFF);

    MidiInputs() {
        this(new Driver() {
            public MidiDevice.Info[] infos() { return MidiSystem.getMidiDeviceInfo(); }
            public MidiDevice device(MidiDevice.Info info) throws MidiUnavailableException {
                return MidiSystem.getMidiDevice(info);
            }
        }, System::nanoTime);
    }

    /** time must be the clock used for the snapshots argument. */
    MidiInputs(Driver driver, LongSupplier time) {
        this.driver = driver;
        this.time = time;
    }

    /** Ports sharing one identity appear once. configure refuses them. */
    List<Port> ports() {
        return Arrays.stream(driver.infos()).filter(this::isInput)
            .map(info -> new Port(id(info), text(info.getName()), text(info.getDescription()))).distinct().toList();
    }

    /** Empty disables an input. An unchanged, still connected port is left alone.
     * On failure the previous selection stays active. */
    synchronized void configure(String clock, String xone) throws Exception {
        if (closed) throw new IllegalStateException("Les entrées MIDI sont fermées.");
        checkRoles(clock, xone);
        Selection before = selection;
        Slot nextClock = connect(clock, before.clock, new MidiDecoder.Clock());
        Slot nextXone;
        try { nextXone = connect(xone, before.xone, new MidiDecoder.Mixer()); }
        catch (Exception e) {
            if (nextClock != before.clock) release(nextClock);
            throw e;
        }
        selection = new Selection(nextClock, nextXone);
        if (nextClock != before.clock) release(before.clock);
        if (nextXone != before.xone) release(before.xone);
    }

    private static void checkRoles(String clock, String xone) {
        if (clock == null || xone == null) throw new IllegalArgumentException("Choix d’entrée MIDI invalide.");
        if (!clock.isEmpty() && clock.equals(xone))
            throw new IllegalArgumentException("Choisis deux ports différents pour la clock et le Xone:96.");
    }

    void checkSelection(String clock, String xone) {
        checkRoles(clock, xone);
        if (clock.isEmpty() && xone.isEmpty()) return;
        var infos = driver.infos();
        for (String id : List.of(clock, xone)) if (!id.isEmpty()) resolve(infos, id);
    }

    private MidiDevice.Info resolve(MidiDevice.Info[] infos, String id) {
        var found = inputs(infos, id);
        if (found.isEmpty()) throw new IllegalArgumentException("Le port d’entrée MIDI n’est plus disponible. Actualise la liste.");
        if (found.size() > 1) throw new IllegalArgumentException("Plusieurs entrées MIDI ont la même identité. Débranche le doublon.");
        return found.get(0);
    }

    String clockId() { return selection.clock.id; }
    String xoneId() { return selection.xone.id; }

    /** True if sending to this port could reach a selected input, including one that is lost. */
    boolean conflicts(MidiDevice.Info info) {
        return selection.slots().anyMatch(slot -> matches(slot.id, info));
    }

    /** Compare names only. The input and output of one device often differ in description. */
    static boolean matches(String id, MidiDevice.Info info) {
        return id != null && info != null && id.startsWith(nameKey(info) + "-");
    }

    List<SourceState> snapshots(long nowNanos) {
        return selection.slots().filter(slot -> !slot.id.isEmpty())
            .map(slot -> slot.decoder.snapshot(nowNanos)).toList();
    }

    /** Detect unplugged ports. Never opens anything. */
    synchronized void refresh() {
        Selection before = selection;
        if (before.slots().allMatch(slot -> slot.device == null)) return;
        MidiDevice.Info[] infos;
        try { infos = driver.infos(); }
        catch (RuntimeException e) { infos = new MidiDevice.Info[0]; } // Presence cannot be confirmed.
        Slot clock = check(before.clock, infos, "MIDI Clock", new MidiDecoder.Clock());
        Slot xone = check(before.xone, infos, "Xone:96", new MidiDecoder.Mixer());
        selection = new Selection(clock, xone);
        if (clock != before.clock) release(before.clock);
        if (xone != before.xone) release(before.xone);
    }

    String error() {
        return String.join(" ", selection.slots().map(Slot::problem).filter(text -> !text.isEmpty()).toList());
    }

    @Override public synchronized void close() {
        closed = true;
        if (monitor != null) monitor.shutdownNow();
        Selection before = selection;
        selection = new Selection(OFF, OFF);
        before.slots().forEach(this::release);
    }

    private Slot check(Slot slot, MidiDevice.Info[] infos, String label, MidiDecoder unheard) {
        if (slot.device == null) return slot;
        var found = inputs(infos, slot.id);
        int count = found.size();
        try {
            if (count == 1 && slot.device.isOpen() && driver.device(found.get(0)) == slot.device) return slot;
        } catch (MidiUnavailableException | RuntimeException ignored) { }
        System.err.println("Entrée " + label + " perdue ou remplacée. Confirmation requise.");
        unheard.portLost = true;
        synchronized (slot.decoder) { unheard.lastSeen = slot.decoder.lastSeen; }
        return new Slot(slot.id, unheard, null, null, count > 1
            ? "Entrée " + label + " ambiguë : plusieurs ports identiques. Débranche le doublon puis confirme le port."
            : "Entrée " + label + " perdue. Rebranche-la puis confirme le port.");
    }

    private Slot connect(String id, Slot current, MidiDecoder decoder) throws Exception {
        if (id.isEmpty()) return OFF;
        var info = resolve(driver.infos(), id);
        if (id.equals(current.id) && current.device != null && current.device.isOpen()
            && driver.device(info) == current.device) return current;
        MidiDevice device = null;
        Transmitter transmitter = null;
        try {
            device = driver.device(info);
            if (!device.isOpen()) device.open();
            transmitter = device.getTransmitter();
            transmitter.setReceiver(new Receiver() {
                @Override public void send(MidiMessage message, long stamp) {
                    decoder.receive(message.getMessage(), time.getAsLong(), stamp);
                }
                @Override public void close() { }
            });
            return new Slot(id, decoder, device, transmitter, "");
        } catch (MidiUnavailableException | RuntimeException e) {
            release(new Slot(id, decoder, device, transmitter, ""));
            throw new MidiUnavailableException("Impossible d’ouvrir l’entrée MIDI. Elle est peut-être utilisée par une autre application.");
        }
    }

    /** Java Sound shares one device per port. Keep it open while the selection uses it, for example when roles swap. */
    private void release(Slot slot) {
        try { if (slot.transmitter != null) slot.transmitter.close(); } catch (RuntimeException ignored) { }
        try { if (slot.device != null && !selection.uses(slot.device)) slot.device.close(); } catch (RuntimeException ignored) { }
    }

    private List<MidiDevice.Info> inputs(MidiDevice.Info[] infos, String id) {
        var found = new ArrayList<MidiDevice.Info>();
        for (var info : infos) if (id(info).equals(id) && isInput(info)) found.add(info);
        return found;
    }

    private boolean isInput(MidiDevice.Info info) {
        try {
            MidiDevice device = driver.device(info);
            return device.getMaxTransmitters() != 0 && !(device instanceof Sequencer) && !(device instanceof Synthesizer);
        } catch (MidiUnavailableException | RuntimeException e) { return false; }
    }

    /** The first part identifies the name for matches, the second the exact input. */
    static String id(MidiDevice.Info info) {
        return nameKey(info) + "-" + hash(text(info.getName()) + "\0" + text(info.getVendor()) + "\0" + text(info.getDescription()));
    }

    private static String nameKey(MidiDevice.Info info) {
        String name = text(info.getName()).strip().toLowerCase(Locale.ROOT);
        var windows = WINDOWS_PORT.matcher(name); // MIDIIN2 (X) and MIDIOUT2 (X) belong to device X.
        return hash(windows.matches() ? windows.group(1).strip() : name);
    }

    private static String text(String value) { return Objects.toString(value, ""); }

    private static String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 12);
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
