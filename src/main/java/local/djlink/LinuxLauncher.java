package local.djlink;

import com.google.gson.JsonObject;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.BindException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.time.Duration;

/** Linux app-image entry point. The browser and the DJ Link engine have separate lifetimes. */
public final class LinuxLauncher {
    private static final URI HOME = URI.create("http://127.0.0.1:8080/");
    private static final Duration HTTP_TIMEOUT = Duration.ofSeconds(1);

    public static void main(String[] args) {
        try {
            if (args.length == 1 && args[0].equals("--check")) {
                check();
                return;
            }
            boolean noBrowser = args.length == 1 && args[0].equals("--no-browser");
            if (args.length != 0 && !noBrowser) {
                throw new IllegalArgumentException("Usage : DJLink [--no-browser | --check]");
            }
            boolean started = start();
            System.out.println("DJ Link : " + HOME);
            if (started) System.out.println("Ctrl+C pour arrêter le moteur.");
            if (!noBrowser) openBrowser();
        } catch (Exception e) {
            System.err.println("DJ Link : " + e.getMessage());
            System.exit(1);
        }
    }

    private static boolean start() throws Exception {
        HttpClient client = httpClient();
        if (ready(client, HOME)) return false;

        String xdgStateHome = System.getenv("XDG_STATE_HOME");
        Path stateHome = xdgStateHome == null ? null : Path.of(xdgStateHome);
        if (stateHome == null || !stateHome.isAbsolute()) {
            stateHome = Path.of(System.getProperty("user.home"), ".local", "state");
        }
        System.setProperty("djlink.dataDir", stateHome.resolve("djlink/logs").toString());
        System.setProperty("org.slf4j.simpleLogger.defaultLogLevel", "warn");

        try {
            DjLink.main(new String[0]);
            return true;
        } catch (BindException e) {
            // Another launcher can start the engine between the HTTP probe and the bind.
            if (!ready(client, HOME)) throw new IOException("Le port TCP 8080 est déjà utilisé.", e);
            return false;
        }
    }

    private static void openBrowser() {
        try {
            new ProcessBuilder("xdg-open", HOME.toString()).inheritIO().start();
        } catch (IOException e) {
            System.err.println("Ouvre " + HOME + " dans ton navigateur (xdg-open indisponible).");
        }
    }

    private static HttpClient httpClient() {
        return HttpClient.newBuilder().connectTimeout(HTTP_TIMEOUT).build();
    }

    private static boolean ready(HttpClient client, URI home) throws InterruptedException {
        try {
            var response = get(client, home.resolve("/api/state"));
            if (response.statusCode() != 200) return false;
            var state = DjLink.JSON.fromJson(response.body(), JsonObject.class);
            if (state == null || !state.has("sourceGeneration") || !state.has("settings")
                || !state.has("decks") || !state.get("decks").isJsonArray()) return false;
            int count = state.getAsJsonArray("decks").size();
            return count >= 4 && count <= PlayerNetwork.MAX_DECK;
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    private static HttpResponse<String> get(HttpClient client, URI uri) throws IOException, InterruptedException {
        var request = HttpRequest.newBuilder(uri).timeout(HTTP_TIMEOUT).GET().build();
        return client.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static void check() throws Exception {
        // Exercise the packaged JAR on loopback with an ephemeral port and without starting network discovery.
        DjLink app = new DjLink();
        HttpServer server = HttpServer.create();
        try {
            server.bind(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/", app::http);
            server.start();
            URI home = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/");
            HttpClient client = httpClient();
            var page = get(client, home);
            if (page.statusCode() != 200 || !page.body().contains("app.js") || !ready(client, home)) {
                throw new IOException("La page ou l’API du paquet ne répond pas correctement.");
            }
            System.out.println("Paquet DJ Link : interface et état OK.");
        } finally {
            server.stop(0);
            app.oscSocket.close();
        }
    }
}
