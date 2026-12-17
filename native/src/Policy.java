package top.visail.flat;

import java.io.*;

final class Policy {
  static final int LIMIT = 2 * 1024 * 1024;

  static byte[] read(InputStream in) throws IOException {
    ByteArrayOutputStream b = new ByteArrayOutputStream();
    byte[] buf = new byte[16384];
    for (int n; (n = in.read(buf)) != -1; ) {
      if (n <= 0 || b.size() + n > LIMIT) throw new IOException();
      b.write(buf, 0, n);
    }
    return b.toByteArray();
  }

  static String format(byte[] b) throws IOException {
    if (b.length >= 12) {
      if (b[0] == -1
          && b[1] == -40
          && b[2] == -1
          && b[b.length - 2] == -1
          && b[b.length - 1] == -39) return "image/jpeg";
      if (b[0] == -119
          && b[1] == 80
          && b[2] == 78
          && b[3] == 71
          && b[4] == 13
          && b[5] == 10
          && b[6] == 26
          && b[7] == 10) return "image/png";
      if (b[0] == 82
          && b[1] == 73
          && b[2] == 70
          && b[3] == 70
          && b[8] == 87
          && b[9] == 69
          && b[10] == 66
          && b[11] == 80) return "image/webp";
    }
    throw new IOException();
  }
}
