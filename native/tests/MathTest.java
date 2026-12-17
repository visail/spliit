package top.visail.flat;

import java.time.*;

class MathTest {
  public static void main(String[] a) {
    assert Maths.cents("1+2×3-0.01") == 699;
    assert Maths.cents("1÷3×3") == 100;
    assert Maths.cents("10/2+3.25*2") == 1150;
    for (String s :
        new String[] {
          "0", "1/0", "1/3", "1.005", "1-2", "1000000+1", "-3", "1++2", "NaN", "2.", "1/", ""
        }) {
      try {
        Maths.cents(s);
        throw new AssertionError(s);
      } catch (RuntimeException ok) {
      }
    }
    Maths.Stats t = new Maths.Stats(LocalDate.parse("2024-02-01"), LocalDate.parse("2024-02-29"));
    t.add("2024-01-31", "旧", 5, true, 5);
    t.add("2024-02-01", "房租", 3001, true, 1000);
    t.add("2024-02-29", "房租", -101, false, -33);
    t.add("2024-03-01", "新", 10, true, 5);
    assert t.total == 2900
        && t.paid == 3001
        && t.share == 967
        && t.days() == 29
        && t.average() == 100
        && t.kinds.size() == 1;
    System.out.println(
        "Calculator, validation, month boundary, leap day, reversal and daily average OK");
  }
}
