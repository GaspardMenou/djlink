import java.net.DatagramPacket;
import java.net.InetAddress;
import org.deepsymmetry.beatlink.CdjStatus;

/** Offline adapter for fixed-size AZ status records on standard input. */
class StatusReader {
    public static void main(String[] args) throws Exception {
        byte[] bytes;
        while ((bytes = System.in.readNBytes(292)).length == 292) {
            CdjStatus s = new CdjStatus(new DatagramPacket(bytes, bytes.length, InetAddress.getLoopbackAddress(), 50002));
            System.out.printf("%d %d %d %d %d %d %b %b %b %d %d %d %d%n",
                s.getDeviceNumber(), Integer.toUnsignedLong(s.getRekordboxId()), s.getTrackSourcePlayer(),
                s.getTrackSourceSlot().protocolValue, s.getTrackType().protocolValue, s.getPlayState1().protocolValue,
                s.isOnAir(), s.isSynced(), s.isTempoMaster(), s.getBpm(), s.getBeatWithinBar(),
                s.getBeatNumber(), s.getPacketNumber());
        }
    }
}
