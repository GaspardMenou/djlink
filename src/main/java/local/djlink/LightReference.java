package local.djlink;

import com.google.gson.Strictness;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import java.io.IOException;
import java.io.StringReader;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** An empty pair follows the existing deck setting. A lock always pins an explicit session. */
record LightReference(String id, String sessionId, boolean locked, long revision) {
    static final LightReference FOLLOW = new LightReference("", "", false, 0);

    boolean explicit() { return !id.isEmpty(); }
    boolean sameChoice(LightReference other) { return id.equals(other.id) && sessionId.equals(other.sessionId); }

    int deck() {
        // Player ids are generated locally, with a single digit in 1..6.
        if (!(id.length() == 5 && id.startsWith("cdj:")) && !(id.length() == 8 && id.startsWith("xdj-az:"))) return 0;
        int n = id.charAt(id.length() - 1) - '0';
        return n >= 1 && n <= PlayerNetwork.MAX_DECK ? n : 0;
    }

    LightReference nextRevision() { return new LightReference(id, sessionId, locked, revision + 1); }

    Map<String, Object> state(boolean active) {
        return Map.of("id", id, "sessionId", sessionId, "locked", locked, "revision", revision, "active", active);
    }

    // Reject duplicate keys, coercions and trailing tokens before applying a compare-and-set.
    static LightReference parse(byte[] body) {
        try {
            var text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(body));
            var reader = new JsonReader(new StringReader(text.toString()));
            reader.setStrictness(Strictness.STRICT);
            String id = null, session = null;
            Boolean locked = null;
            Long revision = null;
            reader.beginObject();
            while (reader.hasNext()) {
                String key = reader.nextName();
                JsonToken type = reader.peek();
                if (key.equals("id") && id == null && type == JsonToken.STRING) id = reader.nextString();
                else if (key.equals("sessionId") && session == null && type == JsonToken.STRING) session = reader.nextString();
                else if (key.equals("locked") && locked == null && type == JsonToken.BOOLEAN) locked = reader.nextBoolean();
                else if (key.equals("revision") && revision == null && type == JsonToken.NUMBER)
                    revision = Long.parseLong(reader.nextString());
                else throw invalid();
            }
            reader.endObject();
            if (reader.peek() != JsonToken.END_DOCUMENT || id == null || session == null || locked == null
                || revision == null || revision < 0 || id.isEmpty() != session.isEmpty() || (id.isEmpty() && locked)
                || (!id.isEmpty() && (id.isBlank() || session.isBlank()))) throw invalid();
            return new LightReference(id, session, locked, revision);
        } catch (IOException | IllegalStateException | NumberFormatException e) {
            throw invalid();
        }
    }

    private static IllegalArgumentException invalid() {
        return new IllegalArgumentException("Référence lumière invalide.");
    }
}
