package local.djlink;

import org.deepsymmetry.beatlink.CdjStatus;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/** Called under the input lock, alongside the effective status and track caches. */
final class DeckStatusSelection {
    private final Map<Integer, CdjStatus> statuses;
    private final Map<Integer, CdjStatus> standardFallbacks = new HashMap<>();
    private final Set<Integer> returning = new HashSet<>();
    private int master;

    DeckStatusSelection(Map<Integer, CdjStatus> statuses) { this.statuses = statuses; }

    void resetSession() { returning.clear(); }

    void remove(int deck) {
        if (statuses.containsKey(deck)) returning.add(deck);
        standardFallbacks.remove(deck);
        if (master == deck) master = 0;
    }

    static boolean isLighting(CdjStatus status) {
        return status != null && status.getPacketBytes()[10] == 0x10;
    }

    boolean lightingActive(long now) {
        for (CdjStatus status : statuses.values()) {
            if (DjLink.fresh(status, now) && isLighting(status)) return true;
        }
        return false;
    }

    boolean accept(CdjStatus update) {
        int deck = update.getDeviceNumber();
        CdjStatus previous = statuses.get(deck);
        long time = update.getTimestamp();
        if (previous != null && time - previous.getTimestamp() < 0) return false;
        if (!isLighting(update) && isLighting(previous) && DjLink.fresh(previous, time)) {
            CdjStatus buffered = standardFallbacks.get(deck);
            if (buffered == null || time - buffered.getTimestamp() >= 0) standardFallbacks.put(deck, update);
            return false;
        }
        CdjStatus buffered = standardFallbacks.get(deck);
        if (buffered != null && time - buffered.getTimestamp() >= 0) standardFallbacks.remove(deck);
        return true;
    }

    CdjStatus resumeStandard(long now) {
        CdjStatus oldest = null;
        var candidates = standardFallbacks.entrySet().iterator();
        while (candidates.hasNext()) {
            var entry = candidates.next();
            CdjStatus buffered = entry.getValue();
            CdjStatus active = statuses.get(entry.getKey());
            if (!DjLink.fresh(buffered, now) || (active != null && buffered.getTimestamp() - active.getTimestamp() < 0)) {
                candidates.remove();
                continue;
            }
            if (DjLink.fresh(active, now)) continue;
            if (oldest == null || buffered.getTimestamp() - oldest.getTimestamp() < 0) oldest = buffered;
        }
        if (oldest != null) standardFallbacks.remove(oldest.getDeviceNumber());
        return oldest;
    }

    private static boolean announcesMaster(CdjStatus status, long now) {
        return DjLink.fresh(status, now) && status.isTempoMaster();
    }

    private static int cessionTarget(CdjStatus status) {
        Integer target = status.getDeviceMasterIsBeingYieldedTo();
        return target != null && target > 0 && target != status.getDeviceNumber() ? target : 0;
    }

    int masterDeck(long now) {
        if (announcesMaster(statuses.get(master), now)) return master;
        int candidate = 0;
        for (CdjStatus status : statuses.values()) {
            if (!announcesMaster(status, now)) continue;
            if (candidate != 0) return 0;
            candidate = status.getDeviceNumber();
        }
        return candidate;
    }

    void observeMaster(CdjStatus previous, CdjStatus update, long now) {
        boolean rejoined = returning.remove(update.getDeviceNumber());
        CdjStatus incumbent = statuses.get(master);
        if (!announcesMaster(incumbent, now)) {
            master = masterDeck(now);
            return;
        }
        int yieldedTo = cessionTarget(incumbent);
        if (yieldedTo != 0) {
            CdjStatus successor = statuses.get(yieldedTo);
            if (announcesMaster(successor, now) && cessionTarget(successor) == 0
                && successor.getTimestamp() - incumbent.getTimestamp() >= 0) master = yieldedTo;
        } else if (update.getDeviceNumber() != master && announcesMaster(update, now) && cessionTarget(update) == 0
            && !rejoined && (previous == null || !previous.isTempoMaster())) {
            // The first packet after reconnect can repeat an old flag.
            // A named handoff above or release by the incumbent still works on the first packet.
            master = update.getDeviceNumber();
        }
    }
}
