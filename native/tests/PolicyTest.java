package top.visail.flat;

import java.io.*;

final class PolicyTest {
  public static void main(String[] args) throws IOException {
    assert Policy.read(new ByteArrayInputStream(new byte[Policy.LIMIT])).length == Policy.LIMIT;
    try {
      Policy.read(new ByteArrayInputStream(new byte[Policy.LIMIT + 1]));
      throw new AssertionError();
    } catch (IOException expected) { }
    try {
      Policy.format(new byte[50]);
      throw new AssertionError();
    } catch (IOException expected) { }
    assert Policy.format(new byte[]{-119,80,78,71,13,10,26,10,0,0,0,0}).equals("image/png");
    assert Policy.format(new byte[]{-1,-40,-1,0,0,0,0,0,0,0,-1,-39}).equals("image/jpeg");
    assert Policy.format("RIFF0000WEBP".getBytes("US-ASCII")).equals("image/webp");
    System.out.println("Signature and 2 MiB bounds OK");
  }
}
