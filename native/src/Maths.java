package top.visail.flat;

import java.math.BigInteger;
import java.time.*;
import java.util.*;

final class Maths {
  static LocalDate today() {
    return LocalDate.now(ZoneId.of("Asia/Shanghai"));
  }

  static String money(long n) {
    return (n < 0 ? "−" : "")
        + String.format(Locale.US, "%,d.%02d", Math.abs(n) / 100, Math.abs(n) % 100);
  }

  // Exact rational arithmetic: only convert to fen after the complete expression.
  static long cents(String s) {
    if (s.length() > 56
        || !s.matches("[0-9]{1,7}(\\.[0-9]{1,2})?([+×÷*/−-][0-9]{1,7}(\\.[0-9]{1,2})?)*"))
      throw new IllegalArgumentException();
    BigInteger sum = BigInteger.ZERO,
        base = BigInteger.ONE,
        term = BigInteger.ONE,
        den = BigInteger.ONE,
        h = BigInteger.valueOf(100);
    char op = '+';
    for (int i = 0; i < s.length(); ) {
      int start = i;
      while (i < s.length() && "0123456789.".indexOf(s.charAt(i)) >= 0) i++;
      BigInteger v =
          new java.math.BigDecimal(s.substring(start, i)).movePointRight(2).toBigIntegerExact();
      if (op == '*' || op == '×') {
        term = term.multiply(v);
        den = den.multiply(h);
      } else if (op == '/' || op == '÷') {
        if (v.signum() == 0) throw new ArithmeticException();
        term = term.multiply(h);
        den = den.multiply(v);
      } else {
        sum = sum.multiply(den).add(term.multiply(base));
        if (start == 0) sum = BigInteger.ZERO;
        base = base.multiply(den);
        term = op == '+' ? v : v.negate();
        den = BigInteger.ONE;
      }
      if (i < s.length()) op = s.charAt(i++);
    }
    BigInteger[] q =
        sum.multiply(den).add(term.multiply(base)).divideAndRemainder(base.multiply(den));
    if (q[1].signum() != 0
        || q[0].signum() <= 0
        || q[0].compareTo(BigInteger.valueOf(100000000)) > 0) throw new IllegalArgumentException();
    return q[0].longValue();
  }

  static class Stats {
    long total, paid, share;
    final LocalDate from, to;
    final Map<String, Long> kinds = new LinkedHashMap<>(), daily = new TreeMap<>();

    Stats(LocalDate a, LocalDate b) {
      if (b.isBefore(a)) throw new IllegalArgumentException();
      from = a;
      to = b;
    }

    long days() {
      return to.toEpochDay() - from.toEpochDay() + 1;
    }

    long average() {
      return java.math.BigDecimal.valueOf(total)
          .divide(java.math.BigDecimal.valueOf(days()), 0, java.math.RoundingMode.HALF_UP)
          .longValueExact();
    }

    void add(String day, String kind, long amount, boolean mine, long part) {
      LocalDate date = LocalDate.parse(day);
      if (date.isBefore(from) || date.isAfter(to)) return;
      total = Math.addExact(total, amount);
      if (mine) paid = Math.addExact(paid, amount);
      share = Math.addExact(share, part);
      kinds.merge(kind, amount, Math::addExact);
      daily.merge(day, amount, Math::addExact);
    }
  }
}
