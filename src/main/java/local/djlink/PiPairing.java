package local.djlink;

import com.sun.net.httpserver.HttpExchange;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.interfaces.ECPublicKey;
import java.util.*;
import java.util.concurrent.*;
import static java.nio.file.StandardCopyOption.*;

/** Local approval pins a public certificate. UDP announcements alone never grant access. */
final class PiPairing implements AutoCloseable {
    private static final String PC = "DJLINK6-PC ", PI = "DJLINK6-PI ";
    private static final int PORT = 38443;
    private static final long SECOND = 1_000_000_000L;
    record Adapter(String id, String label, Inet4Address local, InetAddress broadcast) {}
    record Peer(String address, String code, String fingerprint, byte[] der, long seen) {}
    record Saved(String adapter, String cert) {}
    private final Path dir;
    private final DjLink app;
    private final Adapter loopback;
    private final int discoveryPort;
    private InetAddress bound;
    private final Map<String,Peer> peers = new LinkedHashMap<>();
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "pi-ethernet"); t.setDaemon(true); return t;
    });
    private String adapter = "", error = "";
    private byte[] cert;
    private Peer paired;
    private long searchUntil;
    private boolean started;

    PiPairing(DjLink app, Path dir) {
        this(app, dir, null, PORT);
    }

    // Only the isolated integration fixture supplies a loopback adapter.
    PiPairing(DjLink app, Path dir, Adapter loopback, int port) {
        this.loopback = loopback;
        this.discoveryPort = port;
        this.app = app;
        this.dir = dir;
    }

    private static void replace(Path path, byte[] data) throws IOException {
        var temp = Files.createTempFile(path.getParent(), "pair", ".tmp");
        try {
            Files.write(temp, data);
            Files.move(temp, path, ATOMIC_MOVE, REPLACE_EXISTING);
        } finally { Files.deleteIfExists(temp); }
    }

    static String fingerprint(byte[] bytes) throws GeneralSecurityException {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    static String code(byte[] pc, byte[] pi) throws GeneralSecurityException {
        var hash = MessageDigest.getInstance("SHA-256");
        hash.update(pc);
        String s = HexFormat.of().withUpperCase().formatHex(hash.digest(pi), 0, 8);
        return String.join("-", s.substring(0,4), s.substring(4,8), s.substring(8,12), s.substring(12));
    }

    private void identity() throws Exception {
        if (cert != null) return;
        Files.createDirectories(dir);
        if (dir.getFileSystem().supportedFileAttributeViews().contains("posix"))
            Files.setPosixFilePermissions(dir, PosixFilePermissions.fromString("rwx------"));
        Path store = dir.resolve("pc.p12"), password = dir.resolve("password");
        if (!Files.exists(store)) {
            if (Files.exists(dir.resolve("pair.json"))) throw new IOException("Identité manquante");
            byte[] secret = new byte[32];
            new SecureRandom().nextBytes(secret);
            replace(password, Base64.getEncoder().encode(secret));
            String binary = File.separatorChar == '\\' ? "keytool.exe" : "keytool";
            Path keytool = Path.of(System.getProperty("java.home"), "bin", binary);
            Path tmp = dir.resolve("new-" + UUID.randomUUID() + ".p12");
            // A Pi without an RTC may boot offline with only the OS image date.
            // Cover that window at issuance; keep normal certificate checks on both ends.
            long days = Math.max(1, java.time.temporal.ChronoUnit.DAYS.between(
                java.time.LocalDate.of(2026, 12, 22), java.time.LocalDate.now()));
            var process = new ProcessBuilder(keytool.toString(), "-genkeypair", "-alias", "regie",
                "-keyalg", "EC", "-groupname", "secp256r1", "-storetype", "PKCS12",
                "-keystore", tmp.toString(), "-storepass:file", password.toString(),
                "-dname", "CN=DJ Link Regie", "-startdate", "-" + days + "d",
                "-validity", Long.toString(days + 3650))
                .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if (!process.waitFor(20, TimeUnit.SECONDS)) {
                process.destroyForcibly(); throw new IOException("Délai dépassé");
            }
            if (process.exitValue() != 0) throw new IOException("Identité indisponible");
            Files.move(tmp, store, ATOMIC_MOVE);
        }
        KeyStore keys = KeyStore.getInstance("PKCS12");
        try (InputStream input = Files.newInputStream(store)) {
            keys.load(input, Files.readString(password).toCharArray());
        }
        var x = (X509Certificate)keys.getCertificate("regie");
        x.checkValidity();
        cert = x.getEncoded();
    }

    private List<Adapter> adapters() throws SocketException {
        if (loopback != null) return List.of(loopback);
        List<Adapter> result = new ArrayList<>();
        for (var net : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!net.isUp() || net.isLoopback()) continue;
            for (var a : net.getInterfaceAddresses()) {
                if (a.getAddress() instanceof Inet4Address ip && a.getBroadcast() != null
                        && !ip.isLoopbackAddress() && !ip.isAnyLocalAddress() && !ip.isMulticastAddress()) {
                    String label = net.getDisplayName()+" · "+ip.getHostAddress()+(ip.isLinkLocalAddress() ? " · Auto-IP" : "");
                    result.add(new Adapter(net.getName(), label, ip, a.getBroadcast()));
                }
            }
        }
        return preferred(result);
    }

    // Keep one identity per interface across lost leases, reconnects and IPv4LL overlap.
    static List<Adapter> preferred(List<Adapter> addresses) {
        Map<String,Adapter> choices = new LinkedHashMap<>();
        for (Adapter a : addresses) {
            choices.merge(a.id, a, (first, next) ->
                first.local.isLinkLocalAddress() && !next.local.isLinkLocalAddress() ? next : first);
        }
        return List.copyOf(choices.values());
    }

    private void start() {
        if (started) return;
        started = true;
        scheduler.scheduleWithFixedDelay(this::announce, 0, 3, TimeUnit.SECONDS);
    }

    synchronized void restore() {
        if (!Files.exists(dir.resolve("pair.json"))) return;
        try {
            var saved = DjLink.JSON.fromJson(Files.readString(dir.resolve("pair.json")), Saved.class);
            identity();
            adapter = Objects.requireNonNull(saved.adapter());
            paired = peer(Base64.getDecoder().decode(saved.cert()), "");
            start(); // Retry the listener even if Ethernet has no lease yet.
        } catch (Exception ex) {
            error = "Impossible de rétablir l’association. Vérifie le port 8443 et l’identité locale.";
        }
    }

    private Peer peer(byte[] der, String address) throws Exception {
        var x = (X509Certificate) CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(der));
        x.checkValidity();
        if (!(x.getPublicKey() instanceof ECPublicKey) || !Arrays.equals(x.getEncoded(), der) || Arrays.equals(der, cert))
            throw new IOException("Certificat invalide");
        return new Peer(address, code(cert, der), fingerprint(der), der, System.nanoTime());
    }

    private void announce() {
        String selected;
        byte[] packet;
        synchronized (this) {
            if (app.closed || (paired == null && !searching())) return;
            selected = adapter;
            packet = (PC + Base64.getEncoder().encodeToString(cert)).getBytes(StandardCharsets.US_ASCII);
        }
        try {
            Adapter a = adapters().stream().filter(n -> n.id.equals(selected)).findFirst().orElse(null);
            synchronized (this) {
                if (app.closed || !selected.equals(adapter) || (paired == null && !searching())) return;
                if (a == null) {
                    peers.clear();
                    if (paired != null && app.stage != null) {
                        app.stage.close();
                        app.stage = null;
                    }
                    error = "En attente d’une adresse IPv4 sur la carte choisie. Nouvel essai automatique.";
                    return;
                }
                if (paired != null) listen(a.local);
            }
            try (DatagramSocket socket = new DatagramSocket(0, a.local)) {
                socket.setBroadcast(true);
                socket.send(new DatagramPacket(packet, packet.length, a.broadcast, discoveryPort));
                socket.setSoTimeout(320);
                synchronized (this) { if (app.stage != null || paired == null) error = ""; }
                for (int i=0; i<16; i++) {
                    var response = new DatagramPacket(new byte[1401], 1401);
                    socket.receive(response);
                    if (response.getPort() != discoveryPort || response.getLength() > 1400) continue;
                    String s = new String(response.getData(), 0, response.getLength(), StandardCharsets.US_ASCII);
                    if (!s.startsWith(PI)) continue;
                    try {
                        var found = peer(Base64.getDecoder().decode(s.substring(PI.length())), response.getAddress().getHostAddress());
                        synchronized (this) {
                            if (!selected.equals(adapter)) continue;
                            if (paired != null && paired.fingerprint.equals(found.fingerprint)) paired = found;
                            else if (paired == null && searching() && (peers.size() < 16 || peers.containsKey(found.fingerprint))) peers.put(found.fingerprint, found);
                        }
                    } catch (Exception invalid) { /* Ignore malformed advertisements. */ }
                }
            } catch (SocketTimeoutException done) { /* End of this discovery window. */ }
        } catch (Exception ex) {
            synchronized (this) { error = "Vérifie Ethernet, le port 8443 et les certificats. Nouvel essai automatique."; }
        }
    }

    private boolean searching() { return searchUntil != 0 && searchUntil - System.nanoTime() > 0; }

    private void listen(InetAddress local) throws Exception {
        if (app.stage != null) {
            if (local.equals(bound)) return;
            app.stage.close();
            app.stage = null;
        }
        replace(dir.resolve("pi.cer"), paired.der);
        String config = "id=scene-1\naddress=127.0.0.1\nport=8443\nidentity=pc.p12\npasswordFile=password\npeer=pi.cer\n";
        replace(dir.resolve("regie.properties"), config.getBytes(StandardCharsets.UTF_8));
        var s = StageConfig.read(dir.resolve("regie.properties"));
        app.stage = new StageReceiver(new StageConfig(s.id(), new InetSocketAddress(local, loopback == null ? 8443 : 0), s.tls(),
                                                      s.peer(), "", "", null));
        bound = local;
    }

    synchronized Map<String,Object> request(Map<?,?> body) throws Exception {
        var networks = adapters();
        peers.values().removeIf(p -> System.nanoTime() - p.seen > 12 * SECOND);
        if (body != null) {
            String action = Objects.toString(body.get("action"), "");
            switch (action) {
                case "search" -> {
                    if (paired != null || Files.exists(dir.resolve("pair.json"))) throw new IllegalArgumentException();
                    var id = Objects.toString(body.get("adapter"), "");
                    if (networks.stream().noneMatch(n -> n.id.equals(id))) throw new IllegalArgumentException();
                    identity();
                    peers.clear();
                    adapter = id;
                    searchUntil = System.nanoTime() + 120 * SECOND;
                    start();
                }
                case "pair" -> {
                    var candidate = peers.get(body.get("fingerprint"));
                    if (paired != null || candidate == null || !searching() || app.stage != null)
                        throw new IllegalArgumentException();
                    paired = candidate;
                    try {
                        listen(networks.stream().filter(a -> a.id.equals(adapter)).findFirst().orElseThrow().local);
                        var saved = new Saved(adapter, Base64.getEncoder().encodeToString(paired.der));
                        replace(dir.resolve("pair.json"), DjLink.JSON.toJson(saved).getBytes(StandardCharsets.UTF_8));
                        searchUntil = 0;
                        peers.clear();
                    } catch (Exception ex) {
                        if (app.stage != null) app.stage.close();
                        app.stage = null;
                        paired = null;
                        throw ex;
                    }
                }
                case "forget" -> {
                    if (paired != null && !paired.fingerprint.equals(body.get("fingerprint")))
                        throw new IllegalArgumentException();
                    Files.deleteIfExists(dir.resolve("pair.json"));
                    if (app.stage != null) app.stage.close();
                    app.stage = null;
                    paired = null;
                    peers.clear();
                    searchUntil = 0;
                    adapter = "";
                    error = "";
                }
                default -> throw new IllegalArgumentException();
            }
        }
        Map<String,Object> state = new LinkedHashMap<>();
        state.put("adapters", networks.stream().map(a -> Map.of("id", a.id, "label", a.label)).toList());
        state.put("adapter", adapter);
        state.put("error", error);
        state.put("searching", searching());
        state.put("saved", Files.exists(dir.resolve("pair.json")));
        state.put("connected", app.stage != null && app.stage.view(System.nanoTime()).status().connected());
        state.put("meters", app.stage == null ? null : app.stage.meters(System.nanoTime()));
        var found = paired == null ? peers.values() : List.of(paired);
        state.put("peers", found.stream().map(p -> Map.of("address",p.address, "code",p.code,
                "fingerprint",p.fingerprint)).toList());
        return state;
    }

    void http(HttpExchange e) throws IOException {
        try {
            Map<?,?> body = null;
            if (e.getRequestMethod().equals("POST")) {
                if (!"application/json".equals(e.getRequestHeaders().getFirst("Content-Type")) ||
                    e.getRequestHeaders().getFirst("Origin") == null) throw new IllegalArgumentException();
                byte[] bytes = e.getRequestBody().readNBytes(1025);
                if (bytes.length > 1024) throw new IllegalArgumentException();
                body = Objects.requireNonNull(DjLink.JSON.fromJson(new String(bytes, StandardCharsets.UTF_8), Map.class));
            }
            DjLink.json(e, 200, request(body));
        } catch (Exception ex) {
            DjLink.json(e, 400, Map.of("error","Association impossible. Vérifie la carte réseau, le port 8443 et les certificats."));
        }
    }

    @Override public synchronized void close() { scheduler.shutdownNow(); }
}
