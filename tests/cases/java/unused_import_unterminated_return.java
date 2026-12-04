import a.QuicPacket;

abstract class A {
  /**
   * {@return a {@code F} that gets completed when the first {@link
   *  QuicPacket.PacketType#INITIAL INITIAL}
   *  packet
   */
  abstract int f();
}
