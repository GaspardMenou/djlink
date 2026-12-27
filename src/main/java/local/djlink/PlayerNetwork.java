package local.djlink;

import org.deepsymmetry.beatlink.DeviceAnnouncement;
import org.deepsymmetry.beatlink.DeviceUpdate;

import java.util.*;

/** Snapshot of the physical players, independent of the player hosting each track. */
record PlayerNetwork(String azAddress, Map<Integer, Player> players, Set<Integer> conflicts) {
    static final int MAX_DECK = 6;
    static final PlayerNetwork EMPTY = new PlayerNetwork("", Map.of(), Set.of());
    record Player(String model, String address) { }

    static PlayerNetwork discover(Collection<DeviceAnnouncement> devices, String previousAz) {
        List<String> consoles = devices.stream().filter(d -> d.getDeviceName().equalsIgnoreCase("XDJ-AZ"))
            .map(d -> d.getAddress().getHostAddress()).distinct().sorted().toList();
        String az = consoles.contains(previousAz) ? previousAz : consoles.isEmpty() ? "" : consoles.get(0);
        Map<Integer, Player> players = new HashMap<>();
        Set<Integer> conflicts = new HashSet<>();
        for (DeviceAnnouncement device : devices) {
            int n = device.getDeviceNumber();
            if (n < 1 || n > MAX_DECK) continue;
            String model = device.getDeviceName().toUpperCase(Locale.ROOT);
            String address = device.getAddress().getHostAddress();
            if (model.equals("XDJ-AZ")) {
                // The AZ also announces auxiliary devices, including number 5.
                if (!address.equals(az) || n > 4) continue;
            } else if (!model.equals("CDJ-3000") && !model.equals("CDJ-3000X")) continue;
            Player player = new Player(model, address);
            Player previous = players.putIfAbsent(n, player);
            if (previous != null && !previous.equals(player)) conflicts.add(n);
        }
        conflicts.forEach(players::remove);
        return new PlayerNetwork(az, Map.copyOf(players), Set.copyOf(conflicts));
    }

    // Captures have no IP addresses. Only replayed packets use this shared local endpoint.
    static PlayerNetwork replay(String address, int count) {
        Map<Integer, Player> players = new HashMap<>();
        for (int n = 1; n <= count; n++) players.put(n, new Player("", address));
        return new PlayerNetwork("", Map.copyOf(players), Set.of());
    }

    Player playerFor(int number) {
        Player player = players.get(number);
        // Lighting can report an AZ deck before its individual announcement arrives.
        if (player == null && number >= 1 && number <= 4 && !azAddress.isEmpty() && !conflicts.contains(number))
            return new Player("XDJ-AZ", azAddress);
        return player;
    }

    boolean accepts(DeviceUpdate update) {
        Player player = playerFor(update.getDeviceNumber());
        return player != null && player.address().equals(update.getAddress().getHostAddress());
    }

    int deckCount() {
        for (int n = MAX_DECK; n > 4; n--) if (players.containsKey(n) || conflicts.contains(n)) return n;
        return 4;
    }
}
