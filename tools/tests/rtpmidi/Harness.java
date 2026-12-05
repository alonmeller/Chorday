import io.github.alonmeller.chorday.RtpMidi;
import java.util.Arrays;

public class Harness {
    public static void main(String[] a) throws Exception {
        final boolean[] connected = {false};
        RtpMidi midi = new RtpMidi("chorday", new RtpMidi.Listener() {
            public void onPeers(String[] names) { System.out.println("PEERS " + Arrays.toString(names)); connected[0] = names.length > 0; }
            public void onTransport(String kind, long at) { System.out.println("TRANSPORT " + kind); }
            public void onBeat(int beat, double bpm, long at) { System.out.println(String.format("BEAT %d %.1f", beat, bpm)); }
        });
        int port = midi.start(15004);
        System.out.println("PORT " + port);
        long t0 = System.currentTimeMillis();
        while (!connected[0] && System.currentTimeMillis() - t0 < 8000) Thread.sleep(20);
        Thread.sleep(300);
        midi.send(new byte[]{(byte) 0x90, 60, 100, (byte) 0x90, 64, 100, (byte) 0x90, 67, 100});
        Thread.sleep(200);
        midi.send(new byte[]{(byte) 0x80, 60, 0});
        byte[] big = new byte[3 * 8];
        for (int i = 0; i < 8; i++) { big[i * 3] = (byte) 0x91; big[i * 3 + 1] = (byte) (70 + i); big[i * 3 + 2] = 90; }
        midi.send(big);
        Thread.sleep(4500);
        midi.stop();
        System.out.println("DONE");
    }
}
