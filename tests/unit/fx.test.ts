import { describe, expect, it } from "vitest";
import { amountText, convert, fromRwf, parseRate, rateMicros, rateText, toRwf } from "../../src/lib/fx-calc";
import { rwfLines } from "../../src/lib/accounting/post";

describe("exchange-rate arithmetic (exact, no floating point)", () => {
  it("reads rates to 6 decimals", () => {
    expect(rateMicros("1450")).toBe(BigInt(1450000000));
    expect(rateMicros("1450.123456")).toBe(BigInt(1450123456));
    expect(rateMicros("0.5")).toBe(BigInt(500000));
    expect(() => rateMicros("-1")).toThrow();
  });
  it("converts to RWF and rounds half up to the cent", () => {
    expect(toRwf(10000, "1450")).toBe(14500000); // 100 USD → 145,000.00 RWF
    expect(toRwf(1, "1450.555")).toBe(1451); // 0.01 × 1450.555 = 14.50555 → 14.51
    expect(toRwf(33333, "1.000001")).toBe(33333);
    expect(toRwf(15000, "1")).toBe(15000);
  });
  it("converts back from RWF and between currencies through RWF", () => {
    expect(fromRwf(14500000, "1450")).toBe(10000);
    expect(convert(10000, "1550", "1450")).toBe(10690); // 100 EUR → 155,000 RWF → 106.90 USD
    expect(convert(10000, "1450", "1450")).toBe(10000);
  });
  it("never loses money on large amounts", () => {
    expect(toRwf(99_999_999_99, "1450.999999")).toBe(14509999988549); // 99,999,999.99 × 1450.999999, exact
  });
  it("formats rates and amounts", () => {
    expect(rateText("USD", "1450.000000")).toBe("1 USD = 1,450 RWF");
    expect(amountText(14500000, "RWF")).toBe("145,000.00 RWF");
  });
  it("accepts only positive rates with up to 6 decimals", () => {
    expect(parseRate("1,450.5")).toBe("1450.5");
    expect(parseRate("0")).toBeNull();
    expect(parseRate("1.1234567")).toBeNull();
    expect(parseRate("abc")).toBeNull();
  });
  it("converts journal lines to RWF and keeps them balanced", () => {
    const lines = rwfLines([{ code: "1010", debit: 1 }, { code: "1020", debit: 1 }, { code: "4000", credit: 2 }], "1450.555");
    const dr = lines.reduce((n, l) => n + (l.debit ?? 0), 0), cr = lines.reduce((n, l) => n + (l.credit ?? 0), 0);
    expect(dr).toBe(cr);
    expect(dr).toBe(2 * toRwf(1, "1450.555")); // the rounding cent is moved to the largest line on the short side
  });
});
