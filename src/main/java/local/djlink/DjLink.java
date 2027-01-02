package local.djlink;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.deepsymmetry.beatlink.*;
import org.deepsymmetry.beatlink.data.*;
import org.deepsymmetry.beatlink.dbserver.ConnectionManager;

import javax.sound.midi.*;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.LockSupport;
import java.util.function.Function;
import java.util.function.LongSupplier;

import static local.djlink.PlayerNetwork.MAX_DECK;

public final class DjLink {
    static final Gson JSON = new GsonBuilder().serializeNulls().create();
    volatile PlayerNetwork network = PlayerNetwork.EMPTY;
    volatile String sourceGeneration = UUID.randomUUID().toString();
    final Map<Integer, String> deckGenerations = new HashMap<>();
    // A linked USB replacement changes wave generations, not the playing device's session.
    final Map<Integer, String> playerSessions = new HashMap<>();
    final Object inputLock = new Object();
    volatile boolean closed;
    boolean listenersRegistered;
    static final long STALE_MS = 2000;
    final ConcurrentMap<Integer, CdjStatus> statuses = new ConcurrentHashMap<>();
    final DeckStatusSelection statusSelection = new DeckStatusSelection(statuses);
    final ConcurrentMap<Integer, TrackMetadata> knownMetadata = new ConcurrentHashMap<>();
    record CachedWave(String generation, DataReference reference, Map<String, Object> payload) { }
    record WaveRetry(String generation, DataReference reference, long after) { }
    final Map<Integer, CachedWave> requestedWaves = new HashMap<>();
    final Map<Integer, WaveRetry> waveRetries = new HashMap<>();
    final Object waveformLock = new Object();
    final Function<DataReference, WaveformDetail> waveformFetch;
    final LongSupplier nanoTime;
    final List<SourceState.Input> monitorInputs;
    static final long BEAT_DEDUP_WINDOW_NS = 50_000_000L;
    final ConcurrentMap<Integer, LoopWindow> loops = new ConcurrentHashMap<>();
    final ConcurrentMap<Integer, Beat> beats = new ConcurrentHashMap<>();
    final ConcurrentMap<Integer, Long> beatTimes = new ConcurrentHashMap<>();
    private final Map<Integer, DeckTransport> transports = new HashMap<>();
    final Map<Integer, Long> beatFloor = new HashMap<>();
    final AtomicLong received = new AtomicLong();
    volatile String lightingError = "";
    volatile String linkMessage = "Recherche des lecteurs PRO DJ LINK…";
    final ConcurrentMap<Integer, NetworkStats> diagnostics = new ConcurrentHashMap<>();
    final ArrayBlockingQueue<Map<String, Object>> networkEvents = new ArrayBlockingQueue<>(1024);
    final AtomicLong captureDroppedPackets = new AtomicLong();
    final Path logDirectory;
    final Object logLock = new Object();
    List<Map<String, Object>> pendingLogBatch = List.of();
    long loggedCaptureDrops, pendingCaptureDrops, lastSummaryAt;
    LocalDate cleanedLogDate;
    volatile long captureUntil;
    // Local capture only. Compare successive statuses of the same track and format.
    final Map<Integer, List<Integer>> loopChanges = new HashMap<>();
    long captureStart;
    volatile String logError = "";
    volatile String oscError = "";
    String midiError = "";
    volatile Settings settings = new Settings();
    // Writers take oscLock, then this (MIDI), then inputLock. Never hold inputLock for output I/O.
    private final Object oscLock = new Object();
    private volatile LightReference lightReference = LightReference.FOLLOW;
    private final ExternalBeats externalBeats = new ExternalBeats();
    private long lastBeatSent, lastBoundary;
    private Long transferredAt;
    private OutputSource lastBeatSource;
    final DatagramSocket oscSocket;
    final MidiInputs midiInputs;
    StageReceiver.Status stageError;
    volatile StageReceiver stage;
    PiPairing pairing;
    private StageReceiver.View stageView(long now) {
        StageReceiver current = stage;
        return current == null ? null : current.view(now);
    }
    LinkInput linkInput;
    volatile MidiDevice midiDevice;
    Receiver midiReceiver;
    boolean clockRunning;
    long sentClock, sentBeat, sentOsc;

    static class Settings {
        int deck = 0;
        int midi = -1;
        String midiPort;
        String midiMode = "clock";
        int channel = 1;
        int note = 60;
        boolean osc = false;
        String oscHost = "127.0.0.1";
        int oscPort = 9000;
    }

    DjLink() throws SocketException {
        this(Path.of(System.getProperty("djlink.dataDir", "data")), reference -> {
            WaveformFinder finder = WaveformFinder.getInstance();
            return finder.isRunning() ? finder.requestWaveformDetailFrom(reference) : null;
        }, System::nanoTime);
    }

    DjLink(Path logs, Function<DataReference, WaveformDetail> fetch, LongSupplier time,
           SourceState.Input... inputs) throws SocketException {
        this(new MidiInputs(), logs, fetch, time, inputs);
    }

    DjLink(MidiInputs midiInputs, Path logs, Function<DataReference, WaveformDetail> fetch, LongSupplier time,
           SourceState.Input... inputs) throws SocketException {
        this.midiInputs = midiInputs;
        monitorInputs = List.of(inputs);
        logDirectory = logs; waveformFetch = fetch; nanoTime = time;
        oscSocket = new DatagramSocket();
    }

    static boolean fresh(DeviceUpdate update, long now) {
        return update != null && now - update.getTimestamp() < STALE_MS * 1_000_000L;
    }

    static boolean validTempo(double bpm) { return Double.isFinite(bpm) && bpm >= 20 && bpm <= 400; }

    void discover() {
        DeviceFinder finder = DeviceFinder.getInstance();
        selectNetwork(finder.isRunning() ? PlayerNetwork.discover(finder.getCurrentDevices(), network.azAddress())
                                         : PlayerNetwork.EMPTY);
    }

    private String generationFor(int deck) {
        return deckGenerations.getOrDefault(deck, sourceGeneration);
    }

    void selectNetwork(PlayerNetwork next) {
        boolean stop;
        LightReference choice;
        synchronized (inputLock) {
            if (next.equals(network)) return;
            Set<Integer> changed = new HashSet<>();
            boolean shared = false;
            for (int n = 1; n <= MAX_DECK; n++) {
                if (!Objects.equals(network.playerFor(n), next.playerFor(n))) changed.add(n);
                else if (next.playerFor(n) != null) shared = true;
            }
            choice = lightReference;
            stop = changed.contains(choice.explicit() ? choice.deck() : selectedDeck(settings.deck, nanoTime.getAsLong()));
            if (!shared) {
                sourceGeneration = UUID.randomUUID().toString();
                deckGenerations.clear();
            }
            for (int n : changed) {
                if (next.playerFor(n) == null) playerSessions.remove(n);
                else playerSessions.put(n, UUID.randomUUID().toString());
                statusSelection.remove(n);
                statuses.remove(n); loopChanges.remove(n); diagnostics.remove(n);
                beats.remove(n); beatTimes.remove(n); beatFloor.remove(n); loops.remove(n);
            }
            if (!shared) statusSelection.resetSession();
            for (int n = 1; n <= MAX_DECK; n++) {
                CdjStatus status = statuses.get(n);
                // A track can be loaded over LINK from a different player's USB.
                if (changed.contains(n) || (status != null && changed.contains(status.getTrackSourcePlayer()))) {
                    transport(n).reset(nanoTime.getAsLong());
                    knownMetadata.remove(n); requestedWaves.remove(n); waveRetries.remove(n);
                    if (shared) deckGenerations.put(n, UUID.randomUUID().toString());
                }
            }
            if (!network.azAddress().equals(next.azAddress())) lightingError = "";
            network = next;
        }
        if (stop) synchronized (this) {
            if (choice.sameChoice(lightReference)) stopClock();
        }
    }

    static final class NetworkStats {
        long last, count, late, sequenceSkips, sequenceResets, sequence, unitSteps;
        double intervalMs, jitterMs, maxGapMs;
        long lastBeat, beatCount, lateBeats, phaseSkips;
        int previousBeat;
        double beatMaxGapMs;
        synchronized Map<String, Object> observe(long now, long counter) {
            Map<String, Object> event = null;
            if (last > 0) {
                double gap = (now - last) / 1_000_000.0;
                maxGapMs = Math.max(maxGapMs, gap);
                if (gap > Math.max(500, intervalMs * 2.5)) {
                    late++; event = new LinkedHashMap<>(); event.put("event", "status_gap"); event.put("gapMs", Math.round(gap));
                } else {
                    double old = intervalMs == 0 ? gap : intervalMs;
                    jitterMs += .1 * (Math.abs(gap - old) - jitterMs);
                    intervalMs = old + .1 * (gap - old);
                }
                long step = (counter - sequence) & 0xffffffffL;
                if (step == 1) unitSteps++;
                else if (step > 1 && step < 1024 && unitSteps >= 20) {
                    sequenceSkips += step - 1;
                    if (event == null) event = new LinkedHashMap<>();
                    event.put("event", "sequence_gap"); event.put("skipped", step - 1);
                } else if (step >= 1024) { sequenceResets++; unitSteps = 0; }
            }
            last = now; sequence = counter; count++;
            return event;
        }
        synchronized void pause() { lastBeat = 0; previousBeat = 0; }
        synchronized void changeStatusFormat() { last = 0; sequence = 0; unitSteps = 0; }
        synchronized void countBeat() { beatCount++; }
        synchronized void observeBeat(long now, int beat, long expectedMs, boolean phaseReliable) {
            if (lastBeat > 0 && expectedMs > 0 && expectedMs < 3000) {
                double gap = (now - lastBeat) / 1_000_000.0;
                beatMaxGapMs = Math.max(beatMaxGapMs, gap);
                if (gap > expectedMs * 1.65) {
                    lateBeats++;
                    int steps = (int)Math.round(gap / expectedMs);
                    if (phaseReliable && steps >= 2 && steps <= 4 && ((beat - previousBeat + 4) % 4) == steps % 4) phaseSkips += steps - 1;
                }
            }
            lastBeat = now; previousBeat = beat; beatCount++;
        }
        synchronized Map<String, Object> snapshot(long now) {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("statusCount", count); result.put("ageMs", last == 0 ? null : Math.round((now - last) / 1_000_000.0));
            result.put("intervalMs", Math.round(intervalMs)); result.put("jitterMs", Math.round(jitterMs));
            result.put("maxGapMs", Math.round(maxGapMs)); result.put("latePackets", late);
            result.put("sequenceAvailable", unitSteps >= 20); result.put("sequenceSkips", unitSteps >= 20 ? sequenceSkips : null);
            result.put("sequenceResets", sequenceResets);
            result.put("beatCount", beatCount); result.put("beatAgeMs", lastBeat == 0 ? null : Math.round((now - lastBeat) / 1_000_000.0));
            result.put("beatMaxGapMs", Math.round(beatMaxGapMs)); result.put("lateBeats", lateBeats);
            result.put("beatPhaseSkipsEstimate", phaseSkips); return result;
        }
    }

    void capture(DeviceUpdate update, String kind) {
        if (nanoTime.getAsLong() >= captureUntil) return;
        Map<String, Object> record = new LinkedHashMap<>();
        record.put("event", "packet"); record.put("kind", kind); record.put("deck", update.getDeviceNumber());
        record.put("receivedNanos", update.getTimestamp()); record.put("timestamp", System.currentTimeMillis());
        record.put("bytes", HexFormat.of().formatHex(update.getPacketBytes()));
        record.put("beat", update.getBeatWithinBar()); record.put("pitch", update.getPitch());
        if (update instanceof CdjStatus status) {
            record.put("sequence", status.getPacketNumber()); record.put("beatNumber", status.getBeatNumber());
            record.put("playing", status.isPlaying()); record.put("looping", status.isLooping());
            if (status.isLooping() && status.canReportLooping() && status.getLoopEnd() > status.getLoopStart()) {
                record.put("loopStart", status.getLoopStart()); record.put("loopEnd", status.getLoopEnd());
                record.put("loopBeats", status.getActiveLoopBeats());
            }
            if (TimeFinder.getInstance().isRunning()) record.put("position", TimeFinder.getInstance().getTimeFor(update.getDeviceNumber()));
        }
        if (!networkEvents.offer(record)) captureDroppedPackets.incrementAndGet();
    }

    void diagnosticsTick() {
        diagnosticsTick(LocalDate.now(), nanoTime.getAsLong());
    }

    void pruneLogs(LocalDate today) throws IOException {
        try (DirectoryStream<Path> files = Files.newDirectoryStream(logDirectory)) {
            for (Path file : files) {
                String name = file.getFileName().toString();
                if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)
                    || !name.matches("network-\\d{4}-\\d{2}-\\d{2}(?:-previous)?\\.jsonl")) continue;
                LocalDate date;
                try { date = LocalDate.parse(name.substring(8, 18)); }
                catch (java.time.DateTimeException ignored) { continue; }
                if (date.isBefore(today.minusDays(29))) Files.delete(file);
            }
        }
    }

    void diagnosticsTick(LocalDate today, long now) {
        synchronized (logLock) {
            try {
                Files.createDirectories(logDirectory);
                String cleanupError = "";
                if (!today.equals(cleanedLogDate)) {
                    try { pruneLogs(today); cleanedLogDate = today; }
                    catch (IOException e) { cleanupError = "Nettoyage des logs : " + e.getMessage(); }
                }
                if (pendingLogBatch.isEmpty()) {
                    List<Map<String, Object>> entries = new ArrayList<>(); networkEvents.drainTo(entries);
                    pendingCaptureDrops = captureDroppedPackets.get();
                    if (pendingCaptureDrops > loggedCaptureDrops) entries.add(Map.of("event", "capture_drop",
                        "dropped", pendingCaptureDrops - loggedCaptureDrops, "total", pendingCaptureDrops,
                        "timestamp", System.currentTimeMillis()));
                    if (lastSummaryAt == 0 || now - lastSummaryAt >= 5_000_000_000L) {
                        lastSummaryAt = now;
                        for (int number = 1; number <= MAX_DECK; number++) {
                            NetworkStats stats = diagnostics.get(number); if (stats == null) continue;
                            Map<String, Object> record = new LinkedHashMap<>(stats.snapshot(now));
                            record.put("event", "summary"); record.put("deck", number);
                            record.put("timestamp", System.currentTimeMillis()); entries.add(record);
                        }
                    }
                    pendingLogBatch = entries;
                }
                if (!pendingLogBatch.isEmpty()) {
                    Path log = logDirectory.resolve("network-" + today + ".jsonl");
                    if (Files.exists(log) && Files.size(log) > 10_000_000)
                        Files.move(log, logDirectory.resolve("network-" + today + "-previous.jsonl"), StandardCopyOption.REPLACE_EXISTING);
                    Files.writeString(log, pendingLogBatch.stream().map(JSON::toJson)
                        .collect(java.util.stream.Collectors.joining("\n", "", "\n")),
                        StandardOpenOption.CREATE, StandardOpenOption.APPEND);
                    loggedCaptureDrops = pendingCaptureDrops;
                    pendingLogBatch = List.of();
                }
                logError = cleanupError;
            } catch (IOException e) { logError = e.getMessage(); }
        }
    }

    // ponytail: whole-beat bounds inferred from two matching wraps; sub-beat/manual loops need exact hardware bounds.
    static final class LoopWindow {
        String track = "";
        int previous, maximum, candidateStart, candidateEnd, startBeat, endBeat;
        synchronized void observe(String key, boolean active, boolean reverse, int beat) {
            if (!key.equals(track) || !active || reverse || beat <= 0 || beat == 0xffff) {
                track = key; previous = maximum = candidateStart = candidateEnd = startBeat = endBeat = 0;
                return;
            }
            if (previous > 0 && beat > previous + 4) {
                candidateStart = candidateEnd = startBeat = endBeat = 0; maximum = beat;
            }
            if (previous > beat) {
                int end = maximum + 1;
                if (beat == candidateStart && end == candidateEnd) { startBeat = beat; endBeat = end; }
                else { startBeat = endBeat = 0; candidateStart = beat; candidateEnd = end; }
                maximum = beat;
            } else maximum = Math.max(maximum, beat);
            previous = beat;
        }
        synchronized boolean wholeBars() { return endBeat > startBeat && (endBeat - startBeat) % 4 == 0; }
        synchronized long[] bounds(BeatGrid grid) {
            if (grid == null || startBeat <= 0 || endBeat <= startBeat || endBeat > grid.beatCount) return null;
            return new long[]{grid.getTimeWithinTrack(startBeat), grid.getTimeWithinTrack(endBeat), endBeat - startBeat};
        }
    }

    static long wrapPosition(long position, long start, long end) {
        return end > start ? start + Math.floorMod(position - start, end - start) : position;
    }

    private DeckTransport transport(int number) {
        return transports.computeIfAbsent(number, ignored -> new DeckTransport());
    }

    void acceptPosition(PrecisePosition sample) {
        synchronized (inputLock) {
            if (!network.accepts(sample) || sample.getTimestamp() > nanoTime.getAsLong()) return;
            int n = sample.getDeviceNumber();
            transport(n).accept(sample, statuses.get(n));
        }
    }

    private DeckTransport.Position position(int number, CdjStatus status, long now) {
        DeckTransport transport = transport(number);
        var precise = transport.precise(status, now);
        if (precise != null) return precise;
        TimeFinder finder = TimeFinder.getInstance();
        if (!finder.isRunning()) return null;
        TrackPositionUpdate p = finder.getLatestPositionFor(number);
        DeviceUpdate update = finder.getLatestUpdateFor(number);
        if (p == null || update == null || !network.accepts(update) || update.getTimestamp() != p.timestamp
            || (p.beatGrid != null && !p.beatGrid.dataReference.equals(trackReference(status)))) return null;
        return transport.estimate(p, now);
    }

    Map<String, Object> deck(int number, long now) {
        synchronized (inputLock) {
            resumeStandardStatuses(now);
            return deckSnapshot(number, now, true);
        }
    }

    private Map<String, Object> deckSnapshot(int number, long now, boolean live) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("number", number);
        NetworkStats stats = diagnostics.get(number);
        d.put("network", stats == null ? null : stats.snapshot(now));
        CdjStatus status = statuses.get(number);
        Beat beat = beats.get(number);
        boolean statusFresh = fresh(status, now);
        boolean beatFresh = fresh(beat, now);
        PlayerNetwork.Player player = network.playerFor(number);
        d.put("online", network.players().containsKey(number) || statusFresh);
        d.put("model", player == null ? null : player.model());
        d.put("address", player == null ? null : player.address());
        d.put("conflict", network.conflicts().contains(number));
        d.put("sourceGeneration", generationFor(number));
        d.put("statusAvailable", statusFresh);
        d.put("statusBytes", statusFresh ? status.getPacketBytes().length : null);
        d.put("statusFormat", statusFresh ? (DeckStatusSelection.isLighting(status) ? "Lighting" : "Standard") : null);
        d.put("master", statusFresh && statusSelection.masterDeck(now) == number);
        d.put("onAir", statusFresh ? status.isOnAir() : null);
        // A beat alone does not prove the fader is open or the deck is playing.
        d.put("playing", statusFresh ? status.isPlaying() : null);
        d.put("ended", statusFresh && status.isAtEnd());
        d.put("synced", statusFresh ? status.isSynced() : null);
        double bpm = tempo(status, beat, now);
        d.put("bpm", validTempo(bpm) ? bpm : null);
        d.put("beat", beatFresh ? Integer.valueOf(beat.getBeatWithinBar()) : statusFresh ? Integer.valueOf(status.getBeatWithinBar()) : null);
        d.put("beatAt", beatFresh ? beat.getTimestamp() : null);
        d.put("trackId", statusFresh ? Integer.toUnsignedLong(status.getRekordboxId()) : null);
        d.put("trackType", statusFresh ? status.getTrackType().toString() : null);
        d.put("source", statusFresh ? status.getTrackSourceSlot().toString() : null);
        d.put("sourcePlayer", statusFresh ? status.getTrackSourcePlayer() : null);
        d.put("pitch", statusFresh ? Util.pitchToPercentage(status.getPitch()) : null);
        d.put("looping", statusFresh ? status.isLooping() : null);
        d.put("emergencyLoop", statusFresh && status.getPlayState1() == CdjStatus.PlayState1.EMERGENCY_LOOP);
        d.put("slipping", statusFresh && status.getPlayState3() == CdjStatus.PlayState3.SLIPPING);
        long[] loop = null;
        boolean inferred = false;
        if (statusFresh && status.isLooping()) {
            if (status.canReportLooping() && status.getLoopEnd() > status.getLoopStart()) {
                loop = new long[]{status.getLoopStart(), status.getLoopEnd(), status.getActiveLoopBeats()};
            } else if (BeatGridFinder.getInstance().isRunning()) {
                BeatGrid grid = BeatGridFinder.getInstance().getLatestBeatGridFor(status);
                LoopWindow window = loops.get(number);
                if (window != null) loop = window.bounds(grid);
                inferred = loop != null;
            }
        }
        d.put("loopStart", loop == null ? null : loop[0]);
        d.put("loopEnd", loop == null ? null : loop[1]);
        d.put("loopBeats", loop == null || loop[2] <= 0 ? null : loop[2]);
        d.put("loopInferred", inferred);
        d.put("loopSource", !statusFresh || !status.isLooping() ? null :
            loop == null ? "status" : inferred ? "estimated" : "player");
        d.put("reverse", statusFresh && status.isPlayingBackwards());
        d.put("beatNumber", statusFresh ? status.getBeatNumber() : null);
        DeckTransport transport = transport(number);
        transport.expire(status, now);
        var position = statusFresh ? position(number, status, now) : null;
        d.put("position", null);
        d.put("positionPrecise", position != null && position.ageMs() != null);
        if (position != null) {
            if (inferred) d.put("unwrappedPosition", position.value());
            d.put("position", loop == null ? position.value() : wrapPosition(position.value(), loop[0], loop[1]));
            d.put("reverse", position.reverse());
        }
        if (live) {
            d.put("positionAgeMs", position == null ? null : position.ageMs());
            d.put("positionSampleMs", position == null ? null : position.sampleMs());
            d.put("transportRevision", transport.revision());
        }
        d.put("title", null);
        d.put("artist", null);
        d.put("duration", null);
        d.put("key", null);
        d.put("cues", List.of());
        if (statusFresh) {
            TrackMetadata latest = MetadataFinder.getInstance().isRunning() ? MetadataFinder.getInstance().getLatestMetadataFor(number) : null;
            TrackMetadata m = metadataFor(status, latest, knownMetadata.get(number));
            if (m != null) {
                d.put("title", m.getTitle());
                d.put("artist", m.getArtist() == null ? null : m.getArtist().label);
                d.put("duration", m.getDuration());
                d.put("key", m.getKey() == null ? null : m.getKey().label);
                if (m.getCueList() != null) d.put("cues", m.getCueList().entries.stream().map(c -> {
                    Map<String, Object> cue = new LinkedHashMap<>();
                    cue.put("hotCue", c.hotCueNumber); cue.put("time", c.cueTime);
                    cue.put("loopEnd", c.isLoop ? c.loopTime : null); cue.put("label", c.comment);
                    return cue;
                }).toList());
            }
        }
        return d;
    }

    static boolean matchesMetadata(CdjStatus status, TrackMetadata metadata) {
        return status != null && status.getRekordboxId() != 0 && metadata != null
            && metadata.getTitle() != null && !metadata.getTitle().isBlank()
            && metadata.trackReference.rekordboxId == status.getRekordboxId()
            && metadata.trackReference.player == status.getTrackSourcePlayer()
            && metadata.trackReference.slot == status.getTrackSourceSlot()
            && metadata.trackType == status.getTrackType();
    }

    static TrackMetadata metadataFor(CdjStatus status, TrackMetadata latest, TrackMetadata known) {
        return matchesMetadata(status, latest) ? latest : matchesMetadata(status, known) ? known : null;
    }

    void metadataTick() {
        MetadataFinder finder = MetadataFinder.getInstance();
        if (!finder.isRunning()) return;
        for (int number = 1; number <= MAX_DECK; number++) {
            CdjStatus status; String generation;
            synchronized (inputLock) { status = statuses.get(number); generation = generationFor(number); }
            if (!fresh(status, nanoTime.getAsLong()) || status.getRekordboxId() == 0) continue;
            try {
                TrackMetadata metadata = finder.getLatestMetadataFor(number);
                if (!matchesMetadata(status, metadata)
                    && ConnectionManager.getInstance().getPlayerDBServerPort(status.getTrackSourcePlayer()) > 0) {
                    // Empty replies are cached by Beat Link; retry on this worker, never on the UDP or HTTP thread.
                    metadata = finder.requestMetadataFrom(status);
                }
                synchronized (inputLock) {
                    if (generation.equals(generationFor(number)) && matchesMetadata(statuses.get(number), metadata))
                        knownMetadata.put(number, metadata);
                }
            } catch (Exception e) {
                networkEvents.offer(Map.of("event", "metadata_retry", "deck", number,
                    "timestamp", System.currentTimeMillis(), "error", e.getClass().getSimpleName()));
            }
        }
    }

    static DataReference trackReference(CdjStatus status) {
        return status == null || status.getRekordboxId() == 0 ? null : new DataReference(
            status.getTrackSourcePlayer(), status.getTrackSourceSlot(), status.getRekordboxId(), status.getTrackType());
    }

    static double tempo(CdjStatus status, Beat beat, long now) {
        double bpm = fresh(beat, now) ? beat.getEffectiveTempo() : fresh(status, now) ? status.getEffectiveTempo() : 0;
        return validTempo(bpm) ? bpm : 0;
    }

    int selectedDeck(long now) {
        synchronized (inputLock) {
            resumeStandardStatuses(now);
            return lightReference.explicit() ? lightReference.deck() : selectedDeck(settings.deck, now);
        }
    }

    private int selectedDeck(int configured, long now) {
        return configured > 0 ? configured : statusSelection.masterDeck(now);
    }

    record OutputSource(int deck, DataReference track, String generation, double bpm, long beatTime,
                        SourceState external) { }

    private List<SourceState> externalSources(long now, StageReceiver.View stageView) {
        List<SourceState> sources = new ArrayList<>();
        for (var input : monitorInputs) sources.add(input.snapshot(now));
        sources.addAll(midiInputs.snapshots(now));
        if (linkInput != null) sources.add(linkInput.snapshot(now));
        if (stageView != null) sources.addAll(stageView.sources());
        return sources;
    }

    private List<SourceState> observations(LightReference choice, long now) {
        // Normal player routing never needs a MIDI, Link or bridge snapshot on the clock thread.
        if (!choice.explicit() || (choice.deck() != 0 && monitorInputs.isEmpty())) return List.of();
        return externalSources(now, stageView(now));
    }

    OutputSource outputSource(long now, Settings cfg) {
        LightReference choice = lightReference;
        return resolve(now, cfg, choice, observations(choice, now));
    }

    private OutputSource resolve(long now, Settings cfg, LightReference choice, List<SourceState> observations) {
        if (choice.explicit() && choice.deck() == 0) {
            SourceState match = SourceState.reference(observations, choice.id());
            if (match == null || !choice.sessionId().equals(match.sessionId()) || !match.externalTempo())
                return new OutputSource(0, null, choice.sessionId(), 0, 0, null);
            return new OutputSource(0, null, choice.sessionId(), match.bpm(), 0, match);
        }
        synchronized (inputLock) {
            resumeStandardStatuses(now);
            int n = choice.explicit() ? choice.deck() : selectedDeck(cfg.deck, now);
            CdjStatus status = statuses.get(n);
            DataReference track = trackReference(status);
            double bpm = fresh(status, now) && status.isPlaying() && track != null ? tempo(status, beats.get(n), now) : 0;
            if (choice.explicit()) {
                // Check the player id when pinning. Subsequent reads only need the session token,
                // which rotates on device replacement but not when a linked USB source changes.
                if (!choice.sessionId().equals(playerSessions.get(n))) bpm = 0;
                for (var observation : observations) if (choice.id().equals(observation.id())) bpm = 0;
            }
            return new OutputSource(n, track, sourceGeneration, bpm, beatTimes.getOrDefault(n, 0L), null);
        }
    }

    /** Serialize compare-and-set with both output paths. Changing a lock alone never restarts the clock. */
    private String chooseReference(LightReference next) {
        synchronized (oscLock) {
            synchronized (this) {
                LightReference current = lightReference;
                if (next.revision() != current.revision()) return "La référence a changé. Actualise la régie.";
                boolean change = !current.sameChoice(next);
                if (current.locked() && change) return "Déverrouille d’abord la référence lumière.";
                long now = nanoTime.getAsLong();
                List<SourceState> observations = observations(next, now);
                boolean transfer;
                synchronized (inputLock) {
                    var target = resolve(now, settings, next, observations);
                    boolean unlock = current.locked() && !next.locked() && !change;
                    if (next.explicit() && !unlock) {
                        if (target.bpm() <= 0) return "Source indisponible ou session modifiée. Vérifie la référence.";
                        if (target.deck() != 0) {
                            var player = playerSource(target.deck(), now, null);
                            if (player == null || !next.id().equals(player.id()))
                                return "Le lecteur a changé. Vérifie la référence.";
                        }
                    }
                    transfer = change && (target.deck() == 0 || target.deck() != selectedDeck(now)
                        || (current.explicit() && !current.sessionId().equals(playerSessions.get(target.deck()))));
                    lightReference = next.nextRevision();
                }
                if (change) externalBeats.reset();
                if (transfer) {
                    transferredAt = now;
                    stopClock();
                }
                return null;
            }
        }
    }

    double outputTempo(long now) { return outputSource(now, settings).bpm(); }

    private SourceState playerSource(int number, long now, Long position) {
        var player = network.playerFor(number);
        CdjStatus status = statuses.get(number);
        // Empty slots, conflicts and unannounced AZ fallback slots are not sources.
        if (player == null || (status == null && (!network.players().containsKey(number) || player.model().isEmpty())))
            return null;
        boolean replay = player.model().isEmpty();
        NetworkStats stats = diagnostics.get(number);
        return SourceState.player(number, replay ? status.getDeviceName() : player.model(),
            playerSessions.get(number), replay ? "replay" : "direct", status, beats.get(number),
            beatTimes.containsKey(number), now,
            stats == null ? 0 : stats.count + stats.beatCount, position);
    }

    // ReplayExport v1 omits the live transport metadata.
    Map<String, Object> state() { return state(false); }

    private Map<String, Object> state(boolean live) {
        long now = nanoTime.getAsLong();
        StageReceiver.View stageView = stageView(now);
        var observations = externalSources(now, stageView);
        Settings cfg;
        Map<String, Object> s = new LinkedHashMap<>();
        List<Map<String, Object>> decks = new ArrayList<>();
        List<SourceState> sources = new ArrayList<>();
        synchronized (inputLock) {
            // A new sample may have arrived while we were reading the other sources.
            now = nanoTime.getAsLong();
            resumeStandardStatuses(now);
            int count = network.deckCount();
            LightReference choice = lightReference;
            OutputSource source = resolve(now, settings, choice, observations);
            String reference = choice.explicit() ? choice.id() : null;
            cfg = settings;
            s.put("lightReference", choice.state(source.bpm() > 0));
            for (int i = 1; i <= count; i++) {
                var deck = deckSnapshot(i, now, live);
                decks.add(deck);
                SourceState player = playerSource(i, now, (Long)deck.get("position"));
                if (player == null) continue;
                sources.add(player);
                if (!choice.explicit() && i == source.deck()) reference = player.id();
            }
            s.put("referenceId", reference);
            s.put("target", network.players().values().stream().map(PlayerNetwork.Player::address).distinct().sorted()
                .collect(java.util.stream.Collectors.joining(", ")));
            s.put("sourceGeneration", sourceGeneration);
            s.put("lightingMode", statusSelection.lightingActive(now));
            s.put("loopChanges", Map.copyOf(loopChanges));
            s.put("now", System.currentTimeMillis());
            s.put("decks", decks);
            s.put("selectedDeck", source.deck());
            s.put("outputBpm", source.bpm() > 0 ? source.bpm() : null);
        }
        sources.addAll(observations);
        s.put("inputError", midiInputs.error());
        s.put("bridge", stageView == null ? stageError : stageView.status());
        s.put("sources", sources);
        s.put("connected", decks.stream().anyMatch(d -> Boolean.TRUE.equals(d.get("statusAvailable"))));
        s.put("linkMessage", linkMessage);
        s.put("lightingError", lightingError);
        s.put("received", received.get());
        s.put("settings", cfg);
        synchronized (this) {
            s.put("sentClock", sentClock); s.put("sentBeat", sentBeat); s.put("sentOsc", sentOsc);
            s.put("midiActive", midiReceiver != null);
            s.put("clockRunning", clockRunning);
            s.put("outputError", midiError.isEmpty() ? oscError : midiError);
        }
        s.put("logDirectory", logDirectory.toAbsolutePath().toString());
        s.put("logError", logError);
        s.put("captureRemaining", Math.max(0, (captureUntil - nanoTime.getAsLong() + 999_999_999L) / 1_000_000_000L));
        s.put("captureDroppedPackets", captureDroppedPackets.get());
        return s;
    }

    void acceptStatus(CdjStatus cdj) {
        synchronized (inputLock) {
            if (!network.accepts(cdj)) return;
            capture(cdj, "status");
            if (statusSelection.accept(cdj)) applyStatus(cdj, cdj.getTimestamp());
        }
    }

    private void resumeStandardStatuses(long now) {
        CdjStatus status;
        while ((status = statusSelection.resumeStandard(now)) != null) applyStatus(status, now);
    }

    private void applyStatus(CdjStatus cdj, long now) {
        int n = cdj.getDeviceNumber();
        CdjStatus previous = statuses.get(n);
        NetworkStats stats = diagnostics.computeIfAbsent(n, key -> new NetworkStats());
        if (previous != null && DeckStatusSelection.isLighting(previous) != DeckStatusSelection.isLighting(cdj))
            stats.changeStatusFormat();
        Map<String, Object> event = stats.observe(cdj.getTimestamp(), cdj.getPacketNumber());
        if (!cdj.isPlaying()) stats.pause();
        if (event != null) {
            event.put("deck", n); event.put("timestamp", System.currentTimeMillis()); networkEvents.offer(event);
        }
        DataReference reference = trackReference(cdj);
        boolean trackChanged = !Objects.equals(reference, trackReference(previous));
        boolean seek = previous != null && jumped(previous, cdj);
        transport(n).status(previous, cdj, now, trackChanged, seek);
        if (reference == null || trackChanged) {
            clearDeckBeats(n, cdj.getTimestamp());
            knownMetadata.remove(n); requestedWaves.remove(n); waveRetries.remove(n); loops.remove(n);
            loopChanges.remove(n);
        } else {
            if (!cdj.isPlaying() || !previous.isPlaying() || !fresh(previous, cdj.getTimestamp()))
                clearDeckBeats(n, cdj.getTimestamp());
            else if (jumped(previous, cdj)) {
                // Keep the last received packet for legacy tempo, replay and deduplication.
                // Only a new beat can anchor the clock and the live phase after a seek.
                beatTimes.remove(n);
                beatFloor.put(n, cdj.getTimestamp());
            }
            if (now < captureUntil && previous.getTimestamp() >= captureStart && fresh(previous, now)
                && (cdj.isLooping() != previous.isLooping() || cdj.getLoopStart() != previous.getLoopStart()
                    || cdj.getLoopEnd() != previous.getLoopEnd())) {
                byte[] before = previous.getPacketBytes(), after = cdj.getPacketBytes();
                if (before.length == after.length && before[10] == after[10]) {
                    List<Integer> changed = new ArrayList<>();
                    for (int i = 0; i < before.length; i++) if (before[i] != after[i]) changed.add(i);
                    loopChanges.put(n, List.copyOf(changed));
                }
            }
        }
        statuses.put(n, cdj);
        statusSelection.observeMaster(previous, cdj, now);
        LoopWindow window = loops.computeIfAbsent(n, key -> new LoopWindow());
        String key = Objects.toString(reference, "");
        if (previous != null && !fresh(previous, now)) window.observe(key, false, false, 0);
        window.observe(key, cdj.isLooping(), cdj.isPlayingBackwards(), cdj.getBeatNumber());
        received.incrementAndGet();
    }

    // A hot cue can jump by whole bars and leave the same beat-within-bar.
    // Allow a boundary between status packets, even when they are very close together.
    private static boolean jumped(CdjStatus before, CdjStatus after) {
        int from = before.getBeatNumber(), to = after.getBeatNumber();
        if (from <= 0 || to <= 0) return false;
        double bpm = Math.max(before.getEffectiveTempo(), after.getEffectiveTempo());
        double elapsed = (after.getTimestamp() - before.getTimestamp()) / 60_000_000_000.0;
        return to < from || to - from > 1 + elapsed * (validTempo(bpm) ? bpm : 400);
    }

    private void clearDeckBeats(int deck, long floorTimestamp) {
        beats.remove(deck);
        beatTimes.remove(deck);
        beatFloor.put(deck, floorTimestamp);
    }

    static long beatInterval(Beat beat) {
        return validTempo(beat.getEffectiveTempo()) ? Math.round(60_000.0 / beat.getEffectiveTempo()) : 0;
    }

    static long beatDedupWindowNanos(Beat beat) {
        long intervalMs = beatInterval(beat);
        return intervalMs > 0 ? Math.min(BEAT_DEDUP_WINDOW_NS, intervalMs * 250_000L) : BEAT_DEDUP_WINDOW_NS;
    }

    private static boolean duplicateOrOutOfOrderBeat(Beat previous, Beat beat) {
        // The last accepted beat is cleared on player, track and transport changes.
        // Changes to a remote USB host only invalidate metadata, not this beat.
        if (previous == null) return false;
        long delta = beat.getTimestamp() - previous.getTimestamp();
        if (delta <= 0) return true;
        return delta < beatDedupWindowNanos(beat)
            && beat.getBeatWithinBar() == previous.getBeatWithinBar()
            && beat.getBpm() == previous.getBpm()
            && beat.getPitch() == previous.getPitch();
    }

    void acceptBeat(Beat beat) {
        int n = beat.getDeviceNumber();
        synchronized (inputLock) {
            if (!network.accepts(beat)) return;
            capture(beat, "beat");
            resumeStandardStatuses(beat.getTimestamp());
            NetworkStats stats = diagnostics.computeIfAbsent(n, key -> new NetworkStats());
            long timestamp = beat.getTimestamp();
            Long floor = beatFloor.get(n);
            CdjStatus source = statuses.get(n);
            received.incrementAndGet();
            if ((floor != null && timestamp - floor < 0)
                || (source != null && !source.isPlaying())
                || duplicateOrOutOfOrderBeat(beats.get(n), beat)) {
                stats.countBeat();
                return;
            }
            LoopWindow loop = loops.get(n);
            boolean phaseReliable = source != null && (!source.isLooping()
                || (source.canReportLooping() && source.getActiveLoopBeats() > 0 && source.getActiveLoopBeats() % 4 == 0)
                || (loop != null && loop.wholeBars()));
            stats.observeBeat(timestamp, beat.getBeatWithinBar(), beatInterval(beat), phaseReliable);
            beats.put(n, beat); beatTimes.put(n, timestamp);
        }
        // A callback may have waited while another deck took over, paused or changed track.
        synchronized (oscLock) {
            synchronized (this) {
                if (lightReference.explicit() && lightReference.deck() != n) return;
                long now = nanoTime.getAsLong();
                OutputSource source = outputSource(now, settings);
                if (n != source.deck() || source.bpm() <= 0 || beats.get(n) != beat || !fresh(beat, now)
                    || !acceptOutputBeat(source, beat.getTimestamp(), now)) return;
                tap();
            }
            int withinBar = beat.getBeatWithinBar();
            if (settings.osc && withinBar >= 1 && withinBar <= 4) sendOsc("/djlink/beat", withinBar);
        }
    }

    /** Per-deck packet deduplication cannot see the same boundary arriving from two sources. */
    private boolean acceptOutputBeat(OutputSource source, long boundary, long now) {
        if (transferredAt != null && boundary < transferredAt) return false;
        if (lastBeatSource != null) {
            boolean external = source.external() != null || lastBeatSource.external() != null;
            boolean handoff = external || (source.deck() != lastBeatSource.deck()
                && source.generation().equals(lastBeatSource.generation()));
            if (handoff && (now - lastBeatSent < BEAT_DEDUP_WINDOW_NS
                || boundary - lastBoundary < BEAT_DEDUP_WINDOW_NS)) return false;
        }
        lastBeatSource = source;
        lastBeatSent = now;
        lastBoundary = boundary;
        return true;
    }

    private void tap() {
        if (!settings.midiMode.equals("clock")
            && midi(ShortMessage.NOTE_ON, settings.channel - 1, settings.note, 127)
            && midi(ShortMessage.NOTE_OFF, settings.channel - 1, settings.note, 0)) sentBeat++;
    }

    void connect() {
        try {
            linkMessage = "Recherche des lecteurs PRO DJ LINK…";
            DeviceFinder.getInstance().start();
            discover();
            while (network.players().isEmpty() && network.azAddress().isEmpty()) { Thread.sleep(250); discover(); }
            VirtualCdj monitor = VirtualCdj.getInstance();
            if (!listenersRegistered) {
                MetadataFinder.getInstance().addTrackMetadataListener(update -> {
                    synchronized (inputLock) {
                        if (matchesMetadata(statuses.get(update.player), update.metadata)) knownMetadata.put(update.player, update.metadata);
                    }
                });
                BeatFinder.getInstance().addBeatListener(this::acceptBeat);
                BeatFinder.getInstance().addPrecisePositionListener(this::acceptPosition);
                monitor.setDeviceName("DJ Link Monitor");
                monitor.addUpdateListener(update -> {
                    if (update instanceof CdjStatus cdj) acceptStatus(cdj);
                });
                listenersRegistered = true;
            }
            BeatFinder.getInstance().start();
            linkMessage = "Connexion PRO DJ LINK…";
            // Beat Link self-assigns a free number starting at 7, leaving 1–6 for real players.
            if (!monitor.start((byte)0)) {
                linkMessage = "Aucune annonce reçue. Vérifie le réseau et le mode PRO DJ LINK.";
                return;
            }
            discover();
            MetadataFinder.getInstance().start();
            WaveformFinder.getInstance().setFindDetails(true);
            WaveformFinder.getInstance().setPreferredStyle(WaveformFinder.WaveformStyle.RGB);
            WaveformFinder.getInstance().start();
            TimeFinder.getInstance().start();
            linkMessage = "Écoute PRO DJ LINK active";
            Thread lighting = null;
            while (monitor.isRunning()) {
                discover();
                if (lighting == null && !network.azAddress().isEmpty()) {
                    lighting = new Thread(this::lightingLoop, "az-lighting");
                    lighting.setDaemon(true);
                    lighting.start();
                }
                Thread.sleep(250);
            }
        } catch (Exception e) {
            if (VirtualCdj.getInstance().isRunning()) VirtualCdj.getInstance().stop();
            linkMessage = "Connexion impossible : " + e.getMessage()
                + ". Libère les ports 50000–50002 ; nouvelle tentative automatique dans 3 secondes.";
            System.err.println(linkMessage);
        } finally {
            selectNetwork(PlayerNetwork.EMPTY);
        }
    }

    void lightingLoop() {
        // Rekordbox Lighting handshake from Beat Link 8.0.0 VirtualRekordbox (EPL-2.0).
        try (DatagramSocket sender = new DatagramSocket(new InetSocketAddress(VirtualCdj.getInstance().getLocalAddress(), 0))) {
            sender.setBroadcast(true);
            int id = 0x17;
            Set<Integer> used = new HashSet<>();
            DeviceFinder.getInstance().getCurrentDevices().forEach(d -> used.add(d.getDeviceNumber()));
            while (used.contains(id) && id < 0x27) id++;
            if (used.contains(id)) throw new IOException("Aucun identifiant Lighting disponible.");
            byte[] hello = HexFormat.of().parseHex("5173707431576d4a4f4c060072656b6f7264626f780000000000000000000000010300361701183eefda5bcac0a8020b040100000408");
            hello[36] = (byte)id;
            NetworkInterface iface = NetworkInterface.getByInetAddress(VirtualCdj.getInstance().getLocalAddress());
            System.arraycopy(iface.getHardwareAddress(), 0, hello, 38, 6);
            System.arraycopy(VirtualCdj.getInstance().getLocalAddress().getAddress(), 0, hello, 44, 4);
            byte[] request = new byte[296];
            byte[] prefix = HexFormat.of().parseHex("5173707431576d4a4f4c1172656b6f7264626f780000000000000000000000010117010417010000006d006100630062006f006f006b002000700072006f0000");
            System.arraycopy(prefix, 0, request, 0, prefix.length);
            request[33] = (byte)id; request[36] = (byte)id;
            while (VirtualCdj.getInstance().isRunning()) {
                String target = network.azAddress();
                if (!target.isEmpty()) {
                    try {
                        sender.send(new DatagramPacket(hello, hello.length, VirtualCdj.getInstance().getBroadcastAddress(), 50000));
                        sender.send(new DatagramPacket(request, request.length, InetAddress.getByName(target), 50002));
                        lightingError = "";
                    } catch (IOException e) {
                        String error = Objects.toString(e.getMessage(), e.getClass().getSimpleName());
                        if (!error.equals(lightingError)) networkEvents.offer(Map.of("event", "lighting_io", "error", error, "timestamp", System.currentTimeMillis()));
                        lightingError = error;
                    }
                }
                Thread.sleep(1500);
            }
        } catch (Exception e) { lightingError = "Initialisation Lighting : " + e.getMessage(); }
    }

    private boolean isOutput(MidiDevice.Info info) {
        try {
            MidiDevice d = midiInputs.driver.device(info);
            return d.getMaxReceivers() != 0 && !(d instanceof Synthesizer) && !(d instanceof Sequencer);
        } catch (MidiUnavailableException ignored) { return false; }
    }

    List<Map<String, Object>> midiPorts() {
        List<Map<String, Object>> result = new ArrayList<>();
        MidiDevice.Info[] infos = midiInputs.driver.infos();
        for (int i = 0; i < infos.length; i++) {
            if (!midiInputs.conflicts(infos[i]) && isOutput(infos[i]))
                result.add(Map.of("id", i, "port", MidiInputs.id(infos[i]), "name", infos[i].getName(),
                    "description", infos[i].getDescription()));
        }
        return result;
    }

    private Map<String, Object> inputSettings() {
        return Map.of("ports", midiInputs.ports(), "clock", midiInputs.clockId(),
            "xone", midiInputs.xoneId(), "error", midiInputs.error());
    }

    private void configureInputs(byte[] body) throws Exception {
        var request = JSON.fromJson(new String(body, StandardCharsets.UTF_8), com.google.gson.JsonObject.class);
        if (request == null || !request.keySet().equals(Set.of("clock", "xone"))
            || !request.entrySet().stream().allMatch(e -> e.getValue().isJsonPrimitive()
                && e.getValue().getAsJsonPrimitive().isString()))
            throw new IllegalArgumentException("Deux sélections MIDI sont requises.");
        String clock = request.get("clock").getAsString(), xone = request.get("xone").getAsString();
        synchronized (midiInputs) {
            MidiDevice output = midiDevice;
            if (output != null && (MidiInputs.matches(clock, output.getDeviceInfo())
                || MidiInputs.matches(xone, output.getDeviceInfo())))
                throw new IllegalArgumentException("Ce port est déjà utilisé en sortie MIDI.");
            midiInputs.configure(clock, xone);
        }
    }

    void configure(Settings next) throws Exception {
        // Serialize both directions without blocking the clock while opening an input.
        synchronized (midiInputs) {
            synchronized (oscLock) { configureOutputs(next); }
        }
    }

    private synchronized void configureOutputs(Settings next) throws Exception {
        if (next == null || next.deck < 0 || next.deck > MAX_DECK || next.channel < 1 || next.channel > 16
            || next.note < 0 || next.note > 127 || next.midiMode == null || !Set.of("clock", "tap", "both").contains(next.midiMode)
            || next.oscPort < 1 || next.oscPort > 65535) throw new IllegalArgumentException("Paramètres invalides.");
        if (next.oscHost == null || !next.oscHost.matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}"))
            throw new IllegalArgumentException("L’adresse OSC doit être une IPv4.");
        for (String part : next.oscHost.split("\\.")) if (Integer.parseInt(part) > 255)
            throw new IllegalArgumentException("Adresse OSC invalide.");
        MidiDevice candidate = null;
        if (next.midi != -1) {
            var infos = midiInputs.driver.infos();
            if (next.midi < 0 || next.midi >= infos.length || midiInputs.conflicts(infos[next.midi]))
                throw new IllegalArgumentException("Port MIDI indisponible ou réservé en entrée. Actualise la liste.");
            if (!MidiInputs.id(infos[next.midi]).equals(next.midiPort)
                || Arrays.stream(infos).filter(info -> MidiInputs.id(info).equals(next.midiPort))
                    .filter(this::isOutput).count() != 1)
                throw new IllegalArgumentException("Destination MIDI modifiée ou ambiguë. Actualise puis confirme le port.");
            candidate = midiInputs.driver.device(infos[next.midi]);
            if (candidate.getMaxReceivers() == 0 || candidate instanceof Synthesizer || candidate instanceof Sequencer)
                throw new IllegalArgumentException("Port de sortie MIDI indisponible.");
        }
        // An index change alone must not close and reopen the same Java Sound device.
        if (candidate != midiDevice || (candidate != null && midiReceiver == null)
            || (candidate == null && settings.midi != -1)) {
            MidiDevice replacement = null;
            Receiver receiver = null;
            if (next.midi >= 0) {
                replacement = candidate;
                try { replacement.open(); receiver = replacement.getReceiver(); }
                catch (Exception e) {
                    try { replacement.close(); }
                    catch (RuntimeException closeError) { e.addSuppressed(closeError); }
                    throw e;
                }
            }
            stopClock();
            closeMidi();
            midiDevice = replacement; midiReceiver = receiver;
            midiError = "";
        }
        if (lightReference.explicit()) next.deck = settings.deck;
        boolean deckChanged = next.deck != settings.deck;
        if (!next.midiMode.equals(settings.midiMode) || deckChanged) stopClock();
        synchronized (inputLock) {
            if (deckChanged) {
                lightReference = lightReference.nextRevision();
                transferredAt = nanoTime.getAsLong();
            }
            settings = next;
        }
        oscError = "";
    }

    private synchronized void closeMidi() {
        Receiver receiver = midiReceiver;
        MidiDevice device = midiDevice;
        midiReceiver = null;
        midiDevice = null;
        clockRunning = false;
        externalBeats.reset();
        try { if (receiver != null) receiver.close(); }
        catch (RuntimeException e) { if (midiError.isEmpty()) midiError = midiErrorMessage(e); }
        try { if (device != null) device.close(); }
        catch (RuntimeException e) { if (midiError.isEmpty()) midiError = midiErrorMessage(e); }
    }

    private static String midiErrorMessage(Exception e) {
        return "MIDI : " + Objects.toString(e.getMessage(), e.getClass().getSimpleName());
    }

    private boolean midi(int command, int channel, int data1, int data2) {
        if (midiReceiver == null) return false;
        try {
            ShortMessage m = new ShortMessage();
            if (command >= 0xf0) m.setMessage(command);
            else m.setMessage(command, channel, data1, data2);
            midiReceiver.send(m, -1);
            return true;
        } catch (InvalidMidiDataException | RuntimeException e) {
            midiError = midiErrorMessage(e);
            closeMidi();
            return false;
        }
    }

    synchronized void stopClock() {
        if (!clockRunning) return;
        clockRunning = false;
        midi(ShortMessage.STOP, 0, 0, 0);
    }

    synchronized long clockStep(ClockSchedule schedule, long now) {
        if (midiReceiver == null) {
            externalBeats.reset();
            stopClock(); schedule.reset(); return 0;
        }
        OutputSource source = outputSource(now, settings);
        Long boundary = externalBeats.crossing(source.external(), now);
        if (boundary != null && acceptOutputBeat(source, boundary, now)) tap();
        if (source.bpm() <= 0 || midiReceiver == null || settings.midiMode.equals("tap")) {
            stopClock(); schedule.reset(); return 0;
        }
        OutputSource previous = schedule.source;
        if (!clockRunning || previous == null || source.deck() != previous.deck()
            || !source.generation().equals(previous.generation()) || !Objects.equals(source.track(), previous.track())) {
            stopClock(); schedule.reset();
            if (!midi(ShortMessage.START, 0, 0, 0)) return 0;
            clockRunning = true;
        }
        schedule.source = source;
        if (schedule.due(now, source.bpm(), boundary == null ? source.beatTime() : boundary)) {
            if (!midi(ShortMessage.TIMING_CLOCK, 0, 0, 0)) {
                schedule.reset();
                return 0;
            }
            sentClock++;
        }
        return schedule.next;
    }

    void clockLoop() {
        ClockSchedule schedule = new ClockSchedule();
        while (!closed && !Thread.currentThread().isInterrupted()) {
            long next = clockStep(schedule, nanoTime.getAsLong());
            LockSupport.parkNanos(next == 0 ? 5_000_000 : Math.min(5_000_000, Math.max(100_000, next - nanoTime.getAsLong())));
        }
    }

    static byte[] oscMessage(String address, Number value) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (String s : List.of(address, value instanceof Integer ? ",i" : ",f")) {
            byte[] data = s.getBytes(StandardCharsets.UTF_8);
            b.writeBytes(data);
            for (int i = 0; i < 4 - data.length % 4; i++) b.write(0);
        }
        b.writeBytes(value instanceof Integer ? ByteBuffer.allocate(4).putInt(value.intValue()).array()
            : ByteBuffer.allocate(4).putFloat(value.floatValue()).array());
        return b.toByteArray();
    }

    void sendOsc(String address, Number value) {
        Settings cfg = settings;
        if (!cfg.osc) return;
        try {
            byte[] data = oscMessage(address, value);
            oscSocket.send(new DatagramPacket(data, data.length, InetAddress.getByName(cfg.oscHost), cfg.oscPort));
            synchronized (this) { sentOsc++; }
        } catch (Exception e) { oscError = "OSC : " + e.getMessage(); }
    }

    void oscTick() {
        synchronized (oscLock) {
            if (!settings.osc) return;
            OutputSource source = outputSource(nanoTime.getAsLong(), settings);
            sendOsc("/djlink/playing", source.bpm() > 0 ? 1 : 0);
            sendOsc("/djlink/bpm", (float) source.bpm());
            sendOsc("/djlink/deck", source.deck());
        }
    }

    void waveformTick() {
        synchronized (waveformLock) {
            if (closed) return;
            int number = 0; DataReference reference = null; String generation = "";
            synchronized (inputLock) {
                long now = nanoTime.getAsLong();
                for (int n = 1; n <= MAX_DECK; n++) {
                    CdjStatus status = statuses.get(n);
                    DataReference track = trackReference(status);
                    if (!fresh(status, now) || track == null) continue;
                    CachedWave cache = requestedWaves.get(n);
                    if (cache != null && cache.generation().equals(generationFor(n)) && cache.reference().equals(track)) continue;
                    WaveRetry retry = waveRetries.get(n);
                    if (retry != null && retry.generation().equals(generationFor(n)) && retry.reference().equals(track) && now < retry.after()) continue;
                    number = n; reference = track; generation = generationFor(n); break;
                }
            }
            if (number == 0) return;
            Map<String, Object> payload = null;
            try {
                WaveformDetail wave = waveformFetch.apply(reference);
                if (wave != null && wave.dataReference.equals(reference)) payload = wavePayload(wave, generation);
            } catch (RuntimeException e) {
                networkEvents.offer(Map.of("event", "waveform_retry", "deck", number,
                    "timestamp", System.currentTimeMillis(), "error", e.getClass().getSimpleName()));
            }
            synchronized (inputLock) {
                if (closed || !generation.equals(generationFor(number)) || !reference.equals(trackReference(statuses.get(number)))) return;
                if (payload != null) {
                    requestedWaves.put(number, new CachedWave(generation, reference, payload)); waveRetries.remove(number);
                } else waveRetries.put(number, new WaveRetry(generation, reference, nanoTime.getAsLong() + 3_000_000_000L));
            }
        }
    }

    Map<String, Object> waveform(int number) {
        synchronized (inputLock) {
            CdjStatus status = statuses.get(number);
            CachedWave wave = requestedWaves.get(number);
            if (fresh(status, nanoTime.getAsLong()) && wave != null && wave.generation().equals(generationFor(number))
                && wave.reference().equals(trackReference(status))) return wave.payload();
            return Map.of("available", false, "sourceGeneration", generationFor(number));
        }
    }

    static Map<String, Object> wavePayload(WaveformDetail w, String generation) {
        Map<String, Object> result = new LinkedHashMap<>();
        int frames = w.getFrameCount();
        List<int[]> samples = new ArrayList<>();
        // ponytail: cap the browser payload at 12,000 columns; request smaller windows if finer zoom is needed.
        int scale = Math.max(1, (int) Math.ceil(frames / 12000.0));
        for (int i = 0; i < frames; i += scale) {
            int height = 0;
            for (int j = i; j < Math.min(frames, i + scale); j++) {
                int h = w.style == WaveformFinder.WaveformStyle.THREE_BAND
                    ? w.segmentHeight(j, 1, WaveformFinder.ThreeBandLayer.LOW) : w.segmentHeight(j, 1);
                height = Math.max(height, h);
            }
            java.awt.Color color = w.segmentColor(i, 1);
            samples.add(new int[]{height, color.getRed(), color.getGreen(), color.getBlue()});
        }
        result.put("available", true); result.put("sourceGeneration", generation);
        result.put("trackId", Integer.toUnsignedLong(w.dataReference.rekordboxId));
        result.put("trackType", w.dataReference.trackType.toString());
        result.put("sourcePlayer", w.dataReference.player); result.put("sourceSlot", w.dataReference.slot.toString());
        result.put("duration", w.getTotalTime()); result.put("samples", samples);
        return Collections.unmodifiableMap(result);
    }

    static void reply(HttpExchange e, int code, String type, byte[] bytes) throws IOException {
        e.getResponseHeaders().set("Content-Type", type);
        e.getResponseHeaders().set("Cache-Control", "no-store");
        e.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        e.sendResponseHeaders(code, bytes.length);
        try (OutputStream out = e.getResponseBody()) { out.write(bytes); }
    }

    static void json(HttpExchange e, int code, Object value) throws IOException {
        reply(e, code, "application/json; charset=utf-8", JSON.toJson(value).getBytes(StandardCharsets.UTF_8));
    }

    void http(HttpExchange e) throws IOException {
        try {
            String path = e.getRequestURI().getPath();
            boolean pi = path.equals("/api/pi");
            boolean inputs = path.equals("/api/inputs");
            boolean reference = path.equals("/api/reference");
            boolean post = e.getRequestMethod().equals("POST");
            if ((post && (path.equals("/api/settings") || path.equals("/api/capture") || inputs || reference))
                || (inputs && e.getRequestMethod().equals("GET"))
                || (pi && (post || e.getRequestMethod().equals("GET")))) {
                String origin = e.getRequestHeaders().getFirst("Origin");
                String host = e.getRequestHeaders().getFirst("Host");
                if (!e.getRemoteAddress().getAddress().isLoopbackAddress() || host == null
                    || !(host.equals("localhost:8080") || host.equals("127.0.0.1:8080"))
                    || (origin != null && !origin.equals("http://" + host))) {
                    json(e, 403, Map.of("error", "Utilise http://localhost:8080 sur la machine qui héberge DJ Link."));
                    return;
                }
                if (pi) {
                    if (pairing == null) json(e, 409, Map.of("error", "Configuration manuelle de passerelle active."));
                    else pairing.http(e);
                    return;
                }
                if (!post) { json(e, 200, inputSettings()); return; }
                if (!"application/json".equals(e.getRequestHeaders().getFirst("Content-Type"))) {
                    json(e, reference ? 400 : 415, Map.of("error", "Content-Type application/json requis.")); return;
                }
                byte[] body = e.getRequestBody().readNBytes(4097);
                if (body.length > 4096) { json(e, reference ? 400 : 413, Map.of("error", "Requête trop grande.")); return; }
                if (reference) {
                    String conflict = chooseReference(LightReference.parse(body));
                    if (conflict != null) json(e, 409, Map.of("error", conflict));
                    // This reply replaces the UI snapshot, including any independently armed segment.
                    else json(e, 200, state(true));
                    return;
                }
                if (inputs) {
                    try { configureInputs(body); }
                    catch (com.google.gson.JsonParseException | MidiUnavailableException ex) {
                        json(e, 400, Map.of("error", "Réglages invalides ou entrée MIDI indisponible.")); return;
                    }
                    json(e, 200, inputSettings()); return;
                }
                if (path.equals("/api/capture")) {
                    com.google.gson.JsonObject request = JSON.fromJson(new String(body, StandardCharsets.UTF_8), com.google.gson.JsonObject.class);
                    int seconds = request.get("seconds").getAsInt();
                    if (seconds < 5 || seconds > 60) throw new IllegalArgumentException("Capture : 5 à 60 secondes.");
                    synchronized (inputLock) {
                        loopChanges.clear();
                        captureStart = nanoTime.getAsLong();
                        captureUntil = captureStart + seconds * 1_000_000_000L;
                    }
                    json(e, 200, Map.of("seconds", seconds)); return;
                }
                configure(JSON.fromJson(new String(body, StandardCharsets.UTF_8), Settings.class));
                json(e, 200, state()); return;
            }
            if (!e.getRequestMethod().equals("GET")) { json(e, 405, Map.of("error", "Méthode non autorisée.")); return; }
            if (path.matches("/api/waveform/[1-6]")) { json(e, 200, waveform(Integer.parseInt(path.substring(path.length() - 1)))); return; }
            switch (path) {
                case "/api/state" -> {
                    Map<String, Object> data = state(true);
                    if (!e.getRemoteAddress().getAddress().isLoopbackAddress()) { data.remove("inputError"); data.remove("logDirectory"); data.remove("logError"); data.remove("captureRemaining"); data.remove("captureDroppedPackets"); data.remove("loopChanges"); }
                    json(e, 200, data);
                }
                case "/api/midi" -> json(e, 200, midiPorts());
                case "/api/bpm" -> {
                    long now = nanoTime.getAsLong(); OutputSource source = outputSource(now, settings); double bpm = source.bpm();
                    Map<String, Object> data = new LinkedHashMap<>();
                    data.put("bpm", bpm > 0 ? bpm : null);
                    data.put("playing", bpm > 0); data.put("deck", source.deck()); data.put("timestamp", System.currentTimeMillis());
                    json(e, 200, data);
                }
                case "/", "/app.js", "/pi.js", "/regie.js", "/timecode.js", "/local-player.js", "/rhythm.js", "/motion.js", "/waves.js", "/simulation.js", "/player.js", "/wave-renderer.js", "/palette.js", "/style.css" -> {
                    if (path.equals("/")) e.getResponseHeaders().set("Content-Security-Policy", "media-src blob:");
                    String asset = path.equals("/") ? "index.html" : path.substring(1);
                    try (InputStream in = getClass().getResourceAsStream("/web/" + asset)) {
                        if (in == null) { json(e, 404, Map.of("error", "Fichier absent.")); return; }
                        String type = asset.endsWith("js") ? "application/javascript" : asset.endsWith("css") ? "text/css" : "text/html";
                        reply(e, 200, type + "; charset=utf-8", in.readAllBytes());
                    }
                }
                default -> json(e, 404, Map.of("error", "Page introuvable."));
            }
        } catch (IllegalArgumentException ex) { json(e, 400, Map.of("error", "Paramètres invalides : " + ex.getMessage())); }
        catch (Exception ex) { json(e, 500, Map.of("error", "Impossible d’appliquer : " + ex.getMessage())); }
        finally { e.close(); }
    }

    void startLink(String value) {
        try {
            Integer port = StageConfig.linkPort(value);
            if (port == null) return;
            linkInput = new LinkInput(port);
            linkInput.start();
        } catch (IllegalArgumentException e) {
            System.err.println("Ableton Link désactivé. Choisis un port Carabiner entre 1 et 32767.");
        }
    }

    void startStage(String file) {
        if (file == null || file.isBlank()) return;
        try { stage = new StageReceiver(StageConfig.read(Path.of(file))); }
        catch (Exception e) {
            String error = "Vérifie la configuration, les certificats et le port TLS, puis redémarre DJ Link.";
            System.err.println("Passerelle indisponible (" + e.getClass().getSimpleName() + "). " + error);
            stageError = new StageReceiver.Status("", false, null, null, null, 0, error);
        }
    }

    public static void main(String[] args) throws Exception {
        DjLink app = new DjLink();
        String stageConfig = System.getProperty("djlink.stageConfig", System.getenv("DJLINK_STAGE_CONFIG"));
        app.startStage(stageConfig);
        if (stageConfig == null || stageConfig.isBlank()) {
            app.pairing = new PiPairing(app, Path.of(System.getProperty("user.home"), ".djlink", "stage"));
            app.pairing.restore();
        }
        app.startLink(System.getProperty("djlink.linkPort", System.getenv("DJLINK_LINK_PORT")));
        app.midiInputs.startMonitoring();
        HttpServer server = HttpServer.create(new InetSocketAddress("0.0.0.0", 8080), 0);
        server.createContext("/", app::http);
        server.setExecutor(Executors.newFixedThreadPool(8));
        server.start();
        Thread connection = new Thread(() -> {
            while (!Thread.currentThread().isInterrupted()) {
                app.connect();
                try {
                    Thread.sleep(3000);
                } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
        }, "pro-dj-link"); connection.setDaemon(true); connection.start();
        Thread clock = new Thread(app::clockLoop, "midi-clock"); clock.setDaemon(true); clock.setPriority(Thread.MAX_PRIORITY); clock.start();
        ScheduledExecutorService oscWorker = Executors.newSingleThreadScheduledExecutor();
        ScheduledExecutorService metadataWorker = Executors.newSingleThreadScheduledExecutor();
        ScheduledExecutorService waveWorker = Executors.newSingleThreadScheduledExecutor();
        ScheduledExecutorService logWorker = Executors.newSingleThreadScheduledExecutor();
        oscWorker.scheduleAtFixedRate(app::oscTick, 0, 200, TimeUnit.MILLISECONDS);
        metadataWorker.scheduleWithFixedDelay(app::metadataTick, 1, 3, TimeUnit.SECONDS);
        waveWorker.scheduleWithFixedDelay(app::waveformTick, 0, 250, TimeUnit.MILLISECONDS);
        logWorker.scheduleWithFixedDelay(app::diagnosticsTick, 0, 250, TimeUnit.MILLISECONDS);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            app.closed = true;
            app.stopClock();
            oscWorker.shutdownNow(); metadataWorker.shutdownNow(); waveWorker.shutdownNow();
            logWorker.execute(app::diagnosticsTick); logWorker.shutdown();
            try { logWorker.awaitTermination(500, TimeUnit.MILLISECONDS); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            if (app.pairing != null) app.pairing.close();
            if (app.stage != null) app.stage.close();
            if (app.linkInput != null) app.linkInput.close();
            app.midiInputs.close();
            app.closeMidi();
            app.oscSocket.close(); server.stop(0);
        }));
        System.out.println("DJ Link : http://localhost:8080 — détection des XDJ-AZ, CDJ-3000 et CDJ-3000X");
    }
}
